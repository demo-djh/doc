import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindDocumentZoom } from './zoom.ts'

function zoomTarget() {
  const target = new EventTarget()
  const listener = new AbortController()
  const updates = []
  let zoom = 1
  bindDocumentZoom(target, () => zoom, (value, preview, point) => {
    zoom = value
    updates.push({ value, preview, point })
  }, listener.signal)
  return {
    updates,
    emit(type, data = {}) {
      const event = Object.assign(new Event(type, { cancelable: true }), data)
      return !target.dispatchEvent(event)
    },
    close: () => listener.abort(),
  }
}

const finger = (clientX, clientY) => ({ clientX, clientY })

test('双指缩放拦截页面原生缩放，并以触点中心缩放文档', () => {
  const target = zoomTarget()
  assert.equal(target.emit('touchstart', { touches: [finger(50, 50)] }), false)
  assert.equal(target.emit('touchstart', { touches: [finger(50, 50), finger(150, 50)] }), true)
  assert.equal(target.emit('touchmove', { touches: [finger(25, 55), finger(175, 55)] }), true)
  target.emit('touchend')
  assert.deepEqual(target.updates, [
    { value: 1.5, preview: true, point: { x: 100, y: 55 } },
    { value: 1.5, preview: undefined, point: undefined },
  ])
  target.close()
})

test('触控板捏合被拦截，普通滚轮仍可滚动', () => {
  const target = zoomTarget()
  assert.equal(target.emit('wheel', { ctrlKey: false }), false)
  assert.equal(target.emit('wheel', { ctrlKey: true, deltaMode: 0, deltaY: -30, clientX: 80, clientY: 120 }), true)
  assert.ok(target.updates[0].value > 1)
  assert.equal(target.updates[0].preview, true)
  target.close()
})

test('Safari 手势缩小文档，并在手势结束后重绘', () => {
  const target = zoomTarget()
  assert.equal(target.emit('gesturestart'), true)
  assert.equal(target.emit('gesturechange', { scale: 0.8, clientX: 70, clientY: 40 }), true)
  assert.equal(target.emit('gestureend'), true)
  assert.deepEqual(target.updates, [
    { value: 0.8, preview: true, point: { x: 70, y: 40 } },
    { value: 0.8, preview: undefined, point: undefined },
  ])
  target.close()
})
