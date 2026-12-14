"""仓库模块：生产领料、出入库审核、成品/半成品入库、成品库存与流水。

核心约定：**库存变动一律先提交审核单，审核通过时才真正动库存**。
领料、采购入库、成品/半成品入库都走这条链路，驳回则不动库存。
"""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import ( Material, PickRecord, Product, ProductMovement, ProductionOrder,
    PurchaseOrder, StockApproval, StockApprovalItem, StockMovement, StockReceipt, User,
)
from .auth import current_user, require_role

router = APIRouter(prefix="/api/v1/warehouse", dependencies=[Depends(current_user)])


class PickRequestIn(BaseModel):
    order_no: str
    qty: int | None = None
    remark: str = ""


class ProductStockIn(BaseModel):
    product_id: int
    quantity: float
    remark: str = ""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _new_approval_no(db: Session) -> str:
    n = db.query(StockApproval).count() + 1
    while db.query(StockApproval).filter_by(approval_no=f"AP-{n:05d}").first():
        n += 1
    return f"AP-{n:05d}"


def _item_out(it: StockApprovalItem) -> dict:
    """审核单明细：带上当前库存，方便审核人判断够不够"""
    if it.material:
        return {
            "sku": it.material.sku, "name": it.material.name, "unit": it.material.unit,
            "quantity": it.quantity, "unit_price": it.unit_price,
            "stock": it.material.stock, "target": "物料",
        }
    if it.product:
        return {
            "sku": it.product.code, "name": it.product.name, "unit": it.product.unit,
            "quantity": it.quantity, "unit_price": it.unit_price,
            "stock": it.product.stock, "target": it.product.kind,
        }
    return {"sku": "—", "name": "未知", "unit": "", "quantity": it.quantity,
            "unit_price": it.unit_price, "stock": 0, "target": "—"}


def _approval_out(ap: StockApproval) -> dict:
    return {
        "approval_no": ap.approval_no, "biz_type": ap.biz_type, "ref_no": ap.ref_no,
        "status": ap.status, "submitter": ap.submitter, "reviewer": ap.reviewer,
        "remark": ap.remark, "reject_reason": ap.reject_reason,
        "created_at": str(ap.created_at),
        "reviewed_at": str(ap.reviewed_at) if ap.reviewed_at else None,
        "items": [_item_out(i) for i in ap.items],
    }


# ───────────────────────── 查询 ─────────────────────────

@router.get("/approvals")
def list_approvals(status: str | None = None, biz_type: str | None = None,
                   db: Session = Depends(get_db)):
    q = db.query(StockApproval).order_by(StockApproval.id.desc())
    if status:
        q = q.filter_by(status=status)
    if biz_type:
        q = q.filter_by(biz_type=biz_type)
    return [_approval_out(a) for a in q.all()]


@router.get("/products")
def list_product_stock(kind: str | None = None, db: Session = Depends(get_db)):
    """成品 / 半成品库存"""
    q = db.query(Product).order_by(Product.id)
    if kind:
        q = q.filter_by(kind=kind)
    return [{
        "id": p.id, "code": p.code, "name": p.name, "version": p.version,
        "unit": p.unit, "kind": p.kind, "stock": p.stock,
    } for p in q.all()]


@router.get("/products/{code}/movements")
def product_movements(code: str, limit: int = 20, db: Session = Depends(get_db)):
    p = db.query(Product).filter_by(code=code).first()
    if not p:
        raise HTTPException(404, "产品不存在")
    rows = (db.query(ProductMovement).filter_by(product_id=p.id)
            .order_by(ProductMovement.id.desc()).limit(limit).all())
    return [{"type": r.movement_type, "delta": r.delta, "after": r.quantity_after,
             "ref": r.ref_no, "at": str(r.created_at)} for r in rows]


# ───────────────────────── 提交申请 ─────────────────────────

