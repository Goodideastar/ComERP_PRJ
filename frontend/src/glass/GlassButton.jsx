import { useRef, useState } from 'react'
import LiquidGlass from './LiquidGlass'
import { usePointerNear } from './usePointer'

const ZONE = 220 // 光标进入这个半径后按钮才开始「被吸引」

/**
 * 玻璃按钮：靠近时朝光标弹性位移并沿光标方向拉伸，按下时回弹。
 *
 * 结构：外层 .gb 负责占位（不可见的 .gb-sizer 撑出文档流尺寸），
 * 玻璃层绝对定位居中叠在它上面 —— 玻璃永远跟着光标浮动，占位层保持不动，
 * 这样布局不会因为浮动而抖动。
 */
export default function GlassButton({
  children,
  className = '',
  variant = '',
  size = '',
  block = false,
  disabled = false,
  elasticity = 0.6,
  onClick,
  ...rest
}) {
  const wrapRef = useRef(null)
  const { near, x, y, rect } = usePointerNear(wrapRef, ZONE)
  const [pressed, setPressed] = useState(false)

  let transform = 'translate(-50%, -50%)'
  if (near && rect.current) {
    const r = rect.current
    const dx = x - (r.left + r.width / 2)
    const dy = y - (r.top + r.height / 2)
    // 距按钮边缘越远影响越弱，到激活区边界归零
    const edge = Math.hypot(
      Math.max(0, Math.abs(dx) - r.width / 2),
      Math.max(0, Math.abs(dy) - r.height / 2),
    )
    const fade = Math.max(0, 1 - edge / ZONE)
    const tx = dx * elasticity * 0.1 * fade
    const ty = dy * elasticity * 0.1 * fade
    // 沿光标方向拉伸，垂直方向略微收窄（像被拉长的液滴）
    const dist = Math.hypot(dx, dy) || 1
    const nx = dx / dist
    const ny = dy / dist
    const stretch = Math.min(dist / 300, 1) * elasticity * fade
    const sx = 1 + Math.abs(nx) * stretch * 0.3 - Math.abs(ny) * stretch * 0.15
    const sy = 1 + Math.abs(ny) * stretch * 0.3 - Math.abs(nx) * stretch * 0.15
    transform =
      `translate(calc(-50% + ${tx.toFixed(2)}px), calc(-50% + ${ty.toFixed(2)}px)) ` +
      `scaleX(${sx.toFixed(4)}) scaleY(${sy.toFixed(4)})`
  }
  if (pressed && !disabled) transform += ' scale(0.96)'

  const cls = ['gb', variant, size, block ? 'block' : '', disabled ? 'is-disabled' : '', className]
    .filter(Boolean)
    .join(' ')

  const fire = (e) => { if (!disabled) onClick?.(e) }

  return (
    <span ref={wrapRef} className={cls} {...rest}>
      <span className="gb-sizer" aria-hidden="true">
        <span className="gb-label">{children}</span>
      </span>

      <LiquidGlass
        className="gb-glass"
        radius={999}
        blur={0.06}
        saturation={160}
        refraction={40}
        style={{ transform }}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
        onClick={fire}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          fire(e)
        }}
      >
        <span className="gb-label">{children}</span>
      </LiquidGlass>
    </span>
  )
}
