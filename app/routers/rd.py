"""研发：ECN 工程变更单 + 试产打样单。

ECN 存的是「变更后的整份 BOM」，审核生效时整份替换产品的 BOM 并自动升版；
试产单评审通过后可转成生产工单，之后走仓库领料、生产报工的既有流程。
"""

import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Bom, BomItem, Ecn, EcnItem, Material, Npi, ProductionOrder, Product, Project, User,
)
from .auth import current_user, require_role

router = APIRouter(prefix="/api/v1/rd", dependencies=[Depends(current_user)])


class EcnItemIn(BaseModel):
    sku: str
    quantity: float
    location: str = ""


class EcnIn(BaseModel):
    product_id: int
    reason: str = ""
    items: list[EcnItemIn] = []


class NpiIn(BaseModel):
    product_id: int
    quantity: int
    purpose: str = "客户送样"
    due_date: str = ""
    remark: str = ""
    project_id: int | None = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _new_no(db: Session, model, field: str, prefix: str) -> str:
    n = db.query(model).count() + 1
    while db.query(model).filter(getattr(model, field) == f"{prefix}-{n:05d}").first():
        n += 1
    return f"{prefix}-{n:05d}"


def _ecn_out(e: Ecn) -> dict:
    """输出时与产品当前 BOM 做差异对比，标出 新增 / 修改 / 删除 / 不变"""
    cur = {i.material.sku: i for i in (e.product.bom.items if e.product.bom else [])}
    new = {i.material.sku: i for i in e.items}

    rows = []
    for sku, it in new.items():
        old = cur.get(sku)
        if not old:
            change = "新增"
        elif abs(old.quantity - it.quantity) > 1e-9 or (old.location or "") != (it.location or ""):
            change = "修改"
        else:
            change = "不变"
        rows.append({
            "sku": sku, "name": it.material.name,
            "quantity": it.quantity, "old_quantity": old.quantity if old else None,
            "location": it.location, "change": change,
        })
    for sku, old in cur.items():
        if sku not in new:
            rows.append({
                "sku": sku, "name": old.material.name,
                "quantity": 0, "old_quantity": old.quantity,
                "location": old.location, "change": "删除",
            })

    return {
        "ecn_no": e.ecn_no, "product_code": e.product.code, "product_name": e.product.name,
        "reason": e.reason, "status": e.status,
        "submitter": e.submitter, "reviewer": e.reviewer, "reject_reason": e.reject_reason,
        "created_at": str(e.created_at),
        "reviewed_at": str(e.reviewed_at) if e.reviewed_at else None,
        "items": rows,
    }


def _npi_out(n: Npi) -> dict:
    return {
        "npi_no": n.npi_no, "product_code": n.product.code, "product_name": n.product.name,
        "quantity": n.quantity, "purpose": n.purpose, "due_date": n.due_date,
        "status": n.status, "production_order_no": n.production_order_no, "remark": n.remark,
        "submitter": n.submitter, "reviewer": n.reviewer, "created_at": str(n.created_at),
        "project_id": n.project_id,
        "project_code": n.project.code if n.project else "",
        "project_name": n.project.name if n.project else "",
    }


# ───────────────────────── ECN ─────────────────────────

@router.get("/ecns")
def list_ecns(status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Ecn).order_by(Ecn.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_ecn_out(e) for e in q.all()]


@router.post("/ecns")
def create_ecn(payload: EcnIn, db: Session = Depends(get_db),
               user: User = Depends(require_role("研发", "老板"))):
    p = db.get(Product, payload.product_id)
    if not p:
        raise HTTPException(404, "产品不存在")
    if not payload.items:
        raise HTTPException(400, "变更后的 BOM 不能为空")

    e = Ecn(ecn_no=_new_no(db, Ecn, "ecn_no", "ECN"), product_id=p.id,
            reason=payload.reason, submitter=user.username)
    for it in payload.items:
        mat = db.query(Material).filter_by(sku=it.sku).first()
        if not mat:
            raise HTTPException(400, f"物料 {it.sku} 不存在")
        e.items.append(EcnItem(material_id=mat.id, quantity=it.quantity, location=it.location))
    db.add(e)
    db.commit()
    db.refresh(e)
    return _ecn_out(e)


@router.get("/ecns/{ecn_no}/impact")
def ecn_impact(ecn_no: str, db: Session = Depends(get_db)):
    """ECN 影响分析：生效前预览会波及哪些在制工单、哪些物料是新引入的。

    工单已经锁定 BOM 快照，所以 ECN 生效**不会**改变它们的领料口径——
    但这些工单会就此「过期」（还在用旧版本），研发需要心里有数。
    """
    e = db.query(Ecn).filter_by(ecn_no=ecn_no).first()
    if not e:
        raise HTTPException(404, "ECN 不存在")
    p = e.product
    cur_version = p.bom.version if p.bom else ""
    m = re.fullmatch(r"A(\d+)", cur_version or "")
    next_version = f"A{int(m.group(1)) + 1}" if m else "A1"

    pos = db.query(ProductionOrder).filter(
        ProductionOrder.product_id == e.product_id,
        ProductionOrder.status.in_(["待开料", "生产中"]),
    ).order_by(ProductionOrder.id).all()
    orders = []
    for po in pos:
        locked = po.bom_version or ""
        orders.append({
            "order_no": po.order_no, "status": po.status, "line": po.line,
            "quantity": po.quantity, "finished": po.finished,
            "locked_version": locked,
            # 没锁过版本的老工单：生效后补建快照会拿到新 BOM，领料口径真的会变
            "will_change": not locked,
            # 锁定的是当前版本：生效后这份快照就过时了（但工单本身不受影响）
            "will_be_outdated": bool(locked) and locked == cur_version,
        })

    cur_ids = {i.material_id for i in (p.bom.items if p.bom else [])}
    new_materials = [{
        "sku": it.material.sku, "name": it.material.name,
        "quantity": it.quantity, "stock": it.material.stock,
    } for it in e.items if it.material_id not in cur_ids]

    return {
        "ecn_no": e.ecn_no, "status": e.status,
        "product_code": p.code, "product_name": p.name,
        "current_version": cur_version, "next_version": next_version,
        "orders": orders,
        "affected": sum(1 for o in orders if o["will_change"]),
        "to_be_outdated": sum(1 for o in orders if o["will_be_outdated"]),
        "new_materials": new_materials,
    }


