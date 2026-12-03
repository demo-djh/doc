import type { Security, Watermark } from './config'
import { readVisitorIp } from './visitor-ip'

export function protectPage(settings: Security) {
  const root = document.documentElement
  root.classList.toggle('no-selection', settings.disableCopy)
  root.classList.toggle('no-print', settings.disablePrint)
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  const stop = (event: Event) => event.preventDefault()

  for (const [enabled, events] of [
    [settings.disableContextMenu, ['contextmenu', 'dragstart']],
    [settings.disableCopy, ['selectstart', 'copy', 'cut']],
  ] as const) {
    if (enabled) for (const event of events) document.addEventListener(event, stop, options)
  }
  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase()
    const modifier = event.ctrlKey || event.metaKey
    if ((modifier && settings.disableCopy && ['a', 'c', 's', 'u', 'x'].includes(key)) ||
        (modifier && settings.disablePrint && key === 'p') ||
        (settings.enableDevToolsBlock && (key === 'f12' || (modifier && event.shiftKey && ['i', 'j'].includes(key)) ||
          (event.metaKey && event.altKey && ['i', 'j'].includes(key))))) stop(event)
  }, options)

  if (settings.enableDevToolsBlock) {
    const warning = document.createElement('p')
    warning.className = 'debug-notice'
    warning.setAttribute('role', 'status')
    warning.textContent = '检测到窗口尺寸异常。请关闭调试窗口后继续阅读。'
    document.body.append(warning)
    const check = () => {
      warning.hidden = !matchMedia('(pointer: fine)').matches ||
        Math.max(window.outerWidth - window.innerWidth, window.outerHeight - window.innerHeight) < 200
    }
    check()
    window.addEventListener('resize', check, options)
    listeners.signal.addEventListener('abort', () => warning.remove(), { once: true })
  }
  return () => listeners.abort()
}

function localTime(format: string) {
  const date = new Date()
  const parts: Record<string, number> = {
    YYYY: date.getFullYear(), MM: date.getMonth() + 1, DD: date.getDate(),
    HH: date.getHours(), mm: date.getMinutes(), ss: date.getSeconds(),
  }
  return format.replace(/YYYY|MM|DD|HH|mm|ss/g, (part) => String(parts[part]).padStart(2, '0'))
}

export function overlayWatermark(
  settings: Watermark, text: string, docId: string, shareDate: string | undefined, footer: HTMLElement,
) {
  const canvas = document.createElement('canvas')
  const drawingContext = canvas.getContext('2d')
  if (!drawingContext) return () => {}
  const context = drawingContext
  const fontSize = Math.max(8, Math.min(settings.fontSize, 48))
  const font = `500 ${fontSize}px system-ui, sans-serif`
  const angle = settings.rotate * Math.PI / 180
  let node = document.createElement('div')
  let expectedStyle = ''
  let background = ''
  let backgroundSize = ''
  let lastStamp = ''
  const ipRequest = new AbortController()
  const ipEndpoint = settings.ipEndpoint.trim()
  let visitorIp = ipEndpoint ? '查询中…' : '未启用'

  function positionSeal() {
    node.style.setProperty('--watermark-footer-height', `${footer.offsetHeight}px`)
    expectedStyle = node.style.cssText
  }

  function mount() {
    observer.disconnect()
    node.remove()
    node = document.createElement('div')
    node.setAttribute('data-watermark', '')
    node.style.cssText = 'position:fixed!important;inset:0!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:none!important;z-index:2147483647!important;background-repeat:repeat!important;background-position:-60px 0!important;'
    if (background) {
      node.style.setProperty('background-image', background, 'important')
      node.style.setProperty('background-size', backgroundSize, 'important')
    }
    const mark = document.createElement('aside')
    mark.className = 'corner-mark'
    mark.setAttribute('aria-label', '文件分享标记')
    const metadata = document.createElement('div')
    metadata.className = 'corner-mark-metadata'
    const idLine = document.createElement('div')
    idLine.textContent = `doc id: ${docId}`
    const ipLine = document.createElement('div')
    ipLine.textContent = `IP: ${visitorIp}`
    metadata.append(idLine, ipLine)
    const seal = document.createElement('div')
    seal.className = 'corner-watermark'
    const title = document.createElement('strong')
    title.textContent = '受控文件'
    const line = document.createElement('p')
    line.className = 'corner-watermark-date'
    const caption = document.createElement('span')
    const detail = document.createElement('span')
    caption.textContent = '分享日期'
    detail.textContent = shareDate || '未设置'
    line.append(caption, detail)
    const notice = document.createElement('p')
    notice.textContent = '文件限制传播和复制'
    seal.append(title, line, notice)
    mark.append(metadata, seal)
    node.append(mark)
    positionSeal()
    document.body.append(node)
    observer.observe(node, { attributes: true, childList: true, subtree: true, characterData: true })
    observer.observe(document.body, { childList: true })
  }

  const observer = new MutationObserver((records) => {
    if (node.parentNode !== document.body || node.style.cssText !== expectedStyle ||
        node.attributes.length !== 2 || node.getAttribute('data-watermark') !== '' ||
        records.some(({ target, type }) => target !== document.body && (target !== node || type !== 'attributes'))) mount()
  })

  function paint() {
    const stamp = settings.showTime ? localTime(settings.timeFormat) : ''
    if (background && stamp === lastStamp) return
    lastStamp = stamp
    const lines = [text.slice(0, 80), stamp.slice(0, 80)].filter(Boolean)
    context.font = font
    const length = Math.max(0, ...lines.map((line) => context.measureText(line).width))
    const height = lines.length * fontSize * 1.4
    const tileWidth = Math.max(90, Math.min(settings.gapX, 1200), length * Math.abs(Math.cos(angle)) + height + 28)
    const tileHeight = Math.max(70, Math.min(settings.gapY, 1200), length * Math.abs(Math.sin(angle)) + height + 24)
    const density = Math.min(devicePixelRatio || 1, 2)
    canvas.width = Math.ceil(tileWidth * density)
    canvas.height = Math.ceil(tileHeight * density)
    context.scale(density, density)
    context.translate(tileWidth / 2, tileHeight / 2)
    context.rotate(angle)
    context.font = font
    context.fillStyle = 'rgba(120, 120, 120, 0.18)'
    context.fillStyle = settings.color
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    lines.forEach((line, index) => context.fillText(line, 0, (index - (lines.length - 1) / 2) * fontSize * 1.4))
    background = `url("${canvas.toDataURL()}")`
    node.style.setProperty('background-image', background, 'important')
    backgroundSize = `${tileWidth}px ${tileHeight}px`
    node.style.setProperty('background-size', backgroundSize, 'important')
    expectedStyle = node.style.cssText
  }

  mount()
  paint()
  if (ipEndpoint) {
    void readVisitorIp(ipEndpoint, ipRequest.signal).then((ip) => {
      if (ipRequest.signal.aborted) return
      visitorIp = ip ?? '暂不可用'
      mount()
    })
  }
  const footerObserver = new ResizeObserver(positionSeal)
  footerObserver.observe(footer)
  const timer = window.setInterval(paint, Math.max(1000, Math.min(settings.refreshIntervalMs, 60_000)))
  return () => {
    ipRequest.abort()
    window.clearInterval(timer)
    footerObserver.disconnect()
    observer.disconnect()
    node.remove()
  }
}
