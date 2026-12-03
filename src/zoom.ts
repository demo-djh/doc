export type ZoomPoint = { x: number; y: number }
type SafariGesture = Event & { scale: number; clientX: number; clientY: number }

function touchPair(touches: TouchList) {
  const [first, second] = Array.from(touches)
  return {
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
    point: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
  }
}

export function bindDocumentZoom(
  target: HTMLElement, readZoom: () => number,
  setZoom: (value: number, preview?: boolean, point?: ZoomPoint) => void,
  signal: AbortSignal,
) {
  let touch: { distance: number; zoom: number } | undefined
  let gestureZoom: number | undefined
  let wheelTimer: ReturnType<typeof setTimeout> | undefined
  const options = { passive: false, signal }

  function finish() {
    clearTimeout(wheelTimer)
    setZoom(readZoom())
  }

  target.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 2) return
    event.preventDefault()
    touch = { distance: Math.max(1, touchPair(event.touches).distance), zoom: readZoom() }
  }, options)
  target.addEventListener('touchmove', (event) => {
    if (!touch || event.touches.length !== 2) return
    event.preventDefault()
    const { distance, point } = touchPair(event.touches)
    setZoom(touch.zoom * distance / touch.distance, true, point)
  }, options)
  function endTouch() {
    if (!touch) return
    touch = undefined
    finish()
  }
  target.addEventListener('touchend', endTouch, { signal })
  target.addEventListener('touchcancel', endTouch, { signal })

  target.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return
    event.preventDefault()
    if (touch || gestureZoom !== undefined) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1
    const delta = Math.max(-150, Math.min(150, event.deltaY * unit))
    setZoom(readZoom() * Math.exp(-delta * 0.009), true, { x: event.clientX, y: event.clientY })
    clearTimeout(wheelTimer)
    wheelTimer = setTimeout(finish, 140)
  }, options)

  target.addEventListener('gesturestart', (event) => {
    event.preventDefault()
    if (!touch) gestureZoom = readZoom()
  }, options)
  target.addEventListener('gesturechange', (event) => {
    event.preventDefault()
    if (!touch && gestureZoom !== undefined) {
      const { scale, clientX, clientY } = event as SafariGesture
      setZoom(gestureZoom * scale, true, { x: clientX, y: clientY })
    }
  }, options)
  target.addEventListener('gestureend', (event) => {
    event.preventDefault()
    if (gestureZoom === undefined) return
    gestureZoom = undefined
    if (!touch) finish()
  }, options)
  signal.addEventListener('abort', () => clearTimeout(wheelTimer), { once: true })
}
