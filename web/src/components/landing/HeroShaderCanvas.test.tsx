import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

// The real library needs WebGPU/WebGL; record the props each layer receives instead.
vi.mock('shaders/react', () => {
  const layer = (name: string) => {
    function Layer({ visible }: { visible?: boolean }) {
      return <div data-testid={`layer-${name}`} data-visible={String(visible ?? true)} />
    }
    return Layer
  }
  return {
    Shader: ({ children, disableTelemetry }: { children: ReactNode; disableTelemetry?: boolean }) => (
      <div data-testid="shader-root" data-telemetry-disabled={String(!!disableTelemetry)}>
        {children}
      </div>
    ),
    Godrays: layer('Godrays'),
    RadialGradient: layer('RadialGradient'),
    CursorTrail: layer('CursorTrail'),
  }
})

import HeroShaderCanvas from './HeroShaderCanvas'

const noop = () => {}

describe('HeroShaderCanvas', () => {
  it('disables the library telemetry that would send our hostname to shaders.com', () => {
    render(<HeroShaderCanvas finePointer onReady={noop} onUnavailable={noop} />)
    expect(screen.getByTestId('shader-root')).toHaveAttribute('data-telemetry-disabled', 'true')
  })

  it('shows the cursor trail for a mouse and hides it for touch', () => {
    const { rerender } = render(<HeroShaderCanvas finePointer onReady={noop} onUnavailable={noop} />)
    expect(screen.getByTestId('layer-CursorTrail')).toHaveAttribute('data-visible', 'true')

    rerender(<HeroShaderCanvas finePointer={false} onReady={noop} onUnavailable={noop} />)
    expect(screen.getByTestId('layer-CursorTrail')).toHaveAttribute('data-visible', 'false')
  })
})
