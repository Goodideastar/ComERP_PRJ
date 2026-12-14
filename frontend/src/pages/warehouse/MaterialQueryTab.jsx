import { useState } from 'react'
import { api, toast } from '../../api'
import { useApi } from '../../useApi'
import GlassButton from '../../glass/GlassButton.jsx'
import Select from '../../components/Select.jsx'

const emptyMat = () => ({ sku: '', name: '', spec: '', unit: '个', category: '元器件', safety_stock: 0, unit_price: 0, supplier_id: null })
const emptySup = () => ({ code: '', name: '', contact: '', phone: '' })

export default function MaterialQueryTab() {
  const [data, reload] = useApi(async () => {
    const [inv, sups] = await Promise.all([api.get('/inventory'), api.get('/suppliers')])
    return { inv, sups }
  })
  const [onlyLow, setOnlyLow] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [mov, setMov] = useState(null)
  const [showMat, setShowMat] = useState(false)
  const [showSup, setShowSup] = useState(false)
  const [matForm, setMatForm] = useState(emptyMat())
  const [supForm, setSupForm] = useState(emptySup())

  const all = data?.inv || []
  const sups = data?.sups || []

  // 关键字（SKU / 名称 / 规格 / 分类 / 供应商）与「只看低库存」取交集
  const q = keyword.trim().toLowerCase()
  const list = all.filter((m) => {
    if (onlyLow && !m.low) return false
    if (!q) return true
    return [m.sku, m.name, m.spec, m.category, m.supplier].some((v) =>
      String(v || '').toLowerCase().includes(q),
    )
  })

  async function openMov(m) {
    try {
      setMov({ sku: m.sku, rows: await api.get(`/inventory/${m.sku}/movements`) })
    } catch (e) { toast(e.message, 'error') }
  }

  async function addMat() {
    if (!matForm.sku || !matForm.name) return toast('物料编码和名称必填', 'error')
    try {
      await api.post('/materials', matForm)
      setShowMat(false)
      setMatForm(emptyMat())
      toast('物料已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  async function addSup() {
    if (!supForm.code || !supForm.name) return toast('编码和名称必填', 'error')
    try {
      await api.post('/suppliers', supForm)
      setShowSup(false)
      setSupForm(emptySup())
      toast('供应商已创建')
      reload()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <>
      <div className="toolbar">
        <div className="search">
          <svg
            className="search-ic" viewBox="0 0 24 24" width="15" height="15" fill="none"
            stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
          <input
            className="input"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索物料编码 / 名称 / 规格 / 分类 / 供应商"
          />
          {keyword && (
            <button type="button" className="search-clear" title="清空" onClick={() => setKeyword('')}>
              ✕
            </button>
          )}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-dim)', fontWeight: 600 }}>
          <input
            type="checkbox" checked={onlyLow} style={{ accentColor: 'var(--accent)' }}
            onChange={(e) => setOnlyLow(e.target.checked)}
          />
          只看低库存
        </label>
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          共 {list.length} / {all.length} 项
        </span>
        <span style={{ flex: 1 }} />
        <GlassButton onClick={() => setShowSup(true)}>＋ 供应商</GlassButton>
        <GlassButton variant="primary" onClick={() => setShowMat(true)}>＋ 物料</GlassButton>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>物料编码</th><th>名称</th><th>规格</th><th>分类</th><th>供应商</th>
              <th className="num">参考价</th><th className="num">库存</th><th className="num">安全库存</th>
              <th>状态</th><th>流水</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.sku}>
                <td><strong className="mono">{m.sku}</strong></td>
                <td>{m.name}</td>
                <td style={{ color: 'var(--text-dim)' }}>{m.spec || '—'}</td>
                <td><span className="badge"><span className="dot" />{m.category}</span></td>
                <td>{m.supplier || '—'}</td>
                <td className="num">¥{m.unit_price}</td>
                <td className="num">
                  <strong style={{ color: m.low ? 'var(--bad)' : '' }}>{Math.round(m.stock).toLocaleString()}</strong> {m.unit}
                </td>
                <td className="num" style={{ color: 'var(--text-dim)' }}>{Math.round(m.safety_stock).toLocaleString()}</td>
                <td>
                  {m.low ? (
                    <span className="badge b-red"><span className="dot" />低于安全库存</span>
                  ) : (
                    <span className="badge b-green"><span className="dot" />充足</span>
                  )}
                </td>
                <td><GlassButton size="sm" onClick={() => openMov(m)}>查看</GlassButton></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && (
          <div className="empty">
            <b>{q ? `没有匹配「${keyword.trim()}」的物料` : '没有符合条件的物料'}</b>
            {q && '试试换个关键词，或取消「只看低库存」'}
          </div>
        )}
      </div>

      <div className="section-title">供应商</div>
      <div className="table-wrap" style={{ maxHeight: 240 }}>
        <table>
          <thead><tr><th>编码</th><th>名称</th><th>联系人</th><th>电话</th></tr></thead>
          <tbody>
            {sups.map((s) => (
              <tr key={s.id}>
                <td><strong className="mono">{s.code}</strong></td>
                <td>{s.name}</td>
                <td>{s.contact || '—'}</td>
                <td className="mono" style={{ color: 'var(--text-dim)' }}>{s.phone}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sups.length === 0 && <div className="empty"><b>暂无供应商</b>采购前需先建立供应商档案</div>}
      </div>

      {/* 库存流水 */}
      {mov && (
        <div className="modal-overlay" onClick={() => setMov(null)}>
          <div className="modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>库存流水 · <span className="mono">{mov.sku}</span></h3>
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
                        {r.delta >= 0 ? '+' : ''}{Math.round(r.delta).toLocaleString()}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                        结存 <span className="num">{Math.round(r.after).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 新增物料 */}
      {showMat && (
        <div className="modal-overlay" onClick={() => setShowMat(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>新增物料</h3>
            <div className="form-grid">
              <div className="field">
                <label>物料编码 *</label>
                <input className="input" value={matForm.sku} placeholder="RES-0402-10K"
                  onChange={(e) => setMatForm((f) => ({ ...f, sku: e.target.value }))} />
              </div>
              <div className="field">
                <label>名称 *</label>
                <input className="input" value={matForm.name} placeholder="贴片电阻"
                  onChange={(e) => setMatForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="field">
                <label>规格</label>
                <input className="input" value={matForm.spec} placeholder="0402 10KΩ ±1%"
                  onChange={(e) => setMatForm((f) => ({ ...f, spec: e.target.value }))} />
              </div>
              <div className="field">
                <label>分类</label>
                <Select  value={matForm.category}
                  onChange={(e) => setMatForm((f) => ({ ...f, category: e.target.value }))}>
                  <option>元器件</option><option>PCB</option><option>辅料</option><option>包材</option>
                </Select>
              </div>
              <div className="field">
                <label>单位</label>
                <input className="input" value={matForm.unit} placeholder="个"
                  onChange={(e) => setMatForm((f) => ({ ...f, unit: e.target.value }))} />
              </div>
              <div className="field">
                <label>安全库存</label>
                <input className="input" type="number" value={matForm.safety_stock}
                  onChange={(e) => setMatForm((f) => ({ ...f, safety_stock: Number(e.target.value) }))} />
              </div>
              <div className="field">
                <label>参考单价 (¥)</label>
                <input className="input" type="number" step="0.0001" value={matForm.unit_price}
                  onChange={(e) => setMatForm((f) => ({ ...f, unit_price: Number(e.target.value) }))} />
              </div>
              <div className="field">
                <label>供应商</label>
                <Select  value={matForm.supplier_id ?? ''}
                  onChange={(e) => setMatForm((f) => ({ ...f, supplier_id: e.target.value ? Number(e.target.value) : null }))}>
                  <option value="">无</option>
                  {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShowMat(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={addMat}>保存</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 新增供应商 */}
      {showSup && (
        <div className="modal-overlay" onClick={() => setShowSup(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>新增供应商</h3>
            <div className="form-grid">
              <div className="field">
                <label>编码 *</label>
                <input className="input" value={supForm.code} placeholder="S001"
                  onChange={(e) => setSupForm((f) => ({ ...f, code: e.target.value }))} />
              </div>
              <div className="field">
                <label>名称 *</label>
                <input className="input" value={supForm.name} placeholder="深圳华芯科技"
                  onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="field">
                <label>联系人</label>
                <input className="input" value={supForm.contact}
                  onChange={(e) => setSupForm((f) => ({ ...f, contact: e.target.value }))} />
              </div>
              <div className="field">
                <label>电话</label>
                <input className="input" value={supForm.phone}
                  onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
            </div>
            <div className="modal-foot">
              <GlassButton onClick={() => setShowSup(false)}>取消</GlassButton>
              <GlassButton variant="primary" onClick={addSup}>保存</GlassButton>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
