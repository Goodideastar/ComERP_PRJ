import { useCallback, useEffect, useState } from 'react'
import { api, toast, badgeClass, isMissingEndpoint, useAuth } from '../api'
import GlassButton from '../glass/GlassButton.jsx'
import Tabs from '../components/Tabs.jsx'

/**
 * 财务统计：经营概览 / 应收 / 应付 / 核销记录。
 *
 * v2 接口（后端可能尚未合入）：
 *   GET  /finance/summary
 *   GET  /finance/receivables
 *   GET  /finance/payables
 *   POST /finance/settlements
 * 缺失（404/网络错误）时全部走优雅降级：概览回退销售订单本地统计，
 * 应收应付显示空态说明，核销表单禁用提交，不弹 toast 刷屏。
 */

const RECORDS_KEY = 'erp_finance_settlements'

function readRecords() {
  try {
    const v = JSON.parse(sessionStorage.getItem(RECORDS_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

function saveRecords(rows) {
  try { sessionStorage.setItem(RECORDS_KEY, JSON.stringify(rows)) } catch { /* 隐私模式忽略 */ }
}

const money = (n) => '¥' + Number(n || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})
const num = (n) => Number(n || 0)
const pct = (a, b) => (b ? Math.min(100, (a / b) * 100) : 0)
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

const KIND_META = {
  receivable: { label: '应收', party: '客户', done: '已收', action: '核销应收', path: '/finance/receivables' },
  payable: { label: '应付', party: '供应商', done: '已付', action: '核销应付', path: '/finance/payables' },
}

export default function Finance() {
  const { me } = useAuth()
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'overview')
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState(null)
  const [summaryMissing, setSummaryMissing] = useState(false)
  const [summaryError, setSummaryError] = useState(null)
  const [receivables, setReceivables] = useState(null)
  const [recvMissing, setRecvMissing] = useState(false)
  const [recvError, setRecvError] = useState(null)
  const [payables, setPayables] = useState(null)
  const [payMissing, setPayMissing] = useState(false)
  const [payError, setPayError] = useState(null)
  const [orders, setOrders] = useState([])
  const [records, setRecords] = useState(readRecords)
  const [settle, setSettle] = useState(null)
  const [settleMissing, setSettleMissing] = useState(false)
  const [settleBusy, setSettleBusy] = useState(false)
  const [settleErr, setSettleErr] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const [s, r, p, o] = await Promise.allSettled([
      api.get('/finance/summary'),
      api.get('/finance/receivables'),
      api.get('/finance/payables'),
      api.get('/sales-orders'),
    ])
    // 任一请求 401 时登录态已被 api 层清掉，不再写页面状态
    if ([s, r, p, o].some((x) => x.status === 'rejected' && x.reason?.status === 401)) return

    const take = (res) => (
      res.status === 'fulfilled'
        ? { data: res.value, missing: false, error: null }
        : { data: null, missing: isMissingEndpoint(res.reason), error: res.reason }
    )
    const S = take(s)
    const R = take(r)
    const P = take(p)
    setSummary(S.data)
    setSummaryMissing(S.missing)
    setSummaryError(S.missing ? null : S.error)
    setReceivables(Array.isArray(R.data) ? R.data : (R.data?.items || null))
    setRecvMissing(R.missing)
    setRecvError(R.missing ? null : R.error)
    setPayables(Array.isArray(P.data) ? P.data : (P.data?.items || null))
    setPayMissing(P.missing)
    setPayError(P.missing ? null : P.error)
    if (o.status === 'fulfilled') setOrders(Array.isArray(o.value) ? o.value : [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  // 核销提交端点探测：404/501 时提前禁用提交（HEAD 不触发写入）
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const status = await api.probe('/finance/settlements')
        if (alive) setSettleMissing(status === 404 || status === 501)
      } catch {
        if (alive) setSettleMissing(true)
      }
    })()
    return () => { alive = false }
  }, [])

  function openSettle(kind, row) {
    const total = num(row.amount)
    const settled = num(row.settled)
    setSettleErr('')
    setSettle({
      kind,
      no: row.no,
      party: kind === 'receivable' ? row.customer : row.supplier,
      total,
      settled,
      outstanding: Math.max(0, round2(total - settled)),
      amount: String(Math.max(0, round2(total - settled))),
      remark: '',
    })
  }

  const settleAmount = settle ? Number(settle.amount) : 0
  const settleInvalid =
    !settle ? false
      : !(settleAmount > 0) || settleAmount > settle.outstanding + 1e-9

  async function submitSettle() {
    if (!settle) return
    setSettleErr('')
    if (!(settleAmount > 0)) return setSettleErr('核销金额必须大于 0')
    if (settleAmount > settle.outstanding + 1e-9) return setSettleErr(`核销金额不能超过未结金额 ${money(settle.outstanding)}`)
    setSettleBusy(true)
    try {
      await api.post('/finance/settlements', {
        kind: settle.kind,
        no: settle.no,
        amount: round2(settleAmount),
        remark: settle.remark || '',
      })
      const rec = {
        at: new Date().toLocaleString(),
        kind: settle.kind,
        no: settle.no,
        amount: round2(settleAmount),
        remark: settle.remark || '',
        operator: me?.name || me?.username || '',
      }
      const next = [rec, ...records].slice(0, 100)
      setRecords(next)
      saveRecords(next)
      setSettle(null)
      toast('核销成功，列表与汇总已刷新')
      await load()
    } catch (e) {
      if (e.status === 401) return
      if (isMissingEndpoint(e)) {
        setSettleMissing(true)
        setSettleErr('后端未实现 /finance/settlements，核销提交已禁用')
      } else {
        setSettleErr(e.message || '核销失败')
      }
    } finally {
      setSettleBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>财务统计</h2>
        </div>
        <div className="actions">
          <GlassButton size="sm" disabled={loading} onClick={load}>刷新</GlassButton>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'overview', name: '经营概览' },
          { key: 'receivables', name: '应收', count: receivables?.length || 0 },
          { key: 'payables', name: '应付', count: payables?.length || 0 },
          { key: 'settlements', name: '核销记录', count: records.length },
        ]}
      />

      {tab === 'overview' && (
        <Overview
          loading={loading}
          summary={summary}
          summaryMissing={summaryMissing}
          summaryError={summaryError}
          orders={orders}
          onRetry={load}
        />
      )}

      {tab === 'receivables' && (
        <FinanceList
          kind="receivable"
          rows={receivables}
          missing={recvMissing}
          error={recvError}
          loading={loading}
          onSettle={(row) => openSettle('receivable', row)}
          onRetry={load}
        />
      )}

      {tab === 'payables' && (
        <FinanceList
          kind="payable"
          rows={payables}
          missing={payMissing}
          error={payError}
          loading={loading}
          onSettle={(row) => openSettle('payable', row)}
          onRetry={load}
        />
      )}

      {tab === 'settlements' && (
        <SettlementRecords records={records} />
      )}

      {settle && (
        <div className="modal-overlay" onClick={() => !settleBusy && setSettle(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{KIND_META[settle.kind].action} · <span className="mono">{settle.no}</span></h3>

            <div className="row-list" style={{ marginBottom: 14 }}>
              <div className="row-item">
                <span style={{ color: 'var(--text-dim)' }}>{KIND_META[settle.kind].party}</span>
                <b>{settle.party || '—'}</b>
              </div>
              <div className="row-item">
                <span style={{ color: 'var(--text-dim)' }}>单据金额</span>
                <b className="num">{money(settle.total)}</b>
              </div>
              <div className="row-item">
                <span style={{ color: 'var(--text-dim)' }}>{KIND_META[settle.kind].done}</span>
                <b className="num">{money(settle.settled)}</b>
              </div>
              <div className="row-item">
                <span style={{ color: 'var(--text-dim)' }}>未结金额</span>
                <b className="num" style={{ color: 'var(--warn)' }}>{money(settle.outstanding)}</b>
              </div>
            </div>

            {settleMissing && (
              <div className="notice is-warn" style={{ marginBottom: 12, lineHeight: 1.8 }}>
                <b>后端未实现</b>：未找到 <span className="mono">POST /api/v1/finance/settlements</span>，
                核销提交已禁用。表单与校验已就绪，接口上线后即可使用。
              </div>
            )}

            <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
              <div className="field">
                <label>本次核销金额 (¥) *</label>
                <input
                  className="input" type="number" min="0.01" step="0.01" disabled={settleMissing || settleBusy}
                  value={settle.amount}
                  onChange={(e) => setSettle((s) => ({ ...s, amount: e.target.value }))}
                />
                {settleInvalid && settleAmount > 0 && (
                  <span style={{ fontSize: 11.5, color: 'var(--bad)', fontWeight: 600 }}>
                    不能超过未结金额 {money(settle.outstanding)}
                  </span>
                )}
              </div>
              <div className="field">
                <label>备注</label>
                <input
                  className="input" disabled={settleMissing || settleBusy} placeholder="可选，如：银行转账 / 现金"
                  value={settle.remark}
                  onChange={(e) => setSettle((s) => ({ ...s, remark: e.target.value }))}
                />
              </div>
            </div>

            {settleErr && <div className="notice is-warn" style={{ marginTop: 12 }}>{settleErr}</div>}

            <div className="modal-foot">
              <GlassButton onClick={() => !settleBusy && setSettle(null)}>取消</GlassButton>
              <GlassButton
                variant="primary" disabled={settleMissing || settleBusy || settleInvalid}
                onClick={submitSettle}
              >{settleBusy ? '提交中…' : '确认核销'}</GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ───────── 经营概览 ───────── */
function Overview({ loading, summary, summaryMissing, summaryError, orders, onRetry }) {
  const totalAmount = orders.reduce((s, o) => s + num(o.quantity) * num(o.price), 0)
  const shipped = orders
    .filter((o) => ['已发货', '已关闭'].includes(o.status))
    .reduce((s, o) => s + num(o.quantity) * num(o.price), 0)
  const open = totalAmount - shipped

  const hasSummary = summary && !summaryMissing && !summaryError
  const receivableTotal = num(summary?.receivable_total)
  const receivedTotal = num(summary?.received_total)
  const payableTotal = num(summary?.payable_total)
  const paidTotal = num(summary?.paid_total)

  return (
    <>
      {summaryMissing && (
        <div className="notice is-warn" style={{ marginBottom: 14, lineHeight: 1.8 }}>
          <b>财务汇总接口未实现</b>（GET /api/v1/finance/summary），已回退为「销售订单本地统计」。
          应收/应付核销数据需后端提供接口后才会显示。
        </div>
      )}
      {summaryError && (
        <div className="notice is-warn" style={{ marginBottom: 14 }}>
          财务汇总加载失败：{summaryError.message}
          <span style={{ marginLeft: 8 }}><GlassButton size="sm" onClick={onRetry}>重试</GlassButton></span>
        </div>
      )}

      {hasSummary ? (
        <div className="kpi-grid">
          <div className="kpi">
            <div className="label">应收总额</div>
            <div className="value num">{money(receivableTotal)}</div>
            <div className="hint">全部应收单金额</div>
            <div className="bar"><i style={{ width: '100%' }} /></div>
          </div>
          <div className="kpi">
            <div className="label">已收总额</div>
            <div className="value num" style={{ color: 'var(--good)' }}>{money(receivedTotal)}</div>
            <div className="hint">已核销收款</div>
            <div className="bar"><i style={{ width: pct(receivedTotal, receivableTotal) + '%' }} /></div>
          </div>
          <div className="kpi">
            <div className="label">应付总额</div>
            <div className="value num">{money(payableTotal)}</div>
            <div className="hint">全部应付单金额</div>
            <div className="bar"><i style={{ width: '100%' }} /></div>
          </div>
          <div className="kpi">
            <div className="label">已付总额</div>
            <div className="value num" style={{ color: 'var(--good)' }}>{money(paidTotal)}</div>
            <div className="hint">已核销付款</div>
            <div className="bar"><i style={{ width: pct(paidTotal, payableTotal) + '%' }} /></div>
          </div>
        </div>
      ) : (
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="kpi">
            <div className="label">累计销售金额</div>
            <div className="value num">{money(totalAmount)}</div>
            <div className="hint">全部订单 · {orders.length} 单（本地统计）</div>
            <div className="bar"><i style={{ width: '100%' }} /></div>
          </div>
          <div className="kpi">
            <div className="label">已发货金额</div>
            <div className="value num">{money(shipped)}</div>
            <div className="hint">已确认交付（近似已收款）</div>
            <div className="bar"><i style={{ width: pct(shipped, totalAmount) + '%' }} /></div>
          </div>
          <div className="kpi">
            <div className="label">在途 / 未发货</div>
            <div className="value num">{money(open)}</div>
            <div className="hint">生产或待排产中</div>
            <div className="bar"><i style={{ width: pct(open, totalAmount) + '%' }} /></div>
          </div>
        </div>
      )}

      <div className="section-title">订单金额明细</div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>订单号</th><th>客户</th><th className="num">数量</th><th className="num">单价</th><th className="num">金额</th><th>状态</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><strong className="mono">{o.order_no}</strong></td>
                <td>{o.customer}</td>
                <td className="num">{num(o.quantity).toLocaleString()}</td>
                <td className="num">{o.price ? money(o.price) : '—'}</td>
                <td className="num"><strong>{money(num(o.quantity) * num(o.price))}</strong></td>
                <td><span className={`badge ${badgeClass(o.status)}`}><span className="dot" />{o.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && orders.length === 0 && <div className="empty"><b>暂无订单</b>销售订单产生后自动统计</div>}
      </div>
    </>
  )
}

/* ───────── 应收 / 应付列表 ───────── */
function FinanceList({ kind, rows, missing, error, loading, onSettle, onRetry }) {
  const meta = KIND_META[kind]
  const list = rows || []
  const sum = list.reduce((s, r) => s + num(r.amount), 0)
  const settled = list.reduce((s, r) => s + num(r.settled), 0)

  return (
    <>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          {meta.label}单 {list.length} 张 · 金额 {money(sum)} · {meta.done} {money(settled)}
        </span>
        <GlassButton size="sm" disabled={loading} onClick={onRetry}>刷新</GlassButton>
      </div>

      {missing ? (
        <div className="empty">
          <b>后端未实现{meta.label}接口</b>
          未找到 <span className="mono">GET /api/v1{meta.path}</span>。
          列表、筛选与核销表单已就绪，后端接口上线后即可使用；当前不展示任何{meta.label}数据。
        </div>
      ) : error ? (
        <div className="notice is-warn">
          加载失败：{error.message}
          <span style={{ marginLeft: 8 }}><GlassButton size="sm" onClick={onRetry}>重试</GlassButton></span>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>单号</th><th>{meta.party}</th><th className="num">金额</th>
                  <th className="num">{meta.done}</th><th className="num">未结</th>
                  <th>状态</th><th>到期日</th><th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const amount = num(r.amount)
                  const paid = num(r.settled)
                  const outstanding = Math.max(0, round2(amount - paid))
                  return (
                    <tr key={r.no}>
                      <td><strong className="mono">{r.no}</strong></td>
                      <td>{kind === 'receivable' ? (r.customer || '—') : (r.supplier || '—')}</td>
                      <td className="num">{money(amount)}</td>
                      <td className="num">{money(paid)}</td>
                      <td className="num" style={{ color: outstanding > 0 ? 'var(--warn)' : 'var(--text-faint)', fontWeight: 700 }}>
                        {money(outstanding)}
                      </td>
                      <td><span className={`badge ${badgeClass(r.status)}`}><span className="dot" />{r.status || '—'}</span></td>
                      <td className="mono" style={{ color: 'var(--text-faint)', fontSize: 12 }}>{r.due_date || '—'}</td>
                      <td>
                        <GlassButton
                          size="sm" disabled={outstanding <= 0}
                          onClick={() => onSettle(r)}
                        >核销</GlassButton>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!loading && list.length === 0 && (
              <div className="empty"><b>暂无{meta.label}单</b>后端返回空列表时显示此提示</div>
            )}
          </div>
        </>
      )}
    </>
  )
}

/* ───────── 核销记录（本次会话本地记录） ───────── */
function SettlementRecords({ records }) {
  return (
    <>
      <div className="notice" style={{ marginTop: 10, marginBottom: 14, lineHeight: 1.8 }}>
        后端契约暂未提供核销记录列表端点，这里展示本次页面会话内的核销操作（保存在 sessionStorage，
        关闭浏览器后清空）。后端上线 `GET /api/v1/finance/settlements` 后可替换为服务端记录。
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>时间</th><th>类型</th><th>单号</th><th className="num">金额</th><th>备注</th><th>操作人</th></tr>
          </thead>
          <tbody>
            {records.map((r, i) => (
              <tr key={`${r.no}-${r.at}-${i}`}>
                <td className="mono" style={{ color: 'var(--text-faint)', fontSize: 12 }}>{r.at}</td>
                <td>
                  <span className={`badge ${r.kind === 'receivable' ? 'b-green' : 'b-amber'}`}>
                    <span className="dot" />{r.kind === 'receivable' ? '应收' : '应付'}
                  </span>
                </td>
                <td><strong className="mono">{r.no}</strong></td>
                <td className="num">{money(r.amount)}</td>
                <td style={{ color: 'var(--text-dim)' }}>{r.remark || '—'}</td>
                <td>{r.operator || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {records.length === 0 && (
          <div className="empty"><b>本次会话还没有核销操作</b>到「应收 / 应付」页签选择单据核销</div>
        )}
      </div>
    </>
  )
}
