import { useState } from 'react'
import { api, toast, badgeClass } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'
import Tabs from '../components/Tabs.jsx'

const emptyRow = () => ({ sku: '', quantity: 1, unit_price: 0 })

const SOURCE_BADGE = { 缺料补货: 'b-amber', 备库: 'b-blue', 项目: 'b-violet', 手工: 'b-dim' }

/** 缺料需求：按供应商分组，勾选后一键生成采购单 */
function ShortageTab({ onOrdered }) {
  const [data, reload] = useApi(() => api.get('/shortages'))
  const [sel, setSel] = useState({})
  const [expected, setExpected] = useState('')
  const groups = data || []
  const ids = Object.keys(sel).filter((k) => sel[k]).map(Number)
  const total = groups.reduce((s, g) => s + g.items.length, 0)

  const toggle = (id) => setSel((s) => ({ ...s, [id]: !s[id] }))
  const toggleGroup = (g, on) => {
    const next = { ...sel }
    g.items.forEach((it) => it.ids.forEach((id) => { next[id] = on }))
    setSel(next)
  }

  async function order() {
    if (!ids.length) return toast('请先勾选要下单的缺料', 'error')
    try {
      const r = await api.post('/purchase-orders/from-shortages', {
        shortage_ids: ids, expected_date: expected,
      })
      toast(`已生成 ${r.created.length} 张采购单：${r.created.map((p) => p.order_no).join('、')}`
        + (r.skipped?.length ? `；跳过未指定供应商：${r.skipped.join('、')}` : ''))
      setSel({})
      reload()
      onOrdered()
    } catch (e) { toast(e.message, 'error') }
  }

  if (total === 0) {
    return (
      <div className="table-wrap">
        <div className="empty"><b>当前没有缺料需求</b>生成工单或提交领料时发现的缺口会自动汇总到这里</div>
      </div>
    )
  }

  return (
    <>
      <div className="toolbar">
        <span style={{ fontSize: 12.5, color: 'var(--text-dim)', fontWeight: 600 }}>
          共 {total} 项缺料 · 已选 {ids.length} 条记录
        </span>
        <input
          className="input" style={{ width: 170 }} placeholder="预计到货日 2026-12-20"
          value={expected} onChange={(e) => setExpected(e.target.value)}
        />
        <GlassButton variant="primary" onClick={order} disabled={!ids.length}>
          一键生成采购单
        </GlassButton>
      </div>

      {groups.map((g) => (
        <div key={g.supplier_name} className="card" style={{ marginBottom: 14 }}>
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div style={{ fontWeight: 800, fontSize: 14 }}>
              {g.supplier_name}
              <span className="mono" style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-faint)' }}>
                {g.supplier_code || '未指定供应商'}
              </span>
            </div>
            <GlassButton size="sm" onClick={() => toggleGroup(g, true)}>全选本组</GlassButton>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }} />
                  <th>物料编码</th><th>名称</th>
                  <th className="num">缺口</th><th className="num">现有库存</th>
                  <th>用于</th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((it) => {
                  const on = it.ids.every((id) => sel[id])
                  return (
                    <tr key={it.sku}>
                      <td>
                        <input
                          type="checkbox" checked={on} style={{ accentColor: 'var(--accent)' }}
                          onChange={() => it.ids.forEach(toggle)}
                        />
                      </td>
                      <td><strong className="mono">{it.sku}</strong></td>
                      <td>{it.name}</td>
                      <td className="num" style={{ color: 'var(--bad)', fontWeight: 800 }}>
                        {it.short.toLocaleString()} {it.unit}
                      </td>
                      <td className="num">{it.stock.toLocaleString()}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-dim)' }}>{it.refs.join('、')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  )
}

export default function Purchase() {
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'orders')
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState({
    order_no: '', supplier_code: '', remark: '', source: '手工',
    related_order_no: '', expected_date: '', items: [],
  })
  const [recvPo, setRecvPo] = useState(null)
  const [recvQty, setRecvQty] = useState({})
  const [detailPo, setDetailPo] = useState(null)

  const [data, reload] = useApi(async () => {
    const [pos, sups, mats, shortages] = await Promise.all([
      api.get('/purchase-orders'),
      api.get('/suppliers'),
      api.get('/materials'),
      api.get('/shortages').catch(() => []),
    ])
    return { pos, sups, mats, shortages }
  })

  const pos = data?.pos || []
  const sups = data?.sups || []
  const mats = data?.mats || []
  const shortageCount = (data?.shortages || []).reduce((s, g) => s + g.items.length, 0)

  function recvPct(po) {
    const total = po.items.reduce((s, i) => s + i.qty, 0)
    const recv = po.items.reduce((s, i) => s + i.received, 0)
    return total ? Math.round((recv / total) * 100) : 0
  }

  function openNew() {
    setForm({
      order_no: `PO-${new Date().getFullYear()}-${String(Date.now() % 10000)}`,
      supplier_code: '', remark: '', source: '手工', related_order_no: '', expected_date: '',
      items: [],
    })
    setShowNew(true)
  }

  const setRow = (i, k, v) =>
    setForm((f) => ({ ...f, items: f.items.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)) }))

  async function create() {
    if (!form.order_no || !form.supplier_code || form.items.length === 0) {
      return toast('单号、供应商和明细必填', 'error')
    }
    try {
      await api.post('/purchase-orders', {
        order_no: form.order_no,
        supplier_code: form.supplier_code,
        remark: form.remark,
        source: form.source,
        related_order_no: form.related_order_no,
        expected_date: form.expected_date,
        items: form.items.filter((r) => r.sku),
      })
      setShowNew(false)
      toast('采购单已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  function openReceive(po) {
    const q = {}
    po.items.forEach((it) => { q[it.sku] = it.qty - it.received > 0 ? Math.round(it.qty - it.received) : null })
    setRecvQty(q)
    setRecvPo(po)
  }

  async function receive(it) {
    try {
      const r = await api.post(`/purchase-orders/${recvPo.order_no}/receive`, {
        sku: it.sku,
        quantity: Number(recvQty[it.sku]),
      })
      // 收货是提交审核申请，库存要等「仓库 → 进出审核」通过后才增加
      toast(`${it.sku} 收货申请 ${r.approval_no} 已提交，待仓库审核`)
      setRecvQty((q) => ({ ...q, [it.sku]: null }))
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function openDetail(po) {
    try { setDetailPo(await api.get(`/purchase-orders/${po.order_no}`)) }
    catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>采购订单</h2>
        </div>
        <div className="actions">
          {tab === 'orders' && (
            <GlassButton variant="primary" onClick={openNew}>＋ 新建采购单</GlassButton>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'orders', name: '采购单' },
          { key: 'shortage', name: '缺料需求', count: shortageCount },
        ]}
      />

      {tab === 'shortage' && <ShortageTab onOrdered={reload} />}

      {tab === 'orders' && (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>单号</th><th>供应商</th><th>来源</th><th>关联单号</th><th>明细</th>
              <th>收货进度</th><th>状态</th><th>创建时间</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {pos.map((po) => (
              <tr key={po.id}>
                <td><strong className="mono">{po.order_no}</strong></td>
                <td>{po.supplier}</td>
                <td>
                  <span className={`badge ${SOURCE_BADGE[po.source] || 'b-dim'}`}>{po.source || '手工'}</span>
                </td>
                <td className="mono" style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                  {po.related_order_no || '—'}
                </td>
                <td style={{ color: 'var(--text-dim)', fontSize: 12 }}>{po.items.length} 项物料</td>
                <td>
                  <span className="progress"><i style={{ width: recvPct(po) + '%' }} /></span>
                  <span className="num" style={{ fontSize: 12, color: 'var(--text-dim)' }}>{recvPct(po)}%</span>
                </td>
                <td><span className={`badge ${badgeClass(po.status)}`}><span className="dot" />{po.status}</span></td>
                <td className="mono" style={{ color: 'var(--text-faint)', fontSize: 12 }}>{po.created_at}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    {po.status !== '已入库' && (
                      <GlassButton size="sm" onClick={() => openReceive(po)}>收货</GlassButton>
                    )}
                    <GlassButton size="sm" onClick={() => openDetail(po)}>明细</GlassButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {pos.length === 0 && <div className="empty"><b>暂无采购单</b>缺料预警出现时在此补料</div>}
      </div>
      )}

      {/* 新建采购单 */}
      {showNew && (
        <div className="modal-overlay" onClick={() => setShowNew(false)}>
          <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <h3>新建采购单</h3>
            <div className="form-grid">
              <div className="field">
                <label>单号 *</label>
                <input
                  className="input" value={form.order_no} placeholder="PO-1001"
                  onChange={(e) => setForm((f) => ({ ...f, order_no: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>供应商 *</label>
                <Select
                   value={form.supplier_code}
                  onChange={(e) => setForm((f) => ({ ...f, supplier_code: e.target.value }))}
                >
                  <option value="" disabled>选择供应商</option>
                  {sups.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>来源</label>
                <Select
                  value={form.source}
                  onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
                >
                  <option>手工</option><option>备库</option><option>项目</option>
                </Select>
              </div>
              <div className="field">
                <label>预计到货日</label>
                <input
                  className="input" value={form.expected_date} placeholder="2026-12-20"
                  onChange={(e) => setForm((f) => ({ ...f, expected_date: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>关联工单 / 项目</label>
                <input
                  className="input" value={form.related_order_no} placeholder="MO-SO-2026-001（可不填）"
                  onChange={(e) => setForm((f) => ({ ...f, related_order_no: e.target.value }))}
                />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>备注</label>
                <input
                  className="input" value={form.remark}
                  onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-dim)' }}>物料明细</label>
                <GlassButton
                  size="sm"
                  onClick={() => setForm((f) => ({ ...f, items: [...f.items, emptyRow()] }))}
                >＋ 加一行</GlassButton>
              </div>
              {form.items.map((row, i) => (
                <div
                  key={i}
                  style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr 1fr 30px', gap: 8, marginBottom: 8 }}
                >
                  <Select  value={row.sku} onChange={(e) => setRow(i, 'sku', e.target.value)}>
                    <option value="" disabled>选择物料</option>
                    {mats.map((m) => <option key={m.sku} value={m.sku}>{m.sku} · {m.name}</option>)}
                  </Select>
                  <input
                    className="input" type="number" placeholder="数量" value={row.quantity}
                    onChange={(e) => setRow(i, 'quantity', Number(e.target.value))}
                  />
                  <input
                    className="input" type="number" step="0.0001" placeholder="单价 ¥" value={row.unit_price}
                    onChange={(e) => setRow(i, 'unit_price', Number(e.target.value))}
                  />
                  <GlassButton
                    variant="danger" size="sm"
                    onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))}
                  >✕</GlassButton>
                </div>
              ))}
              {form.items.length === 0 && (
                <div style={{ color: 'var(--text-faint)', fontSize: 13, padding: '10px 0' }}>暂无明细行</div>
              )}
            </div>

            <div className="modal-foot">
              <GlassButton onClick={() => setShowNew(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={create}>保存</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 收货申请 */}
      {recvPo && (
        <div className="modal-overlay" onClick={() => setRecvPo(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>收货申请 · <span className="mono">{recvPo.order_no}</span></h3>
            {recvPo.items.map((it) => (
              <div
                key={it.sku}
                style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 72px', gap: 8, alignItems: 'center', marginBottom: 10, fontSize: 13 }}
              >
                <div>
                  <div className="mono" style={{ fontWeight: 700 }}>{it.sku}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                    {it.name} · 已收 <span className="num">{Math.round(it.received).toLocaleString()}</span>/
                    <span className="num">{Math.round(it.qty).toLocaleString()}</span>
                  </div>
                </div>
                <input
                  className="input" type="number" min="0"
                  value={recvQty[it.sku] ?? ''}
                  placeholder={'本次 ' + Math.round(it.qty - it.received)}
                  onChange={(e) => setRecvQty((q) => ({ ...q, [it.sku]: e.target.value }))}
                />
                {it.received < it.qty ? (
                  <GlassButton
                    variant="primary" size="sm" disabled={!recvQty[it.sku]}
                    onClick={() => receive(it)}
                  >申请</GlassButton>
                ) : (
                  <span style={{ color: 'var(--good)', fontSize: 12, fontWeight: 700 }}>✓ 完成</span>
                )}
              </div>
            ))}
            <div className="row-between" style={{ marginTop: 14 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                提交后需在「仓库 → 进出审核」通过，库存与流水才会更新
              </span>
              <GlassButton onClick={() => { setRecvPo(null); reload() }}>完成</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 明细 */}
      {detailPo && (
        <div className="modal-overlay" onClick={() => setDetailPo(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>采购单明细 · <span className="mono">{detailPo.order_no}</span></h3>
            <div className="table-wrap" style={{ maxHeight: 300 }}>
              <table>
                <thead><tr><th>物料</th><th className="num">数量</th><th className="num">已收</th><th className="num">单价</th><th className="num">金额</th></tr></thead>
                <tbody>
                  {detailPo.items.map((it) => (
                    <tr key={it.sku}>
                      <td><strong className="mono">{it.sku}</strong></td>
                      <td className="num">{Math.round(it.qty).toLocaleString()}</td>
                      <td className="num">{Math.round(it.received).toLocaleString()}</td>
                      <td className="num">¥{it.price}</td>
                      <td className="num"><strong>¥{(it.qty * it.price).toLocaleString()}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setDetailPo(null)}>关闭</GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
