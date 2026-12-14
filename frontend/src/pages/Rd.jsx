import { useState } from 'react'
import { api, toast } from '../api'
import { useApi } from '../useApi'
import Tabs from '../components/Tabs.jsx'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

export default function Rd() {
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'ecn')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>研发</h2>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'ecn', name: 'ECN 工程变更' },
          { key: 'npi', name: '试产打样' },
        ]}
      />

      {tab === 'ecn' ? <EcnTab /> : <NpiTab />}
    </div>
  )
}

/* ───────────────────────── ECN ───────────────────────── */

const CHANGE_BADGE = { 新增: 'b-green', 修改: 'b-amber', 删除: 'b-red', 不变: 'b-dim' }
const statusClass = (s) => (s === '已生效' ? 'b-green' : s === '已驳回' ? 'b-red' : 'b-amber')

function EcnTab() {
  const [status, setStatus] = useState('')
  const [show, setShow] = useState(false)
  const [form, setForm] = useState({ product_id: '', reason: '', items: [] })
  const [rejecting, setRejecting] = useState(null)
  const [reason, setReason] = useState('')
  const [impact, setImpact] = useState(null)

  const [list, reload] = useApi(
    () => api.get('/rd/ecns' + (status ? '?status=' + encodeURIComponent(status) : '')),
    [status],
  )
  const [prods] = useApi(() => api.get('/products'))
  const [mats] = useApi(() => api.get('/materials'))
  const rows = list || []

  // 选产品后把当前 BOM 灌进表单作为改动起点
  function pickProduct(id) {
    const p = (prods || []).find((x) => String(x.id) === String(id))
    setForm({
      product_id: id,
      reason: '',
      items: p ? p.bom.map((b) => ({ sku: b.sku, quantity: b.quantity, location: b.location || '' })) : [],
    })
  }

  const setRow = (i, k, v) =>
    setForm((f) => ({ ...f, items: f.items.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)) }))

  async function submit() {
    if (!form.product_id) return toast('请选择产品', 'error')
    if (form.items.length === 0) return toast('BOM 不能为空', 'error')
    if (form.items.some((r) => !r.sku)) return toast('有未选择物料的行', 'error')
    try {
      const r = await api.post('/rd/ecns', {
        product_id: Number(form.product_id),
        reason: form.reason,
        items: form.items.map((r) => ({ sku: r.sku, quantity: Number(r.quantity) || 0, location: r.location })),
      })
      toast(`ECN ${r.ecn_no} 已提交，待审核`)
      setShow(false)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  // 审核前先看影响分析：哪些在制工单会跟着变、哪些会过时
  async function openImpact(e) {
    try { setImpact(await api.get(`/rd/ecns/${e.ecn_no}/impact`)) }
    catch (err) { toast(err.message, 'error') }
  }

  async function approve(e) {
    try {
      await api.post(`/rd/ecns/${e.ecn_no}/approve`)
      toast(`${e.ecn_no} 已生效，${e.product_code} 的 BOM 已更新并升版`)
      setImpact(null)
      reload()
    } catch (err) { toast(err.message, 'error') }
  }

  async function confirmReject() {
    try {
      await api.post(`/rd/ecns/${rejecting.ecn_no}/reject`, { reason })
      toast('已驳回，BOM 未变动')
      setRejecting(null)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <Select  style={{ width: 130 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">全部状态</option>
          <option>待审核</option><option>已生效</option><option>已驳回</option>
        </Select>
        <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        <span style={{ flex: 1 }} />
        <GlassButton
          variant="primary"
          onClick={() => { setForm({ product_id: '', reason: '', items: [] }); setShow(true) }}
        >＋ 新建 ECN</GlassButton>
      </div>

      {rows.length === 0 && <div className="empty"><b>还没有 ECN</b>需要改产品 BOM 时新建一张变更单</div>}

      {rows.map((e) => (
        <div className="card" key={e.ecn_no} style={{ marginBottom: 12 }}>
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <strong className="mono" style={{ fontSize: 14 }}>{e.ecn_no}</strong>
              <span className="badge b-blue"><span className="dot" />{e.product_code} · {e.product_name}</span>
            </div>
            <div className="row">
              <span className={`badge ${statusClass(e.status)}`}><span className="dot" />{e.status}</span>
              <GlassButton size="sm" onClick={() => openImpact(e)}>影响分析</GlassButton>
              {e.status === '待审核' && (
                <>
                  <GlassButton variant="primary" size="sm" onClick={() => openImpact(e)}>通过</GlassButton>
                  <GlassButton
                    variant="danger" size="sm"
                    onClick={() => { setRejecting(e); setReason('') }}
                  >驳回</GlassButton>
                </>
              )}
            </div>
          </div>

          {e.reason && (
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 8 }}>变更原因：{e.reason}</div>
          )}

          <div className="table-wrap" style={{ marginTop: 10, maxHeight: 280 }}>
            <table>
              <thead>
                <tr><th>变更</th><th>物料编码</th><th>名称</th><th className="num">原用量</th><th className="num">新用量</th><th>位号</th></tr>
              </thead>
              <tbody>
                {e.items.map((it, i) => (
                  <tr key={i}>
                    <td><span className={`badge ${CHANGE_BADGE[it.change] || ''}`}><span className="dot" />{it.change}</span></td>
                    <td><strong className="mono">{it.sku}</strong></td>
                    <td>{it.name}</td>
                    <td className="num" style={{ color: 'var(--text-faint)' }}>
                      {it.old_quantity === null ? '—' : it.old_quantity}
                    </td>
                    <td className="num" style={{ fontWeight: 700, color: it.change === '不变' ? 'var(--text-dim)' : '' }}>
                      {it.change === '删除' ? '—' : it.quantity}
                    </td>
                    <td className="mono" style={{ color: 'var(--text-dim)' }}>{it.location || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 8 }}>
            提交人 {e.submitter || '—'} · {e.created_at}
            {e.reviewer && <> · 审核人 {e.reviewer}</>}
            {e.reject_reason && <> · 驳回原因：{e.reject_reason}</>}
          </div>
        </div>
      ))}

      {/* 新建 ECN */}
      {show && (
        <div className="modal-overlay" onClick={() => setShow(false)}>
          <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <h3>新建 ECN 工程变更</h3>
            <div className="form-grid">
              <div className="field">
                <label>产品 *</label>
                <Select  value={form.product_id} onChange={(e) => pickProduct(e.target.value)}>
                  <option value="" disabled>选择产品（会载入当前 BOM 作为起点）</option>
                  {(prods || []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>变更原因</label>
                <input
                  className="input" value={form.reason} placeholder="例如：主控芯片升级 / 客户要求改阻值"
                  onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-dim)' }}>
                  变更后的 BOM（审核通过后整份替换产品 BOM）
                </label>
                <GlassButton
                  size="sm"
                  onClick={() => setForm((f) => ({ ...f, items: [...f.items, { sku: '', quantity: 1, location: '' }] }))}
                >＋ 加一行</GlassButton>
              </div>
              {form.items.map((row, i) => (
                <div
                  key={i}
                  style={{ display: 'grid', gridTemplateColumns: '1.5fr 0.8fr 1fr 30px', gap: 8, marginBottom: 8 }}
                >
                  <Select  value={row.sku} onChange={(e) => setRow(i, 'sku', e.target.value)}>
                    <option value="" disabled>选择物料</option>
                    {(mats || []).map((m) => <option key={m.sku} value={m.sku}>{m.sku} · {m.name}</option>)}
                  </Select>
                  <input
                    className="input" type="number" step="0.0001" placeholder="用量" value={row.quantity}
                    onChange={(e) => setRow(i, 'quantity', e.target.value)}
                  />
                  <input
                    className="input" placeholder="位号 R1" value={row.location}
                    onChange={(e) => setRow(i, 'location', e.target.value)}
                  />
                  <GlassButton
                    variant="danger" size="sm"
                    onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))}
                  >✕</GlassButton>
                </div>
              ))}
              {form.items.length === 0 && (
                <div style={{ color: 'var(--text-faint)', fontSize: 13, padding: '10px 0' }}>
                  {form.product_id ? '当前 BOM 为空，请手动加行' : '先选产品'}
                </div>
              )}
            </div>

            <div className="modal-foot">
              <GlassButton onClick={() => setShow(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={submit}>提交审核</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 影响分析：审核生效前预览波及范围 */}
      {impact && (
        <div className="modal-overlay" onClick={() => setImpact(null)}>
          <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <h3>影响分析 · <span className="mono">{impact.ecn_no}</span></h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>
              {impact.product_code} · {impact.product_name}　BOM 版本
              <strong className="mono" style={{ color: 'var(--text)', margin: '0 6px' }}>
                {impact.current_version} → {impact.next_version}
              </strong>
            </div>

            {impact.affected > 0 && (
              <div className="notice is-warn" style={{ marginTop: 12 }}>
                有 {impact.affected} 张在制工单<b>还没锁定 BOM</b>，生效后它们的领料口径会跟着变。
              </div>
            )}
            {impact.to_be_outdated > 0 && (
              <div className="notice" style={{ marginTop: 10 }}>
                {impact.to_be_outdated} 张工单已锁定当前版本，生效后会变成旧版 BOM——它们不受影响，继续按快照领料。
              </div>
            )}

            <div className="table-wrap" style={{ marginTop: 12, maxHeight: 220 }}>
              <table>
                <thead>
                  <tr><th>工单</th><th>状态</th><th className="num">进度</th><th>锁定 BOM</th><th>影响</th></tr>
                </thead>
                <tbody>
                  {impact.orders.map((o) => (
                    <tr key={o.order_no}>
                      <td style={{ whiteSpace: 'nowrap' }}><strong className="mono">{o.order_no}</strong></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{o.status}</td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>{o.finished}/{o.quantity}</td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{o.locked_version || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {o.will_change ? (
                          <span className="badge b-red"><span className="dot" />会跟着变</span>
                        ) : o.will_be_outdated ? (
                          <span className="badge b-amber"><span className="dot" />将过时</span>
                        ) : (
                          <span className="badge b-dim">无影响</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {impact.orders.length === 0 && (
                <div className="empty"><b>没有在制工单</b>这张 ECN 不会影响任何在产工单</div>
              )}
            </div>

            {impact.new_materials.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', marginBottom: 6 }}>
                  新引入物料（需要采购关注）
                </div>
                {impact.new_materials.map((m) => (
                  <div key={m.sku} style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>
                    <strong className="mono" style={{ color: 'var(--text)' }}>{m.sku}</strong> · {m.name}
                    · 单位用量 {m.quantity} · 现库存 {m.stock}
                  </div>
                ))}
              </div>
            )}

            <div className="modal-foot">
              <GlassButton onClick={() => setImpact(null)}>关闭</GlassButton>
              {impact.status === '待审核' && (
                <GlassButton
                  variant="primary"
                  onClick={() => approve({ ecn_no: impact.ecn_no, product_code: impact.product_code })}
                >确认生效</GlassButton>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 驳回 */}
      {rejecting && (
        <div className="modal-overlay" onClick={() => setRejecting(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>驳回 <span className="mono">{rejecting.ecn_no}</span></h3>
            <div className="field">
              <label>驳回原因</label>
              <input
                className="input" value={reason} placeholder="例如：用量不合理 / 需补充验证数据"
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setRejecting(null)}>取消</GlassButton>
              <GlassButton variant="danger" onClick={confirmReject}>确认驳回</GlassButton>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* ───────────────────────── 试产 ───────────────────────── */

const NPI_BADGE = { 待评审: 'b-amber', 已批准: 'b-blue', 试产中: 'b-blue', 已完成: 'b-green', 已取消: 'b-dim' }

function NpiTab() {
  const [status, setStatus] = useState('')
  const [show, setShow] = useState(false)
  const [form, setForm] = useState({
    product_id: '', quantity: 5, purpose: '客户送样', due_date: '', remark: '', project_id: '',
  })

  const [list, reload] = useApi(
    () => api.get('/rd/npis' + (status ? '?status=' + encodeURIComponent(status) : '')),
    [status],
  )
  const [prods] = useApi(() => api.get('/products'))
  const [projs] = useApi(() => api.get('/projects').catch(() => []))
  const rows = list || []

  async function submit() {
    if (!form.product_id) return toast('请选择产品', 'error')
    if (!form.quantity || form.quantity <= 0) return toast('数量必须大于 0', 'error')
    try {
      const r = await api.post('/rd/npis', {
        ...form,
        product_id: Number(form.product_id),
        quantity: Number(form.quantity),
        project_id: form.project_id ? Number(form.project_id) : null,
      })
      toast(`试产单 ${r.npi_no} 已提交，待评审`)
      setShow(false)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  const act = async (n, action, okMsg) => {
    try {
      await api.post(`/rd/npis/${n.npi_no}/${action}`)
      toast(`${n.npi_no} ${okMsg}`)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <Select  style={{ width: 130 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">全部状态</option>
          <option>待评审</option><option>已批准</option><option>试产中</option><option>已完成</option>
        </Select>
        <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        <span style={{ flex: 1 }} />
        <GlassButton
          variant="primary"
          onClick={() => { setForm({ product_id: '', quantity: 5, purpose: '客户送样', due_date: '', remark: '', project_id: '' }); setShow(true) }}
        >＋ 新建试产单</GlassButton>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>单号</th><th>产品</th><th className="num">数量</th><th>用途</th>
              <th>期望交期</th><th>状态</th><th>关联项目</th><th>关联工单</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.npi_no}>
                <td><strong className="mono">{n.npi_no}</strong></td>
                <td>{n.product_code} · {n.product_name}</td>
                <td className="num">{n.quantity.toLocaleString()}</td>
                <td>{n.purpose}</td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{n.due_date || '—'}</td>
                <td><span className={`badge ${NPI_BADGE[n.status] || ''}`}><span className="dot" />{n.status}</span></td>
                <td className="mono" style={{ color: 'var(--text-dim)', fontSize: 12 }}>{n.project_code || '—'}</td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{n.production_order_no || '—'}</td>
                <td>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {n.status === '待评审' && (
                      <GlassButton variant="primary" size="sm" onClick={() => act(n, 'approve', '已批准')}>评审通过</GlassButton>
                    )}
                    {n.status === '已批准' && (
                      <GlassButton variant="primary" size="sm" onClick={() => act(n, 'to-production', '已转生产工单')}>转工单</GlassButton>
                    )}
                    {n.status === '试产中' && (
                      <GlassButton size="sm" onClick={() => act(n, 'complete', '已完成')}>标记完成</GlassButton>
                    )}
                    {!['待评审', '已批准', '试产中'].includes(n.status) && (
                      <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>—</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty"><b>还没有试产单</b>打样 / 送样时新建一张</div>}
      </div>

      {show && (
        <div className="modal-overlay" onClick={() => setShow(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>新建试产单</h3>
            <div className="form-grid">
              <div className="field">
                <label>产品 *</label>
                <Select
                   value={form.product_id}
                  onChange={(e) => setForm((f) => ({ ...f, product_id: e.target.value }))}
                >
                  <option value="" disabled>选择产品</option>
                  {(prods || []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>数量 *</label>
                <input
                  className="input" type="number" min="1" value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>用途</label>
                <Select
                   value={form.purpose}
                  onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))}
                >
                  <option>客户送样</option><option>内部验证</option><option>工程验证</option>
                </Select>
              </div>
              <div className="field">
                <label>期望交期</label>
                <input
                  className="input" value={form.due_date} placeholder="2026-12-30"
                  onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>关联项目</label>
                <Select
                  value={form.project_id}
                  onChange={(e) => setForm((f) => ({ ...f, project_id: e.target.value }))}
                >
                  <option value="">不关联</option>
                  {(projs || []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>备注</label>
                <input
                  className="input" value={form.remark}
                  onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
                />
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShow(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={submit}>提交评审</GlassButton>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
