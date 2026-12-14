import { useState } from 'react'
import { api, toast } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

const PROJ_BADGE = { 立项: 'b-blue', 进行中: 'b-amber', 暂停: 'b-dim', 已结项: 'b-green' }
const TASK_BADGE = { 待办: 'b-dim', 进行中: 'b-amber', 已完成: 'b-green' }
const emptyProject = () => ({
  code: '', name: '', type: '客户项目', customer: '', product_id: '',
  owner: '', status: '立项', start_date: '', end_date: '', remark: '',
})

export default function Projects() {
  const [status, setStatus] = useState('')
  const [sel, setSel] = useState(null) // 当前展开任务的项目编号
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState(emptyProject())
  const [taskForm, setTaskForm] = useState({ title: '', owner: '', due_date: '' })

  const [list, reload] = useApi(
    () => api.get('/projects' + (status ? '?status=' + encodeURIComponent(status) : '')),
    [status],
  )
  const [prods] = useApi(() => api.get('/products'))
  const rows = list || []
  const current = rows.find((p) => p.code === sel) || null

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function create() {
    if (!form.code || !form.name) return toast('项目编号和名称必填', 'error')
    try {
      const r = await api.post('/projects', {
        ...form,
        product_id: form.product_id ? Number(form.product_id) : null,
      })
      toast(`项目 ${r.code} 已创建`)
      setShowNew(false)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function addTask() {
    if (!taskForm.title) return toast('任务标题必填', 'error')
    try {
      await api.post(`/projects/${sel}/tasks`, taskForm)
      toast('任务已添加')
      setTaskForm({ title: '', owner: '', due_date: '' })
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function setTaskStatus(code, taskId, st) {
    try {
      await api.post(`/projects/${code}/tasks/${taskId}/status`, { status: st })
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function setProjectStatus(code, st) {
    try {
      await api.post(`/projects/${code}/status`, { status: st })
      toast(`${code} → ${st}`)
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>项目</h2>
        </div>
      </div>

      <div className="toolbar">
        <Select  style={{ width: 130 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">全部状态</option>
          <option>立项</option><option>进行中</option><option>暂停</option><option>已结项</option>
        </Select>
        <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        <span style={{ flex: 1 }} />
        <GlassButton variant="primary" onClick={() => { setForm(emptyProject()); setShowNew(true) }}>
          ＋ 新建项目
        </GlassButton>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>编号</th><th>名称</th><th>类型</th><th>客户</th><th>关联产品</th>
              <th>负责人</th><th>状态</th><th>任务</th><th>进度</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.code}>
                <td><strong className="mono">{p.code}</strong></td>
                <td style={{ fontWeight: 600 }}>{p.name}</td>
                <td>{p.type}</td>
                <td>{p.customer || '—'}</td>
                <td>{p.product_code ? `${p.product_code} · ${p.product_name}` : '—'}</td>
                <td>{p.owner || '—'}</td>
                <td><span className={`badge ${PROJ_BADGE[p.status] || ''}`}><span className="dot" />{p.status}</span></td>
                <td className="num">{p.task_done}/{p.task_total}</td>
                <td>
                  <span className="progress"><i style={{ width: p.progress + '%' }} /></span>
                  <span className="num" style={{ fontSize: 12, color: 'var(--text-dim)' }}>{p.progress}%</span>
                </td>
                <td>
                  <GlassButton size="sm" onClick={() => setSel(sel === p.code ? null : p.code)}>
                    {sel === p.code ? '收起' : '任务'}
                  </GlassButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty"><b>还没有项目</b>点击「＋ 新建项目」立项</div>}
      </div>

      {/* 项目任务 */}
      {current && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row-between" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>
              <span className="mono">{current.code}</span> · {current.name} — 任务清单
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Select
                 style={{ width: 110 }} value={current.status}
                onChange={(e) => setProjectStatus(current.code, e.target.value)}
              >
                <option>立项</option><option>进行中</option><option>暂停</option><option>已结项</option>
              </Select>
              <GlassButton size="sm" onClick={() => setSel(null)}>关闭</GlassButton>
            </div>
          </div>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              className="input" style={{ flex: '1 1 200px' }} placeholder="任务标题 *"
              value={taskForm.title} onChange={(e) => setTaskForm((f) => ({ ...f, title: e.target.value }))}
            />
            <input
              className="input" style={{ width: 130 }} placeholder="负责人"
              value={taskForm.owner} onChange={(e) => setTaskForm((f) => ({ ...f, owner: e.target.value }))}
            />
            <input
              className="input" style={{ width: 140 }} placeholder="截止日期"
              value={taskForm.due_date} onChange={(e) => setTaskForm((f) => ({ ...f, due_date: e.target.value }))}
            />
            <GlassButton variant="primary" onClick={addTask}>＋ 加任务</GlassButton>
          </div>

          {current.tasks.length === 0 ? (
            <div className="empty" style={{ padding: 18 }}><b>还没有任务</b>在上面添加第一条</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>任务</th><th>负责人</th><th>截止</th><th>状态</th><th>流转</th></tr></thead>
                <tbody>
                  {current.tasks.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 600 }}>{t.title}</td>
                      <td>{t.owner || '—'}</td>
                      <td className="mono" style={{ color: 'var(--text-dim)' }}>{t.due_date || '—'}</td>
                      <td><span className={`badge ${TASK_BADGE[t.status] || ''}`}><span className="dot" />{t.status}</span></td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          {['待办', '进行中', '已完成'].filter((s) => s !== t.status).map((s) => (
                            <GlassButton
                              key={s} size="sm"
                              onClick={() => setTaskStatus(current.code, t.id, s)}
                            >{s}</GlassButton>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 关联的研发与生产单据：项目进度不该只看任务勾选 */}
          <div style={{ marginTop: 18 }}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 10 }}>关联的研发与生产单据</div>
            <div className="row" style={{ gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 220px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', marginBottom: 6 }}>
                  ECN 工程变更（{(current.links?.ecns || []).length}）
                </div>
                {(current.links?.ecns || []).length === 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>
                    {current.product_code ? '该产品还没有 ECN' : '项目未关联产品'}
                  </div>
                )}
                {(current.links?.ecns || []).map((e) => (
                  <div key={e.ecn_no} style={{ fontSize: 12.5, marginBottom: 5 }}>
                    <strong className="mono">{e.ecn_no}</strong>
                    <span className={`badge ${e.status === '已生效' ? 'b-green' : e.status === '已驳回' ? 'b-red' : 'b-amber'}`} style={{ marginLeft: 6 }}>
                      {e.status}
                    </span>
                    <div style={{ color: 'var(--text-dim)', fontSize: 11.5 }}>{e.reason || '—'}</div>
                  </div>
                ))}
              </div>

              <div style={{ flex: '1 1 220px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', marginBottom: 6 }}>
                  试产打样（{(current.links?.npis || []).length}）
                </div>
                {(current.links?.npis || []).length === 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>还没有从本项目发起的试产单</div>
                )}
                {(current.links?.npis || []).map((n) => (
                  <div key={n.npi_no} style={{ fontSize: 12.5, marginBottom: 5 }}>
                    <strong className="mono">{n.npi_no}</strong>
                    <span className="badge b-blue" style={{ marginLeft: 6 }}>{n.status}</span>
                    <div style={{ color: 'var(--text-dim)', fontSize: 11.5 }}>
                      {n.purpose} · {n.quantity} 件{n.production_order_no ? ` · 工单 ${n.production_order_no}` : ''}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ flex: '1 1 260px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', marginBottom: 6 }}>
                  生产工单（{(current.links?.work_orders || []).length}）
                </div>
                {(current.links?.work_orders || []).length === 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>该产品还没有工单</div>
                )}
                {(current.links?.work_orders || []).map((o) => (
                  <div key={o.order_no} style={{ fontSize: 12.5, marginBottom: 5 }}>
                    <strong className="mono">{o.order_no}</strong>
                    <span className="badge b-dim" style={{ marginLeft: 6 }}>{o.status}</span>
                    {o.bom_version && (
                      <span className="badge b-blue" style={{ marginLeft: 4 }}>BOM {o.bom_version}</span>
                    )}
                    <div style={{ color: 'var(--text-dim)', fontSize: 11.5 }}>
                      完工 {o.finished}/{o.quantity}{o.line ? ` · ${o.line}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新建项目 */}
      {showNew && (
        <div className="modal-overlay" onClick={() => setShowNew(false)}>
          <div className="modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <h3>新建项目</h3>
            <div className="form-grid">
              <div className="field">
                <label>项目编号 *</label>
                <input className="input" value={form.code} placeholder="PRJ-2026-001" onChange={(e) => set('code', e.target.value)} />
              </div>
              <div className="field">
                <label>项目名称 *</label>
                <input className="input" value={form.name} placeholder="主控板 V3 开发" onChange={(e) => set('name', e.target.value)} />
              </div>
              <div className="field">
                <label>类型</label>
                <Select  value={form.type} onChange={(e) => set('type', e.target.value)}>
                  <option>客户项目</option><option>内部研发</option><option>试产导入</option>
                </Select>
              </div>
              <div className="field">
                <label>客户</label>
                <input className="input" value={form.customer} onChange={(e) => set('customer', e.target.value)} />
              </div>
              <div className="field">
                <label>关联产品</label>
                <Select  value={form.product_id} onChange={(e) => set('product_id', e.target.value)}>
                  <option value="">无</option>
                  {(prods || []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>负责人</label>
                <input className="input" value={form.owner} onChange={(e) => set('owner', e.target.value)} />
              </div>
              <div className="field">
                <label>开始日期</label>
                <input className="input" value={form.start_date} placeholder="2026-12-01" onChange={(e) => set('start_date', e.target.value)} />
              </div>
              <div className="field">
                <label>计划结束</label>
                <input className="input" value={form.end_date} placeholder="2027-03-01" onChange={(e) => set('end_date', e.target.value)} />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>备注</label>
                <input className="input" value={form.remark} onChange={(e) => set('remark', e.target.value)} />
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShowNew(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={create}>创建</GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
