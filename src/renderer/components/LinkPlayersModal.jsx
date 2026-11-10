import React, { useState, useEffect } from 'react'
import { squadRowLabel } from '../utils/engineRoom'
import { NOT_OURS, suggestLinks, linkOptions, allChosen } from '../utils/engineRoomLink'

// Asks the analyst to match tagged players to Engine Room players before a send.
// onDone(choices) applies and continues; onCancel() changes nothing.
export default function LinkPlayersModal({ needing, players, onDone, onCancel }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [squad, setSquad] = useState([])
  const [choices, setChoices] = useState({})

  useEffect(() => {
    let alive = true
    ;(async () => {
      let r
      try { r = await window.electron?.getEngineRoomSquad() } catch { r = null }
      if (!alive) return
      setLoading(false)
      if (r?.success) {
        setSquad(r.players)
        setChoices(suggestLinks(needing, r.players, players))
      } else {
        setError(r?.error || "Couldn't reach Engine Room. Check the address and your internet.")
      }
    })()
    return () => { alive = false }
  }, [])

  const ready = !loading && !error && allChosen(needing, choices)
  const setChoice = (id, v) => setChoices((c) => {
    const next = { ...c }
    if (v) next[id] = v; else delete next[id]
    return next
  })

  const btn = {
    fontFamily: 'var(--font-ui)', fontSize: 11, fontWeight: 800, letterSpacing: 0.5,
    borderRadius: 2, padding: '6px 14px', cursor: 'pointer',
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{
        width: 460, maxWidth: '92vw', maxHeight: '85vh', display: 'flex', flexDirection: 'column',
        background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 3,
        boxShadow: '0 8px 30px rgba(0,0,0,0.6)',
      }}>
        <div style={{
          padding: '10px 14px', borderBottom: '1px solid var(--border)',
          fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 800, color: 'var(--text)',
        }}>
          Link your players to Engine Room
        </div>
        <div style={{ padding: '10px 14px', overflowY: 'auto', flex: 1 }}>
          {loading && <div style={{ fontFamily: 'var(--font-body)', fontSize: 12, color: 'var(--muted)' }}>Loading…</div>}
          {error && <div style={{ fontFamily: 'var(--font-body)', fontSize: 12, color: 'var(--red)' }}>{error}</div>}
          {!loading && !error && needing.map((p) => {
            const allowed = new Set(linkOptions(p.id, choices, squad, players))
            return (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
                <span style={{ flex: 1, fontFamily: 'var(--font-ui)', fontSize: 12, color: 'var(--text)' }}>
                  {p.name} #{p.number}
                </span>
                <select
                  value={choices[p.id] || ''}
                  onChange={(e) => setChoice(p.id, e.target.value)}
                  style={{ width: 200, fontFamily: 'var(--font-ui)', fontSize: 12 }}
                >
                  <option value="" disabled>Pick a player…</option>
                  <option value={NOT_OURS}>Not one of ours</option>
                  {squad.filter((s) => allowed.has(s.id)).map((s) => (
                    <option key={s.id} value={s.id}>{squadRowLabel(s).text}</option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
        <div style={{ padding: '8px 14px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={onCancel} style={{ ...btn, background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)' }}>Cancel</button>
          {!error && (
            <button
              onClick={() => onDone(choices)} disabled={!ready}
              style={{ ...btn, background: ready ? 'var(--brand)' : 'transparent', border: `1px solid ${ready ? 'var(--brand)' : 'var(--border)'}`, color: ready ? '#fff' : 'var(--muted)', cursor: ready ? 'pointer' : 'default' }}
            >Link and send</button>
          )}
        </div>
      </div>
    </div>
  )
}
