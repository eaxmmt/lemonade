import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

const SIDES = {
  sidebar: { label: 'Resize sidebar', grow: 1, min: 180, max: 420, share: 0.33 },
  panel: { label: 'Resize panel', grow: -1, min: 260, max: 560, share: 0.4 },
}
type Side = keyof typeof SIDES

const key = (side: Side) => `${side}Width`

/** Sets a side's width, or goes back to the usual one. It's in CSS, so nothing renders again while dragging. */
function setWidth(side: Side, width: number | null): void {
  const { style } = document.documentElement
  if (width === null) style.removeProperty(`--${side}-width`)
  else style.setProperty(`--${side}-width`, `${width}px`)
}

export function restoreWidths(): void {
  for (const side of Object.keys(SIDES) as Side[]) {
    const saved = Number(localStorage.getItem(key(side)))
    if (saved > 0) setWidth(side, saved)
  }
}

/** The edge between a side and the conversation. Drag it, use the arrow keys, or double-click for the usual width. */
export function ResizeHandle({ side }: { side: Side }) {
  const { label, grow, min, max, share } = SIDES[side]
  /** Where the drag started, and how wide the side was. */
  const drag = useRef<{ x: number; width: number }>(null)
  const widthOf = (handle: HTMLElement) => handle.parentElement!.getBoundingClientRect().width

  function resize(width: number): void {
    // The same share as in the CSS, so the edge always follows the pointer.
    const next = Math.round(Math.max(min, Math.min(max, window.innerWidth * share, width)))
    setWidth(side, next)
    localStorage.setItem(key(side), String(next))
  }

  function reset(): void {
    setWidth(side, null)
    localStorage.removeItem(key(side))
  }

  function start(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, width: widthOf(event.currentTarget) }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
    if (step) resize(widthOf(event.currentTarget) + step * grow)
  }

  return (
    <div
      className="resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={({ clientX }) => drag.current && resize(drag.current.width + (clientX - drag.current.x) * grow)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    />
  )
}
