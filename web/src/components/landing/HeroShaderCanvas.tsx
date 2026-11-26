'use client'

import { Shader, RadialGradient, Godrays, CursorTrail } from 'shaders/react'

// The only file that imports `shaders` — keep it that way so the library stays
// in the lazily loaded chunk HeroShader requests after the page is idle.

interface HeroShaderCanvasProps {
  finePointer: boolean
  onReady: () => void
  onUnavailable: () => void
}

export default function HeroShaderCanvas({ finePointer, onReady, onUnavailable }: HeroShaderCanvasProps) {
  return (
    <Shader
      // The library otherwise posts the page hostname and user agent to shaders.com.
      disableTelemetry
      onReady={onReady}
      onUnavailable={onUnavailable}
      style={{ position: 'absolute', inset: 0 }}
    >
      {/* Floodlight rays falling across the pitch from the top-right */}
      <Godrays
        center={{ x: 1.05, y: -0.15 }}
        rayColor="#ffcfa6"
        backgroundColor="transparent"
        density={0.22}
        intensity={0.7}
        spotty={0.8}
        speed={0.12}
        opacity={0.35}
      />
      {/* Ember glow top-right — the animated replacement for the static CSS glow */}
      <RadialGradient
        colorA="rgba(232,86,10,0.35)"
        colorB="rgba(232,86,10,0)"
        center={{ x: 0.92, y: 0.02 }}
        radius={0.55}
        colorSpace="oklab"
      />
      {/* Faint pitch-green glow bottom-left */}
      <RadialGradient
        colorA="rgba(74,222,128,0.08)"
        colorB="rgba(74,222,128,0)"
        center={{ x: 0.2, y: 1.05 }}
        radius={0.4}
        colorSpace="oklab"
      />
      <CursorTrail
        visible={finePointer}
        colorA="#e8560a"
        colorB="#ffb27a"
        radius={0.12}
        length={0.35}
        softness={1}
        opacity={0.18}
        blendMode="screen"
      />
    </Shader>
  )
}
