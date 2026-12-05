// WebKit (Safari, and web views such as Herdr's) reports a trackpad pinch as
// gesturestart, gesturechange and gestureend instead of Chrome's ctrl+wheel.
// Left alone, the pinch magnifies the whole page. TypeScript's DOM types do
// not know these events, so this names the fields read here.
interface WebKitGestureEvent extends Event {
  // Pinch distance relative to the gesture's start: 1 at gesturestart.
  scale: number
  // The pinch centre, in viewport coordinates.
  clientX: number
  clientY: number
}

// Zooms by `factor` around the viewport point (clientX, clientY).
export type ZoomAtClient = (clientX: number, clientY: number, factor: number) => void

// Turns WebKit pinches on `target` into zoom steps around the pinch centre and
// keeps the page from zooming. Returns a function that removes the listeners.
export function listenGestureZoom(target: EventTarget, zoomAt: ZoomAtClient): () => void {
  let lastScale = 1
  const onStart = (event: Event) => {
    event.preventDefault()
    lastScale = 1
  }
  const onChange = (event: Event) => {
    event.preventDefault()
    const { scale, clientX, clientY } = event as WebKitGestureEvent
    if (!(scale > 0) || !Number.isFinite(scale)) return
    const factor = scale / lastScale
    lastScale = scale
    if (factor !== 1) zoomAt(clientX, clientY, factor)
  }
  const onEnd = (event: Event) => {
    event.preventDefault()
    lastScale = 1
  }
  target.addEventListener('gesturestart', onStart)
  target.addEventListener('gesturechange', onChange)
  target.addEventListener('gestureend', onEnd)
  return () => {
    target.removeEventListener('gesturestart', onStart)
    target.removeEventListener('gesturechange', onChange)
    target.removeEventListener('gestureend', onEnd)
  }
}
