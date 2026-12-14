/**
 * 圆角矩形的位移贴图 —— 给 SVG feDisplacementMap 用，实现玻璃边缘的折射。
 *
 * 贴图编码：R = x 方向位移，G = y 方向位移，128 表示不位移。
 * 做法：逐像素算到圆角矩形边界的有向距离（内部为负），在边缘带内
 * 沿「指向中心」的方向偏移采样点，强度按 smoothstep 衰减。
 * 这样越靠近边缘，背后的内容被拉得越厉害 —— 就是 Apple 玻璃边缘那种折射感。
 *
 * 性能提示：只给小面积表面（按钮、页签、导航）用；大面板传 refraction={0} 跳过。
 */
export function buildDisplacementMap(width, height, radius, bandRatio = 0.2) {
  const w = Math.max(2, Math.round(width))
  const h = Math.max(2, Math.round(height))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(w, h)
  const d = img.data

  const r = Math.min(radius, w / 2, h / 2)
  const hw = w / 2 - r
  const hh = h / 2 - r
  const band = Math.max(5, Math.min(w, h) * bandRatio)

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2
    const qy = Math.abs(py) - hh
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2
      const qx = Math.abs(px) - hw
      const i = (y * w + x) * 4

      const ox = Math.max(qx, 0)
      const oy = Math.max(qy, 0)
      const sd = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r
      const t = 1 - Math.abs(sd) / band

      if (t > 0) {
        let nx = 0
        let ny = 0
        if (qx > 0 && qy > 0) { nx = ox; ny = oy }   // 圆角区域
        else if (qx > qy) nx = qx
        else ny = qy
        const len = Math.hypot(nx, ny) || 1
        // 取反：采样点朝中心偏移，保证采样点始终落在元素内部
        nx = -(nx / len) * Math.sign(px || 1)
        ny = -(ny / len) * Math.sign(py || 1)
        const k = t * t * (3 - 2 * t)
        d[i] = 128 + nx * k * 127
        d[i + 1] = 128 + ny * k * 127
      } else {
        d[i] = 128
        d[i + 1] = 128
      }
      d[i + 2] = 128
      d[i + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}
