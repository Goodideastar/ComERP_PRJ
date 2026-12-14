import { useState } from 'react'
import { api, toast, badgeClass } from '../api'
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

/* ───────── 报价测算 ───────── */
function Quotes() {
  const [prods] = useApi(() => api.get('/products'))
  const [code, setCode] = useState('')
  const [quote, setQuote] = useState(null)

  async function calc() {
    if (!code) return toast('请先选择产品', 'error')
    try {
      const p = await api.get('/products/' + code)
      const mats = await api.get('/inventory')
      let cost = 0
      for (const b of p.bom) {
        const m = mats.find((x) => x.sku === b.sku)
        cost += b.quantity * (m?.unit_price || 0)
      }
      setQuote({ product: `${p.code} · ${p.name}`, material_cost: cost, margin: 1.3 })
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Select  style={{ maxWidth: 320 }} value={code} onChange={(e) => setCode(e.target.value)}>
            <option value="">请选择产品</option>
            {(prods || []).map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
          </Select>
          <GlassButton variant="primary" onClick={calc}>计算报价</GlassButton>
        </div>
      </div>

      {quote ? (
        <div className="card">
          <div className="form-grid">
            <div className="field"><label>产品</label><input className="input" value={quote.product} disabled /></div>
            <div className="field">
              <label>物料成本 (估)</label>
              <input className="input" value={'¥' + quote.material_cost.toFixed(4)} disabled />
            </div>
            <div className="field">
              <label>加价系数</label>
              <input
                className="input" type="number" step="0.1" value={quote.margin}
                onChange={(e) => setQuote((q) => ({ ...q, margin: Number(e.target.value) }))}
              />
            </div>
            <div className="field">
              <label>建议单价</label>
              <input
                className="input" disabled style={{ color: 'var(--good)', fontWeight: 700 }}
                value={'¥' + (quote.material_cost * quote.margin).toFixed(4)}
              />
            </div>
          </div>
          <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-dim)' }}>
            估算方式：Σ(BOM 用量 × 最新采购价) × 加价系数。人工、良率、损耗未计入，正式报价请结合经验系数。
          </div>
        </div>
      ) : (
        <div className="empty">选择产品后点击「计算报价」</div>
      )}
    </>
  )
}
