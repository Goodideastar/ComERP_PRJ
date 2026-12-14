import { useState } from 'react'
import { api, toast } from '../../api'
import { useApi } from '../../useApi'
import GlassButton from '../../glass/GlassButton.jsx'
import Select from '../../components/Select.jsx'

export default function ProductStockTab({ onChanged }) {
  const [prods, reload] = useApi(() => api.get('/warehouse/products'))
  const [form, setForm] = useState({ product_id: '', quantity: 1, remark: '' })
  const [mov, setMov] = useState(null)
  const list = prods || []

  async function submit() {
    if (!form.product_id) return toast('请选择产品', 'error')
    if (!form.quantity || form.quantity <= 0) return toast('数量必须大于 0', 'error')
    try {
      const r = await api.post('/warehouse/product-stock-ins', {
        product_id: Number(form.product_id),
        quantity: Number(form.quantity),
        remark: form.remark,
      })
      toast(`入库申请 ${r.approval_no} 已提交，待仓库审核`)
      setForm((f) => ({ ...f, quantity: 1, remark: '' }))
      onChanged?.()
    } catch (e) { toast(e.message, 'error') }
  }

  async function openMov(p) {
    try {
      setMov({ code: p.code, rows: await api.get(`/warehouse/products/${p.code}/movements`) })
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="section-title" style={{ marginTop: 0 }}>提交入库申请</div>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="field">
            <label>产品 *</label>
            <Select
               value={form.product_id}
              onChange={(e) => setForm((f) => ({ ...f, product_id: e.target.value }))}
            >
              <option value="" disabled>选择成品 / 半成品</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>{p.code} · {p.name}（{p.kind}）</option>
              ))}
            </Select>
          </div>
          <div className="field">
            <label>数量 *</label>
            <input
              className="input" type="number" min="1" value={form.quantity}
              onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
            />
          </div>
          <div className="field">
            <label>备注</label>
            <input
              className="input" value={form.remark} placeholder="可选"
              onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
            />
          </div>
        </div>
        <div className="row-between" style={{ marginTop: 14 }}>
          <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
            报工完工会自动入成品库存；这里提交的是手工入库申请，审核通过后生效
          </span>
          <GlassButton variant="primary" onClick={submit}>提交审核</GlassButton>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>编码</th><th>名称</th><th>类型</th><th>版本</th><th className="num">库存</th><th>流水</th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td><strong className="mono">{p.code}</strong></td>
                <td>{p.name}</td>
                <td>
                  <span className={`badge ${p.kind === '半成品' ? 'b-amber' : 'b-blue'}`}>
                    <span className="dot" />{p.kind}
                  </span>
                </td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{p.version || '—'}</td>
                <td className="num"><strong>{p.stock.toLocaleString()}</strong> {p.unit}</td>
                <td><GlassButton size="sm" onClick={() => openMov(p)}>查看</GlassButton></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty"><b>暂无产品</b>到「制作 BOM」页签创建产品</div>}
      </div>

      {mov && (
        <div className="modal-overlay" onClick={() => setMov(null)}>
          <div className="modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>库存流水 · <span className="mono">{mov.code}</span></h3>
              <GlassButton size="sm" onClick={() => setMov(null)}>关闭</GlassButton>
            </div>
            {mov.rows.length === 0 ? (
              <div className="empty" style={{ padding: 16 }}><b>暂无流水</b></div>
            ) : (
              <div className="row-list" style={{ marginTop: 10 }}>
                {mov.rows.map((r, i) => (
                  <div className="row-item" key={i}>
                    <div>
                      <span className={`badge ${r.delta >= 0 ? 'b-green' : 'b-amber'}`}>
                        <span className="dot" />{r.type}
                      </span>
                      <span className="mono" style={{ color: 'var(--text-faint)', fontSize: 11.5, marginLeft: 8 }}>
                        {r.ref || '—'}
                      </span>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div
                        className="num"
                        style={{ color: r.delta >= 0 ? 'var(--good)' : 'var(--warn)', fontWeight: 800 }}
                      >
                        {r.delta >= 0 ? '+' : ''}{r.delta.toLocaleString()}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                        结存 <span className="num">{r.after.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
