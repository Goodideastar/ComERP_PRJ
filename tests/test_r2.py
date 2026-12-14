"""R2：销售订单取消 + 跨模块级联。

规则（MVP 语义）：
- 待排产 → 可取消
- 生产中 且工单「待开料」（还没领料）→ 可取消，级联：工单关闭、
  名下待审核领料单作废、待处理缺料标记已解决（已下单的保持，交采购人工核对）
- 工单已「生产中/已完工」→ 400，先把生产流程走完再取消
- 只有销售/老板可取消
"""
import app.models as M


def _so_and_po(db, so_status="生产中", po_status="待开料", po_finished=0):
    """world 基础上把 so/po 状态调到位"""
    world = {"so": db.query(M.SalesOrder).filter_by(order_no="SO-T").first(),
             "po": db.query(M.ProductionOrder).filter_by(order_no="MO-T").first()}
    world["so"].status = so_status
    world["po"].status = po_status
    world["po"].finished = po_finished
    db.commit()
    return world


def test_cancel_pending_so(client, db, world):
    """待排产订单直接取消；「已取消」筛选不再是死选项"""
    db.query(M.SalesOrder).filter_by(order_no="SO-T").update({"status": "待排产"})
    # 待排产时还没有工单，删掉 world 默认那张
    db.query(M.ProductionOrder).filter_by(order_no="MO-T").delete()
    db.commit()
    r = client.post("/api/v1/sales-orders/SO-T/cancel",
                    headers=headers(db, "sales1", "销售"))
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.query(M.SalesOrder).filter_by(order_no="SO-T").first().status == "已取消"
    lst = client.get("/api/v1/sales-orders?status=" + "已取消",
                     headers=headers(db, "sales1", "销售"))
    assert [o["order_no"] for o in lst.json()] == ["SO-T"]


def test_cancel_in_prod_so_cascades(client, db, world):
    """生产中 + 工单待开料：可取消，级联关工单/作废领料单/清待处理缺料"""
    _so_and_po(db, so_status="生产中", po_status="待开料")
    # 造一个待审核的领料审核单 + 两条缺料（一待处理、一已下单）
    ap = M.StockApproval(approval_no="AP-00001", biz_type="领料",
                         ref_no="MO-T", status="待审核", submitter="prod1")
    ap.items.append(M.StockApprovalItem(material_id=world["mat"].id, quantity=2))
    db.add(ap)
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=50, status="待处理"))
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=80, status="已下单",
                              purchase_order_no="PO-S001-001"))
    db.commit()

    r = client.post("/api/v1/sales-orders/SO-T/cancel",
                    headers=headers(db, "sales1", "销售"))
    assert r.status_code == 200, r.text
    body = r.json()
    db.expire_all()
    assert db.query(M.SalesOrder).filter_by(order_no="SO-T").first().status == "已取消"
    assert db.query(M.ProductionOrder).filter_by(order_no="MO-T").first().status == "已关闭"
    assert db.query(M.StockApproval).filter_by(approval_no="AP-00001").first().status == "已作废"
    pending = db.query(M.MaterialShortage).filter_by(ref_no="MO-T", status="待处理").count()
    ordered = db.query(M.MaterialShortage).filter_by(ref_no="MO-T", status="已下单").count()
    assert pending == 0            # 待处理的随取消关闭
    assert ordered == 1           # 已下单的保持，交给采购核对
    assert body["ordered_shortages"], "响应应列出需人工核对的已下单缺料"
    assert body["ordered_shortages"][0]["purchase_order_no"] == "PO-S001-001"


def test_cancel_blocked_when_po_in_production(client, db, world):
    """工单已在生产（领过料）：取消被拒，必须先把生产走完"""
    _so_and_po(db, so_status="生产中", po_status="生产中")
    r = client.post("/api/v1/sales-orders/SO-T/cancel",
                    headers=headers(db, "sales1", "销售"))
    assert r.status_code == 400, r.text
    db.expire_all()
    assert db.query(M.SalesOrder).filter_by(order_no="SO-T").first().status == "生产中"


def test_cancel_blocked_when_po_finished(client, db, world):
    """工单已完工：成品在库里，取消被拒（需先走发货/处置流程）"""
    _so_and_po(db, so_status="已完工", po_status="已完工", po_finished=5)
    r = client.post("/api/v1/sales-orders/SO-T/cancel",
                    headers=headers(db, "sales1", "销售"))
    assert r.status_code == 400, r.text


def test_cancel_forbidden_for_other_roles(client, db, world):
    """采购/仓管/生产 不能取消销售单"""
    db.query(M.SalesOrder).filter_by(order_no="SO-T").update({"status": "待排产"})
    db.commit()
    for uname, role in (("c-buyer", "采购"), ("c-wh", "仓管"), ("c-prod", "生产")):
        r = client.post("/api/v1/sales-orders/SO-T/cancel",
                        headers=headers(db, uname, role))
        assert r.status_code == 403, f"{role} 应被拒"


def test_cancel_unknown_order_404(client, db, world):
    r = client.post("/api/v1/sales-orders/SO-X/cancel",
                    headers=headers(db, "sales1", "销售"))
    assert r.status_code == 404, r.text


def headers(db, username, role):
    from conftest import make_user

    return make_user(db, username, role)
