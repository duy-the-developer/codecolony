// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { type PlacedColonist, placeColonists } from '../scene/colonist-places.ts'
import { Scene } from '../scene/scene.ts'
import type { NodeKind, Rect, World, WorldNode } from '../world/world-types.ts'
import { ColonistLayer } from './colonist-layer.ts'
import { ANIMATION_FPS, createMapController, type MapHandle } from './map-controller.ts'

function node(id: string, kind: NodeKind, rect: Rect, parent?: string): WorldNode {
  const base = { id, kind, name: id, lines: 1, complexity: 0, rect }
  return parent === undefined ? base : { ...base, parent }
}

// world > repo r > module r/m > a.ts, b.ts
const scene = new Scene({
  version: 1,
  indexedAt: '',
  languages: {},
  nodes: [
    node('w', 'world', { x: 0, y: 0, w: 40, h: 40 }),
    node('r', 'repo', { x: 0, y: 0, w: 40, h: 40 }, 'w'),
    node('r/m', 'module', { x: 1, y: 2, w: 20, h: 20 }, 'r'),
    node('r/m/a.ts', 'file', { x: 2, y: 3, w: 4, h: 4 }, 'r/m'),
    node('r/m/b.ts', 'file', { x: 10, y: 3, w: 4, h: 4 }, 'r/m'),
  ],
  edges: [],
} satisfies World)

function colonist(id: string, status: Colonist['status']): Colonist {
  return {
    id,
    repoId: 'r',
    label: id,
    status,
    session: 'own',
    copy: id,
    head: 'abc1234',
    base: 'main',
    changes: [{ path: 'm/a.ts', kind: 'modified', units: 1 }],
    omitted: 0,
  }
}

// A 2D context that accepts every call and draws nothing.
function stubContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { canvas }
  return new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[key as string]
      if (key === 'measureText') return () => ({ width: 10 })
      if (key === 'getTransform') return () => ({ a: 1 })
      return () => undefined
    },
    set: (target, key, value) => {
      target[key as string] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

// A colonist as the server reports it.
type Colonist = PlacedColonist['colonist']

describe('createMapController marker animation', () => {
  let map: MapHandle
  let drawMarkers: MockInstance<ColonistLayer['drawMarkers']>
  let drawTick: MockInstance<ColonistLayer['drawTick']>

  beforeEach(() => {
    drawMarkers = vi.spyOn(ColonistLayer.prototype, 'drawMarkers')
    drawTick = vi.spyOn(ColonistLayer.prototype, 'drawTick')
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
      ],
    })
    vi.stubGlobal('Path2D', class {})
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return stubContext(this)
    } as unknown as HTMLCanvasElement['getContext'])
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    // jsdom reports a page that is never shown.
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    map = createMapController(document.createElement('canvas'), {
      onSelect() {},
      onHover() {},
      onDraw() {},
      onOpen() {},
      onSelectColonist() {},
      markerCanvas: document.createElement('canvas'),
    })
    map.setScene(scene)
  })

  afterEach(() => {
    map.dispose()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function showColonists(...colonists: Colonist[]): void {
    map.setColonists(placeColonists(scene, colonists))
    // The map's frame, then the markers' full draw on the next.
    vi.advanceTimersByTime(50)
    drawMarkers.mockClear()
    drawTick.mockClear()
  }

  it('schedules nothing once drawn while no colonist works or waits', () => {
    showColonists(colonist('/idle', 'idle'), colonist('/stuck', 'blocked'))
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(drawMarkers).not.toHaveBeenCalled()
    expect(drawTick).not.toHaveBeenCalled()
  })

  it('repaints a waiting robot at most ANIMATION_FPS times a second, never in full', () => {
    showColonists(colonist('/waiting', 'waiting'), colonist('/idle', 'idle'))
    vi.advanceTimersByTime(1000)
    expect(drawMarkers).not.toHaveBeenCalled()
    expect(drawTick.mock.calls.length).toBeGreaterThanOrEqual(ANIMATION_FPS - 2)
    expect(drawTick.mock.calls.length).toBeLessThanOrEqual(ANIMATION_FPS + 1)
  })

  it('stops ticking when the waiting colonist settles, and leaves nothing behind on dispose', () => {
    showColonists(colonist('/waiting', 'waiting'))
    vi.advanceTimersByTime(500)
    expect(drawTick).toHaveBeenCalled()
    showColonists(colonist('/waiting', 'blocked'))
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(drawTick).not.toHaveBeenCalled()

    showColonists(colonist('/waiting', 'working'))
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    map.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pauses while the page is hidden and moves on when it is shown', () => {
    showColonists(colonist('/working', 'working'))
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(drawTick).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(1000)
    expect(drawTick).toHaveBeenCalled()
  })

  it('resizes both canvases when the pixel ratio changes without a resize', () => {
    const listeners = new Map<string, () => void>()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      addEventListener: (_: string, listener: () => void) => listeners.set(query, listener),
      removeEventListener: (_: string, listener: () => void) => {
        if (listeners.get(query) === listener) listeners.delete(query)
      },
    }))
    const canvas = document.createElement('canvas')
    const markerCanvas = document.createElement('canvas')
    const other = createMapController(canvas, {
      onSelect() {},
      onHover() {},
      onDraw() {},
      onOpen() {},
      onSelectColonist() {},
      markerCanvas,
    })
    expect(canvas.width).toBe(800)
    vi.stubGlobal('devicePixelRatio', 2)
    listeners.get('(resolution: 1dppx)')?.()
    expect([canvas.width, canvas.height]).toEqual([1600, 1200])
    expect([markerCanvas.width, markerCanvas.height]).toEqual([1600, 1200])
    // It now watches for the next change away from 2.
    expect([...listeners.keys()]).toContain('(resolution: 2dppx)')
    expect([...listeners.keys()]).not.toContain('(resolution: 1dppx)')
    other.dispose()
    expect([...listeners.keys()]).not.toContain('(resolution: 2dppx)')
  })
})
