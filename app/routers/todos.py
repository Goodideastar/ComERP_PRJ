"""统一待办中心：把散在各模块的「需要我处理」聚合到一处。

每个角色只看到自己该处理的条目，点击后直接跳到对应页面与页签。
"""

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Ecn, MaterialShortage, Npi, ProductionOrder, ProjectTask, PurchaseOrder,
    SalesOrder, StockApproval, User,
)
from ..shortage import grouped as shortage_grouped
from .auth import current_user

router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])

NEAR_DAYS = 3  # 交期在几天内算「临期」


def _today() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d")


def _order_risk(so: SalesOrder, today: str) -> str:
    """交期风险：已发货 / 已取消 / 没填交期都算正常"""
    if so.status in ("已发货", "已取消") or not so.delivery_date:
        return "正常"
    if so.delivery_date < today:
        return "逾期"
    d = (date.fromisoformat(so.delivery_date) - date.fromisoformat(today)).days
    return "临期" if d <= NEAR_DAYS else "正常"


@router.get("/todos")
def my_todos(db: Session = Depends(get_db), user: User = Depends(current_user)):
    role = user.role
    boss = role == "老板"
    today = _today()
    items: list[dict] = []

    # 出入库审核（仓管 / 老板）
    if boss or role == "仓管":
        for ap in (db.query(StockApproval).filter_by(status="待审核")
                   .order_by(StockApproval.id.desc()).all()):
            items.append({
                "type": "approval", "title": f"{ap.biz_type}待审核",
                "sub": f"{ap.ref_no} · {len(ap.items)} 项 · {ap.submitter} 提交",
                "ref_no": ap.approval_no, "page": "warehouse", "tab": "approve",
                "urgent": False, "at": str(ap.created_at),
            })

    # ECN 审核（研发 / 老板）
    if boss or role == "研发":
        for e in (db.query(Ecn).filter_by(status="待审核")
                  .order_by(Ecn.id.desc()).all()):
            items.append({
                "type": "ecn", "title": "ECN 待审核",
                "sub": f"{e.product.code} · {e.reason or '未填变更原因'}",
                "ref_no": e.ecn_no, "page": "rd", "tab": "ecn",
                "urgent": False, "at": str(e.created_at),
            })
        for n in (db.query(Npi).filter_by(status="待评审")
                  .order_by(Npi.id.desc()).all()):
            items.append({
                "type": "npi", "title": "试产单待评审",
                "sub": f"{n.product.code} · {n.quantity} 件 · {n.purpose}",
                "ref_no": n.npi_no, "page": "rd", "tab": "npi",
                "urgent": bool(n.due_date and n.due_date < today), "at": str(n.created_at),
            })

    # 缺料待下单（采购 / 仓管 / 老板）
    if boss or role in ("采购", "仓管"):
        for g in shortage_grouped(db, "待处理"):
            for it in g["items"]:
                items.append({
                    "type": "shortage", "title": f"缺料待下单 · {it['sku']}",
                    "sub": f"{it['name']} · 缺 {it['short']:g} {it['unit']} · "
                           f"{g['supplier_name']} · 用于 {'、'.join(it['refs'])}",
                    "ref_no": it["sku"], "page": "purchase", "tab": "shortage",
                    "urgent": False, "at": it.get("at", ""),
                })

    # 交期订单的缺料阻塞（销售 / 项目 / 老板：自己的订单被卡住要看得见）
    if boss or role in ("销售", "项目"):
        orders: dict[str, dict] = {}
        for r in db.query(MaterialShortage).filter(
                MaterialShortage.status.in_(["待处理", "已下单"])).all():
            if r.ref_type != "工单":
                continue
            po = db.query(ProductionOrder).filter_by(order_no=r.ref_no).first()
            so = po.sales_order if po else None
            if not so or so.status in ("已发货", "已取消"):
                continue
            o = orders.setdefault(so.order_no, {
                "so": so, "skus": [], "short": 0.0, "po_no": "", "expected": "",
            })
            sku = r.material.sku if r.material else "?"
            if sku not in o["skus"]:
                o["skus"].append(sku)
            o["short"] += r.quantity
            if r.status == "已下单" and r.purchase_order_no:
                p = db.query(PurchaseOrder).filter_by(order_no=r.purchase_order_no).first()
                o["po_no"] = p.order_no if p else r.purchase_order_no
                o["expected"] = p.expected_date if p and p.expected_date else ""
        for o in orders.values():
            so = o["so"]
            # 紧急：在途但已过预计到货日，或采购还没下单且订单已逾期
            urgent = bool(o["expected"] and o["expected"] < today) or (
                not o["po_no"] and _order_risk(so, today) == "逾期")
            sub = (f"{so.customer} · 缺 {'、'.join(o['skus'])} 共 {o['short']:g}"
                   + (f" · 在途 {o['po_no']} 预计 {o['expected']}" if o["po_no"]
                      else " · 采购尚未下单")
                   + (f" · 交期 {so.delivery_date}" if so.delivery_date else ""))
            items.append({
                "type": "shortage_order", "title": f"订单缺料阻塞 · {so.order_no}",
                "sub": sub, "ref_no": so.order_no, "page": "sales", "tab": "orders",
                "urgent": urgent, "at": str(so.created_at),
            })

    # 已完工待发货（仓管 / 销售 / 生产 / 老板：跨部门交接点，别靠人肉发现）
    if boss or role in ("仓管", "销售", "生产"):
        for po in db.query(ProductionOrder).filter_by(status="已完工").all():
            so = po.sales_order
            items.append({
                "type": "ship", "title": f"已完工待发货 · {po.order_no}",
                "sub": (f"{po.product.name} · {po.quantity} 件"
                        + (f" · 交期 {so.delivery_date}" if so and so.delivery_date else "")
                        + (f" · 客户 {so.customer}" if so else "")),
                "ref_no": po.order_no, "page": "production", "tab": "",
                "urgent": bool(so and so.delivery_date and so.delivery_date < today),
                "at": str(po.created_at),
            })

    # 交期风险订单（销售 / 老板 / 项目）
    if boss or role in ("销售", "项目"):
        for so in db.query(SalesOrder).all():
            risk = _order_risk(so, today)
            if risk == "正常":
                continue
            items.append({
                "type": "order", "title": f"订单{risk} · {so.order_no}",
                "sub": f"{so.customer} · {so.product.name} · {so.quantity} 件 · "
                       f"交期 {so.delivery_date} · 状态 {so.status}",
                "ref_no": so.order_no, "page": "sales", "tab": "orders",
                "urgent": risk == "逾期", "at": str(so.created_at),
            })

    # 项目任务：自己的未完成任务（老板看全部逾期）
    q = db.query(ProjectTask).filter(ProjectTask.status != "已完成")
    if not boss:
        names = [n for n in (user.name, user.username) if n]
        q = q.filter(ProjectTask.owner.in_(names)) if names else q.filter(False)
    for t in q.order_by(ProjectTask.id).all():
        overdue = bool(t.due_date and t.due_date < today)
        if boss and not overdue:
            continue  # 老板只看逾期的，避免淹没
        items.append({
            "type": "task", "title": f"项目任务 · {t.title}",
            "sub": f"{t.project.code} {t.project.name} · {t.owner or '未指派'}"
                   + (f" · 截止 {t.due_date}" if t.due_date else ""),
            "ref_no": t.project.code, "page": "projects", "tab": "",
            "urgent": overdue, "at": str(t.created_at),
        })

    # 两趟稳定排序 = 多级排序：先按时间新的在前，再把紧急的提到最前
    items.sort(key=lambda x: x["at"] or "", reverse=True)
    items.sort(key=lambda x: 0 if x["urgent"] else 1)
    return {
        "total": len(items),
        "urgent": sum(1 for i in items if i["urgent"]),
        "items": items,
    }
