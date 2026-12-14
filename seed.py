"""一键灌入演示数据（供应商 / 物料 / 产品 / 销售单 / 采购单 / 工单 / 用户）。

用法: python seed.py
注意: 会清空当前数据库后重建演示数据。
"""
import hashlib
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
os.chdir(os.path.dirname(__file__))

from app.db import Base, engine, SessionLocal
from app.models import (
    Bom, BomItem, Material, PickRecord, ProductionOrder,
    Product, PurchaseOrder, PurchaseOrderItem, SalesOrder,
    StockMovement, Supplier, User,
)

Base.metadata.drop_all(engine)
Base.metadata.create_all(engine)
db = SessionLocal()


def pw_hash(username, plain):
    return hashlib.sha256((username + "::" + plain).encode()).hexdigest()


# 用户（老板 / 销售 / 仓管 / 生产）
db.add_all([
    User(username="admin", password_hash=pw_hash("admin", "admin123"), name="管理员", role="老板"),
    User(username="sales1", password_hash=pw_hash("sales1", "pass123"), name="张销售", role="销售"),
    User(username="wh1", password_hash=pw_hash("wh1", "pass123"), name="王仓管", role="仓管"),
    User(username="prod1", password_hash=pw_hash("prod1", "pass123"), name="李生产", role="生产"),
])

# 供应商
s1 = Supplier(code="S001", name="深圳华芯科技", contact="陈工", phone="13800000001")
s2 = Supplier(code="S002", name="东莞宏达电子", contact="林工", phone="13900000002")
db.add_all([s1, s2])
db.flush()  # 关键：先生成 id，物料才能正确关联供应商


# 物料
mats = [
    Material(sku="RES-0402-10K", name="贴片电阻", spec="0402 10KΩ ±1%", unit="个", category="元器件",
             supplier_id=s1.id, safety_stock=10000, unit_price=0.008, stock=0),
    Material(sku="CAP-0402-100NF", name="贴片电容", spec="0402 100nF ±10%", unit="个", category="元器件",
             supplier_id=s1.id, safety_stock=10000, unit_price=0.012, stock=0),
    Material(sku="IC-STM32F103C8T6", name="主控芯片", spec="STM32F103C8T6 LQFP48", unit="个", category="元器件",
             supplier_id=s2.id, safety_stock=200, unit_price=32.0, stock=0),
    Material(sku="PCB-MB-2L", name="双面板 PCB", spec="2层板 120x80mm FR4 1.6mm", unit="pcs", category="PCB",
             supplier_id=s2.id, safety_stock=500, unit_price=6.5, stock=0),
    Material(sku="PKG-BAG-4X6", name="静电自封袋", spec="4x6cm 银色屏蔽袋", unit="个", category="包材",
             supplier_id=s1.id, safety_stock=500, unit_price=0.05, stock=0),
]
db.add_all(mats)

# 产品 + BOM
p1 = Product(code="PCBA-001", name="主控板 V2", version="A1", unit="pcs")
p1.bom = Bom(version="A1")
for m, qty, loc in [
    (mats[0], 12, "R1-R12"), (mats[1], 8, "C1-C8"),
    (mats[2], 1, "U1"), (mats[3], 1, "PCB"), (mats[4], 1, "包装"),
]:
    p1.bom.items.append(BomItem(material=m, quantity=qty, location=loc))
db.add(p1)
db.commit()

# 采购单并入库（给库存）
def po_no(n): return f"PO-2026-{n:04d}"
pos = [
    (po_no(1001), s1, [(mats[0], 50000, 0.008), (mats[1], 30000, 0.012), (mats[4], 2000, 0.05)]),
    (po_no(1002), s2, [(mats[2], 500, 32.0), (mats[3], 1000, 6.5)]),
]
for no, sup, items in pos:
    po = PurchaseOrder(order_no=no, supplier_id=sup.id)
    for m, q, price in items:
        item = PurchaseOrderItem(material=m, quantity=q, unit_price=price)
        m.stock += q
        item.received = q
        po.items.append(item)
        db.add(StockMovement(material_id=m.id, delta=q, quantity_after=m.stock,
                            movement_type="采购入库", ref_no=no))
    po.status = "已入库"
    db.add(po)
db.commit()

# 销售订单 + 工单
so1 = SalesOrder(order_no="SO-2026-001", customer="深圳智控科技", product_id=p1.id,
                 quantity=100, price=88.0, delivery_date="2026-12-20", status="待排产")
so2 = SalesOrder(order_no="SO-2026-002", customer="杭州云桥网络", product_id=p1.id,
                 quantity=300, price=82.0, delivery_date="2026-01-08", status="待排产")
db.add_all([so1, so2])
db.commit()

po_mo1 = ProductionOrder(order_no="MO-SO-2026-001", sales_order_id=so1.id,
                         product_id=p1.id, quantity=100, line="SMT-1")
db.add(po_mo1)
db.commit()

db.close()
print("[OK] 演示数据已灌入：2 供应商 / 5 物料 / 1 产品(BOM 5 行) / 2 销售单 / 2 采购单 / 1 工单")
print("     启动:  python -m uvicorn app.main:app --port 8000")
