from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import Product, Bom, BomItem, Material
from .auth import current_user


class BomItemIn(BaseModel):
    sku: str
    quantity: float
    location: str = ""


class ProductIn(BaseModel):
    code: str
    name: str
    version: str = ""
    unit: str = "pcs"
    kind: str = "成品"  # 成品 / 半成品
    bom: list[BomItemIn] = []


class ProductOut(BaseModel):
    id: int
    code: str
    name: str
    version: str
    unit: str
    kind: str
    stock: float
    bom_version: str = ""
    bom: list[dict] = []

    model_config = {"from_attributes": True}


def _to_out(p: Product) -> ProductOut:
    items = [
        {"sku": i.material.sku, "name": i.material.name, "quantity": i.quantity, "location": i.location}
        for i in p.bom.items
    ]
    return ProductOut(id=p.id, code=p.code, name=p.name, version=p.version, unit=p.unit,
                      kind=p.kind, stock=p.stock, bom_version=p.bom.version or "",
                      bom=items)


router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])


@router.post("/products")
def create_product(payload: ProductIn, db: Session = Depends(get_db)):
    if db.query(Product).filter_by(code=payload.code).first():
        raise HTTPException(400, f"产品 {payload.code} 已存在")
    if payload.kind not in ("成品", "半成品"):
        raise HTTPException(400, "类型必须是 成品 或 半成品")
    p = Product(code=payload.code, name=payload.name, version=payload.version,
                unit=payload.unit, kind=payload.kind)
    p.bom = Bom()
    for bi in payload.bom:
        mat = db.query(Material).filter_by(sku=bi.sku).first()
        if not mat:
            raise HTTPException(400, f"物料 {bi.sku} 不存在")
        p.bom.items.append(BomItem(material=mat, quantity=bi.quantity, location=bi.location))
    db.add(p)
    db.commit()
    db.refresh(p)
    return _to_out(p)


@router.get("/products")
def list_products(db: Session = Depends(get_db)):
    return [_to_out(p) for p in db.query(Product).order_by(Product.id).all()]


@router.get("/products/{code}")
def get_product(code: str, db: Session = Depends(get_db)):
    p = db.query(Product).filter_by(code=code).first()
    if not p:
        raise HTTPException(404, "产品不存在")
    return _to_out(p)
