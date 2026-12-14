"""pytest 骨架：用内存 SQLite 替换 app 引擎，测试不碰真实 erp.db。

conftest 在导入 app 之前设置 ERP_DB，避免 app.main 的 create_all 落进真实库。
"""
import hashlib
import os
import tempfile

import pytest
from sqlalchemy.pool import StaticPool

os.environ.setdefault("ERP_DB", os.path.join(tempfile.gettempdir(), "erp_test_bootstrap.db"))

from app import db as app_db  # noqa: E402
from app.db import Base  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402

_eng = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
Base.metadata.create_all(_eng)
# routers 里 `from ..db import get_db` 拿到的 get_db 在调用时解析模块级 SessionLocal，
# 所以 configure 绑定新引擎即可让全部请求走内存库
app_db.engine = _eng
app_db.SessionLocal.configure(bind=_eng)


@pytest.fixture
def db():
    from app.db import SessionLocal

    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()


@pytest.fixture(autouse=True)
def _fresh(db):
    """每个测试后重建表结构，保证唯一约束不互相干扰"""
    yield
    Base.metadata.drop_all(_eng)
    Base.metadata.create_all(_eng)


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as c:
        yield c


def make_user(db, username, role):
    from app.models import Token, User

    u = db.query(User).filter_by(username=username).first()
    if u:
        tok = db.query(Token).filter_by(user_id=u.id).first()
        if not tok:
            tok = Token(token=f"tok-{username}", user_id=u.id)
            db.add(tok)
            db.commit()
        return {"Authorization": f"Bearer {tok.token}"}
    u = User(
        username=username,
        password_hash=hashlib.sha256(f"{username}::pass123".encode()).hexdigest(),
        name=username,
        role=role,
    )
    db.add(u)
    db.flush()
    db.add(Token(token=f"tok-{username}", user_id=u.id))
    db.commit()
    return {"Authorization": f"Bearer tok-{username}"}


@pytest.fixture
def world(db):
    """最小世界：1 供应商 / 1 物料 / 1 产品(BOM 2 件电阻) / 1 销售单 / 1 工单(生产中)"""
    import app.models as M

    s = M.Supplier(code="S001", name="华芯")
    db.add(s)
    db.flush()
    m = M.Material(sku="RES-T", name="电阻", supplier_id=s.id, stock=0, unit_price=1.0)
    db.add(m)
    db.flush()
    p = M.Product(code="PCBA-T", name="测试板")
    db.add(p)
    db.flush()
    p.bom = M.Bom(version="A1")
    p.bom.items.append(M.BomItem(material_id=m.id, quantity=2, location="R1"))
    so = M.SalesOrder(
        order_no="SO-T", customer="客户", product_id=p.id, quantity=5,
        price=10.0, delivery_date="2027-01-05", status="生产中",
    )
    db.add(so)
    db.flush()  # 先拿 so.id，工单外键才不会是 NULL
    po = M.ProductionOrder(
        order_no="MO-T", sales_order_id=so.id, product_id=p.id,
        quantity=5, status="生产中", line="SMT-1",
    )
    db.add(po)
    db.commit()
    return {"so": so, "po": po, "mat": m, "prod": p}
