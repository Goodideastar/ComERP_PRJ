import { useSyncExternalStore } from 'react'

const API = '/api/v1'

/* ───────────── 登录态：极简可订阅 store ─────────────
   不引入状态库，够用即可：登录态变化时通知订阅者重渲染。 */

function readUser() {
  try { return JSON.parse(localStorage.getItem('erp_user') || 'null') } catch { return null }
}

let auth = {
  token: localStorage.getItem('erp_token') || '',
  me: readUser(),
}
const listeners = new Set()
const notify = () => listeners.forEach(fn => fn())

export function getAuth() { return auth }
export function subscribeAuth(fn) { listeners.add(fn); return () => listeners.delete(fn) }

export function useAuth() {
  return useSyncExternalStore(subscribeAuth, getAuth)
}

export function saveAuth(token, user) {
  auth = { token, me: user }
  localStorage.setItem('erp_token', token)
  localStorage.setItem('erp_user', JSON.stringify(user))
  notify()
}

export function clearAuth() {
  auth = { token: '', me: null }
  localStorage.removeItem('erp_token')
  localStorage.removeItem('erp_user')
  notify()
}

/* ───────────── 请求 ───────────── */

async function req(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`
  const res = await fetch(API + path, { ...options, headers })
  if (res.status === 401) {
    clearAuth()
    window.dispatchEvent(new CustomEvent('erp:unauthorized'))
  }
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const msg = data?.detail || `请求失败 (${res.status})`
    const e = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
    e.status = res.status
    e.data = data
    throw e
  }
  return data
}

export const api = {
  get: (p) => req(p),
  post: (p, body) => req(p, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  // 只探测路径是否存在：HEAD 不执行业务逻辑，也不会被 CORS 预检拦截。
  // 404/501 视为后端未实现；200/405 等状态说明路由已注册
  // （FastAPI 对「只有 POST 的已存在路径」返回 405 Method Not Allowed）。
  probe: async (p) => {
    const headers = auth.token ? { Authorization: `Bearer ${auth.token}` } : {}
    const res = await fetch(API + p, { method: 'HEAD', headers })
    return res.status
  },
}

/* ───────────── 提示 ───────────── */

export function toast(msg, type = 'success') {
  const el = document.createElement('div')
  el.className = `toast ${type}`
  el.textContent = msg
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 3200)
}

/* ───────────── 状态徽标配色 ───────────── */

const BADGE = {
  待排产: 'b-blue', 生产中: 'b-amber', 已完工: 'b-green', 已发货: 'b-green',
  已取消: 'b-dim', 已关闭: 'b-dim', 待开料: 'b-blue',
  待收货: 'b-blue', 部分收货: 'b-amber', 已入库: 'b-green',
  // 财务核销状态
  未收: 'b-amber', 部分收款: 'b-blue', 已收款: 'b-green',
  未付: 'b-amber', 部分付款: 'b-blue', 已付款: 'b-green',
  // 质检结果
  合格: 'b-green', 部分合格: 'b-amber', 不合格: 'b-red',
}
export function badgeClass(status) { return BADGE[status] || 'b-dim' }

/**
 * 后端接口尚未实现（404 / 501）或网络不可达。
 *
 * 新增页面（改密 / 审计 / 财务核销 / 质检 / 报价预览）在后端未合入时
 * 必须优雅降级：用本函数识别「未实现」，页面展示空态 + 说明并禁用提交，
 * 不要弹 toast、更不要刷屏。
 */
export function isMissingEndpoint(e) {
  if (!e) return true
  return !e.status || e.status === 404 || e.status === 501
}

/* ───────────── 各角色可访问的页面 ───────────── */

export const ROLE_PAGES = {
  老板: ['dashboard', 'sales', 'production', 'quality', 'purchase', 'warehouse', 'rd', 'projects', 'finance', 'system'],
  销售: ['dashboard', 'sales', 'production', 'finance'],
  采购: ['dashboard', 'purchase', 'warehouse', 'finance'],
  仓管: ['dashboard', 'purchase', 'warehouse'],
  生产: ['dashboard', 'production', 'warehouse', 'quality'],
  研发: ['dashboard', 'rd', 'projects', 'warehouse', 'quality'],
  项目: ['dashboard', 'projects', 'sales', 'production', 'finance'],
}
