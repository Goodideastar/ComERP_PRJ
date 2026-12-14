import { useEffect, useMemo, useState } from 'react'
import { api, useAuth, clearAuth, ROLE_PAGES } from './api'
import { useApi } from './useApi'
import LiquidGlass from './glass/LiquidGlass.jsx'
import GlassButton from './glass/GlassButton.jsx'
import TodoPanel from './components/TodoPanel.jsx'
import ChangePassword from './components/ChangePassword.jsx'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Sales from './pages/Sales.jsx'
import Production from './pages/Production.jsx'
import Quality from './pages/Quality.jsx'
import Purchase from './pages/Purchase.jsx'
import Warehouse from './pages/Warehouse.jsx'
import Rd from './pages/Rd.jsx'
import Projects from './pages/Projects.jsx'
import Finance from './pages/Finance.jsx'
import System from './pages/System.jsx'

// 侧边栏入口：物料 / BOM / 库存并入「仓库」页签，客户与报价并入「销售」页签
const ALL_PAGES = [
  { key: 'dashboard', name: '运营看板', icon: '◈', group: '总览' },
  { key: 'finance', name: '财务统计', icon: '¥', group: '总览' },
  { key: 'sales', name: '销售', icon: '▤', group: '业务' },
  { key: 'production', name: '生产', icon: '⚙', group: '业务' },
  { key: 'quality', name: '质检', icon: '◎', group: '业务' },
  { key: 'purchase', name: '采购', icon: '⇊', group: '业务' },
  { key: 'warehouse', name: '仓库', icon: '▦', group: '业务' },
  { key: 'rd', name: '研发', icon: '⚗', group: '业务' },
  { key: 'projects', name: '项目', icon: '◫', group: '业务' },
  { key: 'system', name: '系统管理', icon: '⚒', group: '系统' },
]
const GROUPS = ['总览', '业务', '系统']

// 前端统一挂载在 /ComERP/v1/ 下（Vite 的 base 提供），页面用路径路由而不是 hash：
//   /ComERP/v1/warehouse  ←→  #warehouse
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

function pageFromLocation() {
  let p = location.pathname
  if (p.startsWith(BASE)) p = p.slice(BASE.length)
  return p.replace(/^\/+|\/+$/g, '').split('/')[0] || 'dashboard'
}

export default function App() {
  const { me } = useAuth()
  const [current, setCurrent] = useState(pageFromLocation)
  // 每次导航自增，用来强制页面重新挂载——页面靠 URL 上的 ?tab= 决定初始页签
  const [navSeq, setNavSeq] = useState(0)
  const [showTodo, setShowTodo] = useState(false)
  const [showPwd, setShowPwd] = useState(false)
  const [todos, reloadTodos] = useApi(() => (me ? api.get('/todos') : null), [me?.username])

  // 浏览器前进 / 后退
  useEffect(() => {
    const onPop = () => setCurrent(pageFromLocation())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // 登录态失效（任意接口返回 401）时切回登录页
  useEffect(() => {
    const onUnauth = () => clearAuth()
    window.addEventListener('erp:unauthorized', onUnauth)
    return () => window.removeEventListener('erp:unauthorized', onUnauth)
  }, [])

  const allowed = useMemo(() => ROLE_PAGES[me?.role] || [], [me])

  const groups = useMemo(
    () =>
      GROUPS.map((title) => ({
        title,
        items: ALL_PAGES.filter((p) => p.group === title && allowed.includes(p.key)),
      })).filter((g) => g.items.length),
    [allowed],
  )

  // 路径指向无权访问 / 已不存在的页面时回落到看板（用 replace，不留历史记录）
  useEffect(() => {
    if (me && !allowed.includes(current)) goto('dashboard', true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, allowed, current])

  if (!me) return <Login />

  function goto(key, replace = false, tab = '') {
    setCurrent(key)
    const url = `${BASE}/${key}` + (tab ? `?tab=${encodeURIComponent(tab)}` : '')
    if (replace) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
    setNavSeq((n) => n + 1)
  }

  function logout() {
    clearAuth()
    history.replaceState(null, '', `${BASE}/`)
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <LiquidGlass className="sidebar-glass" radius={26} blur={0.3} saturation={180}>
          <div className="brand">
            <div className="logo">ERP</div>
            <div>
              <b>电子厂 ERP</b>
            </div>
          </div>

          <button type="button" className="todo-trigger" onClick={() => { setShowTodo(true); reloadTodos() }}>
            <span>待办</span>
            {todos?.total > 0 && (
              <span className={`todo-count${todos.urgent ? ' is-urgent' : ''}`}>{todos.total}</span>
            )}
          </button>

          <nav className="nav">
            {groups.map((g) => (
              <div key={g.title}>
                <div className="nav-group-title">{g.title}</div>
                {g.items.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className={`nav-item ${current === p.key ? 'active' : ''}`}
                    onClick={() => goto(p.key)}
                  >
                    <span className="ic">{p.icon}</span>
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="user-chip">
            <div className="avatar">{(me.name || me.username || '?')[0]}</div>
            <div className="meta">
              <b>{me.name || me.username}</b>
              <span>{me.role} · 登录中</span>
            </div>
            <GlassButton
              className="logout-glass" title="修改密码" aria-label="修改密码"
              onClick={() => setShowPwd(true)}
            >
              {/* 钥匙图标：修改密码 */}
              <svg
                viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              >
                <circle cx="8" cy="12" r="3.2" />
                <path d="M11.2 12H21" />
                <path d="M17 12v3" />
                <path d="M20 12v2" />
              </svg>
            </GlassButton>
            <GlassButton className="logout-glass" title="退出登录" onClick={logout}>
              {/* 内联 SVG 电源图标：⏻ 字符在部分系统字体里缺字形，会渲染成方框 */}
              <svg
                viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              >
                <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
                <line x1="12" y1="2" x2="12" y2="12" />
              </svg>
            </GlassButton>
          </div>
        </LiquidGlass>
      </aside>

      <main className="main" key={navSeq}>
        {current === 'dashboard' && <Dashboard onGoto={goto} />}
        {current === 'sales' && <Sales />}
        {current === 'production' && <Production />}
        {current === 'quality' && <Quality />}
        {current === 'purchase' && <Purchase />}
        {current === 'warehouse' && <Warehouse />}
        {current === 'rd' && <Rd />}
        {current === 'projects' && <Projects />}
        {current === 'finance' && <Finance />}
        {current === 'system' && <System />}
      </main>

      {showTodo && (
        <TodoPanel
          onClose={() => setShowTodo(false)}
          onJump={(page, tab) => {
            setShowTodo(false)
            goto(page, false, tab)
          }}
        />
      )}

      {showPwd && <ChangePassword onClose={() => setShowPwd(false)} />}
    </div>
  )
}
