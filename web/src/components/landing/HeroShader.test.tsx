import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'

interface CanvasProps {
  finePointer: boolean
  onReady: () => void
  onUnavailable: () => void
}

// Stand-in for the lazily loaded canvas: exposes its props and lets a test fire
// the library's ready / unavailable callbacks.
vi.mock('next/dynamic', () => ({
  default: () =>
    function MockHeroShaderCanvas({ finePointer, onReady, onUnavailable }: CanvasProps) {
      return (
        <div data-testid="hero-shader-canvas" data-fine-pointer={String(finePointer)}>
          <button onClick={onReady}>ready</button>
          <button onClick={onUnavailable}>unavailable</button>
        </div>
      )
    },
}))

import { HeroShader } from './HeroShader'

function stubMatchMedia(matches: Record<string, boolean>) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches[query] ?? false }))
}

// jsdom has neither navigator.gpu nor navigator.connection.
function stubNavigator(extras: { gpu?: unknown; connection?: unknown }) {
  for (const [key, value] of Object.entries(extras)) {
    Object.defineProperty(navigator, key, { value, configurable: true })
  }
}

function stubIdleCallback() {
  let pending: (() => void) | null = null
  const cancel = vi.fn()
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
    pending = cb
    return 7
  })
  vi.stubGlobal('cancelIdleCallback', cancel)
  return {
    // start() is async (it probes the GPU first), so let its promise settle inside act.
    fire: () => act(async () => pending?.()),
    cancel,
  }
}

const bg = () => document.querySelector('[data-hero-bg]')!
const staticGlow = () => screen.getByTestId('hero-static-glow')

describe('HeroShader', () => {
  beforeEach(() => {
    stubMatchMedia({})
    stubNavigator({ gpu: { requestAdapter: () => Promise.resolve({}) }, connection: undefined })
  })

  afterEach(() => {
    stubNavigator({ gpu: undefined, connection: undefined })
  })

  it('renders only the static glows before the browser is idle', () => {
    stubIdleCallback()
    render(<HeroShader />)

    expect(bg()).toHaveAttribute('data-hero-bg', 'static')
    expect(staticGlow()).toHaveStyle({ opacity: '1' })
    expect(screen.queryByTestId('hero-shader-canvas')).not.toBeInTheDocument()
  })

  it('never loads the shader when the visitor prefers reduced motion', () => {
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true })
    const requestIdleCallback = vi.fn()
    vi.stubGlobal('requestIdleCallback', requestIdleCallback)
    render(<HeroShader />)

    expect(requestIdleCallback).not.toHaveBeenCalled()
    expect(bg()).toHaveAttribute('data-hero-bg', 'static')
    expect(screen.queryByTestId('hero-shader-canvas')).not.toBeInTheDocument()
  })

  it('mounts the canvas once idle, hidden until the shader is ready', async () => {
    const idle = stubIdleCallback()
    render(<HeroShader />)
    await idle.fire()

    expect(bg()).toHaveAttribute('data-hero-bg', 'loading')
    expect(screen.getByTestId('hero-shader-canvas').parentElement).toHaveStyle({ opacity: '0' })
    expect(staticGlow()).toHaveStyle({ opacity: '1' })
  })

  it('cross-fades from the static glows to the shader when it is ready', async () => {
    const idle = stubIdleCallback()
    render(<HeroShader />)
    await idle.fire()
    fireEvent.click(screen.getByText('ready'))

    expect(bg()).toHaveAttribute('data-hero-bg', 'live')
    expect(screen.getByTestId('hero-shader-canvas').parentElement).toHaveStyle({ opacity: '1' })
    expect(staticGlow()).toHaveStyle({ opacity: '0' })
  })

  it('unmounts the canvas and keeps the static glows when the GPU fails at runtime', async () => {
    const idle = stubIdleCallback()
    render(<HeroShader />)
    await idle.fire()
    fireEvent.click(screen.getByText('unavailable'))

    expect(bg()).toHaveAttribute('data-hero-bg', 'unavailable')
    expect(screen.queryByTestId('hero-shader-canvas')).not.toBeInTheDocument()
    expect(staticGlow()).toHaveStyle({ opacity: '1' })
  })

  it('turns the cursor trail on only for a fine pointer', async () => {
    stubMatchMedia({ '(pointer: fine)': true })
    const idle = stubIdleCallback()
    const { unmount } = render(<HeroShader />)
    await idle.fire()
    expect(screen.getByTestId('hero-shader-canvas')).toHaveAttribute('data-fine-pointer', 'true')
    unmount()

    stubMatchMedia({ '(pointer: fine)': false })
    const idle2 = stubIdleCallback()
    render(<HeroShader />)
    await idle2.fire()
    expect(screen.getByTestId('hero-shader-canvas')).toHaveAttribute('data-fine-pointer', 'false')
  })

  it('cancels the pending idle callback on unmount', () => {
    const idle = stubIdleCallback()
    const { unmount } = render(<HeroShader />)
    unmount()

    expect(idle.cancel).toHaveBeenCalledWith(7)
  })

  it.each([
    ['there is no WebGPU at all', { gpu: undefined }],
    ['WebGPU has no adapter', { gpu: { requestAdapter: () => Promise.resolve(null) } }],
    ['the adapter request throws', { gpu: { requestAdapter: () => Promise.reject(new Error('boom')) } }],
    ['the visitor has Save-Data on', { connection: { saveData: true } }],
  ])('never downloads the shader chunk when %s', async (_label, extras) => {
    stubNavigator(extras)
    const idle = stubIdleCallback()
    render(<HeroShader />)
    await idle.fire()

    expect(bg()).toHaveAttribute('data-hero-bg', 'unavailable')
    expect(screen.queryByTestId('hero-shader-canvas')).not.toBeInTheDocument()
    expect(staticGlow()).toHaveStyle({ opacity: '1' })
  })

  it('ignores a GPU probe that resolves after unmount', async () => {
    let resolveAdapter: (v: unknown) => void = () => {}
    stubNavigator({ gpu: { requestAdapter: () => new Promise((r) => (resolveAdapter = r)) } })
    const queries: string[] = []
    vi.stubGlobal('matchMedia', (query: string) => {
      queries.push(query)
      return { matches: false }
    })
    const idle = stubIdleCallback()
    const { unmount } = render(<HeroShader />)
    await idle.fire()
    unmount()
    await act(async () => resolveAdapter({}))

    // start() bailed out before reading the pointer type or touching state.
    expect(queries).not.toContain('(pointer: fine)')
  })

  it('falls back to a timeout where requestIdleCallback is missing (Safari)', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('requestIdleCallback', undefined)
      render(<HeroShader />)
      expect(screen.queryByTestId('hero-shader-canvas')).not.toBeInTheDocument()

      await act(async () => vi.advanceTimersByTime(1200))
      expect(screen.getByTestId('hero-shader-canvas')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
