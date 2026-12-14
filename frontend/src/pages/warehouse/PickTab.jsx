import { useMemo } from 'react'
import { api, toast, badgeClass } from '../../api'
import { useApi } from '../../useApi'
import GlassButton from '../../glass/GlassButton.jsx'

export default function PickTab({ onChanged }) {
  const [data, reload] = useApi(async () => {
    const [orders, approvals] = await Promise.all([
      api.get('/production-orders'),
      api.get(
        '/warehouse/approvals?status=' + encodeURIComponent('待审核') +
        '&biz_type=' + encodeURIComponent('领料'),
      ),
    ])
    return { orders, pending: new Set(approvals.map((a) => a.ref_no)) }
  })

  const list = data?.orders || []
  const pending = useMemo(() => data?.pending || new Set(), [data])

  async function apply(po) {
    try {
      const r = await api.post('/warehouse/pick-requests', { order_no: po.order_no })
      toast(`领料申请 ${r.approval_no} 已提交，待仓库审核`)
      await reload()
      onChanged?.()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          按工单 BOM 提交领料申请；审核通过后才扣库存、工单转入「生产中」
        </span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>工单号</th><th>销售单</th><th>产品</th><th className="num">计划数</th>
              <th className="num">已完工</th><th>产线</th><th>状态</th><th>领料</th>
            </tr>
          </thead>
          <tbody>
            {list.map((po) => (
              <tr key={po.id}>
                <td><strong className="mono">{po.order_no}</strong></td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{po.sales_order_no || '—'}</td>
                <td>{po.product_name}</td>
                <td className="num">{po.quantity.toLocaleString()}</td>
                <td className="num">{po.finished.toLocaleString()}</td>
                <td style={{ color: 'var(--text-dim)' }}>{po.line || '—'}</td>
                <td><span className={`badge ${badgeClass(po.status)}`}><span className="dot" />{po.status}</span></td>
                <td>
                  {pending.has(po.order_no) ? (
                    <span className="badge b-amber"><span className="dot" />待审核</span>
                  ) : po.status === '待开料' || po.status === '生产中' ? (
                    <GlassButton variant="primary" size="sm" onClick={() => apply(po)}>领料</GlassButton>
                  ) : (
                    <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty"><b>暂无工单</b>在「销售」中生成工单后会出现在这里</div>}
      </div>
    </>
  )
}
