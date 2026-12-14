import { useCallback, useEffect, useState } from 'react'
import { api, toast, useAuth, isMissingEndpoint } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'
import Tabs from '../components/Tabs.jsx'

const ROLE_BADGE = {
  老板: 'b-blue', 销售: 'b-green', 仓管: 'b-amber', 生产: '', 研发: 'b-violet', 项目: 'b-cyan',
}

export default function System() {
  const { me } = useAuth()
  const isBoss = me?.role === '老板'
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'users')
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState({ username: '', password: '', name: '', role: '销售' })

  const [users, reload] = useApi(() => (isBoss ? api.get('/users') : Promise.resolve([])), [isBoss])
  const list = users || []

  async function createUser() {
    if (!form.username || !form.password) return toast('用户名和密码必填', 'error')
    try {
      await api.post('/users', form)
      setShowNew(false)
      setForm({ username: '', password: '', name: '', role: '销售' })
      toast('用户已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>系统管理</h2>
        </div>
        {isBoss && tab === 'users' && (
          <div className="actions">
            <GlassButton variant="primary" onClick={() => setShowNew(true)}>＋ 新建用户</GlassButton>
          </div>
        )}
      </div>

      {isBoss ? (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { key: 'users', name: '用户与角色' },
              { key: 'audit', name: '操作日志' },
            ]}
          />

          {tab === 'users' && <UsersPanel list={list} />}
          {tab === 'audit' && <AuditLog />}
        </>
      ) : (
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="kpi">
            <div className="label">当前角色</div>
            <div className="value" style={{ fontSize: 20 }}>{me?.role}</div>
            <div className="hint">可见模块由角色决定，如需调整请联系老板账号</div>
          </div>
          <div className="kpi">
            <div className="label">数据备份</div>
            <div className="value mono" style={{ fontSize: 20 }}>erp.db</div>
            <div className="hint">单文件 SQLite，定期复制该文件即可备份，无外部依赖</div>
          </div>
          <div className="kpi">
            <div className="label">审计日志</div>
            <div className="value" style={{ fontSize: 20 }}>仅老板可见</div>
            <div className="hint">操作日志页签只在老板账号下展示</div>
          </div>
        </div>
      )}

      {showNew && (
        <div className="modal-overlay" onClick={() => setShowNew(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>新建用户</h3>
            <div className="form-grid">
              <div className="field">
                <label>用户名 *</label>
                <input
                  className="input" value={form.username} placeholder="sales01"
                  onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>密码 *</label>
                <input
                  className="input" type="password" value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>姓名</label>
                <input
                  className="input" value={form.name} placeholder="张销售"
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>角色</label>
                <Select
                  value={form.role}
                  onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                >
                  <option>销售</option><option>采购</option><option>仓管</option><option>生产</option>
                  <option>研发</option><option>项目</option><option>老板</option>
                </Select>
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShowNew(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={createUser}>创建</GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function UsersPanel({ list }) {
  return (
    <>
      <div className="section-title" style={{ marginTop: 0 }}>用户与角色</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>用户名</th><th>姓名</th><th>角色</th><th>创建时间</th></tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td><strong className="mono">{u.username}</strong></td>
                <td>{u.name}</td>
                <td><span className={`badge ${ROLE_BADGE[u.role] || ''}`}><span className="dot" />{u.role}</span></td>
                <td style={{ color: 'var(--text-faint)' }}>{u.created_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty">暂无用户</div>}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 10, lineHeight: 1.9 }}>
        <b>角色权限说明</b><br />
        <span className="badge b-blue" style={{ marginRight: 6 }}><span className="dot" />老板</span>全部模块 + 用户管理 + 操作日志<br />
        <span className="badge b-green" style={{ marginRight: 6 }}><span className="dot" />销售</span>销售 / 客户 / 报价 / 生产查看 / 财务<br />
        <span className="badge b-amber" style={{ marginRight: 6 }}><span className="dot" />采购</span>采购 / 仓库 / 财务（应收应付核销）<br />
        <span className="badge b-amber" style={{ marginRight: 6 }}><span className="dot" />仓管</span>采购 / 仓库（含领料与出入库审核）<br />
        <span className="badge" style={{ marginRight: 6 }}><span className="dot" />生产</span>工单报工 / 仓库领料申请 / 质检<br />
        <span className="badge b-violet" style={{ marginRight: 6 }}><span className="dot" />研发</span>ECN 工程变更 / 试产打样 / 项目 / 仓库 / 质检<br />
        <span className="badge b-cyan" style={{ marginRight: 6 }}><span className="dot" />项目</span>项目立项与任务 / 销售 / 生产 / 财务
      </div>
    </>
  )
}

/* ───────── 操作日志（仅老板可见） ─────────
   GET /audit-logs?operator=&action=&from=&to=&page=&page_size=
   后端未实现（404/网络错误）时显示空态说明，不弹 toast。 */
const PAGE_SIZE = 20
const EMPTY_FILTERS = { operator: '', action: '', from: '', to: '' }

function AuditLog() {
  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [query, setQuery] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ loading: true, data: null, missing: false, error: null })

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }))
    const qs = new URLSearchParams()
    if (query.operator) qs.set('operator', query.operator)
    if (query.action) qs.set('action', query.action)
    if (query.from) qs.set('from', query.from)
    if (query.to) qs.set('to', query.to)
    qs.set('page', String(page))
    qs.set('page_size', String(PAGE_SIZE))
    try {
      const data = await api.get('/audit-logs?' + qs.toString())
      setState({ loading: false, data, missing: false, error: null })
    } catch (e) {
      if (e.status === 401) return
      setState({ loading: false, data: null, missing: isMissingEndpoint(e), error: e })
    }
  }, [query, page])

  useEffect(() => { load() }, [load])

  const rows = Array.isArray(state.data) ? state.data : (state.data?.items || [])
  const total = Array.isArray(state.data) ? state.data.length : Number(state.data?.total || 0)
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  function applyFilters() {
    setPage(1)
    setQuery({ ...draft })
  }

  function resetFilters() {
    setDraft(EMPTY_FILTERS)
    setQuery(EMPTY_FILTERS)
    setPage(1)
  }

  return (
    <>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <input
          className="input" style={{ width: 150 }} placeholder="操作人" value={draft.operator}
          onChange={(e) => setDraft((f) => ({ ...f, operator: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
        />
        <input
          className="input" style={{ width: 170 }} placeholder="动作（如 登录 / 创建订单）" value={draft.action}
          onChange={(e) => setDraft((f) => ({ ...f, action: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
        />
        <label style={{ fontSize: 12, color: 'var(--text-dim)' }}>从</label>
        <input
          className="input" type="date" style={{ width: 150 }} value={draft.from}
          onChange={(e) => setDraft((f) => ({ ...f, from: e.target.value }))}
        />
        <label style={{ fontSize: 12, color: 'var(--text-dim)' }}>到</label>
        <input
          className="input" type="date" style={{ width: 150 }} value={draft.to}
          onChange={(e) => setDraft((f) => ({ ...f, to: e.target.value }))}
        />
        <GlassButton variant="primary" onClick={applyFilters}>查询</GlassButton>
        <GlassButton onClick={resetFilters}>重置</GlassButton>
        <GlassButton size="sm" onClick={load}>刷新</GlassButton>
      </div>

      {state.loading && <div className="notice" style={{ marginBottom: 12 }}>正在加载操作日志…</div>}

      {state.missing && (
        <div className="empty">
          <b>后端未实现操作日志接口</b>
          未找到 <span className="mono">GET /api/v1/audit-logs</span>。
          页面筛选、分页与表格已就绪，后端接口上线后即可查看。当前不会记录或展示任何审计数据。
        </div>
      )}

      {!state.loading && state.error && !state.missing && (
        <div className="notice is-warn" style={{ marginBottom: 12 }}>
          加载失败：{state.error.message}
          <span style={{ marginLeft: 8 }}><GlassButton size="sm" onClick={load}>重试</GlassButton></span>
        </div>
      )}

      {!state.missing && !state.error && (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>操作人</th><th>动作</th><th>对象</th><th>详情</th><th>时间</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.operator || '—'}</strong></td>
                    <td><span className="badge b-blue"><span className="dot" />{r.action || '—'}</span></td>
                    <td className="mono" style={{ color: 'var(--text-dim)' }}>{r.target || '—'}</td>
                    <td
                      title={typeof r.detail === 'string' ? r.detail : ''}
                      style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-dim)' }}
                    >
                      {r.detail || '—'}
                    </td>
                    <td className="mono" style={{ color: 'var(--text-faint)', fontSize: 12 }}>{r.created_at || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && (
              <div className="empty"><b>没有符合条件的操作日志</b>调整操作人 / 动作 / 时间范围后重试</div>
            )}
          </div>

          <div className="row-between" style={{ marginTop: 12 }}>
            <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
              第 {page} / {pages} 页 · 共 {total} 条
            </span>
            <div className="row" style={{ gap: 8 }}>
              <GlassButton size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>上一页</GlassButton>
              <GlassButton size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>下一页</GlassButton>
            </div>
          </div>
        </>
      )}
    </>
  )
}
