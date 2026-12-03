export function bindToolbarAutoHide(toolbar: HTMLElement, workspace: HTMLElement, signal: AbortSignal) {
  let hidden = false
  let lastTop = Math.max(0, workspace.scrollTop)
  let movement = 0
  let settlingUntil = 0

  function syncScroll() {
    lastTop = Math.max(0, workspace.scrollTop)
    movement = 0
  }

  function setHidden(value: boolean) {
    if (hidden === value) return
    hidden = value
    toolbar.classList.toggle('toolbar-away', hidden)
    settlingUntil = performance.now() + 170
    syncScroll()
  }

  const measure = () => {
    toolbar.style.setProperty('--reader-toolbar-height', `${toolbar.getBoundingClientRect().height}px`)
  }

  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(toolbar)

  workspace.addEventListener('scroll', () => {
    const top = Math.max(0, workspace.scrollTop)
    const delta = top - lastTop
    lastTop = top
    if (top <= 8) {
      movement = 0
      setHidden(false)
      return
    }
    if (!delta || performance.now() < settlingUntil) return
    movement = Math.sign(delta) === Math.sign(movement) ? movement + delta : delta
    if (hidden && movement <= -16) {
      setHidden(false)
    } else if (!hidden && top >= 64 && movement >= 28 && !toolbar.querySelector(':focus-visible')) {
      setHidden(true)
    }
  }, { passive: true, signal })

  toolbar.addEventListener('focusin', () => setHidden(false), { signal })
  signal.addEventListener('abort', () => {
    observer.disconnect()
    toolbar.classList.remove('toolbar-away')
    toolbar.style.removeProperty('--reader-toolbar-height')
  }, { once: true })

  return syncScroll
}
