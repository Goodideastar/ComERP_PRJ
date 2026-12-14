import { useCallback, useEffect, useState } from 'react'
import { api, toast, badgeClass, isMissingEndpoint, useAuth } from '../api'
import { useApiSafe } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

/**
 * ICT / 质检页。
 *
 * v2 接口（后端可能尚未合入）：
 *   GET  /quality/inspections?batch_no=&station=&result=
 *   GET  /quality/inspections/stats   → {total, passed, failed, pass_rate}
 *   POST /quality/inspections         → 登记检验结果
 * 404/网络错误时：KPI 显示 —、列表空态说明「后端未实现」、登记按钮禁用，
 * 全部行内提示，不弹 toast 刷屏。
 */

const STATIONS = ['SMT', 'AOI', 'ICT', 'FCT', '组装', '包装']
const RESULTS = ['合格', '部分合格', '不合格']
const EMPTY_FORM = {
  batch_no: '', product_code: '', station: 'SMT', result: '合格',
  inspected_qty: 1, passed_qty: 1, defects: 0, inspector: '',
}

export default function Quality() {
  const { me } = useAuth()
  const { data: prodsData, missing: prodsMissing } = useApiSafe(() => api.get('/products'))
  const prods = prodsData || []

  const [draft, setDraft] = useState({ batch_no: '', station: '', result: '' })
  const [applied, setApplied] = useState({ batch_no: '', station: '', result: '' })
  const [list, setList] = useState({ loading: true, rows: null, missing: false, error: null })
  const [stats, setStats] = useState({ loading: true, data: null, missing: false, error: null })
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState('')
  const [postMissing, setPostMissing] = useState(false)

  const loadList = useCallback(async () => {
    setList((s) => ({ ...s, loading: true }))
    const qs = new URLSearchParams()
    if (applied.batch_no) qs.set('batch_no', applied.batch_no)
    if (applied.station) qs.set('station', applied.station)
    if (applied.result) qs.set('result', applied.result)
    try {
      const data = await api.get('/quality/inspections' + (qs.toString() ? '?' + qs.toString() : ''))
      setList({
        loading: false,
        rows: Array.isArray(data) ? data : (data?.items || []),
        missing: false,
        error: null,
      })
    } catch (e) {
      if (e.status === 401) return
      setList({ loading: false, rows: null, missing: isMissingEndpoint(e), error: e })
    }
  }, [applied])

  const loadStats = useCallback(async () => {
    setStats((s) => ({ ...s, loading: true }))
    try {
      const data = await api.get('/quality/inspections/stats')
      setStats({ loading: false, data, missing: false, error: null })
    } catch (e) {
      if (e.status === 401) return
      setStats({ loading: false, data: null, missing: isMissingEndpoint(e), error: e })
    }
  }, [])

  useEffect(() => { loadList() }, [loadList])
  useEffect(() => { loadStats() }, [loadStats])

  const backendMissing = list.missing
  const submitBlocked = backendMissing || postMissing
  const rows = list.rows || []

  function openNew() {
    setForm({ ...EMPTY_FORM, inspector: me?.name || me?.username || '' })
    setFormErr('')
    setShowNew(true)
  }

  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function submit() {
    setFormErr('')
    const inspected = Number(form.inspected_qty)
    const passed = Number(form.passed_qty)
    const defects = Number(form.defects)
    if (!form.batch_no.trim()) return setFormErr('请填写批次号')
    if (!form.product_code) return setFormErr('请选择产品')
    if (!form.station) return setFormErr('请选择工站')
    if (!(inspected > 0)) return setFormErr('检验数量必须大于 0')
    if (!(passed >= 0) || passed > inspected) return setFormErr('合格数量必须在 0 与检验数量之间')
    if (!(defects >= 0)) return setFormErr('不良数不能为负数')
    if (!form.inspector.trim()) return setFormErr('请填写检验员')

    setBusy(true)
    try {
      await api.post('/quality/inspections', {
        batch_no: form.batch_no.trim(),
        product_code: form.product_code,
        station: form.station,
        result: form.result,
        inspected_qty: inspected,
        passed_qty: passed,
        defects,
        inspector: form.inspector.trim(),
      })
      setShowNew(false)
      toast('检验结果已登记')
      loadList()
      loadStats()
    } catch (e) {
      if (e.status === 401) return
      if (isMissingEndpoint(e)) {
        setPostMissing(true)
        setFormErr('后端未实现 POST /quality/inspections，登记提交已禁用')
      } else {
        setFormErr(e.message || '登记失败')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>质检</h2>
        </div>
        <div className="actions">
          <GlassButton size="sm" disabled={list.loading} onClick={() => { loadList(); loadStats() }}>刷新</GlassButton>
          <GlassButton
            variant="primary" disabled={submitBlocked}
            onClick={openNew}
            title={submitBlocked ? '后端质检接口未实现，暂不能登记' : ''}
          >＋ 登记检验</GlassButton>
        </div>
      </div>

      {submitBlocked && (
        <div className="notice is-warn" style={{ marginBottom: 14, lineHeight: 1.8 }}>
          <b>后端未实现质检接口</b>：未找到 <span className="mono">/api/v1/quality/inspections</span>。
          KPI 与列表暂为空，登记结果暂时禁用；接口上线后页面即可使用。
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi">
          <div className="label">检验总数</div>
          <div className="value num">{stats.missing || stats.data?.total == null ? '—' : Number(stats.data.total).toLocaleString()}</div>
          <div className="hint">{stats.missing ? '后端未实现' : '累计检验批次'}</div>
          <div className="bar"><i style={{ width: '100%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">合格</div>
          <div className="value num" style={{ color: 'var(--good)' }}>
            {stats.missing || stats.data?.passed == null ? '—' : Number(stats.data.passed).toLocaleString()}
          </div>
          <div className="hint">result = 合格 / 部分合格通过数</div>
          <div className="bar"><i style={{ width: '100%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">不合格</div>
          <div className="value num" style={{ color: 'var(--bad)' }}>
            {stats.missing || stats.data?.failed == null ? '—' : Number(stats.data.failed).toLocaleString()}
          </div>
          <div className="hint">result = 不合格</div>
          <div className="bar"><i style={{ width: '100%' }} /></div>
        </div>
        <div className="kpi">
          <div className="label">合格率</div>
          <div className="value num">
            {stats.missing || stats.data?.pass_rate == null ? '—' : Number(stats.data.pass_rate).toFixed(1) + '%'}
          </div>
          <div className="hint">pass_rate 为 0–100 的百分比数值</div>
          <div
            className="bar"
          ><i style={{ width: Math.min(100, Number(stats.data?.pass_rate || 0)) + '%' }} /></div>
        </div>
      </div>

      {stats.error && !stats.missing && (
        <div className="notice is-warn" style={{ marginBottom: 12 }}>
          统计加载失败：{stats.error.message}
          <span style={{ marginLeft: 8 }}><GlassButton size="sm" onClick={loadStats}>重试</GlassButton></span>
        </div>
      )}

      <div className="toolbar">
        <input
          className="input" style={{ width: 170 }} placeholder="批次号"
          value={draft.batch_no}
          onChange={(e) => setDraft((f) => ({ ...f, batch_no: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && setApplied({ ...draft })}
        />
        <Select style={{ width: 130 }} value={draft.station} onChange={(e) => setDraft((f) => ({ ...f, station: e.target.value }))}>
          <option value="">全部工站</option>
          {STATIONS.map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select style={{ width: 130 }} value={draft.result} onChange={(e) => setDraft((f) => ({ ...f, result: e.target.value }))}>
          <option value="">全部结果</option>
          {RESULTS.map((r) => <option key={r}>{r}</option>)}
        </Select>
        <GlassButton variant="primary" onClick={() => setApplied({ ...draft })}>查询</GlassButton>
        <GlassButton
          onClick={() => {
            const empty = { batch_no: '', station: '', result: '' }
            setDraft(empty)
            setApplied(empty)
          }}
        >重置</GlassButton>
      </div>

      {list.missing ? (
        <div className="empty">
          <b>后端未实现质检列表接口</b>
          未找到 <span className="mono">GET /api/v1/quality/inspections</span>。
          列表筛选、KPI 与登记表单已就绪，后端接口上线后即可使用。
        </div>
      ) : list.error ? (
        <div className="notice is-warn">
          加载失败：{list.error.message}
          <span style={{ marginLeft: 8 }}><GlassButton size="sm" onClick={loadList}>重试</GlassButton></span>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>批次号</th><th>产品</th><th>工站</th><th>结果</th>
                <th className="num">检验数</th><th className="num">合格数</th><th className="num">不良数</th>
                <th>检验员</th><th>时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><strong className="mono">{r.batch_no}</strong></td>
                  <td className="mono">{r.product_code || '—'}</td>
                  <td>{r.station || '—'}</td>
                  <td><span className={`badge ${badgeClass(r.result)}`}><span className="dot" />{r.result || '—'}</span></td>
                  <td className="num">{Number(r.inspected_qty || 0).toLocaleString()}</td>
                  <td className="num" style={{ color: 'var(--good)' }}>{Number(r.passed_qty || 0).toLocaleString()}</td>
                  <td className="num" style={{ color: Number(r.defects || 0) > 0 ? 'var(--bad)' : undefined }}>
                    {Number(r.defects || 0).toLocaleString()}
                  </td>
                  <td>{r.inspector || '—'}</td>
                  <td className="mono" style={{ color: 'var(--text-faint)', fontSize: 12 }}>{r.created_at || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.loading && rows.length === 0 && (
            <div className="empty"><b>暂无检验记录</b>调整筛选条件，或点击「＋ 登记检验」录入</div>
          )}
        </div>
      )}

      {showNew && (
        <div className="modal-overlay" onClick={() => !busy && setShowNew(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>登记检验结果</h3>

            {submitBlocked && (
              <div className="notice is-warn" style={{ marginBottom: 12, lineHeight: 1.8 }}>
                <b>后端未实现</b>：未找到 <span className="mono">POST /api/v1/quality/inspections</span>，
                登记提交已禁用。
              </div>
            )}

            <div className="form-grid">
              <div className="field">
                <label>批次号 *</label>
                <input
                  className="input" value={form.batch_no} placeholder="如 LOT-2026-001"
                  disabled={submitBlocked || busy}
                  onChange={(e) => setF('batch_no', e.target.value)}
                />
              </div>
              <div className="field">
                <label>产品 *</label>
                <Select
                  value={form.product_code} disabled={submitBlocked || busy || prodsMissing}
                  onChange={(e) => setF('product_code', e.target.value)}
                >
                  <option value="" disabled>{prodsMissing ? '产品接口不可用' : '选择产品'}</option>
                  {prods.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>工站 *</label>
                <Select value={form.station} disabled={submitBlocked || busy} onChange={(e) => setF('station', e.target.value)}>
                  {STATIONS.map((s) => <option key={s}>{s}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>检验结果 *</label>
                <Select value={form.result} disabled={submitBlocked || busy} onChange={(e) => setF('result', e.target.value)}>
                  {RESULTS.map((r) => <option key={r}>{r}</option>)}
                </Select>
              </div>
              <div className="field">
                <label>检验数量 *</label>
                <input
                  className="input" type="number" min="1" value={form.inspected_qty}
                  disabled={submitBlocked || busy}
                  onChange={(e) => setF('inspected_qty', e.target.value)}
                />
              </div>
              <div className="field">
                <label>合格数量 *</label>
                <input
                  className="input" type="number" min="0" value={form.passed_qty}
                  disabled={submitBlocked || busy}
                  onChange={(e) => setF('passed_qty', e.target.value)}
                />
              </div>
              <div className="field">
                <label>不良数</label>
                <input
                  className="input" type="number" min="0" value={form.defects}
                  disabled={submitBlocked || busy}
                  onChange={(e) => setF('defects', e.target.value)}
                />
              </div>
              <div className="field">
                <label>检验员 *</label>
                <input
                  className="input" value={form.inspector} placeholder="姓名 / 工号"
                  disabled={submitBlocked || busy}
                  onChange={(e) => setF('inspector', e.target.value)}
                />
              </div>
            </div>

            {formErr && <div className="notice is-warn" style={{ marginTop: 12 }}>{formErr}</div>}

            <div className="modal-foot">
              <GlassButton onClick={() => !busy && setShowNew(false)}>取消</GlassButton>
              <GlassButton variant="primary" disabled={submitBlocked || busy} onClick={submit}>
                {busy ? '提交中…' : '提交登记'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
