from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import (
    Material, MaterialShortage, PurchaseOrder, PurchaseOrderItem, StockApproval,
    StockApprovalItem, Supplier, User,
)
from ..shortage import grouped as shortage_grouped
from .auth import current_user, require_role
from .warehouse import _new_approval_no


class POItemIn(BaseModel):
    sku: str
    quantity: float
    unit_price: float = 0


class PurchaseOrderIn(BaseModel):
    order_no: str
    supplier_code: str
    items: list[POItemIn]
    remark: str = ""
    source: str = "手工"
    related_order_no: str = ""
    expected_date: str = ""


class FromShortageIn(BaseModel):
    shortage_ids: list[int]
    expected_date: str = ""
    remark: str = ""


# 采购：采购/仓管/老板可下单收货；销售只读
router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])


def _po_out(po: PurchaseOrder):
    return {
        "id": po.id, "order_no": po.order_no,
        "supplier": po.supplier.name, "status": po.status,
        "source": po.source, "related_order_no": po.related_order_no,
        "expected_date": po.expected_date,
        "created_at": str(po.created_at),
        "items": [
            {"sku": i.material.sku, "name": i.material.name,
             "qty": i.quantity, "received": i.received, "price": i.unit_price}
            for i in po.items
        ],
    }


def _new_po_no(db: Session, supplier_code: str) -> str:
    """缺料补货单号：PO-{供应商编码}-{序号}，保证唯一"""
    n = db.query(PurchaseOrder).filter(
        PurchaseOrder.order_no.like(f"PO-{supplier_code}-%")
    ).count() + 1
    while db.query(PurchaseOrder).filter_by(order_no=f"PO-{supplier_code}-{n:03d}").first():
        n += 1
    return f"PO-{supplier_code}-{n:03d}"


@router.post("/purchase-orders")
def create_purchase_order(payload: PurchaseOrderIn, db: Session = Depends(get_db),
                          user: User = Depends(require_role("采购", "仓管", "老板"))):
    if db.query(PurchaseOrder).filter_by(order_no=payload.order_no).first():
        raise HTTPException(400, f"采购单号 {payload.order_no} 已存在")
    supplier = db.query(Supplier).filter_by(code=payload.supplier_code).first()
    if not supplier:
        raise HTTPException(400, f"供应商 {payload.supplier_code} 不存在")
    po = PurchaseOrder(
        order_no=payload.order_no, supplier_id=supplier.id, remark=payload.remark,
        source=payload.source, related_order_no=payload.related_order_no,
        expected_date=payload.expected_date,
    )
    for it in payload.items:
        mat = db.query(Material).filter_by(sku=it.sku).first()
        if not mat:
            raise HTTPException(400, f"物料 {it.sku} 不存在")
        po.items.append(PurchaseOrderItem(material=mat, quantity=it.quantity, unit_price=it.unit_price))
    db.add(po)
    db.commit()
    db.refresh(po)
    return _po_out(po)


# ───────────────────────── 缺料需求池 ─────────────────────────

@router.get("/shortages")
def list_shortages(status: str | None = "待处理", db: Session = Depends(get_db)):
    """缺料需求：按供应商分组、按物料聚合"""
    return shortage_grouped(db, status or None)


