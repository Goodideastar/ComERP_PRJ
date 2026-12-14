import { useEffect, useState } from 'react'
import { api, toast, clearAuth, isMissingEndpoint } from '../api'
import GlassButton from '../glass/GlassButton.jsx'

/**
 * 修改密码弹窗。
 *
 * 后端接口 POST /auth/change-password 是 v2 契约，可能尚未合入：
 * 打开弹窗时先 HEAD 探测路由，404/501/网络不可达则显示「后端未实现」并禁用提交；
 * 提交过程中才遇到 404 也同样降级，不弹 toast 刷屏。
 * 新密码长度与后端/验收统一为 **8 位**。
 */
const MIN_LEN = 8

export default function ChangePassword({ onClose }) {
  const [checking, setChecking] = useState(true)
  const [available, setAvailable] = useState(true)
  const [form, setForm] = useState({ old_password: '', new_password: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const status = await api.probe('/auth/change-password')
        if (!alive) return
        // 404/501 = 路由不存在；其余（200/401/405/422…）说明后端已注册该路径
        setAvailable(!(status === 404 || status === 501))
      } catch {
        if (alive) setAvailable(false)
      } finally {
        if (alive) setChecking(false)
      }
    })()
    return () => { alive = false }
  }, [])

  const tooShort = form.new_password.length > 0 && form.new_password.length < MIN_LEN
  const mismatch = form.confirm.length > 0 && form.new_password !== form.confirm
  const canSubmit =
    available && !checking && !busy && !done &&
    form.old_password.length > 0 && form.new_password.length >= MIN_LEN && form.new_password === form.confirm

  async function submit() {
    setErr('')
    if (!form.old_password) return setErr('请输入旧密码')
    if (form.new_password.length < MIN_LEN) return setErr(`新密码至少 ${MIN_LEN} 位`)
    if (form.new_password !== form.confirm) return setErr('两次输入的新密码不一致')
    setBusy(true)
    try {
      await api.post('/auth/change-password', {
        old_password: form.old_password,
        new_password: form.new_password,
      })
      setDone(true)
      toast('密码已修改，建议重新登录')
    } catch (e) {
      if (e.status === 401) return
      if (isMissingEndpoint(e)) {
        setAvailable(false)
        setErr('后端未实现 /auth/change-password，暂不能在线修改密码')
      } else {
        setErr(e.message || '修改失败')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose?.()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>修改密码</h3>

        {checking && (
          <div className="notice" style={{ marginBottom: 14 }}>正在检查后端接口…</div>
        )}

        {!checking && !available && (
          <div className="notice is-warn" style={{ marginBottom: 14, lineHeight: 1.8 }}>
            <b>后端未实现</b>：未找到 <span className="mono">POST /api/v1/auth/change-password</span>，
            暂时无法在线修改密码。前端表单与校验已就绪，后端接口上线后即可使用。
          </div>
        )}

        {done ? (
          <>
            <div className="notice" style={{ lineHeight: 1.8 }}>
              <b>密码已修改成功。</b>当前登录态仍然有效，建议立即退出并使用新密码重新登录。
            </div>
            <div className="modal-foot">
              <GlassButton onClick={onClose}>稍后再说</GlassButton>
              <GlassButton variant="primary" onClick={() => clearAuth()}>退出并重新登录</GlassButton>
            </div>
          </>
        ) : (
          <>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
              <div className="field">
                <label>旧密码 *</label>
                <input
                  className="input" type="password" autoFocus disabled={!available || busy}
                  value={form.old_password} placeholder="当前登录密码"
                  onChange={(e) => set('old_password', e.target.value)}
                />
              </div>
              <div className="field">
                <label>新密码 *（至少 {MIN_LEN} 位）</label>
                <input
                  className="input" type="password" disabled={!available || busy}
                  value={form.new_password} placeholder={`至少 ${MIN_LEN} 位`}
                  onChange={(e) => set('new_password', e.target.value)}
                />
                {tooShort && (
                  <span style={{ fontSize: 11.5, color: 'var(--bad)', fontWeight: 600 }}>
                    新密码至少 {MIN_LEN} 位（当前 {form.new_password.length} 位）
                  </span>
                )}
              </div>
              <div className="field">
                <label>确认新密码 *</label>
                <input
                  className="input" type="password" disabled={!available || busy}
                  value={form.confirm} placeholder="再次输入新密码"
                  onChange={(e) => set('confirm', e.target.value)}
                />
                {mismatch && (
                  <span style={{ fontSize: 11.5, color: 'var(--bad)', fontWeight: 600 }}>
                    两次输入的新密码不一致
                  </span>
                )}
              </div>
            </div>

            {err && (
              <div className="notice is-warn" style={{ marginTop: 12 }}>{err}</div>
            )}

            <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginTop: 12, lineHeight: 1.7 }}>
              密码规则：新密码不少于 {MIN_LEN} 位；修改成功后建议重新登录。
            </div>

            <div className="modal-foot">
              <GlassButton onClick={() => !busy && onClose?.()}>取消</GlassButton>
              <GlassButton variant="primary" disabled={!canSubmit} onClick={submit}>
                {busy ? '提交中…' : '确认修改'}
              </GlassButton>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
