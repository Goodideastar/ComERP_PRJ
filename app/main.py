import os
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from .db import Base, engine, get_db, migrate
from .models import (
    Material, ProductionOrder, PurchaseOrder, SalesOrder,
)
from .routers import auth, materials, products, purchase, sales, production, warehouse, rd, projects, todos

Base.metadata.create_all(engine)
migrate()

app = FastAPI(title="企业ERP", version="0.2.0-mvp")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth.router, materials.router, products.router, sales.router, production.router,
          purchase.router, warehouse.router, rd.router, projects.router, todos.router):
    app.include_router(r)


@app.get("/api/v1/overview")
def overview(db: Session = Depends(get_db), user=Depends(auth.current_user)):
    """首页看板数据"""
    so_all = db.query(SalesOrder).count()
    so_open = db.query(SalesOrder).filter(SalesOrder.status.in_(["待排产", "生产中"])).count()
    po_in_prod = db.query(ProductionOrder).filter(ProductionOrder.status == "生产中").count()
    po_done = db.query(ProductionOrder).filter(ProductionOrder.status == "已完工").count()
    mat_total = db.query(Material).count()
    low = db.query(Material).filter(Material.stock <= Material.safety_stock).count()
    pending_po = db.query(PurchaseOrder).filter(PurchaseOrder.status != "已入库").count()
    # 缺料跟进：待下单 / 已下单 / 到货逾期（预计到货日已过但采购单仍未入库）
    from .models import MaterialShortage, now
    today = now().astimezone().strftime("%Y-%m-%d")
    short_pending = db.query(MaterialShortage).filter(MaterialShortage.status == "待处理").count()
    short_ordered = db.query(MaterialShortage).filter(MaterialShortage.status == "已下单").count()
    overdue_po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.status != "已入库",
            PurchaseOrder.expected_date != "",
            PurchaseOrder.expected_date < today,
        )
        .count()
    )
    return {
        "sales_orders": {"total": so_all, "open": so_open},
        "production": {"in_progress": po_in_prod, "finished": po_done},
        "materials": {"total": mat_total, "low_stock": low},
        "purchase": {"pending": pending_po},
        "shortage": {"pending": short_pending, "ordered": short_ordered, "overdue": overdue_po},
    }


@app.get("/api/v1/inventory")
def inventory(db: Session = Depends(get_db), user=Depends(auth.current_user)):
    """库存总览：各物料当前库存 + 低库存标记 + 最近流水"""
    mats = db.query(Material).order_by(Material.id).all()
    out = []
    for m in mats:
        out.append({
            "sku": m.sku, "name": m.name, "spec": m.spec, "category": m.category,
            "stock": m.stock, "safety_stock": m.safety_stock,
            "unit": m.unit, "unit_price": m.unit_price,
            "low": m.stock <= m.safety_stock,
            "supplier": m.supplier.name if m.supplier else "",
        })
    return out


@app.get("/api/v1/inventory/{sku}/movements")
def movements(sku: str, limit: int = 20, db: Session = Depends(get_db), user=Depends(auth.current_user)):
    m = db.query(Material).filter_by(sku=sku).first()
    if not m:
        raise HTTPException(404, "物料不存在")
    from .models import StockMovement
    rows = db.query(StockMovement).filter_by(material_id=m.id).order_by(StockMovement.id.desc()).limit(limit).all()
    return [
        {"type": r.movement_type, "delta": r.delta, "after": r.quantity_after,
         "ref": r.ref_no, "at": str(r.created_at)}
        for r in rows
    ]


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8080, reload=True)
