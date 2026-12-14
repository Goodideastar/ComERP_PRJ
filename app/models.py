from datetime import datetime, timezone

from sqlalchemy import String, Float, Integer, DateTime, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now():
    return datetime.now(timezone.utc)


class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    contact: Mapped[str] = mapped_column(String(64), default="")
    phone: Mapped[str] = mapped_column(String(32), default="")

    materials: Mapped[list["Material"]] = relationship(back_populates="supplier")
    purchase_orders: Mapped[list["PurchaseOrder"]] = relationship(back_populates="supplier")


class Material(Base):
    """物料（元器件、PCB、包材等）"""

    __tablename__ = "materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    spec: Mapped[str] = mapped_column(String(128), default="")
    unit: Mapped[str] = mapped_column(String(16), default="个")
    category: Mapped[str] = mapped_column(String(32), default="元器件")  # 元器件/PCB/辅料/包材
    supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id"), nullable=True)
    safety_stock: Mapped[float] = mapped_column(Float, default=0)  # 安全库存
    unit_price: Mapped[float] = mapped_column(Float, default=0)  # 最新采购价（参考）
    stock: Mapped[float] = mapped_column(Float, default=0)  # 当前库存
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    supplier: Mapped[Supplier | None] = relationship(back_populates="materials")
    bom_items: Mapped[list["BomItem"]] = relationship(back_populates="material")
    stock_movements: Mapped[list["StockMovement"]] = relationship(back_populates="material")


class Product(Base):
    """成品 / 半成品（PCBA 板卡、整机）"""

    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    version: Mapped[str] = mapped_column(String(32), default="")
    unit: Mapped[str] = mapped_column(String(16), default="pcs")
    kind: Mapped[str] = mapped_column(String(16), default="成品")  # 成品 / 半成品
    stock: Mapped[float] = mapped_column(Float, default=0)  # 当前库存
    bom: Mapped["Bom"] = relationship(back_populates="product", uselist=False, cascade="all, delete-orphan")
    movements: Mapped[list["ProductMovement"]] = relationship(back_populates="product")


class ProductMovement(Base):
    """成品/半成品库存流水（报工入库、审核入库、发货出库等）"""

    __tablename__ = "product_movements"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    delta: Mapped[float] = mapped_column(Float)  # +入库 / -出库
    quantity_after: Mapped[float] = mapped_column(Float)
    movement_type: Mapped[str] = mapped_column(String(24))  # 报工入库/审核入库/发货出库/调整
    ref_no: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    product: Mapped[Product] = relationship(back_populates="movements")


class Bom(Base):
    """BOM：产品 -> 物料清单"""

    __tablename__ = "boms"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), unique=True)
    version: Mapped[str] = mapped_column(String(32), default="A0")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now, onupdate=now)

    product: Mapped[Product] = relationship(back_populates="bom")
    items: Mapped[list["BomItem"]] = relationship(cascade="all, delete-orphan")


class BomItem(Base):
    __tablename__ = "bom_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    bom_id: Mapped[int] = mapped_column(ForeignKey("boms.id"))
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"))
    quantity: Mapped[float] = mapped_column(Float)  # 单位用量
    location: Mapped[str] = mapped_column(String(64), default="")  # 位号，如 R1/R2

    material: Mapped[Material] = relationship(back_populates="bom_items")


class SalesOrder(Base):
    """销售订单"""

    __tablename__ = "sales_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    customer: Mapped[str] = mapped_column(String(128), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    price: Mapped[float] = mapped_column(Float, default=0)  # 单价
    delivery_date: Mapped[str] = mapped_column(String(16), default="")  # YYYY-MM-DD
    status: Mapped[str] = mapped_column(String(16), default="待排产")  # 待排产/生产中/已完工/已发货/已取消
    remark: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    product: Mapped[Product] = relationship()
    productions: Mapped[list["ProductionOrder"]] = relationship(back_populates="sales_order")


