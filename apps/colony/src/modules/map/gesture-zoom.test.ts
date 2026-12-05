import { describe, expect, it } from 'vitest'
import { listenGestureZoom } from './gesture-zoom.ts'

interface Zoom {
  x: number
  y: number
  factor: number
}

function gesture(type: string, scale: number, clientX = 0, clientY = 0): Event {
  return Object.assign(new Event(type, { cancelable: true }), { scale, clientX, clientY })
}

function setUp() {
  const target = new EventTarget()
  const zooms: Zoom[] = []
  const stop = listenGestureZoom(target, (x, y, factor) => zooms.push({ x, y, factor }))
  return { target, zooms, stop }
}

describe('listenGestureZoom', () => {
  it('zooms by each step of the pinch around its centre', () => {
    const { target, zooms } = setUp()
    target.dispatchEvent(gesture('gesturestart', 1, 100, 50))
    target.dispatchEvent(gesture('gesturechange', 1.5, 100, 50))
    target.dispatchEvent(gesture('gesturechange', 3, 120, 60))
    target.dispatchEvent(gesture('gesturechange', 1.5, 120, 60))
    expect(zooms).toEqual([
      { x: 100, y: 50, factor: 1.5 },
      { x: 120, y: 60, factor: 2 },
      { x: 120, y: 60, factor: 0.5 },
    ])
  })

  it('starts each pinch from its own scale', () => {
    const { target, zooms } = setUp()
    target.dispatchEvent(gesture('gesturestart', 1))
    target.dispatchEvent(gesture('gesturechange', 2))
    target.dispatchEvent(gesture('gestureend', 2))
    target.dispatchEvent(gesture('gesturestart', 1))
    target.dispatchEvent(gesture('gesturechange', 0.5))
    expect(zooms.map((zoom) => zoom.factor)).toEqual([2, 0.5])
  })

  it('keeps the page from zooming', () => {
    const { target } = setUp()
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      const event = gesture(type, 1.2)
      target.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    }
  })

  it('ignores steps with no usable scale', () => {
    const { target, zooms } = setUp()
    target.dispatchEvent(gesture('gesturestart', 1))
    target.dispatchEvent(gesture('gesturechange', 1))
    target.dispatchEvent(gesture('gesturechange', 0))
    target.dispatchEvent(gesture('gesturechange', Number.NaN))
    target.dispatchEvent(gesture('gesturechange', Number.POSITIVE_INFINITY))
    expect(zooms).toEqual([])
  })

  it('stops listening once removed', () => {
    const { target, zooms, stop } = setUp()
    stop()
    const event = gesture('gesturechange', 2)
    target.dispatchEvent(event)
    expect(zooms).toEqual([])
    expect(event.defaultPrevented).toBe(false)
  })
})
