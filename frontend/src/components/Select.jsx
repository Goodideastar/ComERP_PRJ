import { Children, isValidElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * 自定义下拉，替代原生 <select>。
 *
 * 原生下拉的弹出列表（那个深色系统菜单）在 Chrome/Windows 上几乎不接受样式，
 * 和整套液态玻璃风格冲突，所以这里自己画触发器 + 弹出层。
 *
 * 用法与原生 <select> 保持一致，调用点只需把标签名换掉：
 *   <Select value={v} onChange={(e) => set(e.target.value)}>
 *     <option value="">全部状态</option>
 *     <option>待开料</option>
 *   </Select>
 *
 * onChange 收到的仍是「事件对象」（{ target: { value } }），所以原有的
 * `(e) => setX(e.target.value)` 写法不用改。
 */
export default function Select({
  value,
  onChange,
  className = '',
  style,
  disabled = false,
  children,
  placeholder = '请选择',
}) {
  const options = useMemo(() => {
    const out = []
    Children.forEach(children, (ch) => {
      if (!isValidElement(ch) || ch.type !== 'option') return
      // 原生 option 不写 value 时，value 就是它的文本
      const hasValue = ch.props.value !== undefined
      out.push({
        value: hasValue ? ch.props.value : ch.props.children,
        label: ch.props.children,
        disabled: !!ch.props.disabled,
      })
    })
    return out
  }, [children])

  const current = useMemo(
    () => options.find((o) => String(o.value) === String(value)),
    [options, value],
  )

  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const optRefs = useRef([])

  const close = useCallback(() => setOpen(false), [])

  // 触发器在视口里的位置。向上/向下展开取决于下方剩余空间。
  const place = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const gap = 6
    const maxH = 288
    const below = window.innerHeight - r.bottom - gap - 8
    const above = r.top - gap - 8
    const up = below < Math.min(maxH, 180) && above > below
    const width = Math.max(r.width, 148)
    setPos({
      // 触发器贴近右边缘时把菜单往回拉，避免超出视口
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
      top: up ? undefined : r.bottom + gap,
      bottom: up ? window.innerHeight - r.top + gap : undefined,
      maxH: Math.max(120, Math.min(maxH, up ? above : below)),
    })
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  // 打开期间跟随滚动 / 缩放重新定位，点击外部或按 Esc 关闭
  useEffect(() => {
    if (!open) return
    const onScrollOrResize = () => place()
    const onPointerDown = (e) => {
      if (triggerRef.current?.contains(e.target)) return
      if (menuRef.current?.contains(e.target)) return
      close()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        close()
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, place, close])

  // 打开时把键盘高亮落在当前选中项上
  useEffect(() => {
    if (!open) return
    const i = options.findIndex((o) => String(o.value) === String(value))
    setActive(i >= 0 && !options[i].disabled ? i : options.findIndex((o) => !o.disabled))
  }, [open, options, value])

  useEffect(() => {
    if (open && active >= 0) optRefs.current[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function pick(i) {
    const o = options[i]
    if (!o || o.disabled) return
    close()
    triggerRef.current?.focus()
    // 保持与原生一致的回调签名，调用点无需改 onChange
    onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } })
  }

  function step(dir) {
    if (!options.length) return
    let i = active
    for (let n = 0; n < options.length; n++) {
      i = (i + dir + options.length) % options.length
      if (!options[i].disabled) break
    }
    setActive(i)
  }

  function onTriggerKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (e.key === 'Enter' || e.key === ' ') pick(active)
      else step(e.key === 'ArrowDown' ? 1 : -1)
    } else if (e.key === 'Tab' && open) {
      close()
    }
  }

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className={`sel ${className}`}
        style={style}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={onTriggerKey}
      >
        <span className={`sel__value${current ? '' : ' is-placeholder'}`}>
          {current ? current.label : placeholder}
        </span>
        <svg className="sel__arrow" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6.25 8 10.25 12 6.25" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && pos && createPortal(
        <div
          ref={menuRef}
          className="sel-menu"
          role="listbox"
          style={{
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxH,
            ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
          }}
        >
          {options.map((o, i) => {
            // 禁用项通常是「请选择」这类占位：它即使匹配当前值也不该有选中态，
            // 否则看起来像个可选项。
            const selected = !o.disabled && String(o.value) === String(value)
            return (
              <div
                key={`${i}-${String(o.value)}`}
                ref={(el) => { optRefs.current[i] = el }}
                role="option"
                aria-selected={selected}
                aria-disabled={o.disabled || undefined}
                className={`sel-opt${selected ? ' is-selected' : ''}${i === active && !o.disabled ? ' is-active' : ''}${o.disabled ? ' is-disabled' : ''}`}
                title={typeof o.label === 'string' ? o.label : undefined}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                <span className="sel-opt__label">{o.label}</span>
                {selected && (
                  <svg className="sel-opt__check" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
