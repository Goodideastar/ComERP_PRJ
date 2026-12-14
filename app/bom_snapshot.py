"""工单 BOM 快照。

工单创建时把产品当时的 BOM 整份复制一份。之后研发 ECN 生效会替换产品的当前
BOM，但已锁定的工单仍按快照领料——否则一张已经装了一半板的工单，补料时会
突然按新 BOM 展开，和板上已装的物料对不上。

注意：判断「是否已锁定」必须查库，不能用 `po.bom_snapshot` 这个关系——
它在同一会话里会被缓存成空列表，导致重复锁定。
"""

from sqlalchemy.orm import Session

from .models import BomItem, ProductionOrder, WorkOrderBom


def _rows(db: Session, po: ProductionOrder) -> list[WorkOrderBom]:
    return db.query(WorkOrderBom).filter_by(production_order_id=po.id).all()


def lock(db: Session, po: ProductionOrder) -> int:
    """把产品当前 BOM 复制成工单快照。已锁定过则不覆盖，返回快照行数。"""
    existing = _rows(db, po)
    if existing:
        return len(existing)
    bom = po.product.bom if po.product else None
    if not bom:
        return 0
    for bi in db.query(BomItem).filter_by(bom_id=bom.id).all():
        db.add(WorkOrderBom(
            production_order_id=po.id, material_id=bi.material_id,
            quantity=bi.quantity, location=bi.location, bom_version=bom.version,
        ))
    po.bom_version = bom.version
    db.flush()
    return len(_rows(db, po))


def items(db: Session, po: ProductionOrder) -> list[WorkOrderBom]:
    """工单领料用的 BOM 明细：优先用快照，没有就先锁定一份（兼容老工单）。"""
    rows = _rows(db, po)
    if not rows:
        lock(db, po)
        rows = _rows(db, po)
    return rows


def current_version(db: Session, po: ProductionOrder) -> str:
    """产品当前 BOM 版本（用于对比工单锁定的版本是否已过期）"""
    bom = po.product.bom if po.product else None
    return bom.version if bom else ""
