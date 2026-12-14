"""项目管理：立项 + 任务跟踪，进度按任务完成率自动计算。"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Ecn, Npi, Product, ProductionOrder, Project, ProjectTask, User
from .auth import current_user, require_role

router = APIRouter(prefix="/api/v1/projects", dependencies=[Depends(current_user)])


class TaskIn(BaseModel):
    title: str
    owner: str = ""
    due_date: str = ""


class ProjectIn(BaseModel):
    code: str
    name: str
    type: str = "客户项目"
    customer: str = ""
    product_id: int | None = None
    owner: str = ""
    status: str = "立项"
    start_date: str = ""
    end_date: str = ""
    remark: str = ""


def _links(db: Session, p: Project) -> dict:
    """项目关联的研发与生产单据。

    ECN / 工单没有项目字段，按「项目关联的产品」归集；试产单有 project_id，
    精确关联。这样项目详情里能看到研发与生产的实际进展，而不只是任务勾选。
    """
    ecns, orders = [], []
    if p.product_id:
        for e in (db.query(Ecn).filter_by(product_id=p.product_id)
                  .order_by(Ecn.id.desc()).all()):
            ecns.append({
                "ecn_no": e.ecn_no, "status": e.status, "reason": e.reason,
                "created_at": str(e.created_at),
            })
        for po in (db.query(ProductionOrder).filter_by(product_id=p.product_id)
                   .order_by(ProductionOrder.id.desc()).all()):
            orders.append({
                "order_no": po.order_no, "status": po.status, "line": po.line,
                "quantity": po.quantity, "finished": po.finished,
                "bom_version": po.bom_version or "",
            })
    npis = [{
        "npi_no": n.npi_no, "status": n.status, "quantity": n.quantity,
        "purpose": n.purpose, "due_date": n.due_date,
        "production_order_no": n.production_order_no,
    } for n in db.query(Npi).filter_by(project_id=p.id).order_by(Npi.id.desc()).all()]
    return {"ecns": ecns, "npis": npis, "work_orders": orders}


def _project_out(p: Project, db: Session | None = None) -> dict:
    total = len(p.tasks)
    done = sum(1 for t in p.tasks if t.status == "已完成")
    out = {
        "id": p.id, "code": p.code, "name": p.name, "type": p.type, "customer": p.customer,
        "product_code": p.product.code if p.product else "",
        "product_name": p.product.name if p.product else "",
        "owner": p.owner, "status": p.status,
        "start_date": p.start_date, "end_date": p.end_date, "remark": p.remark,
        "created_at": str(p.created_at),
        "task_total": total, "task_done": done,
        "progress": round(done / total * 100) if total else 0,
        "tasks": [
            {"id": t.id, "title": t.title, "owner": t.owner,
             "due_date": t.due_date, "status": t.status}
            for t in p.tasks
        ],
    }
    if db is not None:
        out["links"] = _links(db, p)
    return out


@router.get("")
def list_projects(status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Project).order_by(Project.id.desc())
    if status:
        q = q.filter_by(status=status)
    return [_project_out(p, db) for p in q.all()]


@router.post("")
def create_project(payload: ProjectIn, db: Session = Depends(get_db),
                   user: User = Depends(require_role("项目", "老板"))):
    if db.query(Project).filter_by(code=payload.code).first():
        raise HTTPException(400, f"项目编号 {payload.code} 已存在")
    if payload.product_id and not db.get(Product, payload.product_id):
        raise HTTPException(400, "关联产品不存在")

    p = Project(**payload.model_dump())
    db.add(p)
    db.commit()
    db.refresh(p)
    return _project_out(p, db)


@router.post("/{code}/tasks")
def add_task(code: str, payload: TaskIn, db: Session = Depends(get_db),
             user: User = Depends(require_role("项目", "老板", "研发"))):
    p = db.query(Project).filter_by(code=code).first()
    if not p:
        raise HTTPException(404, "项目不存在")
    if not payload.title:
        raise HTTPException(400, "任务标题必填")
    db.add(ProjectTask(project_id=p.id, title=payload.title,
                       owner=payload.owner, due_date=payload.due_date))
    db.commit()
    db.refresh(p)
    return _project_out(p, db)


@router.post("/{code}/tasks/{task_id}/status")
def set_task_status(code: str, task_id: int, payload: dict, db: Session = Depends(get_db),
                    user: User = Depends(require_role("项目", "老板", "研发"))):
    p = db.query(Project).filter_by(code=code).first()
    if not p:
        raise HTTPException(404, "项目不存在")
    t = db.query(ProjectTask).filter_by(id=task_id, project_id=p.id).first()
    if not t:
        raise HTTPException(404, "任务不存在")
    status = str(payload.get("status", ""))
    if status not in ("待办", "进行中", "已完成"):
        raise HTTPException(400, "状态必须是 待办 / 进行中 / 已完成")
    t.status = status
    db.commit()
    db.refresh(p)
    return _project_out(p, db)


@router.post("/{code}/status")
def set_project_status(code: str, payload: dict, db: Session = Depends(get_db),
                       user: User = Depends(require_role("项目", "老板"))):
    p = db.query(Project).filter_by(code=code).first()
    if not p:
        raise HTTPException(404, "项目不存在")
    status = str(payload.get("status", ""))
    if status not in ("立项", "进行中", "暂停", "已结项"):
        raise HTTPException(400, "状态必须是 立项 / 进行中 / 暂停 / 已结项")
    p.status = status
    db.commit()
    db.refresh(p)
    return _project_out(p, db)
