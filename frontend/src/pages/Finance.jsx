import { api, badgeClass } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'

export default function Finance() {
  const [orders, reload] = useApi(() => api.get('/sales-orders'))
  const list = orders || []

  const totalAmount = list.reduce((s, o) => s + o.quantity * o.price, 0)
  const shipped = list
    .filter((o) => ['已发货', '已关闭'].includes(o.status))
    .reduce((s, o) => s + o.quantity * o.price, 0)
  const open = totalAmount - shipped
  const pct = (a, b) => (b ? Math.min(100, (a / b) * 100) : 0)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>财务统计</h2>
        </div>
        <div className="actions">
          <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        </div>
      </div>

      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <div className="kpi">
          <div className="label">累计销售金额</div>
          <div className="value num">¥{totalAmount.toLocaleString()}</div>
          <div className="hint">全部订单 · {list.length} 单</div>
          <div className="bar"><i style={{ width: '100%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">已发货金额</div>
          <div className="value num">¥{shipped.toLocaleString()}</div>
          <div className="hint">已确认交付</div>
          <div className="bar"><i style={{ width: pct(shipped, totalAmount) + '%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">在途 / 未发货</div>
          <div className="value num">¥{open.toLocaleString()}</div>
          <div className="hint">生产或待排产中</div>
          <div className="bar"><i style={{ width: pct(open, totalAmount) + '%' }} /></div>
        </div>
      </div>

      <div className="section-title">订单金额明细</div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>订单号</th><th>客户</th><th className="num">数量</th><th className="num">单价</th><th className="num">金额</th><th>状态</th></tr>
          </thead>
          <tbody>
            {list.map((o) => (
              <tr key={o.id}>
                <td><strong className="mono">{o.order_no}</strong></td>
                <td>{o.customer}</td>
                <td className="num">{o.quantity.toLocaleString()}</td>
                <td className="num">{o.price ? '¥' + o.price.toFixed(2) : '—'}</td>
                <td className="num"><strong>¥{(o.quantity * o.price).toLocaleString()}</strong></td>
                <td><span className={`badge ${badgeClass(o.status)}`}><span className="dot" />{o.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty"><b>暂无订单</b>销售订单产生后自动统计</div>}
      </div>
    </div>
  )
}
