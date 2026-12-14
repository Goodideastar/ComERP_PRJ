"""R6：缺料池自动闭环。

- 采购入库审核通过后，被该采购单覆盖的缺料记录自动「已解决」（models.py 的
  MaterialShortage 注释承诺的行为，此前从未实现）
- 部分收货时该物料未收满，缺料保持「已下单」
- from_shortages 遇「未指定供应商」物料：跳过并列出，不再整批 400
"""
import app.models as M


def _world_with_po(db, world):
    """world + 一张缺料补货采购单（1000 件 RES-T）+ 对应「已下单」缺料记录"""
    sup = M.Supplier(code="S002", name="宏达")
    db.add(sup)
    db.flush()
    po = M.PurchaseOrder(order_no="PO-S002-001", supplier_id=sup.id,
                         source="缺料补货", related_order_no="MO-T")
    db.add(po)
    db.flush()
    item = M.PurchaseOrderItem(material=world["mat"], quantity=1000)
    po.items.append(item)
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=500, status="已下单",
                              purchase_order_no=po.order_no))
    db.commit()
    return po


def _receive_and_approve(client, db, order_no, sku, qty):
    """仓管提交收货申请 → 审核通过（走公开 API）"""
    h = headers(db, "wh1", "仓管")
    r = client.post(f"/api/v1/purchase-orders/{order_no}/receive",
                    json={"sku": sku, "quantity": qty}, headers=h)
    assert r.status_code == 200, r.text
    ap_no = r.json()["approval_no"]
    r = client.post(f"/api/v1/warehouse/approvals/{ap_no}/approve", headers=h)
    assert r.status_code == 200, r.text
    return ap_no


def test_receipt_resolves_shortages(client, db, world):
    """物料收满后，该采购单覆盖的缺料记录自动「已解决」并记 resolved_at"""
    _world_with_po(db, world)
    _receive_and_approve(client, db, "PO-S002-001", "RES-T", 1000)
    db.expire_all()
    row = db.query(M.MaterialShortage).filter_by(purchase_order_no="PO-S002-001").first()
    assert row.status == "已解决"
    assert row.resolved_at is not None


def test_partial_receipt_keeps_shortage_ordered(client, db, world):
    """只收一半：该物料未收满，缺料保持「已下单」（货还没到齐，需求未满足）"""
    _world_with_po(db, world)
    _receive_and_approve(client, db, "PO-S002-001", "RES-T", 400)
    db.expire_all()
    po = db.query(M.PurchaseOrder).filter_by(order_no="PO-S002-001").first()
    assert po.status == "部分收货"
    row = db.query(M.MaterialShortage).filter_by(purchase_order_no="PO-S002-001").first()
    assert row.status == "已下单"


def test_receipt_resolves_only_covered_materials(client, db, world):
    """收满只解决对应物料的缺料：同单其他物料未收满的缺料不动"""
    _world_with_po(db, world)
    # 同单再加一个物料，缺料也挂在同一采购单上
    sup = db.query(M.Supplier).filter_by(code="S002").first()
    m2 = M.Material(sku="CAP-T", name="电容", supplier_id=sup.id, unit_price=0.5)
    db.add(m2)
    db.flush()
    po = db.query(M.PurchaseOrder).filter_by(order_no="PO-S002-001").first()
    po.items.append(M.PurchaseOrderItem(material=m2, quantity=100))
    db.add(M.MaterialShortage(material_id=m2.id, ref_type="工单", ref_no="MO-T",
                              quantity=100, status="已下单", purchase_order_no="PO-S002-001"))
    db.commit()

    _receive_and_approve(client, db, "PO-S002-001", "RES-T", 1000)
    db.expire_all()
    by_sku = {r.material.sku: r for r in db.query(M.MaterialShortage)
              .filter_by(purchase_order_no="PO-S002-001").all()}
    assert by_sku["RES-T"].status == "已解决"
    assert by_sku["CAP-T"].status == "已下单"


def test_from_shortages_skips_missing_supplier(client, db, world):
    """无供应商物料被跳过并列出，有供应商的照常下单（不再整批 400）"""
    _world_with_po(db, world)
    # 一张无供应商的物料，缺料挂待处理
    m3 = M.Material(sku="PCB-T", name="双面板", supplier_id=None, unit_price=6.0)
    db.add(m3)
    db.flush()
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=100, status="待处理"))
    db.add(M.MaterialShortage(material_id=m3.id, ref_type="工单",
                              ref_no="MO-T", quantity=50, status="待处理"))
    db.commit()
    db.expire_all()
    rows = db.query(M.MaterialShortage).filter_by(status="待处理").all()

    h = headers(db, "buyer1", "采购")
    r = client.post("/api/v1/purchase-orders/from-shortages",
                    json={"shortage_ids": [x.id for x in rows]}, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    # 有供应商的下了单，无供应商的被跳过且列出
    assert len(body["created"]) == 1
    assert "PCB-T" in body["skipped"]
    db.expire_all()
    rows = db.query(M.MaterialShortage).all()
    s1 = [x for x in rows if x.material.sku == "RES-T" and x.status in ("待处理", "已下单")]
    assert s1[0].status == "已下单"  # 有供应商的下了单
    s2 = [x for x in rows if x.material.sku == "PCB-T"][0]
    assert s2.status == "待处理"  # 没下单，保持待处理


def test_from_shortages_all_missing_supplier(client, db, world):
    """全部缺料都无供应商：400 并指明哪些物料"""
    m3 = M.Material(sku="PCB-T", name="双面板", supplier_id=None, unit_price=6.0)
    db.add(m3)
    db.flush()
    db.add(M.MaterialShortage(material_id=m3.id, ref_type="工单",
                              ref_no="MO-T", quantity=50, status="待处理"))
    db.commit()
    db.expire_all()
    row = db.query(M.MaterialShortage).first()

    h = headers(db, "buyer1", "采购")
    r = client.post("/api/v1/purchase-orders/from-shortages",
                    json={"shortage_ids": [row.id]}, headers=h)
    assert r.status_code == 400, r.text
    assert "PCB-T" in r.json()["detail"]


def headers(db, username, role):
    from conftest import make_user

    return make_user(db, username, role)