class ProductionOrder(Base):
    """生产工单（由销售订单驱动）"""

    __tablename__ = "production_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    sales_order_id: Mapped[int | None] = mapped_column(ForeignKey("sales_orders.id"), nullable=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    finished: Mapped[int] = mapped_column(Integer, default=0)  # 已完工数
    status: Mapped[str] = mapped_column(String(16), default="待开料")  # 待开料/生产中/已完工/已关闭
    line: Mapped[str] = mapped_column(String(32), default="")  # 产线，如 SMT-1
    planned_start: Mapped[str] = mapped_column(String(16), default="")
    planned_end: Mapped[str] = mapped_column(String(16), default="")
    # 开工时锁定的 BOM 版本。ECN 生效会替换产品当前 BOM，但已锁定的工单
    # 仍按快照领料，避免「已装板的工单突然按新 BOM 补料」。
    bom_version: Mapped[str] = mapped_column(String(32), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    product: Mapped[Product] = relationship()
    sales_order: Mapped[SalesOrder | None] = relationship(back_populates="productions")
    pick_records: Mapped[list["PickRecord"]] = relationship(back_populates="production_order")
    reports: Mapped[list["ProductionReport"]] = relationship(back_populates="production_order")
    bom_snapshot: Mapped[list["WorkOrderBom"]] = relationship(
        back_populates="production_order", cascade="all, delete-orphan"
    )


class PickRecord(Base):
    """领料记录：工单领用 BOM 物料"""

    __tablename__ = "pick_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    production_order_id: Mapped[int] = mapped_column(ForeignKey("production_orders.id"))
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"))
    quantity: Mapped[float] = mapped_column(Float)
    picked_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    production_order: Mapped[ProductionOrder] = relationship(back_populates="pick_records")
    material: Mapped[Material] = relationship()


class ProductionReport(Base):
    """生产报工：工单完工数量"""

    __tablename__ = "production_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    production_order_id: Mapped[int] = mapped_column(ForeignKey("production_orders.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    passed: Mapped[int] = mapped_column(Integer, default=0)  # 良品数
    reported_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    operator: Mapped[str] = mapped_column(String(64), default="")

    production_order: Mapped[ProductionOrder] = relationship(back_populates="reports")


class WorkOrderBom(Base):
    """工单 BOM 快照。

    工单创建时把产品当时的 BOM 整份复制过来。之后研发 ECN 生效会替换产品的
    当前 BOM，但已锁定的工单仍按快照领料——否则「已经装了一半板的工单」
    会突然按新 BOM 补料，和板上已装的物料对不上。
    """

    __tablename__ = "work_order_boms"

    id: Mapped[int] = mapped_column(primary_key=True)
    production_order_id: Mapped[int] = mapped_column(ForeignKey("production_orders.id"), index=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"))
    quantity: Mapped[float] = mapped_column(Float)  # 单位用量
    location: Mapped[str] = mapped_column(String(64), default="")
    bom_version: Mapped[str] = mapped_column(String(32), default="")

    production_order: Mapped[ProductionOrder] = relationship(back_populates="bom_snapshot")
    material: Mapped["Material"] = relationship()


class PurchaseOrder(Base):
    """采购订单"""

    __tablename__ = "purchase_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"))
    status: Mapped[str] = mapped_column(String(16), default="待收货")  # 待收货/部分收货/已入库/已取消
    # 这批料是为谁买的：缺料补货 / 备库 / 项目 / 手工
    source: Mapped[str] = mapped_column(String(16), default="手工")
    related_order_no: Mapped[str] = mapped_column(String(64), default="")  # 关联工单 / 项目号
    expected_date: Mapped[str] = mapped_column(String(16), default="")  # 预计到货日
    remark: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    supplier: Mapped[Supplier] = relationship(back_populates="purchase_orders")
    items: Mapped[list["PurchaseOrderItem"]] = relationship(cascade="all, delete-orphan")
    receipts: Mapped[list["StockReceipt"]] = relationship(back_populates="purchase_order")


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_order_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id"))
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"))
    quantity: Mapped[float] = mapped_column(Float)
    received: Mapped[float] = mapped_column(Float, default=0)
    unit_price: Mapped[float] = mapped_column(Float, default=0)

    material: Mapped[Material] = relationship()


