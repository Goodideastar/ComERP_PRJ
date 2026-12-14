"""R1 + R4 的行为测试（TDD：先写先失败，再实现）。

R1：报工触发工单「已完工」时回写销售单状态；ship 门禁去销售 + 前置校验；待办「已完工待发货」。
R4：销售/项目看得到「交期订单缺料阻塞」；缺料待办 at 不再恒空；overview 缺料跟进块。

状态组合约定：
- 报工回写场景：po=生产中，so=生产中 → 完工后 so=已完工
- 发货场景：po=已完工（发货的前置），so=已完工/已取消
"""
import pytest


# ───────────────────────── R1 ─────────────────────────

def test_report_backfills_so_status(client, db, world):
    """报工使工单完工时，销售单状态从「生产中」回写为「已完工」"""
    from app.models import SalesOrder

    h = headers(db, "admin", "老板")
    r = client.post("/api/v1/production-orders/MO-T/report",
                    json={"quantity": 5, "passed": 5, "operator": "tester"}, headers=h)
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(SalesOrder, world["so"].id).status == "已完工"


def test_ship_rejects_sales_role(client, db, world):
    """发货是仓库职责：销售角色 403，仓管通过"""
    world["po"].status = "已完工"
    world["po"].finished = 5
    world["so"].status = "已完工"
    world["prod"].stock = 10
    db.commit()

    r = client.post("/api/v1/production-orders/MO-T/ship", headers=headers(db, "sales1", "销售"))
    assert r.status_code == 403, r.text

    r = client.post("/api/v1/production-orders/MO-T/ship", headers=headers(db, "wh1", "仓管"))
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(type(world["so"]), world["so"].id).status == "已发货"


def test_ship_rejects_closed_order(client, db, world):
    """已关闭工单不能重复发货（防止重复扣库存）"""
    world["po"].status = "已关闭"
    world["po"].finished = 5
    world["prod"].stock = 10
    db.commit()
    r = client.post("/api/v1/production-orders/MO-T/ship", headers=headers(db, "wh1", "仓管"))
    assert r.status_code == 400, r.text


def test_ship_rejects_cancelled_so(client, db, world):
    """销售单已取消时不能发货（即使工单已完工）"""
    world["po"].status = "已完工"
    world["po"].finished = 5
    world["so"].status = "已取消"
    world["prod"].stock = 10
    db.commit()
    r = client.post("/api/v1/production-orders/MO-T/ship", headers=headers(db, "wh1", "仓管"))
    assert r.status_code == 400, r.text


def test_todo_pending_ship_visible_to_warehouse(client, db, world):
    """工单已完工未发货时，仓管/老板/销售/生产 待办里有「已完工待发货」"""
    world["po"].status = "已完工"
    db.commit()
    for role in ("仓管", "老板", "销售", "生产"):
        r = client.get("/api/v1/todos", headers=headers(db, {"仓管": "u-wh", "老板": "u-boss", "销售": "u-sales", "生产": "u-prod"}[role], role))
        assert r.status_code == 200, r.text
        types = [i["type"] for i in r.json()["items"]]
        assert "ship" in types, f"{role} 应看到 ship 待办：{types}"
    # 研发不处理发货
    r = client.get("/api/v1/todos", headers=headers(db, "rd1", "研发"))
    assert "ship" not in [i["type"] for i in r.json()["items"]]


def test_no_pending_ship_when_closed(client, db, world):
    """已关闭工单不产生「已完工待发货」待办"""
    world["po"].status = "已关闭"
    db.commit()
    r = client.get("/api/v1/todos", headers=headers(db, "wh1", "仓管"))
    assert "ship" not in [i["type"] for i in r.json()["items"]]


# ───────────────────────── R4 ─────────────────────────

def test_shortage_todo_at_not_empty(client, db, world):
    """采购的缺料待办 at 不再恒空（原来排序永远沉底）"""
    import app.models as M

    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=1200, status="待处理"))
    db.commit()
    r = client.get("/api/v1/todos", headers=headers(db, "buyer1", "采购"))
    items = [i for i in r.json()["items"] if i["type"] == "shortage"]
    assert items, "采购应有缺料待办"
    assert items[0]["at"], "缺料待办 at 不应为空串"


def test_sales_sees_shortage_blocked_order(client, db, world):
    """销售/项目 待办里能看到「交期订单缺料阻塞」，并带订单号与缺口数"""
    import app.models as M

    world["so"].status = "生产中"
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=1200, status="待处理"))
    db.commit()
    for role in ("销售", "项目", "老板"):
        r = client.get("/api/v1/todos", headers=headers(db, {"销售": "s-sales", "项目": "s-proj", "老板": "s-boss"}[role], role))
        items = [i for i in r.json()["items"] if i["type"] == "shortage_order"]
        assert items, f"{role} 应看到订单缺料阻塞待办"
        it = items[0]
        assert it["ref_no"] == "SO-T"
        assert "SO-T" in it["title"]
        assert "1200" in it["sub"]
    # 采购/生产 不该被订单视角的缺料条目淹没（他们已有自己的缺料 tab）
    r = client.get("/api/v1/todos", headers=headers(db, "prod1", "生产"))
    assert not [i for i in r.json()["items"] if i["type"] == "shortage_order"]


def test_sales_shortage_order_shows_ordered_po(client, db, world):
    """缺料已下单时，销售待办里能看到在途采购单号与预计到货日，且到货临期标紧急"""
    import app.models as M

    world["so"].status = "生产中"
    s = M.Supplier(code="S002", name="宏达")
    db.add(s)
    db.flush()
    po = M.PurchaseOrder(order_no="PO-S002-001", supplier_id=s.id,
                         source="缺料补货", related_order_no="MO-T",
                         expected_date="2026-12-01")  # 早于今天 2026-12-12
    db.add(po)
    db.flush()
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=500, status="已下单",
                              purchase_order_no=po.order_no))
    db.commit()
    r = client.get("/api/v1/todos", headers=headers(db, "s-sales", "销售"))
    items = [i for i in r.json()["items"] if i["type"] == "shortage_order"]
    assert items
    assert "PO-S002-001" in items[0]["sub"]
    assert "2026-12-01" in items[0]["sub"]
    assert items[0]["urgent"] is True


def test_overview_shortage_block(client, db, world):
    """GET /overview 增加缺料跟进块：待下单 / 已下单 / 到货逾期"""
    import app.models as M

    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=100, status="待处理"))
    s = M.Supplier(code="S003", name="乙")
    db.add(s)
    db.flush()
    po = M.PurchaseOrder(order_no="PO-S003-001", supplier_id=s.id,
                         expected_date="2026-01-01")  # 早已过期
    po2 = M.PurchaseOrder(order_no="PO-S003-002", supplier_id=s.id,
                          expected_date="2099-01-01")
    db.add_all([po, po2])
    db.flush()
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=200, status="已下单",
                              purchase_order_no=po.order_no))
    db.add(M.MaterialShortage(material_id=world["mat"].id, ref_type="工单",
                              ref_no="MO-T", quantity=300, status="已下单",
                              purchase_order_no=po2.order_no))
    db.commit()

    r = client.get("/api/v1/overview", headers=headers(db, "boss", "老板"))
    assert r.status_code == 200, r.text
    blk = r.json()["shortage"]
    assert blk["pending"] == 1
    assert blk["ordered"] == 2
    assert blk["overdue"] == 1


def headers(db, username, role):
    """便捷登录：建用户 + token，返回请求头"""
    from conftest import make_user

    return make_user(db, username, role)
