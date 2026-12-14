# 前端「已知边界」补齐报告（Item 14）

- 分支：`frontend-known-gaps`
- 起点：`a421994`（工作区干净）
- 交付 commit：`61ce023` — `补齐前端已知边界：报价成本模型、改密、审计日志、财务核销与质检`（未 push、未开 PR）
- 范围：仅 `frontend/` 与 `docs/`，未改 `app/`。

## 1. 构建验收

`npm install`（新增 63 个包）后执行 `npm run build`：

```text
vite v5.4.21 building for production...
transforming...
✓ 58 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.75 kB │ gzip:  0.43 kB
dist/assets/index-Du1VQStr.css   18.89 kB │ gzip:  4.62 kB
dist/assets/index-z-4wMIuf.js   289.15 kB │ gzip: 81.53 kB
✓ built in 584ms
```

结果：**通过**。`frontend/dist/` 为构建产物，未提交（已删除）。

## 2. 改动文件清单

| 状态 | 文件 | 内容 |
|------|------|------|
| M | `frontend/src/api.js` | 状态徽标补 9 种；`ROLE_PAGES` 采购加 finance、老板/生产/研发加 quality；新增 `isMissingEndpoint`、`api.probe`（HEAD 探测） |
| M | `frontend/src/useApi.js` | 新增 `useApiSafe`（不弹 toast 的取数 hook） |
| M | `frontend/src/App.jsx` | 侧边栏加「质检」入口与路由；用户区加「修改密码」按钮与弹窗 |
| A | `frontend/src/components/ChangePassword.jsx` | 改密弹窗：8 位校验、两次一致、接口缺失禁用提交 |
| M | `frontend/src/pages/Sales.jsx` | 报价测算重写：物料/人工/良率/损耗成本分解、localStorage 按产品记忆、后端 preview 优雅降级、页面内公式与算例 |
| M | `frontend/src/pages/System.jsx` | 页签化：用户与角色 / 操作日志；筛选、分页、404 空态 |
| M | `frontend/src/pages/Finance.jsx` | 页签化：经营概览 / 应收 / 应付 / 核销记录；summary 回退、核销表单与会话记录 |
| A | `frontend/src/pages/Quality.jsx` | 新质检页：KPI、列表筛选、登记表单、404 禁用 |
| A | `docs/api-contract-v2.md` | A–E 接口契约、请求/响应示例、错误码、8 位规则、降级策略、报价公式/算例、pending 清单 |
| A | `docs/frontend-known-gaps-report.md` | 本报告 |

## 3. 报价可复核算例（页面内可查看，docs 同步）

公式（良率折算先取 2 位小数再计损耗）：

```text
物料成本 = Σ(BOM 用量 × 物料单价)
成本小计 = 物料成本 + 人工成本
良率折算 = round2(成本小计 ÷ 良率)
最终单价 = round2(良率折算 × (1 + 损耗率))
```

算例（`node` 复算结果）：

```json
{"sub":15.5,"adj":16.32,"fin":16.65}
```

- 物料 12.50 + 人工 3.00 = 15.50
- 良率 95% → round2(15.50 ÷ 0.95) = **16.32**
- 损耗 2% → round2(16.32 × 1.02) = **16.65**

参数按产品存 `localStorage`，key 为 `erp_quote_params:<产品编码>`，值 `{labor_cost, yield_rate, loss_rate}`；切换产品自动恢复。

## 4. 成品仓库现状核验结论

**结论：成品仓库链路已具备，缺口仅是缺少独立的「成品仓库 / 发货单」专页，本轮未重写已有模块。**

依据：

- 报工良品自动入成品库存：`app/routers/production.py` 的 `report`（`product.stock += good` + `ProductMovement("报工入库")`）。
- 手工成品/半成品入库申请：`POST /warehouse/product-stock-ins`（`app/routers/warehouse.py`），审核通过才动库存（`_apply_product_stock_in`）。
- 出入库审核：`GET/POST /warehouse/approvals*` + 前端 `ApprovalTab.jsx`。
- 发货：`POST /production-orders/{no}/ship`（仓管/老板），校验成品库存、扣减并写 `ProductMovement("发货出库")`、回写销售单「已发货」、关闭工单。
- 前端 `ProductStockTab.jsx` 已有成品库存列表、手工入库申请与库存流水查看；`Production.jsx` 已有发货按钮。

## 5. 接口缺失时的降级表现（当前后端均未实现这些 v2 端点）

已用临时库启动后端，`HEAD` 探测结果：`/auth/change-password`、`/audit-logs`、`/finance/summary`、`/quality/inspections` 均为 **404**；`/auth/login` 为 **405**（证明 HEAD 探测能区分「路径存在但只有 POST」与「路径不存在」）。

| 页面 | 降级表现（实际文案） |
|------|----------------------|
| 改密 | 打开弹窗 HEAD 探测；缺失时显示「后端未实现：未找到 POST /api/v1/auth/change-password，暂时无法在线修改密码。前端表单与校验已就绪，后端接口上线后即可使用。」并禁用输入与提交 |
| 操作日志 | 空态「后端未实现操作日志接口 / 未找到 GET /api/v1/audit-logs。页面筛选、分页与表格已就绪，后端接口上线后即可查看。当前不会记录或展示任何审计数据。」；不弹 toast |
| 财务概览 | 黄色提示「财务汇总接口未实现（GET /api/v1/finance/summary），已回退为「销售订单本地统计」」 |
| 应收 / 应付 | 空态「后端未实现应收/应付接口 / 未找到 GET /api/v1/finance/receivables（payables）…」；不弹 toast |
| 财务核销 | HEAD 探测缺失时弹窗提示「后端未实现：未找到 POST /api/v1/finance/settlements，核销提交已禁用」并禁用提交按钮 |
| 质检 | 顶部提示「后端未实现质检接口：未找到 /api/v1/quality/inspections。KPI 与列表暂为空，登记结果暂时禁用」；KPI 显示 `—`；列表空态「后端未实现质检列表接口」；登记按钮禁用；提交遇 404 同样原地禁用 |
| 报价预览 | 页面内提示「后端 POST /api/v1/quotes/preview 暂未提供，当前使用本地公式计算；接口上线后会自动切换为后端预览。」；静默回退、不 toast |

所有降级均为行内提示，只有成功写操作才 `toast`；其它 4xx/5xx 显示行内错误与重试按钮。

## 6. Commit

```text
61ce023 补齐前端已知边界：报价成本模型、改密、审计日志、财务核销与质检
```

- 文件：9 个（本报告补充后为 10 个）
- 未执行 `git push`，未开 PR。

## 遗留问题

1. 后端 v2 端点（改密、审计、财务、质检、报价 preview/template/CRUD）均未合入，需 BKRW 按 `docs/api-contract-v2.md` 对齐字段。
2. `/finance/settlements` 暂无列表端点，核销记录目前仅存 `sessionStorage`（关闭浏览器清空）；后端补列表后可替换。
3. `/quotes/template` 与 `/quotes` CRUD 本轮未调用，仅文档标注 pending。
4. 根目录 `README.md` 的「已知边界」未更新（任务限定只能改 `frontend/` 与 `docs/`）。
5. 前端无测试框架，未做浏览器 E2E；已通过 `npm run build`（58 modules）与后端 HEAD 探测验证编译与降级判定。
6. `npm install` 报告 2 个依赖漏洞（1 moderate / 1 high，来自开发依赖链），未做破坏性升级。