@router.post("/pick-requests")
def create_pick_request(payload: PickRequestIn, db: Session = Depends(get_db),
                        user: User = Depends(require_role("生产", "仓管", "老板"))):
    """提交领料申请：按工单**锁定的 BOM 快照**展开成明细，审核通过后才扣库存。

    提交时顺手预检缺料并落库——生产当场就能看到会缺什么，采购也能在
    「缺料需求」里看到并提前下单，而不用等仓库审核被拒才知道。
    """
    from ..bom_snapshot import items as bom_items_of
    from ..shortage import record_many

    po = db.query(ProductionOrder).filter_by(order_no=payload.order_no).first()
    if not po:
        raise HTTPException(404, "工单不存在")
    if po.status in ("已完工", "已关闭"):
        raise HTTPException(400, f"工单状态为 {po.status}，不能领料")
    if db.query(StockApproval).filter_by(biz_type="领料", ref_no=po.order_no, status="待审核").first():
        raise HTTPException(400, f"工单 {po.order_no} 已有待审核的领料单")

    qty = payload.qty or po.quantity
    rows = bom_items_of(db, po)
    if not rows:
        raise HTTPException(400, "该产品没有 BOM，无法展开领料清单")

    ap = StockApproval(
        approval_no=_new_approval_no(db), biz_type="领料", ref_no=po.order_no,
        submitter=user.username, remark=payload.remark,
    )
    shortages = []
    for bi in rows:
        need = bi.quantity * qty
        ap.items.append(StockApprovalItem(material_id=bi.material_id, quantity=need))
        mat = db.get(Material, bi.material_id)
        if mat and mat.stock < need:
            shortages.append({
                "sku": mat.sku, "name": mat.name, "need": need,
                "available": mat.stock, "short": need - mat.stock,
            })
    db.add(ap)
    if shortages:
        record_many(db, shortages, "工单", po.order_no)
    db.commit()
    db.refresh(ap)
    return {**_approval_out(ap), "shortages": shortages, "bom_version": po.bom_version}


@router.post("/product-stock-ins")
def create_product_stock_in(payload: ProductStockIn, db: Session = Depends(get_db),
                            user: User = Depends(require_role("生产", "仓管", "老板"))):
    """提交成品 / 半成品入库申请"""
    if payload.quantity <= 0:
        raise HTTPException(400, "数量必须大于 0")
    p = db.get(Product, payload.product_id)
    if not p:
        raise HTTPException(404, "产品不存在")

    ap = StockApproval(
        approval_no=_new_approval_no(db), biz_type=f"{p.kind}入库", ref_no=p.code,
        submitter=user.username, remark=payload.remark,
    )
    ap.items.append(StockApprovalItem(product_id=p.id, quantity=payload.quantity))
    db.add(ap)
    db.commit()
    db.refresh(ap)
    return _approval_out(ap)


# ───────────────────────── 审核 ─────────────────────────

@router.post("/approvals/{approval_no}/approve")
def approve(approval_no: str, db: Session = Depends(get_db),
            user: User = Depends(require_role("仓管", "老板"))):
    """审核通过：此时才真正动库存"""
    ap = db.query(StockApproval).filter_by(approval_no=approval_no).first()
    if not ap:
        raise HTTPException(404, "审核单不存在")
    if ap.status != "待审核":
        raise HTTPException(400, f"审核单已{ap.status}")

    if ap.biz_type == "领料":
        _apply_pick(db, ap)
    elif ap.biz_type == "采购入库":
        _apply_purchase_receipt(db, ap)
    else:  # 成品入库 / 半成品入库
        _apply_product_stock_in(db, ap)

    ap.status = "已通过"
    ap.reviewer = user.username
    ap.reviewed_at = _now()
    db.commit()
    db.refresh(ap)
    return _approval_out(ap)


