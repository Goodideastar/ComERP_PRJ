import { useState } from 'react'
import { api, toast, useAuth } from '../api'
import { useApi } from '../useApi'
import GlassButton from '../glass/GlassButton.jsx'
import Select from '../components/Select.jsx'

const ROLE_BADGE = {
  老板: 'b-blue', 销售: 'b-green', 仓管: 'b-amber', 生产: '', 研发: 'b-violet', 项目: 'b-cyan',
}

export default function System() {
  const { me } = useAuth()
  const isBoss = me?.role === '老板'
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
        {isBoss && (
          <div className="actions">
            <GlassButton variant="primary" onClick={() => setShowNew(true)}>＋ 新建用户</GlassButton>
          </div>
        )}
      </div>

      {isBoss ? (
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
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 10, lineHeight: 1.9 }}>
            <b>角色权限说明</b><br />
            <span className="badge b-blue" style={{ marginRight: 6 }}><span className="dot" />老板</span>全部模块 + 用户管理<br />
            <span className="badge b-green" style={{ marginRight: 6 }}><span className="dot" />销售</span>销售 / 客户 / 报价 / 生产查看 / 财务<br />
            <span className="badge b-amber" style={{ marginRight: 6 }}><span className="dot" />仓管</span>采购 / 仓库（含领料与出入库审核）<br />
            <span className="badge" style={{ marginRight: 6 }}><span className="dot" />生产</span>工单报工 / 仓库领料申请<br />
            <span className="badge b-violet" style={{ marginRight: 6 }}><span className="dot" />研发</span>ECN 工程变更 / 试产打样 / 项目 / 仓库<br />
            <span className="badge b-cyan" style={{ marginRight: 6 }}><span className="dot" />项目</span>项目立项与任务 / 销售 / 生产 / 财务
          </div>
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
            <div className="value" style={{ fontSize: 20 }}>规划中</div>
            <div className="hint">下一版本将记录登录与关键操作留痕</div>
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
