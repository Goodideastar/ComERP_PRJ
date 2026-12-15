# ComERP v2 前端接口契约（已知边界补齐）

- 版本：v2.0 · 2026-12
- 分支：`frontend-known-gaps`
- 范围：补齐 README「已知边界」中的报价成本模型、改密、操作日志、应收/应付核销、ICT 质检。
- 原则：**前端先按本契约实现；后端未合入时页面必须优雅降级，不得报错刷屏。** 若后端实际字段不同，以后端对齐本文件为准（前端已按下列字段渲染）。

所有请求：

- 统一前缀 `/api/v1`（前端 `frontend/src/api.js` 的 `API` 常量）。
- `Content-Type: application/json`；登录后附带 `Authorization: Bearer <token>`。
- 任意接口返回 `401` 时前端清除登录态并回到登录页。
- 下列 v2 接口目前后端均未实现，状态标记为 **pending**。

## 0. 优雅降级策略（全页统一）

前端 `isMissingEndpoint(e)` 将以下情况视为「后端未实现」：

| 情况 | 判定 |
|------|------|
| HTTP 404 | 路径不存在 |
| HTTP 501 | 显式未实现 |
| 网络错误 / fetch 抛错（无 `status`） | 不可达，按未实现处理 |
| HTTP 401 | 不降级，走统一登录失效逻辑 |
| 其它 4xx/5xx（400/403/422/500…） | 视为业务错误，页面行内提示，不弹 toast 刷屏 |

降级表现：

- **不弹 toast**，只在页面内显示空态 / `notice` 提示，并写明「后端未实现」及缺失路径。
- 写操作（改密、核销、登记检验）在检测到接口缺失后**禁用提交**。
- 检测写接口是否存在统一用 `HEAD` 探测（HEAD 无副作用，也不会被 CORS 预检拦截）：`404/501` = 未实现，`200/401/405/422` = 路由已注册（FastAPI 对只有 POST 的已有路径返回 `405 Method Not Allowed`）。
- 新增页面使用 `useApiSafe`（`frontend/src/useApi.js`）取数，错误不弹 toast。

---

## A. 报价成本分解（销售页 → 报价测算）

### A.1 页面行为

- 选择产品后读取产品 BOM 与物料最新单价，按产品记忆报价参数到 localStorage：
  - key：`erp_quote_params:<product_code>`
  - value：`{"labor_cost":3,"yield_rate":95,"loss_rate":2}`
- 参数修改后实时重算；切换产品自动恢复该产品上次参数。
- 报价接口存在时自动调用 `POST /quotes/preview`，最终单价以后端返回为准；接口缺失时静默回退本地公式，并在页面说明「后端未实现，当前使用本地计算」。
- 页面内「报价公式与可复核算例」可展开查看公式与算例。

### A.2 本地计算规则（前端已实现）

```text
物料成本   = Σ(BOM 物料用量 × 物料单价)
成本小计   = 物料成本 + 人工成本
良率折算   = round2(成本小计 ÷ 良率)          // 良率为 95% 时按 0.95 参与
最终单价   = round2(良率折算 × (1 + 损耗率))  // 损耗率 2% 时按 1.02 参与
```

- `round2(x) = Math.round((x + Number.EPSILON) * 100) / 100`
- **注意：良率折算先取 2 位小数，再计损耗**，否则算例会得到 16.64 而不是 16.65。
- 良率必须满足 `0 < 良率 ≤ 100`，否则最终单价显示 `—`。

### A.3 可复核算例

| 项目 | 数值 | 计算 |
|------|------|------|
| 物料成本 | 12.50 | Σ(BOM 用量 × 单价) |
| 人工成本 | 3.00 | 参数 |
| 成本小计 | 15.50 | 12.50 + 3.00 |
| 良率 | 95% | 参数 |
| 良率折算 | 16.32 | round2(15.50 ÷ 0.95) = round2(16.315789) |
| 损耗率 | 2% | 参数 |
| **最终单价** | **16.65** | round2(16.32 × 1.02) = round2(16.6464) |

### A.4 依赖的现有接口

| 方法 | 路径 | 用途 |
|------|------|------|
| GET | `/api/v1/products` | 产品下拉 |
| GET | `/api/v1/products/{code}` | 读取 BOM（`bom[].sku/name/quantity`） |
| GET | `/api/v1/inventory` | 物料最新单价（`sku`、`unit_price`） |

### A.5 报价预览接口（pending，后端稍后提供）

```http
POST /api/v1/quotes/preview
Content-Type: application/json
```

请求示例：

