import type { ReaderDocument } from './reader'

export function mountThumbnails(
  panel: HTMLElement, source: ReaderDocument,
  onSelect: (number: number) => void, signal: AbortSignal,
) {
  const pending = new Set<number>()
  const canvases = new Map<number, HTMLCanvasElement>()
  let open = false
  let current = 0
  let active: { index: number; controller: AbortController } | undefined

  const items = Array.from({ length: source.total }, (_, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'thumbnail-button'
    button.setAttribute('aria-label', `跳到第 ${index + 1} 页`)
    button.addEventListener('click', () => onSelect(index + 1), { signal })
    const preview = document.createElement('span')
    preview.className = 'thumbnail-preview'
    preview.setAttribute('aria-hidden', 'true')
    preview.style.aspectRatio = String(source.first.size.width / source.first.size.height)
    const label = document.createElement('span')
    label.textContent = String(index + 1)
    button.append(preview, label)
    return { button, preview }
  })
  panel.replaceChildren(...items.map((item) => item.button))
  items[current].button.setAttribute('aria-current', 'page')
  const indices = new Map(items.map(({ button }, index) => [button, index]))

  function clear(index: number) {
    const canvas = canvases.get(index)
    if (!canvas) return
    canvas.remove()
    canvas.width = canvas.height = 0
    canvases.delete(index)
  }

  async function render() {
    if (active) return
    while (open && !signal.aborted) {
      const index = pending.values().next().value
      if (index === undefined) return
      pending.delete(index)
      const controller = new AbortController()
      active = { index, controller }
      const canvas = document.createElement('canvas')
      let page: Awaited<ReturnType<ReaderDocument['page']>> | undefined
      try {
        page = index === 0 ? source.first : await source.page(index + 1)
        controller.signal.throwIfAborted()
        const { preview } = items[index]
        preview.style.aspectRatio = String(page.size.width / page.size.height)
        const width = Math.max(1, preview.clientWidth)
        const scale = Math.min(width / page.size.width * 1.5, 280 / page.size.height)
        await page.draw(canvas, scale, controller.signal)
        controller.signal.throwIfAborted()
        preview.append(canvas)
        canvases.set(index, canvas)
      } catch (error) {
        canvas.width = canvas.height = 0
        if (!controller.signal.aborted) console.warn('缩略图加载失败', error)
      } finally {
        page?.release?.()
        active = undefined
      }
    }
  }

  const observer = new IntersectionObserver((entries) => {
    if (!open) return
    for (const entry of entries) {
      const index = indices.get(entry.target as HTMLButtonElement)!
      if (entry.isIntersecting) {
        if (!canvases.has(index) && (active?.index !== index || active.controller.signal.aborted)) pending.add(index)
      } else {
        pending.delete(index)
        if (active?.index === index) active.controller.abort()
        clear(index)
      }
    }
    void render()
  }, { root: panel, rootMargin: '140px 0px' })

  function revealCurrent() {
    if (!open) return
    const bounds = panel.getBoundingClientRect()
    const item = items[current].button.getBoundingClientRect()
    if (item.top < bounds.top) panel.scrollTop += item.top - bounds.top - 8
    else if (item.bottom > bounds.bottom) panel.scrollTop += item.bottom - bounds.bottom + 8
  }

  function setOpen(value: boolean) {
    if (open === value) return
    open = value
    if (open) {
      items.forEach(({ button }) => observer.observe(button))
      revealCurrent()
    } else {
      observer.disconnect()
      pending.clear()
      active?.controller.abort()
      for (const index of canvases.keys()) clear(index)
    }
  }

  signal.addEventListener('abort', () => {
    setOpen(false)
    panel.replaceChildren()
  }, { once: true })

  return {
    setOpen,
    select(number: number) {
      const index = number - 1
      if (index === current) return
      items[current].button.removeAttribute('aria-current')
      current = index
      items[current].button.setAttribute('aria-current', 'page')
      revealCurrent()
    },
  }
}
