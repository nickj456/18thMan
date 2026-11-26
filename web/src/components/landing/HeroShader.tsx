'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'

// The shader library (and its WebGPU/WebGL engine) lives in its own chunk that
// is only requested once the browser is idle, so it never competes with LCP.
const HeroShaderCanvas = dynamic(() => import('./HeroShaderCanvas'), { ssr: false })

// static      — server render, not started yet, or reduced motion: the CSS glows are the background
// loading     — chunk requested, canvas mounted but not drawing yet
// live        — shader is drawing; the CSS glows fade out underneath it
// unavailable — no WebGPU adapter, Save-Data on, or the GPU failed: back to the CSS glows
type Phase = 'static' | 'loading' | 'live' | 'unavailable'

const IDLE_TIMEOUT_MS = 2500
const NO_IDLE_CALLBACK_DELAY_MS = 1200

// Not in TypeScript's DOM lib yet — only the bits we read.
type NavigatorExtras = Navigator & {
  gpu?: { requestAdapter: () => Promise<unknown> }
  connection?: { saveData?: boolean }
}

// The shader chunk is ~700 KB gzipped (the library's core registers all of its
// 200 effects, so it can't be tree-shaken). Only fetch it when it will draw:
// a WebGPU adapter exists and the visitor hasn't asked to save data.
async function canRunShader(): Promise<boolean> {
  const nav = navigator as NavigatorExtras
  if (nav.connection?.saveData) return false
  if (!nav.gpu) return false
  try {
    return !!(await nav.gpu.requestAdapter())
  } catch {
    return false
  }
}

export function HeroShader() {
  const [phase, setPhase] = useState<Phase>('static')
  const [finePointer, setFinePointer] = useState(false)

  useEffect(() => {
    // Reduced motion keeps the static glows for good — the shader never loads.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let cancelled = false

    const start = async () => {
      const ok = await canRunShader()
      if (cancelled) return
      if (!ok) {
        setPhase('unavailable')
        return
      }
      // The cursor glow only makes sense with a mouse; touch screens get the rays alone.
      setFinePointer(window.matchMedia('(pointer: fine)').matches)
      setPhase('loading')
    }

    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => void start(), { timeout: IDLE_TIMEOUT_MS })
      return () => {
        cancelled = true
        window.cancelIdleCallback(id)
      }
    }
    // Safari has no requestIdleCallback.
    const t = window.setTimeout(() => void start(), NO_IDLE_CALLBACK_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [])

  const live = phase === 'live'

  return (
    <div
      aria-hidden="true"
      data-hero-bg={phase}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <div
        data-testid="hero-static-glow"
        style={{ position: 'absolute', inset: 0, opacity: live ? 0 : 1, transition: 'opacity 1.2s ease' }}
      >
        {/* Ember glow top-right */}
        <div
          style={{
            position: 'absolute',
            top: '-200px',
            right: '-150px',
            width: '600px',
            height: '600px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(232,86,10,0.12) 0%, transparent 65%)',
          }}
        />
        {/* Subtle bottom glow */}
        <div
          style={{
            position: 'absolute',
            bottom: '-100px',
            left: '10%',
            width: '400px',
            height: '400px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(74,222,128,0.04) 0%, transparent 65%)',
          }}
        />
      </div>

      {(phase === 'loading' || live) && (
        <div style={{ position: 'absolute', inset: 0, opacity: live ? 1 : 0, transition: 'opacity 1.2s ease' }}>
          <HeroShaderCanvas
            finePointer={finePointer}
            onReady={() => setPhase('live')}
            onUnavailable={() => setPhase('unavailable')}
          />
        </div>
      )}
    </div>
  )
}
