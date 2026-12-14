import { api, badgeClass } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'

export default function Dashboard({ onGoto }) {
  const [data, reload] = useApi(async () => {
    const [ov, prod, inv, so] = await Promise.all([
      api.get('/overview'),
      api.get('/production-orders?status=' + encodeURIComponent('生产中')),
      api.get('/inventory'),
      api.get('/sales-orders'),
    ])
    return { ov, prod: prod.slice(0, 6), low: inv.filter((m) => m.low), so }
  })

  const ov = data?.ov || {}
  const prod = data?.prod || []
  const low = data?.low || []
  const soList = data?.so || []

  const openAmount = soList
    .filter((o) => ['待排产', '生产中'].includes(o.status))
    .reduce((s, o) => s + o.quantity * o.price, 0)
  const openPct = Math.min(100, ((ov.sales_orders?.open ?? 0) / Math.max(1, ov.sales_orders?.total ?? 1)) * 100)
  const prodPct = Math.min(
    100,
    ((ov.production?.in_progress ?? 0) /
      Math.max(1, (ov.production?.in_progress ?? 0) + (ov.production?.finished ?? 0))) * 100,
  )
  const lowPct = Math.min(100, ((ov.materials?.low_stock ?? 0) / Math.max(1, ov.materials?.total ?? 1)) * 100)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>运营看板</h2>
        </div>
        <div className="actions">
          <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi">
          <div className="label"><span className="pulse" />销售订单</div>
          <div className="value num">{ov.sales_orders?.total ?? 0}</div>
          <div className="hint">
            未关闭 <b className="num">{ov.sales_orders?.open ?? 0}</b> 单 · 在途金额 ¥{openAmount.toLocaleString()}
          </div>
          <div className="bar"><i style={{ width: openPct + '%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">生产工单</div>
          <div className="value num">{ov.production?.in_progress ?? 0}</div>
          <div className="hint">
            进行中 · 已完工 <b className="num">{ov.production?.finished ?? 0}</b> 单
          </div>
          <div className="bar"><i style={{ width: prodPct + '%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">物料档案</div>
          <div className="value num">{ov.materials?.total ?? 0}</div>
          <div className="hint">
            低库存预警{' '}
            <b className="num" style={{ color: ov.materials?.low_stock ? 'var(--warn)' : 'inherit' }}>
              {ov.materials?.low_stock ?? 0}
            </b>{' '}
            项
          </div>
          <div className="bar"><i style={{ width: lowPct + '%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">缺料跟进</div>
          <div className="value num">{ov.shortage?.pending ?? 0}</div>
          <div className="hint">
            待下单 <b className="num">{ov.shortage?.pending ?? 0}</b> · 已下单{' '}
            <b className="num">{ov.shortage?.ordered ?? 0}</b> · 待收采购{' '}
            <b className="num">{ov.purchase?.pending ?? 0}</b>
            {ov.shortage?.overdue ? (
              <span style={{ color: 'var(--bad)' }}> · 到货逾期 {ov.shortage.overdue} 单</span>
            ) : ''}
          </div>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <div className="section-title" style={{ margin: 0 }}>进行中工单</div>
            <GlassButton size="sm" onClick={() => onGoto('production')}>查看全部</GlassButton>
          </div>
          {prod.length === 0 ? (
            <div className="empty" style={{ padding: 18 }}><b>暂无进行中工单</b>销售订单生成工单后出现在这里</div>
          ) : (
            <div className="row-list">
              {prod.map((p) => (
                <div className="row-item" key={p.id}>
                  <div>
                    <div className="t1">
                      <span className="mono">{p.order_no}</span>{' '}
                      <span style={{ color: 'var(--text-dim)', fontWeight: 500 }}>{p.product_name}</span>
                    </div>
                    <div className="t2">
                      产线 {p.line || '未指派'} · 关联 <span className="mono">{p.sales_order_no || '—'}</span>
                    </div>
                  </div>
                  <div className="row">
                    <span className="progress">
                      <i style={{ width: Math.min(100, (p.finished / p.quantity) * 100) + '%' }} />
                    </span>
                    <span className="num" style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      {p.finished}/{p.quantity}
                    </span>
                    <span className={`badge ${badgeClass(p.status)}`}><span className="dot" />{p.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <div className="section-title" style={{ margin: 0 }}>低库存预警</div>
            <GlassButton size="sm" onClick={() => onGoto('warehouse')}>仓库</GlassButton>
          </div>
          {low.length === 0 ? (
            <div className="empty" style={{ padding: 18 }}><b>库存充足</b>所有物料高于安全库存</div>
          ) : (
            <div className="row-list">
              {low.slice(0, 5).map((m) => (
                <div className="row-item" key={m.sku}>
                  <div>
                    <div className="t1"><span className="mono">{m.sku}</span></div>
                    <div className="t2">{m.name}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num" style={{ fontWeight: 800, color: 'var(--bad)', fontSize: 15 }}>
                      {Math.round(m.stock).toLocaleString()}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                      安全线 {Math.round(m.safety_stock).toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
