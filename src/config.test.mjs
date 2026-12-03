import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expiryTime, fileUrl, isLive, parseManifest, routeId, watermarkText } from './config.ts'

const doc = {
  title: '示例', type: 'pdf', fileUrl: '/files/sample.pdf',
  watermarkText: '单文档水印', expireAt: '2027-01-01T00:00:00+08:00',
}

test('直访解析限定在项目路径下，并拒绝无效标识', () => {
  assert.equal(routeId('/doc/sample/', '/doc/'), 'sample')
  assert.equal(routeId('/doc/sample', '/doc/'), 'sample')
  assert.equal(routeId('/doc/a%2Fb', '/doc/'), null)
  assert.equal(routeId('/doc/%', '/doc/'), null)
})

test('文件地址支持站点相对路径、PRD 根路径与 HTTPS 直链', () => {
  const base = new URL('https://demo-djh.github.io/doc/')
  for (const path of ['./files/sample.pdf', '/files/sample.pdf']) {
    assert.equal(fileUrl(path, base).href, new URL('files/sample.pdf', base).href)
  }
  assert.equal(fileUrl('https://example.com/file.pdf', base).origin, 'https://example.com')
  assert.throws(() => fileUrl('javascript:alert(1)', base))
  assert.throws(() => fileUrl('http://example.com/file.pdf', base))
})

test('配置处理下线、过期及 URL 水印优先级', () => {
  const config = parseManifest({ docs: { sample: doc }, globalWatermark: { text: '全局' } })
  const document = config.docs.get('sample')
  const expiry = Date.parse(doc.expireAt)
  assert.equal(isLive(document, expiry - 1), true)
  assert.equal(isLive(document, expiry), false)
  assert.equal(isLive({ ...document, enabled: false }, expiry - 1), false)
  assert.throws(() => parseManifest({ docs: { sample: { ...doc, expireAt: '2027-01-01' } } }))
  const encoded = Buffer.from('专属水印').toString('base64url')
  assert.equal(watermarkText(config.watermark, document, encoded), '单文档水印')
  const dynamic = { ...config.watermark, allowUrlText: true }
  assert.equal(watermarkText(dynamic, document, encoded), '专属水印')
  assert.equal(watermarkText(dynamic, document, '%%%'), '单文档水印')
  assert.equal(watermarkText(dynamic, { ...document, watermarkText: undefined }, null), '全局')
})

test('分享日期和途径按文档配置，旧配置仍可读取', () => {
  const config = parseManifest({ docs: {
    original: doc,
    review: { ...doc, shareDate: ' 2026-12-03 ', shareChannel: ' 网页链接 ' },
  } })
  assert.equal(config.docs.get('original').shareDate, undefined)
  assert.equal(config.docs.get('original').shareChannel, undefined)
  assert.equal(config.docs.get('review').shareDate, '2026-12-03')
  assert.equal(config.docs.get('review').shareChannel, '网页链接')
})

test('默认截止时间为北京时间分享日期起七天，手动截止时间优先', () => {
  const shared = { ...doc, expireAt: undefined, shareDate: '2026-12-03' }
  const cutoff = Date.parse('2026-12-10T00:00:00+08:00')
  assert.equal(expiryTime(shared), cutoff)
  assert.equal(isLive(shared, cutoff - 1), true)
  assert.equal(isLive(shared, cutoff), false)
  assert.equal(expiryTime({ ...shared, expireAt: doc.expireAt }), Date.parse(doc.expireAt))
  assert.equal(expiryTime({ ...shared, shareDate: '2026-02-30' }), undefined)
  assert.equal(isLive({ ...shared, shareDate: undefined }), false)
})