@router.post("/purchase-orders/from-shortages")
def create_from_shortages(payload: FromShortageIn, db: Session = Depends(get_db),
                          user: User = Depends(require_role("采购", "仓管", "老板"))):
    """由勾选的缺料记录一键生成采购单。

    同一供应商的物料合成一张单；涉及多个供应商时自动拆成多张。
    """
    if not payload.shortage_ids:
        raise HTTPException(400, "请先勾选要下单的缺料")
    rows = db.query(MaterialShortage).filter(
        MaterialShortage.id.in_(payload.shortage_ids)).all()
    if not rows:
        raise HTTPException(404, "缺料记录不存在")
    pending = [r for r in rows if r.status == "待处理"]
    if not pending:
        raise HTTPException(400, "选中的缺料都已下单或已解决")

    # 按供应商 → 物料聚合。无供应商的物料跳过并列出（保持「待处理」），
    # 避免一个缺供应商的物料拖死整批勾选
    by_sup: dict[int, dict[int, dict]] = {}
    skipped: list[str] = []
    for r in pending:
        m = r.material
        if not m:
            continue
        sup_id = m.supplier_id
        if sup_id is None:
            skipped.append(m.sku)
            continue
        bucket = by_sup.setdefault(sup_id, {})
        it = bucket.setdefault(m.id, {"material": m, "qty": 0.0, "rows": [], "refs": []})
        it["qty"] += r.quantity
        it["rows"].append(r)
        if r.ref_no and r.ref_no not in it["refs"]:
            it["refs"].append(r.ref_no)

    if not by_sup:
        raise HTTPException(400, f"以下缺料物料未指定供应商，请先在物料档案里补上：{'、'.join(sorted(skipped))}")

    created = []
    for sup_id, bucket in by_sup.items():
        sup = db.get(Supplier, sup_id)
        po = PurchaseOrder(
            order_no=_new_po_no(db, sup.code), supplier_id=sup.id,
            source="缺料补货", expected_date=payload.expected_date,
            remark=payload.remark or "由缺料需求生成",
            related_order_no="、".join(sorted({ref for it in bucket.values() for ref in it["refs"]}))[:64],
        )
        for it in bucket.values():
            m = it["material"]
            po.items.append(PurchaseOrderItem(
                material=m, quantity=it["qty"], unit_price=m.unit_price,
            ))
            for r in it["rows"]:
                r.status = "已下单"
                r.purchase_order_no = po.order_no
        db.add(po)
        created.append(po)

    db.commit()
    for po in created:
        db.refresh(po)
    return {"ok": True, "created": [_po_out(po) for po in created],
            "skipped": sorted(set(skipped))}


@router.get("/purchase-orders")
def list_purchase_orders(status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(PurchaseOrder).order_by(PurchaseOrder.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_po_out(po) for po in q.all()]


@router.post("/purchase-orders/{order_no}/receive")
def receive(order_no: str, payload: dict, db: Session = Depends(get_db),
            user: User = Depends(require_role("仓管", "老板"))):
    """提交收货申请：{sku, quantity}。

    库存不会立刻变动——生成待审核单，由仓库模块审核通过后才真正入库。
    """
    po = db.query(PurchaseOrder).filter_by(order_no=order_no).first()
    if not po:
        raise HTTPException(404, "采购单不存在")
    sku = payload.get("sku")
    qty = float(payload.get("quantity", 0))
    if qty <= 0:
        raise HTTPException(400, "数量必须大于 0")
    item = next((i for i in po.items if i.material.sku == sku), None)
    if not item:
        raise HTTPException(400, f"采购单中没有物料 {sku}")

    # 已提交但尚未审核的数量也要计入，避免重复提交造成超收
    pending_qty = sum(
        it.quantity for it in (
            db.query(StockApprovalItem)
            .join(StockApproval, StockApproval.id == StockApprovalItem.approval_id)
            .filter(
                StockApproval.biz_type == "采购入库",
                StockApproval.ref_no == po.order_no,
                StockApproval.status == "待审核",
                StockApprovalItem.purchase_item_id == item.id,
            ).all()
        )
    )
    remain = item.quantity - item.received - pending_qty
    if qty > remain:
        raise HTTPException(
            400,
            f"超收：还可收 {remain}（已收 {item.received}，待审核 {pending_qty}）",
        )

    ap = StockApproval(
        approval_no=_new_approval_no(db), biz_type="采购入库", ref_no=po.order_no,
        submitter=user.username, remark=str(payload.get("remark", "")),
    )
    ap.items.append(StockApprovalItem(
        material_id=item.material_id, purchase_item_id=item.id,
        quantity=qty, unit_price=item.unit_price,
    ))
    db.add(ap)
    db.commit()
    db.refresh(ap)
    return {"ok": True, "approval_no": ap.approval_no, "status": ap.status}


@router.get("/purchase-orders/{order_no}")
def get_purchase_order(order_no: str, db: Session = Depends(get_db)):
    po = db.query(PurchaseOrder).filter_by(order_no=order_no).first()
    if not po:
        raise HTTPException(404, "采购单不存在")
    receipts = po.receipts
    return {**_po_out(po), "receipts": [{"sku": r.item.material.sku, "qty": r.quantity, "at": str(r.received_at)} for r in receipts]}
