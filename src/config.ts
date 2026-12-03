const watermarkDefaults = {
  text: '内部资料 · 请勿外传',
  showTime: true,
  timeFormat: 'YYYY-MM-DD HH:mm:ss',
  refreshIntervalMs: 1000,
  fontSize: 16,
  color: 'rgba(120, 120, 120, 0.18)',
  rotate: -25,
  gapX: 240,
  gapY: 170,
  allowUrlText: false,
}

const securityDefaults = {
  disableContextMenu: true,
  disableCopy: true,
  disablePrint: true,
  enableDevToolsBlock: false,
}

export type Watermark = typeof watermarkDefaults
export type Security = typeof securityDefaults

export type SharedDocument = {
  title: string
  type: 'pdf' | 'image'
  fileUrl: string
  watermarkText?: string
  shareDate?: string
  shareChannel?: string
  enabled?: boolean
  expireAt?: string
}

export const isDocId = (value: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value) &&
  !['assets', 'config', 'files', 'pdfjs'].includes(value.toLowerCase())

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
}

function readOptions<T extends Record<string, boolean | number | string>>(value: unknown, defaults: T): T {
  const options = { ...defaults }
  if (isRecord(value)) {
    for (const key in defaults) {
      if (typeof value[key] === typeof defaults[key]) options[key] = value[key] as T[typeof key]
    }
  }
  return options
}

export function parseManifest(value: unknown) {
  if (!isRecord(value) || !isRecord(value.docs)) throw new Error('配置缺少 docs 对象')
  const docs = new Map<string, SharedDocument>()
  for (const [id, entry] of Object.entries(value.docs)) {
    if (!isDocId(id) || !isRecord(entry)) throw new Error('文档标识或配置无效')
    if (typeof entry.title !== 'string' || !entry.title.trim() ||
        typeof entry.fileUrl !== 'string' || !entry.fileUrl.trim() ||
        (entry.type !== 'pdf' && entry.type !== 'image')) {
      throw new Error('文档缺少有效的标题、格式或文件地址')
    }
    if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') throw new Error('enabled 必须为布尔值')
    if (entry.expireAt !== undefined &&
        (typeof entry.expireAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(entry.expireAt) ||
         !Number.isFinite(Date.parse(entry.expireAt)))) {
      throw new Error('expireAt 必须为带时区的 ISO 时间')
    }
    docs.set(id, {
      title: entry.title,
      type: entry.type,
      fileUrl: entry.fileUrl,
      enabled: entry.enabled,
      expireAt: entry.expireAt,
      watermarkText: typeof entry.watermarkText === 'string' ? entry.watermarkText : undefined,
      shareDate: typeof entry.shareDate === 'string' ? entry.shareDate.trim() : undefined,
      shareChannel: typeof entry.shareChannel === 'string' ? entry.shareChannel.trim() : undefined,
    })
  }
  return {
    docs,
    watermark: readOptions(value.globalWatermark, watermarkDefaults),
    security: readOptions(value.security, securityDefaults),
  }
}

export function routeId(pathname: string, base: string) {
  if (!pathname.startsWith(base)) return ''
  try {
    const id = decodeURIComponent(pathname.slice(base.length).replace(/\/$/, ''))
    return !id || isDocId(id) ? id : null
  } catch {
    return null
  }
}

export function httpUrl(value: string, base: URL) {
  const url = new URL(value, base)
  if ((url.protocol !== 'https:' && url.origin !== base.origin) ||
      !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('文件和远程配置必须使用 HTTPS')
  }
  return url
}

export function fileUrl(value: string, base: URL) {
  return httpUrl(value.replace(/^\/files\//, 'files/'), base)
}

export function expiryTime(doc: SharedDocument) {
  if (doc.expireAt) return Date.parse(doc.expireAt)
  if (!doc.shareDate || !/^\d{4}-\d{2}-\d{2}$/.test(doc.shareDate)) return undefined
  const day = Date.parse(`${doc.shareDate}T00:00:00Z`)
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== doc.shareDate) return undefined
  const hour = 3_600_000
  const shareStartInBeijing = day - 8 * hour
  return shareStartInBeijing + 7 * 24 * hour
}

export function isLive(doc: SharedDocument, now = Date.now()) {
  const expiry = expiryTime(doc)
  return doc.enabled !== false && expiry !== undefined && now < expiry
}

export function watermarkText(settings: Watermark, doc: SharedDocument, encoded: string | null) {
  if (settings.allowUrlText && encoded && encoded.length <= 1024) {
    try {
      const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/').replaceAll(' ', '+')
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
      if (text) return text
    } catch {
      // Malformed link text falls back to the configured watermark.
    }
  }
  return doc.watermarkText ?? settings.text
}

export async function loadManifest(base: URL, endpoint?: string) {
  const response = await fetch(httpUrl(endpoint || './config/manifest.json', base), { cache: 'no-cache' })
  if (!response.ok) throw new Error('读取分享配置失败')
  return parseManifest(await response.json())
}
