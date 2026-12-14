import { useEffect, useMemo, useRef, useState } from 'react'
import { buildDisplacementMap } from './displacement'

let uid = 0

/**
 * 液态玻璃表面（自研实现）。
 *
 * 光学层次从下到上：
 *   背景模糊 + 饱和（.lg__warp，backdrop-filter）
 *   边缘折射（同层叠一个 SVG 位移滤镜，位移贴图由 canvas 生成）
 *   顶部光泽（.lg__sheen）
 *   1.4px 边缘镜面高光环（.lg__rim）
 *   内容（.lg__content）
 *
 * 性能约定：refraction 只给小面积表面用（按钮 / 页签 / 导航），
 * 大面板传 0 —— 位移贴图按像素生成，大面积上既慢又看不出效果。
 */
export default function LiquidGlass({
  children,
  className = '',
  style,
  radius = 22,
  blur = 0.12,
  saturation = 170,
  refraction = 0,
  ...rest
}) {
  const ref = useRef(null)
  const [id] = useState(() => `lg${++uid}`)
  const [size, setSize] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      // 必须用 border-box：位移贴图要覆盖整个玻璃表面（含 padding），
      // 用 contentRect 会让贴图只盖住左上角，在 padding 边界处出现折痕。
      const box = entry.borderBoxSize?.[0]
      const width = box ? box.inlineSize : entry.target.offsetWidth
      const height = box ? box.blockSize : entry.target.offsetHeight
      setSize((s) =>
        Math.abs(s.w - width) < 1 && Math.abs(s.h - height) < 1 ? s : { w: width, h: height },
      )
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const mapUrl = useMemo(() => {
    if (!refraction || size.w < 2 || size.h < 2) return ''
    return buildDisplacementMap(size.w, size.h, radius)
  }, [refraction, size.w, size.h, radius])

  const blurPx = (4 + blur * 32).toFixed(2)

  return (
    <div
      ref={ref}
      className={`lg ${className}`}
      style={{ '--lg-radius': `${radius}px`, ...style }}
      {...rest}
    >
      {mapUrl && (
        <svg className="lg__filter" aria-hidden="true" focusable="false">
          <filter id={`${id}-f`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage
              href={mapUrl}
              x="0" y="0"
              width={size.w} height={size.h}
              preserveAspectRatio="none"
              result="map"
            />
            <feDisplacementMap
              in="SourceGraphic" in2="map"
              scale={refraction}
              xChannelSelector="R" yChannelSelector="G"
            />
          </filter>
        </svg>
      )}

      <span
        className="lg__warp"
        style={{
          backdropFilter: `blur(${blurPx}px) saturate(${saturation}%)`,
          filter: mapUrl ? `url(#${id}-f)` : undefined,
        }}
      />
      <span className="lg__sheen" />
      <span className="lg__rim" />
      <div className="lg__content">{children}</div>
    </div>
  )
}