```json
{
  "product_code": "PCBA-001",
  "material_cost": 12.5,
  "labor_cost": 3,
  "yield_rate": 95,
  "loss_rate": 2
}
```

响应示例（`200`）：

```json
{
  "material_cost": 12.5,
  "labor_cost": 3,
  "subtotal": 15.5,
  "yield_rate": 95,
  "loss_rate": 2,
  "adjusted_cost": 16.32,
  "final_price": 16.65
}
```

字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `product_code` | string | 产品编码 |
| `material_cost` | number | 物料成本（前端按 BOM 汇总后传入） |
| `labor_cost` | number | 人工成本 |
| `yield_rate` | number | 良率百分比，0–100 |
| `loss_rate` | number | 损耗率百分比，≥0 |
| `subtotal` | number | 成本小计 |
| `adjusted_cost` | number | 良率折算 |
| `final_price` | number | 最终单价（前端优先展示此值） |

- 前端只强制使用响应中的 `final_price`；其它字段缺失时明细仍用本地计算值。
- `/quotes/template`、`/quotes` CRUD 同样 **pending**，前端本轮未调用，后续按同风格补充。

---

## B. 修改密码

### B.1 页面行为

- 入口：App 侧边栏用户区「修改密码」钥匙按钮，弹窗包含旧密码、新密码、确认新密码。
- 校验：**新密码不少于 8 位**（与后端及验收 A4 统一，不是 6 位）；两次新密码必须一致；旧密码必填。
- 打开弹窗时先 `HEAD /auth/change-password` 探测：404/501/网络错误 → 显示「后端未实现」并禁用提交。
- 修改成功后：提示「密码已修改，建议重新登录」，弹窗提供「退出并重新登录」按钮。

### B.2 接口

```http
POST /api/v1/auth/change-password
Authorization: Bearer <token>
Content-Type: application/json
```

请求示例：

```json
{
  "old_password": "admin123",
  "new_password": "newpass88"
}
```

响应示例（`200`）：

```json
{ "message": "密码已修改" }
```

错误：

| 状态码 | 场景 | 前端表现 |
|--------|------|----------|
| 400 | 旧密码不正确 / 新密码不足 8 位 | 弹窗内行内红字提示 |
| 401 | 登录态失效 | 回登录页 |
| 404 / 501 | 后端未实现 | 弹窗内「后端未实现」提示，禁用提交 |
| 422 | 字段缺失/类型错误 | 行内显示后端 detail |

规则：

- 新密码最少 **8 位**，前端与后端必须一致。
- 改密成功后旧 token 是否失效由后端决定；前端建议重新登录，不强制清 token（用户可点「退出并重新登录」）。

---

## C. 操作日志（系统管理 → 操作日志）

### C.1 页面行为

- `System.jsx` 页签：`用户与角色` / `操作日志`。
- 操作日志页签仅老板可见（System 页本身已仅老板可访问）。
- 筛选：操作人、动作、时间范围（`from` / `to`，日期字符串 `YYYY-MM-DD`）；分页每页 20 条。
- 表格列：操作人 / 动作 / 对象 / 详情 / 时间。
- 404 时空态说明「后端未实现操作日志接口」，不弹 toast。

### C.2 接口

```http
GET /api/v1/audit-logs?operator=alice&action=登录&from=2026-12-01&to=2026-12-31&page=1&page_size=20
```

参数（全部可选）：

| 参数 | 类型 | 说明 |
|------|------|------|
| `operator` | string | 操作人（用户名或姓名） |
| `action` | string | 动作关键字 |
| `from` | string | 起始时间，`YYYY-MM-DD`（含当天） |
| `to` | string | 结束时间，`YYYY-MM-DD`（含当天） |
| `page` | int | 页码，从 1 开始，默认 1 |
| `page_size` | int | 每页条数，前端固定 20 |

响应示例（`200`）：

```json
{
  "items": [
    {
      "id": 1024,
      "operator": "admin",
      "action": "创建销售订单",
      "target": "SO-2026-001",
      "detail": "客户：华强电子，数量 1000",
      "created_at": "2026-12-14 09:31:02"
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 20
}
```

字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | int | 日志 ID |
| `operator` | string | 操作人 |
| `action` | string | 动作 |
| `target` | string | 操作对象（单号 / 用户 / 单据号） |
| `detail` | string | 详情，前端单行省略，悬停显示全文 |
| `created_at` | string | 时间 |
| `total` | int | 符合筛选的总条数 |
| `page` / `page_size` | int | 当前分页信息 |

---

## D. 财务统计（经营概览 / 应收 / 应付 / 核销记录）

