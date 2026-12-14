import { useState } from 'react'
import { api, saveAuth } from '../api'
import LiquidGlass from '../glass/LiquidGlass.jsx'
import GlassButton from '../glass/GlassButton.jsx'

export default function Login() {
  const [u, setU] = useState('admin')
  const [p, setP] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function login() {
    setBusy(true)
    setErr('')
    try {
      const r = await api.post('/auth/login', { username: u, password: p })
      saveAuth(r.token, r.user)
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const onEnter = (e) => { if (e.key === 'Enter') login() }

  return (
    <div className="login-wrap">
      <LiquidGlass className="login-card" radius={26} blur={0.3} saturation={180}>
        <div className="brand" style={{ padding: '0 0 14px' }}>
          <div className="logo">ERP</div>
          <div>
            <b style={{ fontSize: 16 }}>电子厂 ERP</b>
          </div>
        </div>

        <div className="field">
          <label>用户名</label>
          <input
            className="input" value={u} autoFocus
            onChange={(e) => setU(e.target.value)} onKeyDown={onEnter}
            placeholder="admin"
          />
        </div>
        <div className="field">
          <label>密码</label>
          <input
            className="input" type="password" value={p}
            onChange={(e) => setP(e.target.value)} onKeyDown={onEnter}
            placeholder="••••••••"
          />
        </div>

        <GlassButton variant="primary" block className="login-btn" disabled={busy} onClick={login}>
          {busy ? '登录中…' : '登录'}
        </GlassButton>

        {err ? (
          <div className="hint" style={{ color: 'var(--bad)' }}>{err}</div>
        ) : (
          <div className="hint">
            默认账号 <code>admin / admin123</code>（老板角色，全部权限）。
            登录后由老板在「系统管理」中创建 销售 / 仓管 / 生产 账号。
          </div>
        )}
      </LiquidGlass>
    </div>
  )
}
