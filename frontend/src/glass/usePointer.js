import { useEffect, useRef, useState } from 'react'

/**
 * 全局光标位置 + 按元素分发的「靠近」订阅。
 *
 * 设计要点：
 *  1. 整个应用只挂 1 个 pointermove 监听，状态合并到 rAF，每帧最多处理一次；
 *  2. 每个按钮各自判断光标是否进入自己的激活区，只有「进入/离开」或
 *     「在激活区内移动」时才触发该按钮重渲染 —— 远处的按钮完全不动。
 *     按钮一多（表格里几十个），这条能省掉绝大部分重渲染。
 */

const instances = new Set()
let pending = null
let raf = 0
let bound = false

function flush() {
  raf = 0
  if (!pending) return
  const { x, y } = pending
  pending = null
  for (const inst of instances) {
    const r = inst.rect
    if (!r) continue
    const dx = Math.max(0, Math.abs(x - (r.left + r.width / 2)) - r.width / 2)
    const dy = Math.max(0, Math.abs(y - (r.top + r.height / 2)) - r.height / 2)
    inst.update(dx * dx + dy * dy < inst.zone * inst.zone, x, y)
  }
}

export function initPointer() {
  if (bound || typeof window === 'undefined') return
  bound = true
  window.addEventListener(
    'pointermove',
    (e) => {
      pending = { x: e.clientX, y: e.clientY }
      if (!raf) raf = requestAnimationFrame(flush)
    },
    { passive: true },
  )
}

/**
 * @param {import('react').RefObject<Element>} ref 用来测量位置的元素（传不会被 transform 的外层）
 * @param {number} zone 激活区半径（px）
 * @returns {{near: boolean, x: number, y: number, rect: {current: DOMRect|null}}}
 */
export function usePointerNear(ref, zone = 220) {
  const [state, setState] = useState({ near: false, x: 0, y: 0 })
  const rect = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const inst = {
      rect: null,
      zone,
      update(near, x, y) {
        setState((s) =>
          s.near === near && (!near || (s.x === x && s.y === y)) ? s : { near, x, y },
        )
      },
    }
    const measure = () => {
      inst.rect = el.getBoundingClientRect()
      rect.current = inst.rect
    }
    measure()
    instances.add(inst)
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    return () => {
      instances.delete(inst)
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [ref, zone])

  return { ...state, rect }
}
