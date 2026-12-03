import type { ZoomPoint } from './zoom'

export type Size = { width: number; height: number }
type DocumentPage = {
  size: Size
  draw(canvas: HTMLCanvasElement, scale: number, signal: AbortSignal): Promise<void>
  release?(): void
}
export type ReaderDocument = {
  total: number
  first: DocumentPage
  page(number: number): Promise<DocumentPage>
  close(): void
}

function pixelScale(size: Size, width: number) {
  const height = width * size.height / size.width
  return width / size.width * Math.min(
    devicePixelRatio || 1, 2, 4096 / width, 4096 / height, Math.sqrt(8_000_000 / (width * height)),
  )
}

export async function openImage(url: URL, signal: AbortSignal): Promise<ReaderDocument> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('读取图片失败')
  const objectUrl = URL.createObjectURL(await response.blob())
  const image = new Image()
  try {
    image.src = objectUrl
    await image.decode()
    signal.throwIfAborted()
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
  const size = { width: image.naturalWidth, height: image.naturalHeight }
  const first: DocumentPage = {
    size,
    async draw(canvas, scale) {
      canvas.width = Math.max(1, Math.floor(size.width * scale))
      canvas.height = Math.max(1, Math.floor(size.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建画布')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
    },
  }
  return { first, total: 1, page: async () => first, close: () => image.removeAttribute('src') }
}

export function mountReader(
  workspace: HTMLElement, pages: HTMLElement, source: ReaderDocument,
  onPage: (number: number) => void, onError: (error: unknown) => void,
) {
  const listeners = new AbortController()
  const slots = Array.from({ length: source.total }, (_, index) => {
    const slot = document.createElement('article')
    slot.className = 'page'
    slot.setAttribute('aria-label', `第 ${index + 1} 页`)
    return slot
  })
  pages.style.setProperty('--page-ratio', String(source.first.size.width / source.first.size.height))
  pages.replaceChildren(...slots)
  pages.hidden = false
  const numbers = new Map(slots.map((slot, index) => [slot, index]))
  const nearby = new Set<number>()
  const painted = new Map<number, HTMLCanvasElement>()
  let current = 0
  let width = 0
  let zoom = 1
  let pendingPaint = false
  let jumpScrollTop: number | undefined
  let rendering = false
  let active: { index: number; controller: AbortController } | undefined
  let frame = 0

  function updateCurrent() {
    if (jumpScrollTop === workspace.scrollTop) return
    jumpScrollTop = undefined
    if (workspace.scrollTop > 0 && workspace.scrollHeight - workspace.clientHeight - workspace.scrollTop < 1) {
      current = slots.length - 1
      onPage(current + 1)
      return
    }
    const focus = workspace.getBoundingClientRect().top + Math.min(workspace.clientHeight / 4, 160)
    let low = 0
    let high = slots.length - 1
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (slots[middle].getBoundingClientRect().bottom >= focus) high = middle
      else low = middle + 1
    }
    current = low
    onPage(current + 1)
  }

  function clear(index: number) {
    const canvas = painted.get(index)
    if (!canvas) return
    canvas.remove()
    canvas.width = canvas.height = 0
    painted.delete(index)
  }

  async function renderNearby() {
    if (rendering || pendingPaint || listeners.signal.aborted) return
    rendering = true
    try {
      while (!pendingPaint && !listeners.signal.aborted) {
        const index = Array.from(nearby).filter((candidate) => !painted.has(candidate))
          .sort((a, b) => Math.abs(a - current) - Math.abs(b - current))[0]
        if (index === undefined) break
        const controller = new AbortController()
        active = { index, controller }
        const canvas = document.createElement('canvas')
        canvas.setAttribute('aria-hidden', 'true')
        let page: DocumentPage | undefined
        try {
          page = index === 0 ? source.first : await source.page(index + 1)
          controller.signal.throwIfAborted()
          slots[index].style.aspectRatio = String(page.size.width / page.size.height)
          await page.draw(canvas, pixelScale(page.size, width), controller.signal)
          controller.signal.throwIfAborted()
          painted.set(index, canvas)
          slots[index].append(canvas)
        } catch (error) {
          canvas.width = canvas.height = 0
          if (!controller.signal.aborted) {
            onError(error)
            break
          }
        } finally {
          page?.release?.()
          active = undefined
        }
      }
    } finally {
      rendering = false
    }
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const index = numbers.get(entry.target as HTMLElement)!
      if (entry.isIntersecting) nearby.add(index)
      else {
        nearby.delete(index)
        if (active?.index === index) active.controller.abort()
        clear(index)
      }
    }
    void renderNearby()
  }, { root: workspace, rootMargin: '40% 0px' })

  function goTo(number: number) {
    const index = Math.min(Math.max(number - 1, 0), slots.length - 1)
    const offset = slots[index].getBoundingClientRect().top - workspace.getBoundingClientRect().top
    workspace.scrollTop += offset - 18
    jumpScrollTop = workspace.scrollTop
    current = index
    onPage(current + 1)
  }

  function resize(preview = false, point?: ZoomPoint) {
    const fitted = Math.min(900, Math.max(1, workspace.clientWidth - 32))
    const nextWidth = Math.round(fitted * zoom)
    if (nextWidth === width && (!pendingPaint || preview)) return
    if (nextWidth !== width) {
      const pointedPage = point && document.elementFromPoint(point.x, point.y)?.closest('.page')
      const anchor = pointedPage instanceof HTMLElement && pages.contains(pointedPage) ? pointedPage : slots[current]
      const before = anchor.getBoundingClientRect()
      pages.style.setProperty('--page-width', `${nextWidth}px`)
      if (width) {
        const after = anchor.getBoundingClientRect()
        if (point && before.width && before.height) {
          workspace.scrollTop += after.top + (point.y - before.top) * after.height / before.height - point.y
          workspace.scrollLeft += after.left + (point.x - before.left) * after.width / before.width - point.x
        } else {
          const top = workspace.getBoundingClientRect().top
          const offset = before.top - top
          const desired = offset < 0 && before.height ? offset * after.height / before.height : offset
          workspace.scrollTop += after.top - top - desired
        }
      }
      width = nextWidth
    }
    active?.controller.abort()
    pendingPaint = preview
    if (preview) return
    for (const index of painted.keys()) clear(index)
    void renderNearby()
  }

  resize()
  const sizeObserver = new ResizeObserver(() => resize(pendingPaint))
  sizeObserver.observe(workspace)
  slots.forEach((slot) => observer.observe(slot))
  workspace.addEventListener('scroll', () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      updateCurrent()
    })
  }, { passive: true, signal: listeners.signal })

  return {
    goTo,
    setZoom(value: number, preview = false, point?: ZoomPoint) {
      zoom = value
      resize(preview, point)
    },
    close() {
      listeners.abort()
      cancelAnimationFrame(frame)
      observer.disconnect()
      sizeObserver.disconnect()
      active?.controller.abort()
      for (const index of painted.keys()) clear(index)
      source.close()
      pages.replaceChildren()
      pages.hidden = true
    },
  }
}
