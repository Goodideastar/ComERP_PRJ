import { useState } from 'react'
import { api, toast, badgeClass, useAuth } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

export default function Production() {
  const [status, setStatus] = useState('')
  const [reportPo, setReportPo] = useState(null)
  const [reportForm, setReportForm] = useState({ quantity: 1, passed: 1, operator: '' })
  const [detail, setDetail] = useState(null)
  const { me } = useAuth()
  const canShip = me && ['仓管', '老板'].includes(me.role)

  const [pos, reload] = useApi(
    () => api.get('/production-orders' + (status ? `?status=${encodeURIComponent(status)}` : '')),
    [status],
  )
  const list = pos || []

  function openReport(po) {
    const remain = Math.max(1, po.quantity - po.finished)
    setReportPo(po)
    setReportForm({ quantity: remain, passed: remain, operator: '' })
  }

  async function submitReport() {
    if (reportForm.passed > reportForm.quantity) return toast('良品数不能大于产量', 'error')
    try {
      await api.post(`/production-orders/${reportPo.order_no}/report`, reportForm)
      setReportPo(null)
      toast('报工已提交，良品已入成品库存')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function ship(po) {
    try {
      await api.post(`/production-orders/${po.order_no}/ship`)
      toast('发货完成，成品已出库')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function openDetail(po) {
    try { setDetail(await api.get(`/production-orders/${po.order_no}`)) }
    catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>生产工单</h2>
        </div>
        <div className="actions">
          <Select  style={{ width: 140 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">全部状态</option>
            <option>待开料</option><option>生产中</option><option>已完工</option><option>已关闭</option>
          </Select>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>工单号</th><th>销售单</th><th>产品</th><th className="num">计划</th>
              <th>完工</th><th>产线</th><th>状态</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {list.map((po) => (
              <tr key={po.id}>
                <td><strong className="mono">{po.order_no}</strong></td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{po.sales_order_no || '—'}</td>
                <td>{po.product_name}</td>
                <td className="num">{po.quantity.toLocaleString()}</td>
                <td>
                  <span className="progress">
                    <i style={{ width: Math.min(100, (po.finished / po.quantity) * 100) + '%' }} />
                  </span>
                  <span className="num">{po.finished.toLocaleString()}</span>
                </td>
                <td style={{ color: 'var(--text-dim)' }}>{po.line || '—'}</td>
                <td>
                  {po.bom_version ? (
                    <span className="badge b-blue" title="工单已锁定此 BOM 版本，ECN 改 BOM 不影响它">
                      锁定 {po.bom_version}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-faint)', fontSize: 12 }} title="首次领料时锁定当时的 BOM">
                      未锁定
                    </span>
                  )}
                </td>
                <td><span className={`badge ${badgeClass(po.status)}`}><span className="dot" />{po.status}</span></td>
                <td>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {po.status === '待开料' && (
                      <span className="badge b-amber"><span className="dot" />待领料</span>
                    )}
                    {po.status === '生产中' && (
                      <GlassButton size="sm" onClick={() => openReport(po)}>报工</GlassButton>
                    )}
                    {po.status === '已完工' && (
                      canShip ? (
                        <GlassButton variant="primary" size="sm" onClick={() => ship(po)}>发货</GlassButton>
                      ) : (
                        <span title="发货由仓管操作" style={{ color: 'var(--text-faint)', fontSize: 12 }}>等待仓管发货</span>
                      )
                    )}
                    <GlassButton size="sm" onClick={() => openDetail(po)}>明细</GlassButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty"><b>暂无工单</b>在「销售」中点击「生成工单」创建</div>}
      </div>

      {/* 报工 */}
      {reportPo && (
        <div className="modal-overlay" onClick={() => setReportPo(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>报工 · <span className="mono">{reportPo.order_no}</span></h3>
            <div className="form-grid">
              <div className="field">
                <label>本次产量</label>
                <input
                  className="input" type="number" value={reportForm.quantity}
                  onChange={(e) => setReportForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                />
              </div>
              <div className="field">
                <label>良品数</label>
                <input
                  className="input" type="number" value={reportForm.passed}
                  onChange={(e) => setReportForm((f) => ({ ...f, passed: Number(e.target.value) }))}
                />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>操作员</label>
                <input
                  className="input" value={reportForm.operator} placeholder="SMT-1 L01"
                  onChange={(e) => setReportForm((f) => ({ ...f, operator: e.target.value }))}
                />
              </div>
            </div>
            {reportForm.quantity < reportForm.passed && (
              <div style={{ color: 'var(--bad)', fontSize: 12, marginTop: 8, fontWeight: 600 }}>
                良品数不能大于产量
              </div>
            )}
            <div className="modal-foot">
              <GlassButton onClick={() => setReportPo(null)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={submitReport}>提交报工</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 明细 */}
      {detail && (
        <div className="modal-overlay" onClick={() => setDetail(null)}>
          <div className="modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>工单明细 · <span className="mono">{detail.order.order_no}</span></h3>
              <GlassButton size="sm" onClick={() => setDetail(null)}>关闭</GlassButton>
            </div>

            <div className="section-title">领料记录</div>
            {detail.picks.length === 0 ? (
              <div style={{ color: 'var(--text-faint)', fontSize: 13, padding: '8px 0' }}>暂无</div>
            ) : (
              <div className="row-list">
                {detail.picks.map((p, i) => (
                  <div className="row-item" key={i}>
                    <span>
                      <strong className="mono">{p.sku}</strong>{' '}
                      <span style={{ color: 'var(--text-faint)' }}>· {p.name}</span>
                    </span>
                    <span className="num" style={{ fontWeight: 700 }}>-{p.qty.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="section-title">报工记录</div>
            {detail.reports.length === 0 ? (
              <div style={{ color: 'var(--text-faint)', fontSize: 13, padding: '8px 0' }}>暂无</div>
            ) : (
              <div className="row-list">
                {detail.reports.map((r, i) => (
                  <div className="row-item" key={i}>
                    <span>
                      良品 <b className="num">{r.passed}</b> / <span className="num">{r.qty}</span>{' '}
                      <span style={{ color: 'var(--text-faint)' }}>· {r.operator || '未填写'}</span>
                    </span>
                    <span className="mono" style={{ color: 'var(--text-faint)', fontSize: 11.5 }}>{r.at}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
