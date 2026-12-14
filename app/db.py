import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase

DB_PATH = os.environ.get("ERP_DB", os.path.join(os.path.dirname(os.path.dirname(__file__)), "erp.db"))

engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def migrate():
    """幂等迁移：create_all 只会新建表，不会给已存在的表补列。

    当前库（erp.db）里的老表需要手动补列，重复执行无副作用。
    """
    from sqlalchemy import inspect, text

    def add_columns(conn, insp, table: str, cols: list[tuple[str, str]]):
        """cols: [(列名, 列定义)]，已存在的列跳过"""
        if table not in insp.get_table_names():
            return
        have = {c["name"] for c in insp.get_columns(table)}
        for name, ddl in cols:
            if name not in have:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))

    with engine.begin() as conn:
        insp = inspect(conn)
        if "products" not in insp.get_table_names():
            return
        cols = {c["name"] for c in insp.get_columns("products")}
        if "kind" not in cols:
            conn.execute(text("ALTER TABLE products ADD COLUMN kind VARCHAR(16) DEFAULT '成品'"))
        if "stock" not in cols:
            conn.execute(text("ALTER TABLE products ADD COLUMN stock FLOAT DEFAULT 0"))
            # 首次加列时回填：把「已报工但未发货」的成品数量计入库存，
            # 否则老数据会出现「工单已完工、成品库存却是 0」，发货会被库存校验拦住。
            conn.execute(text(
                "UPDATE products SET stock = COALESCE(("
                "  SELECT SUM(po.finished) FROM production_orders po"
                "  WHERE po.product_id = products.id AND po.status != '已关闭'"
                "), 0)"
            ))

        # 缺料闭环：采购单来源与关联单号
        add_columns(conn, insp, "purchase_orders", [
            ("source", "VARCHAR(16) DEFAULT '手工'"),
            ("related_order_no", "VARCHAR(64) DEFAULT ''"),
            ("expected_date", "VARCHAR(16) DEFAULT ''"),
        ])
        # 工单锁定 BOM 版本
        add_columns(conn, insp, "production_orders", [
            ("bom_version", "VARCHAR(32) DEFAULT ''"),
        ])
        # 试产单可关联项目
        add_columns(conn, insp, "npis", [
            ("project_id", "INTEGER"),
        ])
