import { useEffect, useRef, useState } from 'react'
import { api, toast, badgeClass, isMissingEndpoint } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

export default function Sales() {
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'orders')
  const [status, setStatus] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [pickResult, setPickResult] = useState(null)
  const [form, setForm] = useState({
    order_no: '', customer: '', product_code: '', quantity: 1, price: 0, delivery_date: '', remark: '',
  })

  const [data, reload] = useApi(async () => {
    const q = status ? `?status=${encodeURIComponent(status)}` : ''
    const [orders, prods] = await Promise.all([api.get('/sales-orders' + q), api.get('/products')])
    return { orders, prods }
  }, [status])

  const orders = data?.orders || []
  const prods = data?.prods || []
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  function openNew() {
    setForm({
      order_no: `SO-${new Date().toISOString().slice(0, 7)}-001`,
      customer: '', product_code: '', quantity: 1, price: 0, delivery_date: '', remark: '',
    })
    setShowNew(true)
  }

  async function createOrder() {
    if (!form.order_no || !form.customer || !form.product_code || !form.quantity) {
      return toast('必填项未完成', 'error')
    }
    try {
      await api.post('/sales-orders', form)
      setShowNew(false)
      toast('订单已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function cancel(so) {
    if (!confirm(`取消订单 ${so.order_no}？\n` + (so.status === '生产中' ? '工单尚未领料，取消将自动关闭工单；若在制缺料已下单，会列出在途采购单需采购核对。' : ''))) return
    try {
      const r = await api.post(`/sales-orders/${so.order_no}/cancel`)
      const extra = r.ordered_shortages?.length ? `\n需采购核对在途缺料：${r.ordered_shortages.map((x) => `${x.sku}×${x.quantity}（${x.purchase_order_no}）`).join('；')}` : ''
      toast(`订单 ${so.order_no} 已取消${extra}`, r.ordered_shortages?.length ? 'info' : 'success')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function produce(so) {
    try {
      const r = await api.post(`/sales-orders/${so.order_no}/produce?line=SMT-1`)
      setPickResult({ mo: r.production_order, shortages: r.shortages || [] })
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>销售</h2>
        </div>
      </div>

      <div className="tabs">
        {[
          { key: 'orders', name: '销售订单' },
          { key: 'customers', name: '客户档案' },
          { key: 'quotes', name: '报价测算' },
        ].map((t) => (
          <button
            key={t.key} type="button"
            className={`tab ${tab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >{t.name}</button>
        ))}
      </div>

      {tab === 'orders' && (
        <>
          <div className="toolbar">
            <Select  style={{ width: 140 }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">全部状态</option>
              <option>待排产</option><option>生产中</option><option>已完工</option><option>已发货</option><option>已取消</option>
            </Select>
            <GlassButton variant="primary" onClick={openNew}>＋ 新建订单</GlassButton>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>订单号</th><th>客户</th><th>产品</th><th className="num">数量</th>
                  <th className="num">单价</th><th className="num">金额</th>
                  <th>交期</th><th>生产进度</th><th>状态</th><th>操作</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((so) => (
                  <tr key={so.id}>
                    <td><strong className="mono">{so.order_no}</strong></td>
                    <td>{so.customer}</td>
                    <td>{so.product_name}</td>
                    <td className="num">{so.quantity.toLocaleString()}</td>
                    <td className="num">{so.price ? '¥' + so.price.toFixed(2) : '—'}</td>
                    <td className="num">
                      <strong>{so.quantity * so.price ? '¥' + (so.quantity * so.price).toLocaleString() : '—'}</strong>
                    </td>
                    <td className="mono" style={{ color: 'var(--text-dim)' }}>
                      {so.delivery_date || '—'}
                      {so.risk && so.risk !== '正常' && (
                        <span className={`badge ${so.risk === '逾期' ? 'b-red' : 'b-amber'}`} style={{ marginLeft: 6 }}>
                          {so.risk}
                        </span>
                      )}
                    </td>
                    <td>
                      {so.work_order_no ? (
                        <div title={`${so.produced} / ${so.quantity}`}>
                          <span className="progress"><i style={{ width: so.progress + '%' }} /></span>
                          <span className="num" style={{ fontSize: 12, color: 'var(--text-dim)' }}>{so.progress}%</span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>未排产</span>
                      )}
                    </td>
                    <td><span className={`badge ${badgeClass(so.status)}`}><span className="dot" />{so.status}</span></td>
                    <td>
                      {/* 只有「待排产」的订单还没有工单：工单号由订单号派生，重复生成会撞唯一约束 */}
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {so.status === '待排产' && (
                          <GlassButton size="sm" onClick={() => produce(so)}>生成工单</GlassButton>
                        )}
                        {['待排产', '生产中'].includes(so.status) && (
                          <GlassButton size="sm" variant="danger" onClick={() => cancel(so)}>取消订单</GlassButton>
                        )}
                        {!['待排产', '生产中'].includes(so.status) && (
                          <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {orders.length === 0 && <div className="empty"><b>暂无订单</b>点击「＋ 新建订单」创建</div>}
          </div>
        </>
      )}

      {tab === 'customers' && <Customers />}
      {tab === 'quotes' && <Quotes />}

      {/* 新建订单 */}
      {showNew && (
        <div className="modal-overlay" onClick={() => setShowNew(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>新建销售订单</h3>
            <div className="form-grid">
              <div className="field">
                <label>订单号 *</label>
                <input className="input" value={form.order_no} onChange={(e) => set('order_no', e.target.value)} placeholder="SO-2026-001" />
              </div>
              <div className="field">
                <label>客户 *</label>
                <input className="input" value={form.customer} onChange={(e) => set('customer', e.target.value)} placeholder="客户名称" />
              </div>
              <div className="field">
                <label>产品 *</label>
                <Select  value={form.product_code} onChange={(e) => set('product_code', e.target.value)}>
                  <option value="" disabled>选择产品</option>
                  {prods.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>数量 *</label>
                <input className="input" type="number" value={form.quantity} onChange={(e) => set('quantity', Number(e.target.value))} />
              </div>
              <div className="field">
                <label>单价 (¥)</label>
                <input className="input" type="number" step="0.01" value={form.price} onChange={(e) => set('price', Number(e.target.value))} />
              </div>
              <div className="field">
                <label>交期</label>
                <input className="input" value={form.delivery_date} onChange={(e) => set('delivery_date', e.target.value)} placeholder="2026-12-30" />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>备注</label>
                <input className="input" value={form.remark} onChange={(e) => set('remark', e.target.value)} />
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShowNew(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={createOrder}>保存</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 生成工单结果 */}
      {pickResult && (
        <div className="modal-overlay" onClick={() => setPickResult(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>已生成工单 <span className="mono">{pickResult.mo}</span></h3>
            <p style={{ color: 'var(--text-dim)', fontSize: 13, margin: '0 0 14px', lineHeight: 1.6 }}>
              工单已创建，销售订单进入「生产中」。领料需到「仓库 → 生产领料」提交申请。
            </p>
            {pickResult.shortages.length > 0 ? (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--warn)', marginBottom: 8 }}>
                  缺料预警（尚未扣库存）
                </div>
                <div className="table-wrap" style={{ maxHeight: 240 }}>
                  <table>
                    <thead><tr><th>物料</th><th className="num">需求</th><th className="num">现有</th><th className="num">缺口</th></tr></thead>
                    <tbody>
                      {pickResult.shortages.map((s, i) => (
                        <tr key={i}>
                          <td><strong className="mono">{s.material}</strong></td>
                          <td className="num">{Math.ceil(s.need).toLocaleString()}</td>
                          <td className="num">{Math.floor(s.available).toLocaleString()}</td>
                          <td className="num" style={{ color: 'var(--bad)', fontWeight: 800 }}>
                            {Math.ceil(s.short).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 10 }}>
                  到「采购」补料入库后，再到「仓库 → 生产领料」申请领料。
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--good)', fontWeight: 700 }}>
                库存充足，可到「仓库 → 生产领料」申请领料
              </div>
            )}
            <div className="modal-foot">
              <GlassButton variant="primary" onClick={() => setPickResult(null)}>知道了</GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ───────── 客户档案（由销售订单聚合） ───────── */
function Customers() {
  const [orders] = useApi(() => api.get('/sales-orders'))
  const map = {}
  for (const o of orders || []) {
    if (!map[o.customer]) map[o.customer] = { name: o.customer, count: 0, total: 0 }
    map[o.customer].count += 1
    map[o.customer].total += o.quantity
  }
  const list = Object.values(map)

  return (
    <>
      <div className="section-title" style={{ marginTop: 0 }}>客户档案（来自销售订单）</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>客户</th><th className="num">订单数</th><th className="num">累计数量</th></tr></thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.name}>
                <td style={{ fontWeight: 600 }}>{c.name}</td>
                <td className="num">{c.count}</td>
                <td className="num">{c.total.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty">暂无客户（来自销售订单）</div>}
      </div>
    </>
  )
}

/* ───────── 报价测算：物料 + 人工 + 良率 + 损耗 ─────────
   公式与 docs/api-contract-v2.md 保持一致（含中间值取 2 位小数的约定）：
     物料成本 = Σ(BOM 用量 × 物料单价)
     成本小计 = 物料成本 + 人工成本
     良率折算 = round2(成本小计 ÷ 良率)
     最终单价 = round2(良率折算 × (1 + 损耗率))
   算例：12.50 + 3.00 = 15.50 → ÷95% = 16.32 → ×1.02 = 16.65。 */

const QUOTE_DEFAULTS = { labor_cost: 3, yield_rate: 95, loss_rate: 2 }
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export function calcQuote({ material_cost, labor_cost, yield_rate, loss_rate }) {
  const material = Number(material_cost) || 0
  const labor = Number(labor_cost) || 0
  const yieldPct = Number(yield_rate)
  const lossPct = Number(loss_rate)
  const subtotal = round2(material + labor)
  const adjusted = yieldPct > 0 && yieldPct <= 100
    ? round2(subtotal / (yieldPct / 100))
    : null
  const finalPrice = adjusted == null || !Number.isFinite(lossPct)
    ? null
    : round2(adjusted * (1 + lossPct / 100))
  return {
    material_cost: material,
    labor_cost: labor,
    subtotal,
    yield_rate: yieldPct,
    loss_rate: lossPct,
    adjusted_cost: adjusted,
    final_price: finalPrice,
  }
}

const quoteKey = (code) => `erp_quote_params:${code}`

function loadQuoteParams(code) {
  try {
    const saved = JSON.parse(localStorage.getItem(quoteKey(code)) || 'null')
    if (!saved) return { ...QUOTE_DEFAULTS }
    return {
      labor_cost: Number(saved.labor_cost ?? QUOTE_DEFAULTS.labor_cost),
      yield_rate: Number(saved.yield_rate ?? QUOTE_DEFAULTS.yield_rate),
      loss_rate: Number(saved.loss_rate ?? QUOTE_DEFAULTS.loss_rate),
    }
  } catch {
    return { ...QUOTE_DEFAULTS }
  }
}

function Quotes() {
  const [prods] = useApi(() => api.get('/products'))
  const [code, setCode] = useState('')
  const [params, setParams] = useState(QUOTE_DEFAULTS)
  const [product, setProduct] = useState(null)
  const [bomRows, setBomRows] = useState([])
  const [materialCost, setMaterialCost] = useState(null)
  const [reloadSeq, setReloadSeq] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadErr, setLoadErr] = useState('')
  const [backend, setBackend] = useState('unknown') // unknown | ok | missing | error
  const [backendQuote, setBackendQuote] = useState(null)
  const backendDown = useRef(false)

  // 选中产品后加载 BOM 与最新物料单价，并按产品恢复上次报价参数
  useEffect(() => {
    if (!code) {
      setProduct(null)
      setBomRows([])
      setMaterialCost(null)
      setLoadErr('')
      setBackend('unknown')
      setBackendQuote(null)
      backendDown.current = false
      return
    }
    setParams(loadQuoteParams(code))
    setProduct(null)
    setMaterialCost(null)
    setBomRows([])
    setBackend('unknown')
    setBackendQuote(null)
    backendDown.current = false
    let alive = true
    ;(async () => {
      setLoading(true)
      setLoadErr('')
      try {
        const [p, mats] = await Promise.all([api.get('/products/' + code), api.get('/inventory')])
        const priceOf = Object.fromEntries((mats || []).map((m) => [m.sku, m.unit_price || 0]))
        let cost = 0
        const rows = (p.bom || []).map((b) => {
          const unit = priceOf[b.sku] || 0
          const line = round2((b.quantity || 0) * unit)
          cost += line
          return { sku: b.sku, name: b.name, quantity: b.quantity, unit_price: unit, line_total: line }
        })
        if (!alive) return
        setProduct(p)
        setBomRows(rows)
        setMaterialCost(round2(cost))
      } catch (e) {
        if (alive) setLoadErr(e.message || '加载产品 BOM 失败')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [code, reloadSeq])

  // 后端 /quotes/preview 存在则以后端结果为准；404/网络错误只静默降级一次，不 toast
  useEffect(() => {
    if (!code || materialCost == null || backendDown.current) return
    const local = calcQuote({ material_cost: materialCost, ...params })
    if (local.final_price == null) return
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const r = await api.post('/quotes/preview', {
          product_code: code,
          material_cost: local.material_cost,
          labor_cost: local.labor_cost,
          yield_rate: local.yield_rate,
          loss_rate: local.loss_rate,
        })
        if (!alive) return
        setBackend('ok')
        setBackendQuote(r && typeof r === 'object' ? r : null)
      } catch (e) {
        if (!alive || e.status === 401) return
        // 失败后不再重试，保持本地计算；区分「未实现」与其他错误用于文案
        backendDown.current = true
        setBackend(isMissingEndpoint(e) ? 'missing' : 'error')
        setBackendQuote(null)
      }
    }, 400)
    return () => { alive = false; clearTimeout(timer) }
  }, [code, materialCost, params])

  const local = materialCost == null ? null : calcQuote({ material_cost: materialCost, ...params })
  const shown = local && backend === 'ok' && backendQuote?.final_price != null
    ? { ...local, final_price: Number(backendQuote.final_price) }
    : local
  const example = calcQuote({ material_cost: 12.5, ...QUOTE_DEFAULTS })

  function setParam(k, v) {
    const next = { ...params, [k]: v === '' ? '' : Number(v) }
    setParams(next)
    if (code) {
      try { localStorage.setItem(quoteKey(code), JSON.stringify(next)) } catch { /* 隐私模式忽略 */ }
    }
  }

  async function refresh() {
    if (!code) return
    setReloadSeq((n) => n + 1)
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Select style={{ maxWidth: 320 }} value={code} onChange={(e) => setCode(e.target.value)}>
            <option value="">请选择产品</option>
            {(prods || []).map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
          </Select>
          <GlassButton onClick={refresh} disabled={!code}>刷新 BOM 与单价</GlassButton>
          <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
            人工 / 良率 / 损耗按产品记忆在本机浏览器
          </span>
        </div>
      </div>

      {loading && <div className="notice" style={{ marginBottom: 14 }}>正在加载 BOM 与物料单价…</div>}

      {loadErr && (
        <div className="notice is-warn" style={{ marginBottom: 14 }}>
          加载失败：{loadErr}
        </div>
      )}

      {!code && (
        <div className="empty">
          <b>选择产品后自动计算报价</b>
          物料成本按 BOM 用量 × 物料单价汇总，再叠加人工、良率与损耗
        </div>
      )}

      {code && product && shown && (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="row-between" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
              <div>
                <strong>{product.code} · {product.name}</strong>
                <span style={{ color: 'var(--text-faint)', fontSize: 12, marginLeft: 8 }}>
                  BOM {product.bom_version || '—'} · {bomRows.length} 行
                </span>
              </div>
              <span className={`badge ${backend === 'ok' ? 'b-green' : 'b-blue'}`}>
                <span className="dot" />
                {backend === 'ok' ? '后端预览' : '本地计算'}
              </span>
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <div className="field">
                <label>人工成本 (¥)</label>
                <input
                  className="input" type="number" min="0" step="0.01" value={params.labor_cost}
                  onChange={(e) => setParam('labor_cost', e.target.value)}
                />
              </div>
              <div className="field">
                <label>良率 (%)</label>
                <input
                  className="input" type="number" min="1" max="100" step="0.1" value={params.yield_rate}
                  onChange={(e) => setParam('yield_rate', e.target.value)}
                />
                {!(Number(params.yield_rate) > 0 && Number(params.yield_rate) <= 100) && (
                  <span style={{ fontSize: 11.5, color: 'var(--bad)', fontWeight: 600 }}>良率需在 0–100% 之间</span>
                )}
              </div>
              <div className="field">
                <label>损耗率 (%)</label>
                <input
                  className="input" type="number" min="0" step="0.1" value={params.loss_rate}
                  onChange={(e) => setParam('loss_rate', e.target.value)}
                />
              </div>
            </div>

            <div className="section-title">成本明细</div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>项目</th><th className="num">金额 (¥)</th><th>说明</th></tr>
                </thead>
                <tbody>
                  <tr>
                    <td>物料成本</td>
                    <td className="num">{shown.material_cost.toFixed(2)}</td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>Σ(BOM 用量 × 物料单价)</td>
                  </tr>
                  <tr>
                    <td>人工成本</td>
                    <td className="num">{shown.labor_cost.toFixed(2)}</td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>按产品记忆的本机参数</td>
                  </tr>
                  <tr>
                    <td><b>成本小计</b></td>
                    <td className="num"><b>{shown.subtotal.toFixed(2)}</b></td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>物料 + 人工</td>
                  </tr>
                  <tr>
                    <td>良率折算</td>
                    <td className="num">{shown.adjusted_cost == null ? '—' : shown.adjusted_cost.toFixed(2)}</td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>
                      成本小计 ÷ {Number(shown.yield_rate) || 0}%（中间值取 2 位小数）
                    </td>
                  </tr>
                  <tr>
                    <td>损耗率</td>
                    <td className="num">{Number(shown.loss_rate) || 0}%</td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>良率折算 × (1 + 损耗率)</td>
                  </tr>
                  <tr>
                    <td><b>最终单价</b></td>
                    <td className="num" style={{ color: 'var(--good)', fontWeight: 800 }}>
                      {shown.final_price == null ? '—' : '¥' + shown.final_price.toFixed(2)}
                    </td>
                    <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>
                      {backend === 'ok' ? '以后端 /quotes/preview 为准' : '本地公式计算，可直接复核'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {backend === 'missing' && (
              <div className="notice" style={{ marginTop: 12 }}>
                后端 <span className="mono">POST /api/v1/quotes/preview</span> 暂未提供，
                当前使用本地公式计算；接口上线后会自动切换为后端预览。
              </div>
            )}
            {backend === 'error' && (
              <div className="notice is-warn" style={{ marginTop: 12 }}>
                后端报价预览调用失败，已回退本地公式计算；可点击「刷新 BOM 与单价」重试。
              </div>
            )}

            <details style={{ marginTop: 14 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--text-dim)', fontWeight: 700 }}>
                物料成本明细（BOM × 单价）
              </summary>
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table>
                  <thead>
                    <tr><th>物料</th><th>名称</th><th className="num">用量</th><th className="num">单价</th><th className="num">小计</th></tr>
                  </thead>
                  <tbody>
                    {bomRows.map((r) => (
                      <tr key={r.sku}>
                        <td><strong className="mono">{r.sku}</strong></td>
                        <td>{r.name}</td>
                        <td className="num">{Number(r.quantity).toLocaleString()}</td>
                        <td className="num">¥{r.unit_price.toFixed(2)}</td>
                        <td className="num">¥{r.line_total.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bomRows.length === 0 && <div className="empty">该产品没有 BOM 行</div>}
              </div>
            </details>
          </div>
        </>
      )}

      <details className="card" open={!code}>
        <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 800 }}>
          报价公式与可复核算例
        </summary>
        <div style={{ fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 2, marginTop: 10 }}>
          <div className="mono">物料成本 = Σ(BOM 用量 × 物料单价)</div>
          <div className="mono">成本小计 = 物料成本 + 人工成本</div>
          <div className="mono">良率折算 = round2(成本小计 ÷ 良率)</div>
          <div className="mono">最终单价 = round2(良率折算 × (1 + 损耗率))</div>
          <div style={{ marginTop: 8 }}>
            算例：物料 {example.material_cost.toFixed(2)} + 人工 {example.labor_cost.toFixed(2)} ={' '}
            <b>{example.subtotal.toFixed(2)}</b>；良率 {example.yield_rate}% →{' '}
            <b>{example.adjusted_cost.toFixed(2)}</b>；损耗 {example.loss_rate}% →{' '}
            <b style={{ color: 'var(--good)' }}>{example.final_price.toFixed(2)}</b>。
          </div>
          <div style={{ color: 'var(--text-faint)', marginTop: 4 }}>
            注意：良率折算先取 2 位小数再计损耗，才能与算例 16.65 完全一致。
          </div>
        </div>
      </details>
    </>
  )
}