### D.1 页面行为

- `Finance.jsx` 改为 4 个页签：经营概览 / 应收 / 应付 / 核销记录。
- 概览优先使用 `GET /finance/summary`；缺失时回退为现有「销售订单本地统计」，并显示说明。
- 应收 / 应付列表支持核销；核销成功后刷新列表与汇总。
- 核销记录：后端契约暂无列表端点，前端展示本次页面会话内的操作（`sessionStorage` key `erp_finance_settlements`），并注明关闭浏览器后清空。
- 状态徽章已加入 `api.js` 的 `badgeClass`：未收 / 部分收款 / 已收款 / 未付 / 部分付款 / 已付款（以及质检的 合格 / 部分合格 / 不合格）。
- 角色：`ROLE_PAGES` 中「采购」新增 `finance`（销售 / 项目 / 老板原有）。

### D.2 汇总

```http
GET /api/v1/finance/summary
```

响应示例（`200`）：

```json
{
  "receivable_total": 128000,
  "received_total": 96000,
  "payable_total": 87000,
  "paid_total": 52000
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `receivable_total` | number | 应收总额 |
| `received_total` | number | 已收总额 |
| `payable_total` | number | 应付总额 |
| `paid_total` | number | 已付总额 |

### D.3 应收 / 应付列表

```http
GET /api/v1/finance/receivables
GET /api/v1/finance/payables
```

响应示例（`200`，数组）：

```json
[
  {
    "no": "AR-2026-0001",
    "customer": "华强电子",
    "amount": 50000,
    "settled": 30000,
    "status": "部分收款",
    "due_date": "2026-12-31"
  }
]
```

应付把 `customer` 换成 `supplier`：

```json
[
  {
    "no": "AP-2026-0001",
    "supplier": "深圳立创",
    "amount": 20000,
    "settled": 0,
    "status": "未付",
    "due_date": "2026-12-20"
  }
]
```

字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `no` | string | 应收 / 应付单号 |
| `customer` / `supplier` | string | 客户 / 供应商 |
| `amount` | number | 单据金额 |
| `settled` | number | 已收 / 已付金额 |
| `status` | string | 应收：`未收` / `部分收款` / `已收款`；应付：`未付` / `部分付款` / `已付款` |
| `due_date` | string | 到期日，`YYYY-MM-DD` 或空 |

前端由 `amount - settled` 计算「未结」；`status` 由后端返回并直接展示徽章。

### D.4 核销提交

```http
POST /api/v1/finance/settlements
Content-Type: application/json
```

请求示例：

```json
{
  "kind": "receivable",
  "no": "AR-2026-0001",
  "amount": 10000,
  "remark": "银行转账"
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `kind` | string | `receivable`（应收）或 `payable`（应付） |
| `no` | string | 单号 |
| `amount` | number | 本次核销金额，必须 `> 0` 且不超过未结金额 |
| `remark` | string | 备注，可为空 |

响应示例（`200`）：

```json
{ "message": "核销成功", "no": "AR-2026-0001", "settled": 40000, "status": "部分收款" }
```

错误：

| 状态码 | 场景 |
|--------|------|
| 400 | 金额非法 / 超过未结金额 / 单号不存在 |
| 404 | 单据不存在或接口未实现（前端按未实现禁用提交） |
| 422 | 字段缺失 |

### D.5 核销记录列表（pending）

契约暂未定义。前端本地记录字段：

```json
{
  "at": "2026/12/14 10:20:30",
  "kind": "receivable",
  "no": "AR-2026-0001",
  "amount": 10000,
  "remark": "银行转账",
  "operator": "张老板"
}
```

后端后续如提供 `GET /api/v1/finance/settlements`，返回数组或 `{items,total,page,page_size}` 均可，前端替换本地记录即可。

---

## E. 质检（ICT）

### E.1 页面行为

- 新增页面 `frontend/src/pages/Quality.jsx`，侧边栏「业务」组「质检」入口（放在生产之后）。
- `ROLE_PAGES`：老板 / 生产 / 研发可访问 `quality`。
- KPI：检验总数 / 合格 / 不合格 / 合格率，来自 `stats`。
- 筛选：批次号、工站、结果。
- 登记表单字段与列表字段一致；提交后刷新列表与 KPI。
- 404 时：KPI 显示 `—`、列表显示空态说明、登记按钮与提交均禁用，不弹 toast。

### E.2 检验列表

```http
GET /api/v1/quality/inspections?batch_no=LOT-2026-001&station=ICT&result=合格
```

参数（全部可选）：

| 参数 | 类型 | 说明 |
|------|------|------|
| `batch_no` | string | 批次号 |
| `station` | string | 工站：`SMT` / `AOI` / `ICT` / `FCT` / `组装` / `包装` |
| `result` | string | `合格` / `部分合格` / `不合格` |

响应示例（`200`，数组）：

```json
[
  {
    "id": 1,
    "batch_no": "LOT-2026-001",
    "product_code": "PCBA-001",
    "station": "ICT",
    "result": "合格",
    "inspected_qty": 100,
    "passed_qty": 98,
    "defects": 2,
    "inspector": "李质检",
    "created_at": "2026-12-14 10:00:00"
  }
]
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | int | 记录 ID |
| `batch_no` | string | 批次号 |
| `product_code` | string | 产品编码 |
| `station` | string | 工站 |
| `result` | string | `合格` / `部分合格` / `不合格` |
| `inspected_qty` | number | 检验数量 |
| `passed_qty` | number | 合格数量 |
| `defects` | number | 不良数 |
| `inspector` | string | 检验员 |
| `created_at` | string | 检验时间 |

### E.3 检验统计

```http
GET /api/v1/quality/inspections/stats
```

响应示例（`200`）：

```json
{
  "total": 120,
  "passed": 116,
  "failed": 4,
  "pass_rate": 96.7
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `total` | int | 检验总数 |
| `passed` | int | 合格数 |
| `failed` | int | 不合格数 |
| `pass_rate` | number | 合格率，**0–100 的百分比数值**（96.7 表示 96.7%），前端直接追加 `%` |

### E.4 登记检验结果

```http
POST /api/v1/quality/inspections
Content-Type: application/json
```

请求示例：

```json
{
  "batch_no": "LOT-2026-001",
  "product_code": "PCBA-001",
  "station": "ICT",
  "result": "合格",
  "inspected_qty": 100,
  "passed_qty": 98,
  "defects": 2,
  "inspector": "李质检"
}
```

响应示例（`201` / `200`）：

```json
{ "id": 1, "message": "检验结果已登记" }
```

前端校验：批次号 / 产品 / 工站 / 检验员必填；检验数量 `> 0`；合格数量在 `0..检验数量`；不良数 `≥ 0`。

---

## F. 成品仓库现状核验（只核验，不重写）

现有实现已覆盖完整链路：

| 环节 | 实现 | 位置 |
|------|------|------|
| 成品 / 半成品库存列表 + 流水 | `GET /warehouse/products`、`GET /warehouse/products/{code}/movements` | `frontend/src/pages/warehouse/ProductStockTab.jsx` |
| 手工入库申请 | `POST /warehouse/product-stock-ins` | 同上 |
| 入库审核通过后动库存 | `GET/POST /warehouse/approvals*` | `ApprovalTab.jsx` + `app/routers/warehouse.py` |
| 报工良品自动入成品库存 | `POST /production-orders/{no}/report` | `app/routers/production.py` |
| 发货出库并回写销售单 | `POST /production-orders/{no}/ship`（仓管/老板） | `Production.jsx` + `app/routers/production.py` |

结论：成品仓库链路**已具备**，缺口仅是缺少独立的「发货单 / 成品库存」专页（发货与入库流水只能在库存流水中查看）。本次未重写已有模块。

---

## G. 待后端提供接口（pending）

| 方法 | 路径 | 用途 | 前端降级 |
|------|------|------|----------|
| POST | `/api/v1/quotes/preview` | 报价预览 | 本地公式计算 |
| GET/POST | `/api/v1/quotes/*`（template / CRUD） | 报价模板与存取 | 本轮未调用 |
| POST | `/api/v1/auth/change-password` | 修改密码 | 禁用提交 + 提示未实现 |
| GET | `/api/v1/audit-logs` | 操作日志 | 空态说明 |
| GET | `/api/v1/finance/summary` | 财务汇总 | 回退销售订单本地统计 |
| GET | `/api/v1/finance/receivables` | 应收列表 | 空态 + 禁用核销 |
| GET | `/api/v1/finance/payables` | 应付列表 | 空态 + 禁用核销 |
| POST | `/api/v1/finance/settlements` | 核销提交 | 禁用提交 + 行内提示 |
| GET | `/api/v1/finance/settlements` | 核销记录（可选） | 本地 sessionStorage 记录 |
| GET | `/api/v1/quality/inspections` | 检验列表 | 空态说明 |
| GET | `/api/v1/quality/inspections/stats` | 检验 KPI | 显示 `—` |
| POST | `/api/v1/quality/inspections` | 登记结果 | 禁用提交 + 行内提示 |