@router.post("/ecns/{ecn_no}/approve")
def approve_ecn(ecn_no: str, db: Session = Depends(get_db),
                user: User = Depends(require_role("研发", "老板"))):
    """审核生效：整份替换产品 BOM，并自动升版（A0 → A1 → …）

    已锁定 BOM 快照的工单不受影响——它们继续按快照领料。
    """
    e = db.query(Ecn).filter_by(ecn_no=ecn_no).first()
    if not e:
        raise HTTPException(404, "ECN 不存在")
    if e.status != "待审核":
        raise HTTPException(400, f"ECN 已{e.status}")

    p = e.product
    if not p.bom:
        p.bom = Bom()
    p.bom.items.clear()
    for it in e.items:
        p.bom.items.append(BomItem(material_id=it.material_id, quantity=it.quantity, location=it.location))
    m = re.fullmatch(r"A(\d+)", p.bom.version or "")
    p.bom.version = f"A{int(m.group(1)) + 1}" if m else "A1"

    e.status = "已生效"
    e.reviewer = user.username
    e.reviewed_at = _now()
    db.commit()
    db.refresh(e)
    return _ecn_out(e)


@router.post("/ecns/{ecn_no}/reject")
def reject_ecn(ecn_no: str, payload: dict, db: Session = Depends(get_db),
               user: User = Depends(require_role("研发", "老板"))):
    e = db.query(Ecn).filter_by(ecn_no=ecn_no).first()
    if not e:
        raise HTTPException(404, "ECN 不存在")
    if e.status != "待审核":
        raise HTTPException(400, f"ECN 已{e.status}")

    e.status = "已驳回"
    e.reviewer = user.username
    e.reviewed_at = _now()
    e.reject_reason = str(payload.get("reason", ""))
    db.commit()
    db.refresh(e)
    return _ecn_out(e)


# ───────────────────────── 试产 ─────────────────────────

@router.get("/npis")
def list_npis(status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Npi).order_by(Npi.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_npi_out(n) for n in q.all()]


@router.post("/npis")
def create_npi(payload: NpiIn, db: Session = Depends(get_db),
               user: User = Depends(require_role("研发", "老板", "项目"))):
    p = db.get(Product, payload.product_id)
    if not p:
        raise HTTPException(404, "产品不存在")
    if payload.quantity <= 0:
        raise HTTPException(400, "数量必须大于 0")
    if payload.project_id and not db.get(Project, payload.project_id):
        raise HTTPException(404, "关联项目不存在")

    n = Npi(npi_no=_new_no(db, Npi, "npi_no", "NPI"), product_id=p.id,
            quantity=payload.quantity, purpose=payload.purpose, due_date=payload.due_date,
            remark=payload.remark, submitter=user.username, project_id=payload.project_id)
    db.add(n)
    db.commit()
    db.refresh(n)
    return _npi_out(n)


@router.post("/npis/{npi_no}/approve")
def approve_npi(npi_no: str, db: Session = Depends(get_db),
                user: User = Depends(require_role("研发", "老板"))):
    n = db.query(Npi).filter_by(npi_no=npi_no).first()
    if not n:
        raise HTTPException(404, "试产单不存在")
    if n.status != "待评审":
        raise HTTPException(400, f"试产单已{n.status}")
    n.status = "已批准"
    n.reviewer = user.username
    db.commit()
    db.refresh(n)
    return _npi_out(n)


@router.post("/npis/{npi_no}/to-production")
def npi_to_production(npi_no: str, db: Session = Depends(get_db),
                      user: User = Depends(require_role("研发", "老板", "生产"))):
    """转成生产工单：之后到「仓库 → 生产领料」申请领料，走既有流程"""
    n = db.query(Npi).filter_by(npi_no=npi_no).first()
    if not n:
        raise HTTPException(404, "试产单不存在")
    if n.status != "已批准":
        raise HTTPException(400, f"试产单状态为 {n.status}，需先评审通过")

    po = ProductionOrder(
        order_no=f"MO-{n.npi_no}", sales_order_id=None,
        product_id=n.product_id, quantity=n.quantity, line="试产",
    )
    db.add(po)
    n.status = "试产中"
    n.production_order_no = po.order_no
    db.commit()
    db.refresh(po)

    # 锁定 BOM：试产工单同样按快照领料
    from ..bom_snapshot import lock as lock_bom
    lock_bom(db, po)
    db.commit()

    db.refresh(n)
    return _npi_out(n)


@router.post("/npis/{npi_no}/complete")
def complete_npi(npi_no: str, db: Session = Depends(get_db),
                 user: User = Depends(require_role("研发", "老板"))):
    n = db.query(Npi).filter_by(npi_no=npi_no).first()
    if not n:
        raise HTTPException(404, "试产单不存在")
    if n.status != "试产中":
        raise HTTPException(400, f"试产单状态为 {n.status}，需先转生产工单")
    n.status = "已完成"
    db.commit()
    db.refresh(n)
    return _npi_out(n)
