from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..db import get_db
from ..models import Material, Supplier
from .auth import current_user


class SupplierIn(BaseModel):
    code: str
    name: str
    contact: str = ""
    phone: str = ""


class MaterialIn(BaseModel):
    sku: str
    name: str
    spec: str = ""
    unit: str = "个"
    category: str = "元器件"
    supplier_id: int | None = None
    safety_stock: float = 0
    unit_price: float = 0


class MaterialOut(MaterialIn):
    id: int
    stock: float

    model_config = {"from_attributes": True}


# 基础资料：登录即可读写（角色细分在后续版本细化）
router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])


@router.post("/suppliers")
def create_supplier(payload: SupplierIn, db: Session = Depends(get_db)):
    if db.query(Supplier).filter_by(code=payload.code).first():
        raise HTTPException(400, f"供应商编码 {payload.code} 已存在")
    s = Supplier(**payload.model_dump())
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


@router.get("/suppliers")
def list_suppliers(db: Session = Depends(get_db)):
    return db.query(Supplier).all()


@router.post("/materials")
def create_material(payload: MaterialIn, db: Session = Depends(get_db)):
    if db.query(Material).filter_by(sku=payload.sku).first():
        raise HTTPException(400, f"物料 {payload.sku} 已存在")
    m = Material(**payload.model_dump())
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


@router.get("/materials")
def list_materials(category: str | None = None, low_stock: bool = False, db: Session = Depends(get_db)):
    q = db.query(Material)
    if category:
        q = q.filter_by(category=category)
    if low_stock:
        q = q.filter(Material.stock <= Material.safety_stock)
    return q.all()


@router.get("/materials/{sku}")
def get_material(sku: str, db: Session = Depends(get_db)):
    m = db.query(Material).filter_by(sku=sku).first()
    if not m:
        raise HTTPException(404, "物料不存在")
    return m
