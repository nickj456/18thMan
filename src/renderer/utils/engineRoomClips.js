// Pure helpers for sending Clip Builder clips to Engine Room: which clips can go, and the messages around it.

const r1 = (n) => Math.round(n * 10) / 10

export function clipFingerprint({ engineRoomId, stat, startSeconds, durationSeconds }) {
  return `${engineRoomId}|${stat}|${startSeconds.toFixed(1)}|${durationSeconds.toFixed(1)}`
}

// One line per clip that can go, using the event's current player, stat and half.
export function planClipSend(clips, events, players, engineRoomKeys) {
  const send = []
  let sentBefore = 0
  const skipped = { noEvent: 0, oldClip: 0, noLink: 0, opposition: 0, unknownStat: 0, sameMoment: 0 }
  const keys = new Set(engineRoomKeys || [])
  const sentFingerprints = new Map()

  for (const clip of clips || []) {
    if (clip.eventId == null) { skipped.oldClip++; continue }
    const event = (events || []).find((e) => String(e.id) === String(clip.eventId))
    if (!event) { skipped.noEvent++; continue }
    const player = (players || []).find((p) => p.id === event.playerId)
    if (event.playerId === 'opp' || player?.isOpposition) { skipped.opposition++; continue }
    if (!player?.engineRoomId) { skipped.noLink++; continue }
    const stat = event.statKey
    if (stat === 'metres' || !keys.has(stat)) { skipped.unknownStat++; continue }

    const startSeconds = r1(Math.max(0, clip.inPoint))
    const durationSeconds = Math.min(40, Math.max(0.5, r1(clip.outPoint - clip.inPoint)))
    const fingerprint = clipFingerprint({ engineRoomId: player.engineRoomId, stat, startSeconds, durationSeconds })
    // Engine Room decides whether it already has the clip; the saved fingerprint only feeds the "sent before" count.
    if (clip.engineRoom?.fingerprint === fingerprint) { sentBefore++; sentFingerprints.set(clip.id, fingerprint) }

    send.push({
      clipId: clip.id,
      engineRoomId: player.engineRoomId,
      eventId: String(event.id),
      stat,
      half: event.half === 1 || event.half === 2 ? event.half : null,
      startSeconds,
      durationSeconds,
      inPoint: clip.inPoint,
      outPoint: clip.outPoint,
      fingerprint,
    })
  }
  // Two clips of one moment can't both go: the last one in the list wins.
  const lastIndex = new Map()
  send.forEach((line, i) => lastIndex.set(line.eventId, i))
  const kept = send.filter((line, i) => {
    if (lastIndex.get(line.eventId) === i) return true
    skipped.sameMoment++
    if (line.fingerprint === sentFingerprints.get(line.clipId)) sentBefore--
    return false
  })
  return { send: kept, sentBefore, skipped }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function skipParts(skipped) {
  const s = skipped || {}
  const parts = []
  if (s.noLink) parts.push(`${s.noLink} for ${s.noLink === 1 ? 'a player' : 'players'} marked Not one of ours`)
  if (s.oldClip) parts.push(`${s.oldClip} not made from a tag (make them in Clip Builder)`)
  if (s.noEvent) parts.push(`${s.noEvent} whose tag was deleted`)
  if (s.opposition) parts.push(`${s.opposition} of the opposition`)
  if (s.unknownStat) parts.push(`${s.unknownStat} for stats Engine Room doesn't count`)
  if (s.sameMoment) parts.push(`${s.sameMoment} ${s.sameMoment === 1 ? 'duplicate' : 'duplicates'} of the same moment`)
  return parts
}

function skipTotal(skipped) {
  return Object.values(skipped || {}).reduce((a, b) => a + b, 0)
}

export function sendClipsCheck(sessionId, plan) {
  if (!sessionId) {
    return { ok: false, message: 'Save the session first (💾) so Engine Room can recognise it if you send it again.' }
  }
  const parts = skipParts(plan.skipped)
  if (!plan.send.length) {
    const why = parts.length ? ` ${skipTotal(plan.skipped)} skipped: ${parts.join(', ')}.` : ''
    return { ok: false, message: `No clips can be sent.${why}` }
  }
  const before = plan.sentBefore ? ` ${plan.sentBefore} ${plan.sentBefore === 1 ? 'was' : 'were'} sent before; Engine Room skips any it already has.` : ''
  let confirm = `Send ${plural(plan.send.length, 'clip', 'clips')} to Engine Room?${before} They're sent without sound. A coach checks them before players see them.`
  if (parts.length) confirm += ` ${skipTotal(plan.skipped)} skipped: ${parts.join(', ')}.`
  return { ok: true, confirm }
}

export function sendClipsResultMessage({ sent = 0, already = 0, failed = 0, skipped, error, firstError }) {
  if (error) {
    return `${sent} of ${sent + failed} sent before it stopped: ${error}`
  }
  const out = [`${plural(sent, 'clip', 'clips')} sent.`]
  if (already) out.push(`${already} ${already === 1 ? 'was' : 'were'} already there.`)
  if (failed) out.push(firstError ? `${failed} failed: ${firstError}` : `${failed} failed.`)
  const parts = skipParts(skipped)
  if (parts.length) out.push(`${skipTotal(skipped)} skipped: ${parts.join(', ')}.`)
  return out.join(' ')
}

// Counts for the result message. A stopped send counts clips never attempted as failed; 'already' clips are not failures.
export function summariseClipResults(results, sentTotal, stopped) {
  const list = results || []
  const sent = list.filter((r) => r.status === 'sent').length
  const already = list.filter((r) => r.status === 'already').length
  const failedResults = list.filter((r) => r.status === 'failed')
  const failed = stopped ? sentTotal - sent - already : failedResults.length
  return { sent, already, failed, firstError: failedResults[0]?.error || null }
}
