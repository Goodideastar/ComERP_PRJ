"""缺料需求池：把各处算出的缺口落库，供采购汇总下单。

写入方：生成工单（销售）、提交领料（生产/仓库）、领料审核（仓库）。
读取方：采购——按供应商分组汇总，一键生成采购单。

状态流转：待处理 → 已下单（记采购单号）→ 已解决（工单真正领到料时）
"""

from sqlalchemy.orm import Session

from .models import Material, MaterialShortage

# 领料审核通过后，把该工单的缺料记录标记为已解决


def record(db: Session, material: Material, ref_type: str, ref_no: str, short_qty: float):
    """登记一条缺口。

    同一物料 + 同一来源单号：
    - 已有「已下单」记录 → 不再新增（需求已经下单了，审核被拒时不要再催一遍）
    - 已有「待处理」记录 → 取较大值，不累加（同一张工单可能反复触发缺料，
      累加会把同一份需求算好几遍）
    """
    if not material or short_qty <= 0:
        return None
    base = dict(material_id=material.id, ref_type=ref_type, ref_no=ref_no)
    if db.query(MaterialShortage).filter_by(**base, status="已下单").first():
        return None
    row = db.query(MaterialShortage).filter_by(**base, status="待处理").first()
    if row:
        row.quantity = max(row.quantity, short_qty)
    else:
        row = MaterialShortage(**base, quantity=short_qty)
        db.add(row)
    return row


def record_many(db: Session, shortages: list[dict], ref_type: str, ref_no: str):
    """按 {sku, short} 列表批量登记（接口算出的 shortages 直接喂进来）。

    销售接口的 shortages 用 `material` 作 key，生产/仓库用 `sku`，两个都认。
    """
    n = 0
    for s in shortages:
        sku = s.get("sku") or s.get("material")
        mat = db.query(Material).filter_by(sku=sku).first() if sku else None
        if mat and record(db, mat, ref_type, ref_no, s.get("short", 0)):
            n += 1
    return n


def resolve_for_order(db: Session, ref_type: str, ref_no: str):
    """工单真正领到料后，把它名下的缺料记录标记为已解决"""
    from datetime import datetime, timezone

    rows = db.query(MaterialShortage).filter_by(
        ref_type=ref_type, ref_no=ref_no, status="已下单",
    ).all()
    now = datetime.now(timezone.utc)
    for r in rows:
        r.status = "已解决"
        r.resolved_at = now
    # 待处理的（采购还没下单）也一并关掉：需求已经满足
    for r in db.query(MaterialShortage).filter_by(
        ref_type=ref_type, ref_no=ref_no, status="待处理",
    ).all():
        r.status = "已解决"
        r.resolved_at = now
    return len(rows)


def resolve_po(db: Session, po) -> int:
    """采购单某物料收满后，该物料名下「已下单」的缺料记录自动解决。

    只部分收货时需求没满足完，缺料保持「已下单」，等后续收货再解决。
    """
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    n = 0
    for item in po.items:
        if item.received < item.quantity:
            continue
        rows = db.query(MaterialShortage).filter_by(
            purchase_order_no=po.order_no, material_id=item.material_id,
            status="已下单",
        ).all()
        for r in rows:
            r.status = "已解决"
            r.resolved_at = now
            n += 1
    return n


def grouped(db: Session, status: str | None = "待处理") -> list[dict]:
    """按供应商分组、按物料聚合，供采购页展示与勾选下单。

    聚合到物料而不是单条记录，是因为同一物料可能同时被几张工单需要，
    下单时应该合成一行。
    """
    q = db.query(MaterialShortage)
    if status:
        q = q.filter_by(status=status)
    rows = q.order_by(MaterialShortage.id).all()

    groups: dict[str, dict] = {}
    for r in rows:
        m = r.material
        if not m:
            continue
        sup = m.supplier
        key = sup.code if sup else "__none__"
        g = groups.setdefault(key, {
            "supplier_code": sup.code if sup else "",
            "supplier_name": sup.name if sup else "未指定供应商",
            "items": {},
        })
        it = g["items"].setdefault(m.id, {
            "sku": m.sku, "name": m.name, "unit": m.unit, "unit_price": m.unit_price,
            "stock": m.stock, "short": 0.0, "refs": [], "ids": [], "at": "",
        })
        it["short"] += r.quantity
        if r.ref_no and r.ref_no not in it["refs"]:
            it["refs"].append(r.ref_no)
        it["ids"].append(r.id)
        # 记录该物料缺口里最新一条的创建时间（供待办排序用）
        r_at = str(r.created_at)
        if r_at > it["at"]:
            it["at"] = r_at

    out = []
    for g in groups.values():
        items = sorted(g["items"].values(), key=lambda x: x["sku"])
        out.append({
            "supplier_code": g["supplier_code"],
            "supplier_name": g["supplier_name"],
            "items": items,
            "total": sum(i["short"] for i in items),
        })
    return sorted(out, key=lambda g: g["supplier_name"])