class StockMovement(Base):
    """库存流水（所有出入库都记流水）"""

    __tablename__ = "stock_movements"

    id: Mapped[int] = mapped_column(primary_key=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"), index=True)
    delta: Mapped[float] = mapped_column(Float)  # +入库 / -出库
    quantity_after: Mapped[float] = mapped_column(Float)
    movement_type: Mapped[str] = mapped_column(String(24))  # 采购入库/领料/采购退货/调整
    ref_no: Mapped[str] = mapped_column(String(64), default="")  # 关联单号
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    material: Mapped[Material] = relationship(back_populates="stock_movements")


class StockReceipt(Base):
    """采购收货"""

    __tablename__ = "stock_receipts"

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_order_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id"))
    item_id: Mapped[int] = mapped_column(ForeignKey("purchase_order_items.id"))
    quantity: Mapped[float] = mapped_column(Float)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    purchase_order: Mapped[PurchaseOrder] = relationship(back_populates="receipts")
    item: Mapped[PurchaseOrderItem] = relationship()


class StockApproval(Base):
    """出入库审核单：库存变动一律先提交、审核通过后才真正生效。

    biz_type: 领料（出库）/ 采购入库 / 成品入库 / 半成品入库
    """

    __tablename__ = "stock_approvals"

    id: Mapped[int] = mapped_column(primary_key=True)
    approval_no: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    biz_type: Mapped[str] = mapped_column(String(16), index=True)
    ref_no: Mapped[str] = mapped_column(String(64), default="", index=True)  # 工单号 / 采购单号
    status: Mapped[str] = mapped_column(String(12), default="待审核", index=True)  # 待审核/已通过/已驳回
    submitter: Mapped[str] = mapped_column(String(64), default="")
    reviewer: Mapped[str] = mapped_column(String(64), default="")
    remark: Mapped[str] = mapped_column(Text, default="")
    reject_reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    items: Mapped[list["StockApprovalItem"]] = relationship(
        back_populates="approval", cascade="all, delete-orphan"
    )


class StockApprovalItem(Base):
    """审核单明细：物料或产品 + 数量"""

    __tablename__ = "stock_approval_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    approval_id: Mapped[int] = mapped_column(ForeignKey("stock_approvals.id"))
    material_id: Mapped[int | None] = mapped_column(ForeignKey("materials.id"), nullable=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"), nullable=True)
    purchase_item_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_order_items.id"), nullable=True)
    quantity: Mapped[float] = mapped_column(Float)
    unit_price: Mapped[float] = mapped_column(Float, default=0)

    approval: Mapped[StockApproval] = relationship(back_populates="items")
    material: Mapped["Material | None"] = relationship()
    product: Mapped["Product | None"] = relationship()
    purchase_item: Mapped["PurchaseOrderItem | None"] = relationship()


class MaterialShortage(Base):
    """缺料需求池。

    生成工单、提交领料、领料审核三处算出的缺口都落库，采购在这里看到
    「现在缺什么、缺多少、是哪张单要用的」，下单后回填采购单号，
    对应物料收满入库后自动解决（部分收货时保持「已下单」）。
    """

    __tablename__ = "material_shortages"

    id: Mapped[int] = mapped_column(primary_key=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"), index=True)
    ref_type: Mapped[str] = mapped_column(String(16), default="工单")  # 工单 / 销售单 / 项目
    ref_no: Mapped[str] = mapped_column(String(64), default="", index=True)
    quantity: Mapped[float] = mapped_column(Float)  # 缺口数量
    status: Mapped[str] = mapped_column(String(12), default="待处理", index=True)  # 待处理/已下单/已解决
    purchase_order_no: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    material: Mapped["Material"] = relationship()


class User(Base):
    """系统用户（角色：老板 / 销售 / 仓管 / 生产 / 研发 / 项目）"""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(128))
    name: Mapped[str] = mapped_column(String(64), default="")
    role: Mapped[str] = mapped_column(String(16), default="仓管")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


# ───────────────────────── 研发 ─────────────────────────

class Ecn(Base):
    """工程变更单（ECN）：对产品 BOM 的变更申请。

    明细里存的是「变更后的整份 BOM」；审核生效时整份替换产品的 BOM。
    """

    __tablename__ = "ecns"

    id: Mapped[int] = mapped_column(primary_key=True)
    ecn_no: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="待审核", index=True)  # 待审核/已生效/已驳回
    submitter: Mapped[str] = mapped_column(String(64), default="")
    reviewer: Mapped[str] = mapped_column(String(64), default="")
    reject_reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    product: Mapped["Product"] = relationship()
    items: Mapped[list["EcnItem"]] = relationship(back_populates="ecn", cascade="all, delete-orphan")


class EcnItem(Base):
    """ECN 明细：变更后 BOM 的一行"""

    __tablename__ = "ecn_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    ecn_id: Mapped[int] = mapped_column(ForeignKey("ecns.id"))
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"))
    quantity: Mapped[float] = mapped_column(Float)
    location: Mapped[str] = mapped_column(String(64), default="")

    ecn: Mapped[Ecn] = relationship(back_populates="items")
    material: Mapped["Material"] = relationship()


class Npi(Base):
    """试产 / 打样单：评审通过后可转成生产工单，走现有的领料与报工流程"""

    __tablename__ = "npis"

    id: Mapped[int] = mapped_column(primary_key=True)
    npi_no: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[int] = mapped_column(Integer)
    purpose: Mapped[str] = mapped_column(String(32), default="客户送样")  # 客户送样/内部验证/工程验证
    due_date: Mapped[str] = mapped_column(String(16), default="")
    # 待评审 / 已批准 / 试产中 / 已完成 / 已取消
    status: Mapped[str] = mapped_column(String(12), default="待评审", index=True)
    production_order_no: Mapped[str] = mapped_column(String(64), default="")
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id"), nullable=True, index=True)
    remark: Mapped[str] = mapped_column(Text, default="")
    submitter: Mapped[str] = mapped_column(String(64), default="")
    reviewer: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    product: Mapped["Product"] = relationship()
    project: Mapped["Project | None"] = relationship()


# ───────────────────────── 项目 ─────────────────────────

class Project(Base):
    """项目：客户项目 / 内部研发 / 试产导入"""

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    type: Mapped[str] = mapped_column(String(24), default="客户项目")
    customer: Mapped[str] = mapped_column(String(128), default="")
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"), nullable=True)
    owner: Mapped[str] = mapped_column(String(64), default="")
    status: Mapped[str] = mapped_column(String(12), default="进行中", index=True)  # 立项/进行中/暂停/已结项
    start_date: Mapped[str] = mapped_column(String(16), default="")
    end_date: Mapped[str] = mapped_column(String(16), default="")
    remark: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    product: Mapped["Product | None"] = relationship()
    tasks: Mapped[list["ProjectTask"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class ProjectTask(Base):
    """项目任务"""

    __tablename__ = "project_tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(128))
    owner: Mapped[str] = mapped_column(String(64), default="")
    due_date: Mapped[str] = mapped_column(String(16), default="")
    status: Mapped[str] = mapped_column(String(12), default="待办")  # 待办/进行中/已完成
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    project: Mapped[Project] = relationship(back_populates="tasks")


class Token(Base):
    """登录会话 token"""

    __tablename__ = "tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    token: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

    user: Mapped[User] = relationship()

