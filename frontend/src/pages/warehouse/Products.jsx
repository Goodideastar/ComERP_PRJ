import { useState } from 'react'
import { api, toast } from '../../api'
import { useApi } from '../../useApi'
import GlassButton from '../../glass/GlassButton.jsx'
import Select from '../../components/Select.jsx'

const emptyForm = () => ({ code: '', name: '', version: '', unit: 'pcs', kind: '成品', bom: [] })
const emptyRow = () => ({ sku: '', quantity: 1, location: '' })

export default function Products() {
  const [data, reload] = useApi(async () => {
    const [prods, mats] = await Promise.all([api.get('/products'), api.get('/materials')])
    return { prods, mats }
  })
  const [sel, setSel] = useState(null)
  const [show, setShow] = useState(false)
  const [form, setForm] = useState(emptyForm())

  const prods = data?.prods || []
  const mats = data?.mats || []

  const setRow = (i, k, v) =>
    setForm((f) => ({ ...f, bom: f.bom.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)) }))

  async function save() {
    if (!form.code || !form.name) return toast('编码和名称必填', 'error')
    try {
      const p = await api.post('/products', {
        code: form.code, name: form.name, version: form.version, unit: form.unit, kind: form.kind,
        bom: form.bom.filter((r) => r.sku).map((r) => ({
          sku: r.sku, quantity: Number(r.quantity) || 1, location: r.location,
        })),
      })
      setShow(false)
      setSel(p)
      toast('产品已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <GlassButton variant="primary" onClick={() => { setForm(emptyForm()); setShow(true) }}>
          ＋ 新增产品
        </GlassButton>
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          产品档案与物料清单（BOM），决定领料与缺料测算
        </span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>产品编码</th><th>名称</th><th>类型</th><th>版本</th><th>单位</th>
              <th className="num">库存</th><th>BOM 行数</th><th></th>
            </tr>
          </thead>
          <tbody>
            {prods.map((p) => (
              <tr key={p.id}>
                <td><strong className="mono">{p.code}</strong></td>
                <td>{p.name}</td>
                <td>
                  <span className={`badge ${p.kind === '半成品' ? 'b-amber' : 'b-blue'}`}>
                    <span className="dot" />{p.kind}
                  </span>
                </td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{p.version}</td>
                <td>{p.unit}</td>
                <td className="num"><strong>{(p.stock || 0).toLocaleString()}</strong></td>
                <td><span className="badge b-blue"><span className="dot" />{p.bom.length} 行</span></td>
                <td><GlassButton size="sm" onClick={() => setSel(p)}>查看 BOM</GlassButton></td>
              </tr>
            ))}
          </tbody>
        </table>
        {prods.length === 0 && <div className="empty"><b>暂无产品</b>销售订单依赖产品档案，先建一个</div>}
      </div>

      {/* BOM 明细 */}
      {sel && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>
              <span className="mono">{sel.code}</span> · {sel.name} — BOM 明细
              {sel.bom_version && (
                <span className="badge b-blue" style={{ marginLeft: 8 }}>
                  <span className="dot" />版本 {sel.bom_version}
                </span>
              )}
            </div>
            <GlassButton size="sm" onClick={() => setSel(null)}>关闭</GlassButton>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>物料编码</th><th>名称</th><th className="num">单位用量</th><th>位号</th></tr></thead>
              <tbody>
                {sel.bom.map((b, i) => (
                  <tr key={i}>
                    <td><strong className="mono">{b.sku}</strong></td>
                    <td>{b.name}</td>
                    <td className="num">{b.quantity}</td>
                    <td className="mono" style={{ color: 'var(--text-dim)' }}>{b.location || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 新增产品 */}
      {show && (
        <div className="modal-overlay" onClick={() => setShow(false)}>
          <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <h3>新增产品</h3>
            <div className="form-grid">
              <div className="field">
                <label>产品编码 *</label>
                <input className="input" value={form.code} placeholder="PCBA-001"
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} />
              </div>
              <div className="field">
                <label>名称 *</label>
                <input className="input" value={form.name} placeholder="主控板"
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="field">
                <label>类型</label>
                <Select  value={form.kind}
                  onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
                  <option>成品</option><option>半成品</option>
                </Select>
              </div>
              <div className="field">
                <label>版本</label>
                <input className="input" value={form.version} placeholder="A1"
                  onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))} />
              </div>
              <div className="field">
                <label>单位</label>
                <input className="input" value={form.unit} placeholder="pcs"
                  onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-dim)' }}>
                  BOM 明细（物料需已存在）
                </label>
                <GlassButton size="sm" onClick={() => setForm((f) => ({ ...f, bom: [...f.bom, emptyRow()] }))}>
                  ＋ 加一行
                </GlassButton>
              </div>
              {form.bom.map((row, i) => (
                <div
                  key={i}
                  style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 0.8fr 30px', gap: 8, marginBottom: 8 }}
                >
                  <Select  value={row.sku} onChange={(e) => setRow(i, 'sku', e.target.value)}>
                    <option value="" disabled>选择物料</option>
                    {mats.map((m) => <option key={m.sku} value={m.sku}>{m.sku} · {m.name}</option>)}
                  </Select>
                  <input className="input" type="number" step="0.0001" placeholder="用量" value={row.quantity}
                    onChange={(e) => setRow(i, 'quantity', Number(e.target.value))} />
                  <input className="input" placeholder="位号 R1" value={row.location}
                    onChange={(e) => setRow(i, 'location', e.target.value)} />
                  <GlassButton
                    variant="danger" size="sm"
                    onClick={() => setForm((f) => ({ ...f, bom: f.bom.filter((_, idx) => idx !== i) }))}
                  >✕</GlassButton>
                </div>
              ))}
              {form.bom.length === 0 && (
                <div style={{ color: 'var(--text-faint)', fontSize: 13, padding: '10px 0' }}>暂无 BOM 行</div>
              )}
            </div>

            <div className="modal-foot">
              <GlassButton onClick={() => setShow(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={save}>保存</GlassButton>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
