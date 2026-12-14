from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import Product, SalesOrder, Material, User
from ..routers.todos import _order_risk, _today
from .auth import current_user, require_role


class SalesOrderIn(BaseModel):
    order_no: str
    customer: str
    product_code: str
    quantity: int
    price: float = 0
    delivery_date: str = ""
    remark: str = ""


class SalesOrderOut(BaseModel):
    id: int
    order_no: str
    customer: str
    product_code: str
    product_name: str
    quantity: int
    price: float
    delivery_date: str
    status: str
    created_at: str
    # 履约进度与交期风险（供销售页进度条与预警徽标用）
    progress: int = 0          # 工单完工率 0-100
    produced: int = 0          # 已完工数量
    work_order_no: str = ""
    risk: str = "正常"          # 正常 / 临期 / 逾期

    model_config = {"from_attributes": True}


# 读接口放开给「项目」角色（前端允许项目看销售页），写操作仍限销售 / 老板
router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])
READ = require_role("销售", "老板", "项目")
WRITE = require_role("销售", "老板")


def _to_out(so: SalesOrder) -> SalesOrderOut:
    d = so.__dict__
    # 工单进度：一单对一工单，取最新那张
    pos = sorted(so.productions, key=lambda p: p.id)
    po = pos[-1] if pos else None
    produced = po.finished if po else 0
    progress = round(produced / so.quantity * 100) if so.quantity else 0
    return SalesOrderOut(
        id=d["id"], order_no=d["order_no"], customer=d["customer"],
        product_code=so.product.code, product_name=so.product.name,
        quantity=d["quantity"], price=d["price"],
        delivery_date=d["delivery_date"], status=d["status"],
        created_at=str(d["created_at"]),
        progress=min(progress, 100), produced=produced,
        work_order_no=po.order_no if po else "",
        risk=_order_risk(so, _today()),
    )


@router.post("/sales-orders")
def create_sales_order(payload: SalesOrderIn, db: Session = Depends(get_db),
                        user: User = Depends(WRITE)):
    if db.query(SalesOrder).filter_by(order_no=payload.order_no).first():
        raise HTTPException(400, f"订单号 {payload.order_no} 已存在")
    product = db.query(Product).filter_by(code=payload.product_code).first()
    if not product:
        raise HTTPException(400, f"产品 {payload.product_code} 不存在")
    so = SalesOrder(
        order_no=payload.order_no, customer=payload.customer,
        product_id=product.id, quantity=payload.quantity,
        price=payload.price, delivery_date=payload.delivery_date,
        remark=payload.remark,
    )
    db.add(so)
    db.commit()
    db.refresh(so)
    return _to_out(so)


@router.get("/sales-orders")
def list_sales_orders(status: str | None = None, db: Session = Depends(get_db),
                       user: User = Depends(READ)):
    q = db.query(SalesOrder).order_by(SalesOrder.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_to_out(so) for so in q.all()]


@router.get("/sales-orders/{order_no}")
def get_sales_order(order_no: str, db: Session = Depends(get_db),
                     user: User = Depends(READ)):
    so = db.query(SalesOrder).filter_by(order_no=order_no).first()
    if not so:
        raise HTTPException(404, "订单不存在")
    return _to_out(so)


@router.post("/sales-orders/{order_no}/cancel")
def cancel_sales_order(order_no: str, db: Session = Depends(get_db),
                       user: User = Depends(WRITE)):
    """取消销售订单，并级联处理未开工的工单。

    - 工单还没领料（待开料）→ 关单、作废名下待审核领料单、名下待处理缺料关闭
    - 工单已在生产/已完工 → 拒绝：板上已装料，不能直接砍单，先把生产走完
    - 「已下单」缺料保持不动（在途采购单还活着），响应里列出交采购人工核对
    """
    from datetime import datetime, timezone

    from ..models import MaterialShortage, ProductionOrder, StockApproval

    so = db.query(SalesOrder).filter_by(order_no=order_no).first()
    if not so:
        raise HTTPException(404, "订单不存在")
    if so.status == "已取消":
        raise HTTPException(400, "订单已取消")
    if so.status == "已发货":
        raise HTTPException(400, "订单已发货，无法取消")

    pos = so.productions
    for po in pos:
        if po.status in ("生产中", "已完工"):
            raise HTTPException(
                400, f"工单 {po.order_no} 已{po.status}（已领料/有完工数），不能直接取消；请先在生产中处理该工单")

    so.status = "已取消"
    now = datetime.now(timezone.utc)
    for po in pos:
        if po.status == "待开料":
            po.status = "已关闭"
        # 作废名下待审核的领料单（不会有人再去审一张死单的料）
        for ap in db.query(StockApproval).filter_by(
                biz_type="领料", ref_no=po.order_no, status="待审核").all():
            ap.status = "已作废"
            ap.reject_reason = f"订单 {order_no} 已取消"
        # 只关「待处理」缺料：采购还没下单的，需求随订单消失；
        # 「已下单」的在途采购单还活着，保持原样，响应里列出交采购核对
        for s in db.query(MaterialShortage).filter_by(
                ref_no=po.order_no, status="待处理").all():
            s.status = "已解决"
            s.resolved_at = now

    db.commit()

    ordered = []
    if pos:
        for s in db.query(MaterialShortage).filter(
                MaterialShortage.ref_no.in_([p.order_no for p in pos]),
                MaterialShortage.status == "已下单").all():
            ordered.append({
                "sku": s.material.sku if s.material else "?",
                "quantity": s.quantity,
                "purchase_order_no": s.purchase_order_no,
            })
    return {"order_no": order_no, "status": "已取消", "ordered_shortages": ordered}


@router.post("/sales-orders/{order_no}/produce")
def create_production_from_so(order_no: str, quantity: int | None = None, line: str = "",
                              db: Session = Depends(get_db), user: User = Depends(WRITE)):
    """由销售订单生成生产工单，并生成 BOM 领料清单（缺料预警）"""
    from ..models import ProductionOrder

    so = db.query(SalesOrder).filter_by(order_no=order_no).first()
    if not so:
        raise HTTPException(404, "订单不存在")

    # 工单号由销售单号派生，必须先查重：否则撞唯一约束会变成 500
    mo_no = f"MO-{so.order_no}"
    if db.query(ProductionOrder).filter_by(order_no=mo_no).first():
        raise HTTPException(400, f"订单 {so.order_no} 已生成过工单 {mo_no}")

    qty = quantity or so.quantity
    po = ProductionOrder(
        order_no=mo_no, sales_order_id=so.id,
        product_id=so.product_id, quantity=qty, line=line,
    )
    db.add(po)
    db.commit()
    db.refresh(po)

    # 锁定 BOM：工单自此按这份快照领料，不受后续 ECN 影响
    from ..bom_snapshot import lock as lock_bom
    lock_bom(db, po)

    so.status = "生产中"
    db.commit()

    # 按工单锁定的 BOM 展开需求量，检查库存
    from ..bom_snapshot import items as bom_items_of
    shortages = []
    for bi in bom_items_of(db, po):
        need = bi.quantity * qty
        mat = db.get(Material, bi.material_id)
        if mat.stock < need:
            shortages.append({
                "material": mat.sku, "name": mat.name,
                "need": need, "available": mat.stock, "short": need - mat.stock,
            })

    # 缺口落库，采购在「缺料需求」里就能看到并下单
    if shortages:
        from ..shortage import record_many
        record_many(db, shortages, "工单", po.order_no)
        db.commit()

    db.expire_all()
    return {"production_order": po.order_no, "shortages": shortages}
