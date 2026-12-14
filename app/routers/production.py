from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import (
    PickRecord, ProductionOrder, ProductionReport, ProductMovement, SalesOrder, User,
)
from .auth import current_user, require_role


class PoOut(BaseModel):
    id: int
    order_no: str
    product_code: str
    product_name: str
    sales_order_no: str | None
    quantity: int
    finished: int
    status: str
    line: str
    bom_version: str = ""
    created_at: str

    model_config = {"from_attributes": True}


def _to_out(po: ProductionOrder) -> PoOut:
    d = po.__dict__
    so = po.sales_order
    return PoOut(
        id=d["id"], order_no=d["order_no"],
        product_code=po.product.code, product_name=po.product.name,
        sales_order_no=so.order_no if so else None,
        quantity=d["quantity"], finished=d["finished"],
        status=d["status"], line=d["line"], created_at=str(d["created_at"]),
        bom_version=d.get("bom_version") or "",
    )


# 生产操作：生产/仓管/老板可操作；查看全员
# 领料已移交仓库模块（POST /api/v1/warehouse/pick-requests），这里只保留报工与发货
router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])


@router.get("/production-orders")
def list_production_orders(status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(ProductionOrder).order_by(ProductionOrder.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_to_out(po) for po in q.all()]


@router.post("/production-orders/{order_no}/report")
def report_production(order_no: str, payload: dict, db: Session = Depends(get_db),
                      user: User = Depends(require_role("生产", "老板"))):
    """报工：良品数自动入成品库存，并更新工单完工数"""
    po = db.query(ProductionOrder).filter_by(order_no=order_no).first()
    if not po:
        raise HTTPException(404, "工单不存在")
    if po.status != "生产中":
        raise HTTPException(400, f"工单状态为 {po.status}，需先完成领料进入生产中")
    good = int(payload.get("passed", 0))
    total = int(payload.get("quantity", good))
    db.add(ProductionReport(
        production_order_id=po.id, quantity=total, passed=good,
        operator=str(payload.get("operator", "")),
    ))
    po.finished += good
    if po.finished >= po.quantity:
        po.status = "已完工"
        # 回写销售单：「已完工」不再是死状态，销售/客户能看到「做完待发货」
        so = po.sales_order
        if so and so.status in ("生产中", "待排产"):
            so.status = "已完工"

    # 良品自动入成品库存
    product = po.product
    if good and product:
        product.stock += good
        db.add(ProductMovement(
            product_id=product.id, delta=good, quantity_after=product.stock,
            movement_type="报工入库", ref_no=po.order_no,
        ))
    db.commit()
    return _to_out(po)


@router.post("/production-orders/{order_no}/ship")
def ship(order_no: str, db: Session = Depends(get_db),
         user: User = Depends(require_role("仓管", "老板"))):
    """发货（仓库职责）：成品出库、回写销售订单为已发货、关闭工单"""
    po = db.query(ProductionOrder).filter_by(order_no=order_no).first()
    if not po:
        raise HTTPException(404, "工单不存在")
    if po.status in ("已关闭", "已取消"):
        raise HTTPException(400, f"工单状态为 {po.status}，不能发货")
    if po.finished < po.quantity:
        raise HTTPException(400, f"完工 {po.finished}/{po.quantity}，未完工不能发货")
    so = po.sales_order
    if so and so.status == "已取消":
        raise HTTPException(400, f"销售订单 {so.order_no} 已取消，不能发货")

    product = po.product
    if product and product.stock < po.quantity:
        raise HTTPException(400, f"成品库存不足：现有 {product.stock}，需发 {po.quantity}")
    if product:
        product.stock -= po.quantity
        db.add(ProductMovement(
            product_id=product.id, delta=-po.quantity, quantity_after=product.stock,
            movement_type="发货出库", ref_no=po.order_no,
        ))

    po.status = "已关闭"
    if po.sales_order:
        po.sales_order.status = "已发货"
    db.commit()
    return _to_out(po)


@router.get("/production-orders/{order_no}")
def get_production_order(order_no: str, db: Session = Depends(get_db)):
    po = db.query(ProductionOrder).filter_by(order_no=order_no).first()
    if not po:
        raise HTTPException(404, "工单不存在")
    picks = db.query(PickRecord).filter_by(production_order_id=po.id).all()
    reports = db.query(ProductionReport).filter_by(production_order_id=po.id).all()
    return {
        "order": _to_out(po),
        "picks": [
            {"sku": p.material.sku, "name": p.material.name, "qty": p.quantity}
            for p in picks
        ],
        "reports": [
            {"qty": r.quantity, "passed": r.passed, "operator": r.operator, "at": str(r.reported_at)}
            for r in reports
        ],
    }
