# 电子厂 ERP（MVP）

面向 SMT / PCBA 电子厂的最小可运营 ERP：销售订单 → 生产工单 → 开料/报工/发货 → 库存与采购闭环，带登录与角色权限。

## 目录结构

```
or_code/
├── app/                 # 后端（FastAPI + SQLite）
│   ├── main.py          # 应用入口 + 看板/库存 API
│   ├── db.py            # 数据库连接（erp.db）
│   ├── models.py        # 全部数据模型
│   └── routers/         # 登录鉴权、物料、产品、销售、生产、采购
├── frontend/            # 前端（Vue 3 + Vite，液态玻璃 UI）
│   ├── src/GlassPanel.vue   # 液态玻璃面板封装（@wxperia/liquid-glass-vue）
│   ├── public/assets/       # 库的 shader worker 资源（构建需要）
│   └── src/components/      # 各业务页面
├── seed.py              # 一键灌入演示数据
└── erp.db               # SQLite 数据库（自动生成）
```

> 液态玻璃效果基于 `@wxperia/liquid-glass-vue`：通过 SVG 位移滤镜实现真实折射/色散，
> 面板靠近鼠标时有弹性形变。Chrome/Edge 效果完整；Firefox/Safari 仅部分支持（无位移）。


## 快速启动

```powershell
# 1. 后端
python -m uvicorn app.main:app --port 8000

# 2. 前端（另开一个终端）
cd frontend
npx vite
```

打开 http://localhost:5173 ，登录 `admin / admin123`（老板角色，全部权限）。

## 接口约定

所有后端接口统一挂在 `/api/v1` 前缀下，例如：

| 模块 | 路径 |
|------|------|
| 登录鉴权 | `/api/v1/auth/login`、`/api/v1/auth/me`、`/api/v1/users` |
| 物料与供应商 | `/api/v1/materials`、`/api/v1/suppliers` |
| 产品与 BOM | `/api/v1/products` |
| 销售订单 | `/api/v1/sales-orders` |
| 生产工单 | `/api/v1/production-orders` |
| 采购订单 | `/api/v1/purchase-orders` |
| 看板与库存 | `/api/v1/overview`、`/api/v1/inventory` |

- 在线文档：http://localhost:8000/docs
- 前端请求前缀集中在 `frontend/src/api.js`（`API = '/api/v1'`），业务组件只写相对路径
- 开发期由 Vite 代理 `/api/v1` → `http://localhost:8000`（见 `frontend/vite.config.js`）
- 后续若接口不兼容变更，新增 `/api/v2` 并保留 `/api/v1` 过渡

## 演示数据

```bash
python seed.py
```

清空数据库并灌入：2 供应商、5 物料、1 产品（5 行 BOM）、2 销售单、2 采购单、1 工单。

## 账号与角色

| 角色 | 权限 |
|------|------|
| 老板 | 全部模块 + 用户管理 |
| 销售 | 销售订单、报价、客户、财务、库存查看、工单查看 |
| 仓管 | 采购下单收货、库存、物料/产品维护、开料 |
| 生产 | 工单开料、报工、库存/产品查看 |

登录后由老板在「系统管理」创建其他角色账号（演示库中已内置 sales1 / wh1 / prod1，密码均为 pass123）。

## 业务闭环

```
销售订单 ──生成──> 生产工单 ──开料(按BOM扣库存/缺料拦截)──> 报工(良品数)
    ↑                                                        │
采购订单 ──收货入库──> 库存(流水全程可追溯) <──────────────────┘
    └── 发货: 完工后回写销售订单「已发货」并关闭工单
```

## 已知边界（下一版计划）

- 密码为 SHA-256 加盐哈希（MVP 够用，正式版建议换 bcrypt 并支持改密）
- 无成品仓库、无 ICT 质检工站、无应收/应付核销
- 报价页按「BOM 成本 × 系数」估算，未计人工/良率/损耗
- 单用户并发模型，无操作审计日志
