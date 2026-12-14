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
}
export function badgeClass(status) { return BADGE[status] || 'b-dim' }

/* ───────────── 各角色可访问的页面 ───────────── */

export const ROLE_PAGES = {
  老板: ['dashboard', 'sales', 'production', 'purchase', 'warehouse', 'rd', 'projects', 'finance', 'system'],
  销售: ['dashboard', 'sales', 'production', 'finance'],
  采购: ['dashboard', 'purchase', 'warehouse'],
  仓管: ['dashboard', 'purchase', 'warehouse'],
  生产: ['dashboard', 'production', 'warehouse'],
  研发: ['dashboard', 'rd', 'projects', 'warehouse'],
  项目: ['dashboard', 'projects', 'sales', 'production', 'finance'],
}
