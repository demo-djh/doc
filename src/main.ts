import './style.css'
import { expiryTime, fileUrl, isLive, loadManifest, routeId, watermarkText } from './config'
import { overlayWatermark, protectPage } from './protection'
import { mountReader, openImage } from './reader'
import { mountThumbnails } from './thumbnails'
import { bindToolbarAutoHide } from './toolbar'
import { bindDocumentZoom, type ZoomPoint } from './zoom'

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

const status = element('status')
const section = element('section')
const title = element('title')
const controls = element('controls')
const thumbnailToggle = element<HTMLButtonElement>('thumbnail-toggle')
const thumbnailPanel = element('thumbnail-panel')
const footerLabel = element('footer-label')
const mobileLayout = matchMedia('(max-width: 700px)')
const zoomOut = element<HTMLButtonElement>('zoom-out')
const zoomIn = element<HTMLButtonElement>('zoom-in')
const fit = element<HTMLButtonElement>('zoom-fit')
const library = element('library')
const workspace = element('workspace')
const pages = element('pages')
const base = new URL(import.meta.env.BASE_URL, location.origin)
const id = routeId(location.pathname, base.pathname)
const zoomSteps = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3]
const minimumZoom = zoomSteps[0]
const maximumZoom = zoomSteps[zoomSteps.length - 1]
const deadlineFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
let zoom = 1
let reader: ReturnType<typeof mountReader> | undefined
let thumbnails: ReturnType<typeof mountThumbnails> | undefined
let syncToolbarScroll: (() => void) | undefined
let stopProtection: (() => void) | undefined
let stopWatermark: (() => void) | undefined
let request: AbortController | undefined
let expiryTimer: number | undefined

function showStatus(heading: string, message: string, action?: 'retry' | 'progress') {
  status.hidden = false
  const label = document.createElement('h2')
  label.textContent = heading
  const description = document.createElement('p')
  description.textContent = message
  status.replaceChildren(label, description)
  if (action === 'retry') {
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.className = 'primary'
    retry.textContent = '重试'
    retry.addEventListener('click', () => void start(), { once: true })
    status.append(retry)
  }
  if (action === 'progress') {
    const progress = document.createElement('progress')
    progress.max = 100
    progress.setAttribute('aria-label', 'PDF 下载进度')
    status.append(progress)
    return progress
  }
}

function toggleThumbnails(open: boolean) {
  thumbnailPanel.hidden = !open
  thumbnailToggle.setAttribute('aria-expanded', String(open))
  thumbnails?.setOpen(open)
}

function setZoom(value: number, preview = false, point?: ZoomPoint) {
  if (!Number.isFinite(value)) return
  zoom = Math.min(maximumZoom, Math.max(minimumZoom, value))
  fit.textContent = zoom === 1 ? '适应宽度' : `${Math.round(zoom * 100)}%`
  fit.setAttribute('aria-label', zoom === 1 ? '适应宽度' : '恢复适应宽度')
  fit.setAttribute('aria-pressed', String(zoom === 1))
  zoomOut.disabled = zoom === minimumZoom
  zoomIn.disabled = zoom === maximumZoom
  reader?.setZoom(zoom, preview, point)
  syncToolbarScroll?.()
}

thumbnailToggle.addEventListener('click', () => toggleThumbnails(thumbnailPanel.hidden))
thumbnailPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  toggleThumbnails(false)
  thumbnailToggle.focus()
})
zoomOut.addEventListener('click', () => setZoom(zoomSteps.filter((step) => step < zoom).at(-1) ?? minimumZoom))
zoomIn.addEventListener('click', () => setZoom(zoomSteps.find((step) => step > zoom) ?? maximumZoom))
fit.addEventListener('click', () => setZoom(1))

function closeDocument() {
  window.clearTimeout(expiryTimer)
  request?.abort()
  syncToolbarScroll = undefined
  stopWatermark?.()
  stopWatermark = undefined
  thumbnails = undefined
  thumbnailPanel.hidden = true
  thumbnailToggle.hidden = true
  reader?.close()
  reader = undefined
  controls.hidden = true
  element('footer-detail').textContent = ''
}

function fail(error: unknown) {
  if (request?.signal.aborted) return
  console.warn('文档预览失败', error)
  closeDocument()
  showStatus('文档加载失败', '请检查网络连接或联系分享者核对文件地址。', 'retry')
}

