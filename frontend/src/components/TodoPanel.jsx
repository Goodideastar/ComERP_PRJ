import { useApi } from '../useApi'
import { api } from '../api'
import GlassButton from '../glass/GlassButton.jsx'

const TYPE_META = {
  approval: { name: '出入库审核', icon: '▦' },
  ecn: { name: 'ECN 审核', icon: '⚗' },
  npi: { name: '试产评审', icon: '⚗' },
  shortage: { name: '缺料待下单', icon: '⇊' },
  shortage_order: { name: '订单缺料阻塞', icon: '⇊' },
  ship: { name: '已完工待发货', icon: '▤' },
  order: { name: '交期风险', icon: '▤' },
  // ◫ 在部分字号下缺字形会渲染成方框，这里用 ▣
  task: { name: '项目任务', icon: '▣' },
}

/**
 * 待办面板：聚合各模块「需要我处理」的单据，点击直接跳到对应页面与页签。
 * 数据来自 GET /api/v1/todos，服务端已按角色过滤。
 */
export default function TodoPanel({ onClose, onJump }) {
  const [data, reload] = useApi(() => api.get('/todos'))
  const items = data?.items || []

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h3>
            我的待办
            {data && (
              <span style={{ marginLeft: 10, fontSize: 12.5, fontWeight: 600, color: 'var(--text-dim)' }}>
                共 {data.total} 条{data.urgent ? ` · 紧急 ${data.urgent}` : ''}
              </span>
            )}
          </h3>
          <GlassButton size="sm" onClick={reload}>刷新</GlassButton>
        </div>

        {items.length === 0 && (
          <div className="empty" style={{ marginTop: 12 }}>
            <b>没有待办</b>需要你处理的单据会出现在这里
          </div>
        )}

        <div className="todo-list">
          {items.map((it, i) => {
            const meta = TYPE_META[it.type] || { name: it.type, icon: '•' }
            return (
              <button
                key={`${it.type}-${it.ref_no}-${i}`}
                type="button"
                className={`todo-item${it.urgent ? ' is-urgent' : ''}`}
                onClick={() => onJump(it.page, it.tab)}
              >
                <span className="todo-ic">{meta.icon}</span>
                <span className="todo-body">
                  <span className="todo-title">
                    {it.urgent && <span className="badge b-red" style={{ marginRight: 6 }}>紧急</span>}
                    {it.title}
                  </span>
                  <span className="todo-sub">{it.sub}</span>
                </span>
                <span className="todo-go">{meta.name} →</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
