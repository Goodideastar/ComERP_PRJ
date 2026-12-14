import { useState } from 'react'
import { api, toast } from '../../api'
import { useApi } from '../../useApi'
import GlassButton from '../../glass/GlassButton.jsx'
import Select from '../../components/Select.jsx'

const statusClass = (s) => (s === '已通过' ? 'b-green' : s === '已驳回' ? 'b-red' : 'b-amber')

export default function ApprovalTab({ onChanged }) {
  const [status, setStatus] = useState('待审核')
  const [rejecting, setRejecting] = useState(null)
  const [reason, setReason] = useState('')

  const [list, reload] = useApi(
    () => api.get('/warehouse/approvals' + (status ? '?status=' + encodeURIComponent(status) : '')),
    [status],
  )
  const rows = list || []

  async function approve(a) {
    try {
      await api.post(`/warehouse/approvals/${a.approval_no}/approve`)
      toast(`${a.approval_no} 已通过，库存已更新`)
      await reload()
      onChanged?.()
    } catch (e) {
      // 缺料时后端返回 {message, shortages}
      const detail = e.data?.detail
      if (detail?.shortages) {
        toast(`缺料，无法通过：${detail.shortages.map((x) => `${x.sku} 缺 ${x.short}`).join('、')}`, 'error')
      } else {
        toast(e.message, 'error')
      }
    }
  }

  async function confirmReject() {
    try {
      await api.post(`/warehouse/approvals/${rejecting.approval_no}/reject`, { reason })
      toast('已驳回，库存未变动')
      setRejecting(null)
      await reload()
      onChanged?.()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <Select  style={{ width: 130 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="待审核">待审核</option>
          <option value="已通过">已通过</option>
          <option value="已驳回">已驳回</option>
          <option value="">全部</option>
        </Select>
        <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          领料 / 采购入库 / 成品半成品入库都在这里审核；通过后才真正动库存
        </span>
      </div>

      {rows.length === 0 && <div className="empty"><b>没有符合条件的审核单</b></div>}

      {rows.map((a) => (
        <div className="card" key={a.approval_no} style={{ marginBottom: 12 }}>
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <strong className="mono" style={{ fontSize: 14 }}>{a.approval_no}</strong>
              <span className="badge b-blue"><span className="dot" />{a.biz_type}</span>
              {a.ref_no && <span className="mono" style={{ color: 'var(--text-dim)', fontSize: 12.5 }}>{a.ref_no}</span>}
            </div>
            <div className="row">
              <span className={`badge ${statusClass(a.status)}`}><span className="dot" />{a.status}</span>
              {a.status === '待审核' && (
                <>
                  <GlassButton variant="primary" size="sm" onClick={() => approve(a)}>通过</GlassButton>
                  <GlassButton
                    variant="danger" size="sm"
                    onClick={() => { setRejecting(a); setReason('') }}
                  >驳回</GlassButton>
                </>
              )}
            </div>
          </div>

          <div className="table-wrap" style={{ marginTop: 10, maxHeight: 300 }}>
            <table>
              <thead><tr><th>对象</th><th>编码</th><th>名称</th><th className="num">数量</th><th className="num">当前库存</th></tr></thead>
              <tbody>
                {a.items.map((it, i) => (
                  <tr key={i}>
                    <td>{it.target}</td>
                    <td><strong className="mono">{it.sku}</strong></td>
                    <td>{it.name}</td>
                    <td className="num">{it.quantity.toLocaleString()}</td>
                    <td
                      className="num"
                      style={{ color: it.stock < it.quantity ? 'var(--bad)' : '', fontWeight: 700 }}
                    >{it.stock.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 8 }}>
            提交人 {a.submitter || '—'} · {a.created_at}
            {a.reviewer && <> · 审核人 {a.reviewer}</>}
            {a.reject_reason && <> · 驳回原因：{a.reject_reason}</>}
            {a.remark && <> · 备注：{a.remark}</>}
          </div>
        </div>
      ))}

      {rejecting && (
        <div className="modal-overlay" onClick={() => setRejecting(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>驳回 <span className="mono">{rejecting.approval_no}</span></h3>
            <div className="field">
              <label>驳回原因</label>
              <input
                className="input" value={reason} placeholder="例如：库存不足 / 数量有误"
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
