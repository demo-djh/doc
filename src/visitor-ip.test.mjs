import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readVisitorIp } from './visitor-ip.ts'

test('公网查询支持 IPv4 和 IPv6，且不附带凭据或页面地址', async (t) => {
  const endpoint = 'https://lookup.example.org/?format=json'
  const signal = new AbortController().signal
  let result
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, endpoint)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.redirect, 'error')
    return Response.json({ ip: result })
  })
  for (const ip of ['203.0.113.10', '2001:db8::10']) {
    result = ip
    assert.equal(await readVisitorIp(endpoint, signal), ip)
  }
  for (const value of ['257.0.0.1', '::::', '<script>', null]) {
    result = value
    assert.equal(await readVisitorIp(endpoint, signal), undefined)
  }
  assert.equal(await readVisitorIp('http://lookup.example.org/', signal), undefined)
  assert.equal(await readVisitorIp('https://name@lookup.example.org/', signal), undefined)
  assert.equal(request.mock.callCount(), 6)
})

test('查询失败时无可用 IP', async (t) => {
  const signal = new AbortController().signal
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  assert.equal(await readVisitorIp('https://lookup.example.org/', signal), undefined)
  request.mock.mockImplementation(async () => { throw new TypeError('Network error') })
  assert.equal(await readVisitorIp('https://lookup.example.org/', signal), undefined)
})
