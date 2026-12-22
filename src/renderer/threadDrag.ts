import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Thread } from '../shared.ts'

type Destination = { attachTo: string } | { settle: true } | { settle: false; beforeId: string | null }

/**
 * Moves a thread in the sidebar, or attaches it to the open one when it's dropped there.
 * Keep the real row under the pointer. Measure layout positions, which ignore the animated translations.
 */
export function startThreadDrag(
  event: ReactPointerEvent<HTMLButtonElement>,
  thread: Thread,
  onStart: () => void,
  onEnd: (destination: Destination | null) => void,
) {
  if (!event.isPrimary || event.button !== 0) return
  const button: HTMLButtonElement = event.currentTarget
  const row = button.closest<HTMLElement>('[data-thread]')!
  const list = row.closest<HTMLElement>('.threads')!
  const { pointerId, clientX: startX, clientY: startY } = event
  const grabOffset = startY - row.getBoundingClientRect().top
  const settled = thread.settledAt !== null
  const suppressClick = (click: MouseEvent) => click.stopPropagation()
  const events = new AbortController()
  const options = { signal: events.signal }
  let x = startX
  let y = startY
  /** Follows the pointer outside the sidebar, which would cut the row off. */
  const label = document.createElement('div')
  label.className = 'drag-label'
  label.textContent = thread.title
  let chat: HTMLElement | null = null
  let frame = 0
  let dragging = false
  let destination: Destination | null = null

  function paint() {
    if (!row.isConnected) return cancel()
    const bounds = list.getBoundingClientRect()
    const outside = x > bounds.right
    const over = outside ? document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-chat]') ?? null : null
    showChat(over?.dataset['chat'] === thread.id ? null : over)
    if (outside) {
      if (!label.isConnected) document.body.append(label)
      label.style.translate = `${x + 12}px ${y + 12}px`
      label.toggleAttribute('data-can-drop', chat !== null)
      settleRows()
      destination = chat ? { attachTo: chat.dataset['chat']! } : null
      frame = requestAnimationFrame(paint)
      return
    }
    label.remove()
    const speed = y < bounds.top + 24 ? -10 : y > bounds.bottom - 24 ? 10 : 0
    if (speed) list.scrollTop += speed
    const top = Math.max(bounds.top, Math.min(y - grabOffset, bounds.bottom - row.offsetHeight))
    const parent = row.offsetParent as HTMLElement
    const origin = parent.getBoundingClientRect().top + row.offsetTop
    row.style.translate = '0 ' + (top - origin) + 'px'

    const section = list.querySelector<HTMLElement>('[data-settled]')
    const overSettled = !!section && y >= section.getBoundingClientRect().top
    section?.classList.toggle('dropping', overSettled && !settled)
    const group = list.querySelector<HTMLElement>('[data-group="' + CSS.escape(thread.groupId) + '"]')
    const rect = group?.getBoundingClientRect()
    const inside = rect && y >= rect.top && y <= rect.bottom + 12
    const restore = settled && !overSettled
    const reorder = !overSettled && (inside || restore)
    const rows = group ? [...group.querySelectorAll<HTMLElement>('[data-thread]')] : []
    const source = rows.indexOf(row)
    const others = rows.filter(item => item !== row)
    // Reorder by the nearest card slot. Restoring a compact row uses the pointer instead.
    const card = rows[0]
    const stride = card ? card.offsetHeight + parseFloat(getComputedStyle(card).marginBottom) : 0
    let target = others.length
    if (inside && card) {
      if (source >= 0) {
        const slot = Math.round((top - rect.top - card.offsetTop) / stride)
        target = Math.max(0, Math.min(others.length, slot))
      } else {
        const index = others.findIndex(item => y < rect.top + item.offsetTop + item.offsetHeight / 2)
        if (index >= 0) target = index
      }
    }
    others.forEach((item, i) => {
      const oldIndex = source >= 0 && i >= source ? i + 1 : i
      const newIndex = i >= target ? i + 1 : i
      item.style.translate = reorder && newIndex !== oldIndex ? '0 ' + ((newIndex - oldIndex) * stride) + 'px' : ''
    })
    destination = overSettled && !settled ? { settle: true }
      : reorder && target !== source ? { settle: false, beforeId: others[target]?.dataset['thread'] ?? null }
      : null
    row.toggleAttribute('data-restore', restore)
    frame = requestAnimationFrame(paint)
  }

  function showChat(next: HTMLElement | null) {
    if (next === chat) return
    chat?.removeAttribute('data-attaching')
    chat = next
    chat?.setAttribute('data-attaching', '')
  }

  /** Puts every row back where it was. */
  function settleRows() {
    list.querySelectorAll<HTMLElement>('[data-thread]').forEach(item => item.style.translate = '')
    list.querySelector('.dropping')?.classList.remove('dropping')
    row.removeAttribute('data-restore')
  }

  function finish(commit: boolean) {
    events.abort()
    cancelAnimationFrame(frame)
    if (!dragging) return
    settleRows()
    showChat(null)
    label.remove()
    row.removeAttribute('data-lifted')
    onEnd(commit ? destination : null)
  }

  const cancel = () => finish(false)
  button.setPointerCapture(pointerId)
  button.addEventListener('pointermove', e => {
    if (e.pointerId !== pointerId) return
    x = e.clientX
    y = e.clientY
    if (dragging || Math.hypot(x - startX, y - startY) < 4) return
    dragging = true
    row.setAttribute('data-lifted', '')
    // A captured pointer still clicks its button on release, even after a drag.
    button.addEventListener('click', suppressClick, { once: true })
    // Escape can cancel long before the mouse is released.
    button.addEventListener('lostpointercapture', () => {
      setTimeout(() => button.removeEventListener('click', suppressClick))
    }, { once: true })
    onStart()
    paint()
  }, options)
  button.addEventListener('pointerup', e => {
    if (e.pointerId !== pointerId) return
    if (dragging) {
      x = e.clientX
      y = e.clientY
      cancelAnimationFrame(frame)
      paint()
      const bounds = list.getBoundingClientRect()
      finish(chat !== null || (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom))
    } else finish(false)
  }, options)
  button.addEventListener('lostpointercapture', cancel, options)
  window.addEventListener('blur', cancel, options)
  window.addEventListener('keydown', e => { if (e.key === 'Escape') cancel() }, options)
}