async function start() {
  closeDocument()
  stopProtection?.()
  const controller = new AbortController()
  request = controller
  stopProtection = protectPage({
    disableContextMenu: true, disableCopy: true, disablePrint: true, enableDevToolsBlock: false,
  })
  library.hidden = true
  showStatus('正在加载', '正在读取分享配置。')
  if (id === null) {
    showStatus('文档不存在', '访问的文档不存在或链接有误。')
    return
  }

  try {
    const config = await loadManifest(base, import.meta.env.VITE_CONFIG_ENDPOINT)
    controller.signal.throwIfAborted()
    stopProtection()
    stopProtection = protectPage(config.security)
    if (!id) {
      title.textContent = '共享文档'
      const entries = Array.from(config.docs).filter(([, doc]) => isLive(doc))
      library.replaceChildren(...entries.map(([key, doc]) => {
        const item = document.createElement('li')
        const link = document.createElement('a')
        const name = document.createElement('span')
        const format = document.createElement('span')
        link.href = new URL(encodeURIComponent(key), base).href
        name.textContent = doc.title
        format.className = 'format'
        format.textContent = doc.type === 'pdf' ? 'PDF' : '图片'
        link.append(name, format)
        item.append(link)
        return item
      }))
      if (entries.length) {
        status.hidden = true
        library.hidden = false
      } else {
        showStatus('暂无共享文档', '当前没有可预览的文件。')
      }
      return
    }

    const doc = config.docs.get(id)
    if (!doc) {
      showStatus('文档不存在', '访问的文档不存在或链接有误。')
      return
    }

    title.textContent = doc.title
    document.title = `${doc.title} · 文档预览`
    section.hidden = doc.type === 'pdf'
    section.textContent = doc.type === 'image' ? '图片预览' : ''
    footerLabel.hidden = !doc.expireAt
    if (doc.expireAt) {
      const cutoff = deadlineFormat.format(new Date(doc.expireAt)).replaceAll('/', '-')
      footerLabel.textContent = `分享截止 · ${cutoff}（北京时间）`
    }
    const expiry = expiryTime(doc)
    if (doc.enabled !== false && expiry === undefined) {
      showStatus('分享日期缺失或无效', '请联系分享者确认分享日期。')
      return
    }

    function checkExpiry() {
      if (!doc || !isLive(doc)) {
        closeDocument()
        showStatus('该分享链接已失效', '请联系分享者获取有效链接。')
      } else if (expiry !== undefined) {
        expiryTimer = window.setTimeout(checkExpiry, Math.min(expiry - Date.now(), 2_147_483_647))
      }
    }
    checkExpiry()
    controller.signal.throwIfAborted()
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        window.clearTimeout(expiryTimer)
        checkExpiry()
      }
    }, { signal: controller.signal })

    const url = fileUrl(doc.fileUrl, base)
    const progress = showStatus('正在加载文档', doc.type === 'pdf' ? '正在下载并解析 PDF。' : '正在读取图片。',
      doc.type === 'pdf' ? 'progress' : undefined)
    const source = doc.type === 'pdf'
      ? await (await import('./pdf')).openPdf(url, base, controller.signal, (loaded, length) => {
          if (progress && length > 0) progress.value = Math.min(100, (loaded / length) * 100)
        })
      : await openImage(url, controller.signal)

    if (controller.signal.aborted) {
      source.close()
      return
    }
    if (!isLive(doc)) {
      source.close()
      checkExpiry()
      return
    }
    const footerDetail = element('footer-detail')
    const selectPage = (number: number) => {
      footerDetail.textContent = source.total > 1 ? `第 ${number} / ${source.total} 页` : ''
      thumbnails?.select(number)
    }
    if (source.total > 1) {
      thumbnails = mountThumbnails(thumbnailPanel, source, (number) => {
        reader?.goTo(number)
        syncToolbarScroll?.()
        if (mobileLayout.matches) {
          toggleThumbnails(false)
          thumbnailToggle.focus()
        }
      }, controller.signal)
      thumbnailToggle.hidden = false
      toggleThumbnails(!mobileLayout.matches)
    }
    workspace.scrollTop = workspace.scrollLeft = 0
    selectPage(1)
    controls.hidden = false
    status.hidden = true
    reader = mountReader(workspace, pages, source, selectPage, fail)
    syncToolbarScroll = bindToolbarAutoHide(element('reader-toolbar'), workspace, controller.signal)
    setZoom(1)
    bindDocumentZoom(element('app'), () => zoom, setZoom, controller.signal)
    stopWatermark = overlayWatermark(
      config.watermark,
      watermarkText(config.watermark, doc, new URLSearchParams(location.search).get('w')),
      id,
      doc.shareDate,
      element('reader-footer'),
    )
  } catch (error) {
    if (!controller.signal.aborted) fail(error)
  }
}

void start()
