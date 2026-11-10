// Pure helpers for linking session players to Engine Room players at send time.
// `choices` maps a session player id to a squad id, or NOT_OURS. A missing entry means "not chosen yet".

export const NOT_OURS = '__not_ours__'

const norm = (s) => String(s ?? '').trim().toLowerCase()

// Tagged home players that are neither linked nor marked "Not one of ours".
export function playersNeedingLink(players, events) {
  const tagged = new Set((events || []).map((e) => e.playerId))
  return (players || []).filter((p) =>
    !p.isOpposition && p.id !== 'opp' && !p.engineRoomId && !p.engineRoomSkip && tagged.has(p.id))
}

// Initial choices: a squad player whose name matches uniquely, unless he is already linked or taken by an earlier row.
export function suggestLinks(needing, squad, players) {
  const taken = new Set((players || []).map((p) => p.engineRoomId).filter(Boolean))
  const out = {}
  for (const p of needing) {
    const matches = squad.filter((s) => norm(s.name) === norm(p.name))
    if (matches.length !== 1) continue
    const id = matches[0].id
    if (taken.has(id)) continue
    out[p.id] = id
    taken.add(id)
  }
  return out
}

// Squad ids a row may pick: not linked to a session player, not picked in another row.
export function linkOptions(rowPlayerId, choices, squad, players) {
  const taken = new Set((players || []).map((p) => p.engineRoomId).filter(Boolean))
  for (const [pid, c] of Object.entries(choices || {})) {
    if (String(pid) !== String(rowPlayerId) && c && c !== NOT_OURS) taken.add(c)
  }
  return squad.filter((s) => !taken.has(s.id)).map((s) => s.id)
}

export function allChosen(needing, choices) {
  return needing.every((p) => !!choices?.[p.id])
}

// New players array with links applied. Names are left as the analyst typed them.
export function applyLinks(players, choices) {
  return players.map((p) => {
    const c = choices?.[p.id]
    if (!c) return p
    if (c === NOT_OURS) return { ...p, engineRoomId: null, engineRoomSkip: true }
    return { ...p, engineRoomId: c, engineRoomSkip: false }
  })
}

// For SEND CLIPS: only players behind tag-based clips that would otherwise be skipped for lack of a link.
export function playersNeedingLinkForClips(clips, events, players) {
  const wanted = new Set()
  for (const clip of clips || []) {
    if (clip.eventId == null) continue
    const event = (events || []).find((e) => String(e.id) === String(clip.eventId))
    if (event) wanted.add(event.playerId)
  }
  return (players || []).filter((p) =>
    !p.isOpposition && p.id !== 'opp' && !p.engineRoomId && !p.engineRoomSkip && wanted.has(p.id))
}