@router.post("/approvals/{approval_no}/reject")
def reject(approval_no: str, payload: dict, db: Session = Depends(get_db),
           user: User = Depends(require_role("仓管", "老板"))):
    """驳回：不动库存"""
    ap = db.query(StockApproval).filter_by(approval_no=approval_no).first()
    if not ap:
        raise HTTPException(404, "审核单不存在")
    if ap.status != "待审核":
        raise HTTPException(400, f"审核单已{ap.status}")

    ap.status = "已驳回"
    ap.reviewer = user.username
    ap.reviewed_at = _now()
    ap.reject_reason = str(payload.get("reason", ""))
    db.commit()
    db.refresh(ap)
    return _approval_out(ap)


# ───────────────────────── 执行器（仅在审核通过时调用）─────────────────────────

def _apply_pick(db: Session, ap: StockApproval):
    """领料出库：缺料则中止并保持待审核"""
    from ..shortage import record_many, resolve_for_order

    po = db.query(ProductionOrder).filter_by(order_no=ap.ref_no).first()
    if not po:
        raise HTTPException(400, f"关联工单 {ap.ref_no} 不存在")
    if po.status in ("已完工", "已关闭"):
        raise HTTPException(400, f"工单状态为 {po.status}，不能领料")

    shortages = [
        {"sku": it.material.sku, "name": it.material.name, "need": it.quantity,
         "available": it.material.stock, "short": it.quantity - it.material.stock}
        for it in ap.items if it.material and it.material.stock < it.quantity
    ]
    if shortages:
        # 缺口落库后提交，再抛错：库存不动、审核单保持待审核，但采购能看到
        record_many(db, shortages, "工单", po.order_no)
        db.commit()
        raise HTTPException(400, {"message": "缺料，无法通过审核", "shortages": shortages})

    for it in ap.items:
        mat = it.material
        mat.stock -= it.quantity
        db.add(PickRecord(production_order_id=po.id, material_id=mat.id, quantity=it.quantity))
        db.add(StockMovement(
            material_id=mat.id, delta=-it.quantity, quantity_after=mat.stock,
            movement_type="领料", ref_no=po.order_no,
        ))
    po.status = "生产中"
    # 料领到了，这张工单名下的缺料需求关闭
    resolve_for_order(db, "工单", po.order_no)


def _apply_purchase_receipt(db: Session, ap: StockApproval):
    """采购收货入库：更新采购单明细与状态，收满的物料自动解决对应缺料"""
    from ..shortage import resolve_po

    po = db.query(PurchaseOrder).filter_by(order_no=ap.ref_no).first()
    if not po:
        raise HTTPException(400, f"关联采购单 {ap.ref_no} 不存在")

    for it in ap.items:
        item = it.purchase_item
        mat = it.material
        if not item or not mat:
            continue
        if item.received + it.quantity > item.quantity:
            db.rollback()
            raise HTTPException(400, f"超收：{mat.sku} 还需 {item.quantity - item.received}")
        item.received += it.quantity
        mat.stock += it.quantity
        mat.unit_price = it.unit_price or mat.unit_price
        db.add(StockReceipt(purchase_order_id=po.id, item_id=item.id, quantity=it.quantity))
        db.add(StockMovement(
            material_id=mat.id, delta=it.quantity, quantity_after=mat.stock,
            movement_type="采购入库", ref_no=po.order_no,
        ))
    if all(i.received >= i.quantity for i in po.items):
        po.status = "已入库"
    else:
        po.status = "部分收货"
    # 收满的物料，其名下「已下单」的缺料需求自动闭环
    resolve_po(db, po)


def _apply_product_stock_in(db: Session, ap: StockApproval):
    """成品 / 半成品入库"""
    for it in ap.items:
        p = it.product
        if not p:
            continue
        p.stock += it.quantity
        db.add(ProductMovement(
            product_id=p.id, delta=it.quantity, quantity_after=p.stock,
            movement_type="审核入库", ref_no=ap.approval_no,
        ))
