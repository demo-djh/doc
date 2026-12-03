import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { ReaderDocument } from './reader'

GlobalWorkerOptions.workerSrc = workerUrl

function pageRenderer(page: PDFPageProxy) {
  const size = page.getViewport({ scale: 1 })
  return {
    size,
    async draw(canvas: HTMLCanvasElement, scale: number, signal: AbortSignal) {
      signal.throwIfAborted()
      const viewport = page.getViewport({ scale })
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const task = page.render({ canvas, viewport })
      const cancel = () => task.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      try {
        await task.promise
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    release: () => page.cleanup(),
  }
}

export async function openPdf(
  url: URL, base: URL, signal: AbortSignal, onProgress: (loaded: number, total: number) => void,
): Promise<ReaderDocument> {
  signal.throwIfAborted()
  const assets = new URL(import.meta.env.DEV ? 'node_modules/pdfjs-dist/' : 'pdfjs/', base)
  const loading = getDocument({
    url: url.href,
    cMapUrl: new URL('cmaps/', assets).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
    iccUrl: new URL('iccs/', assets).href,
    enableXfa: false,
  })
  loading.onProgress = ({ loaded, total }: { loaded: number; total: number }) => onProgress(loaded, total)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    void loading.destroy().catch(() => {})
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    const pdf = await loading.promise
    const page = async (number: number) => pageRenderer(await pdf.getPage(number))
    const first = await page(1)
    signal.throwIfAborted()
    return { total: pdf.numPages, first, page, close }
  } catch (error) {
    close()
    throw error
  }
}
