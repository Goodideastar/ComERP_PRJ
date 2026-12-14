# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目

面向 SMT/PCBA 电子厂的最小可运营 ERP：销售订单 → 生产工单 → 开料/报工/发货 → 库存与采购闭环，带登录与角色权限。后端 FastAPI + SQLite，前端 React 18 + Vite（液态玻璃 UI）。无测试框架、无 lint 配置。

## 常用命令

```powershell
# 后端（开发）
python -m uvicorn app.main:app --port 8000   # 或 python app/main.py（8080 端口、热重载）
# 在线文档 http://localhost:8000/docs

# 前端（另开终端）
cd frontend
npx vite        # http://localhost:5173，Vite 代理 /api/v1 → :8000；构建用 npm run build

# 重置演示数据（会清空数据库！）
python seed.py   # 登录后 admin / admin123（老板）；演示账号 sales1/wh1/prod1，密码 pass123

# 测试（内存 SQLite，不碰 erp.db；新文件 tests/test_*.py）
python -m pytest tests/
```

数据库是根目录 `erp.db`（路径可用环境变量 `ERP_DB` 覆盖）。启动时 `Base.metadata.create_all` + `migrate()`（[app/db.py](app/db.py) 中幂等补列）自动建表，无需手工建表；给模型加新列后要在 `migrate()` 里补一条 `add_columns`，否则老库不会自动补列。

## 后端架构

- 所有接口统一挂 `/api/v1` 前缀，各模块 router 在 [app/routers/](app/routers/)，入口 [app/main.py](app/main.py) 汇总注册 + 看板/库存 API。
- 鉴权：token 存 `tokens` 表（非 JWT），`auth.current_user` 依赖 + `auth.require_role(...)` 做角色门禁。密码是「用户名+密码」的确定性 SHA-256（无随机盐，MVP 设计），`seed.py` 与 `auth._hash` 的哈希逻辑必须保持一致。
- 状态值全部是**中文字符串**（"待排产"/"生产中"/"已完工"/"已关闭" 等），前后端共用同一套字面量，改状态名要全仓搜索替换。
- 角色：老板/销售/采购/仓管/生产/研发/项目（`auth.ROLES`），前端可见页面映射在 [frontend/src/api.js](frontend/src/api.js) 的 `ROLE_PAGES`，前后端权限判断要成对维护。

### 三条核心业务约定（跨多个文件，改动前先读清楚）

1. **库存变动一律先提交审核单**（`StockApproval`），审核通过才真正动库存；驳回不动。领料、采购入库、成品/半成品入库都走这条链路（[app/routers/warehouse.py](app/routers/warehouse.py) 是主实现，[purchase.py](app/routers/purchase.py) 复用其 `_new_approval_no`）。
2. **工单 BOM 快照**：工单创建时把产品当前 BOM 整份复制到 `WorkOrderBom`，之后研发 ECN 生效替换产品 BOM，已锁定工单仍按快照领料。[app/bom_snapshot.py](app/bom_snapshot.py) 的注释特别强调：判断是否已锁定必须查库，不能用 `po.bom_snapshot` 关系（同会话内会被缓存成空列表导致重复锁定）。
3. **缺料需求池**（[app/shortage.py](app/shortage.py) + `MaterialShortage` 表）：生成工单、提交领料、领料审核三处算出的缺口落库，采购页按供应商聚合后一键生成采购单（回填单号 → 已下单），领料到位后自动标已解决。`record()` 的语义是「同物料+同来源单取较大值、不累加」，不要改成累加。

### 业务闭环

```
销售订单 → 生产工单 → 开料(按BOM扣库存/缺料拦截) → 报工(良品数) → 发货
    ↑                                                        │
采购订单 → 收货入库 → 库存(StockMovement/ProductMovement 流水全程可追溯)
研发：ECN（变更整份 BOM，审核后替换并升版）/ 试产单 NPI（评审通过可转工单）
项目：Project + ProjectTask；todos 路由聚合各模块「需要我处理」项到统一待办中心
```

## 前端架构

- [frontend/src/App.jsx](frontend/src/App.jsx)：无路由库，用 `history.pushState` 做路径路由（`/ComERP/v1/<page>`，Vite `base` 决定），`navSeq` 自增强制页面重挂载，页面用 URL `?tab=` 决定初始页签。
- 数据层 [frontend/src/api.js](frontend/src/api.js)：`api.get/post` + 极简可订阅登录 store（`useSyncExternalStore`，token 存 localStorage）；任意接口 401 触发 `erp:unauthorized` 事件 → 回登录页。`badgeClass` 是状态徽标配色表，新增状态值要同步加色。
- [frontend/src/useApi.js](frontend/src/useApi.js)：`useApi(fetcher, deps)` 是唯一的取数 hook。
- 液态玻璃组件在 [frontend/src/glass/](frontend/src/glass/)（`LiquidGlass`、`GlassButton`）；`public/assets/` 里的 shader worker 资源构建时需要，勿删。
- `frontend/_vue_backup/` 是旧 Vue 版本的备份，前端已整体重写为 React，**不要在此目录做改动或参考它**。

## 注意

- 前端无类型、无测试；后端改动最小验证方式是起 uvicorn 后打 `/docs` 或 curl 接口，配合 seed.py 的演示数据。
- README.md 有完整业务说明、接口表与「已知边界」章节，做功能取舍前先看它。
