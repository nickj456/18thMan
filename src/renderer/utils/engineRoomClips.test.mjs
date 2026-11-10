import { describe, it, expect } from 'vitest'
import {
  clipFingerprint,
  planClipSend,
  summariseClipResults,
  sendClipsCheck,
  sendClipsResultMessage,
} from './engineRoomClips.js'
import { ENGINE_ROOM_KEYS } from './engineRoom.js'

const players = [
  { id: 1, name: 'A', isOpposition: false, engineRoomId: 'er-a' },
  { id: 2, name: 'B', isOpposition: false, engineRoomId: 'er-b' },
  { id: 3, name: 'C', isOpposition: false },
  { id: 4, name: 'D', isOpposition: true, engineRoomId: 'er-d' },
  { id: 'opp', name: 'Opposition', isOpposition: true },
]
const ev = (o = {}) => ({ id: 10, timestamp: 100, half: 1, playerId: 1, statKey: 'tackle', ...o })
const clip = (o = {}) => ({ id: 1, inPoint: 95, outPoint: 105, eventId: 10, ...o })
const plan = (clips, events) => planClipSend(clips, events, players, ENGINE_ROOM_KEYS)

describe('clipFingerprint', () => {
  it('joins id, stat, start and duration to one decimal', () => {
    expect(clipFingerprint({ engineRoomId: 'x', stat: 'try', startSeconds: 5, durationSeconds: 10.04 })).toBe('x|try|5.0|10.0')
  })
})

describe('planClipSend', () => {
  it('sends a good clip with the event details', () => {
    const r = plan([clip()], [ev()])
    expect(r.send).toEqual([{
      clipId: 1, engineRoomId: 'er-a', eventId: '10', stat: 'tackle', half: 1,
      startSeconds: 95, durationSeconds: 10, inPoint: 95, outPoint: 105,
      fingerprint: 'er-a|tackle|95.0|10.0',
    }])
    expect(r.sentBefore).toBe(0)
    expect(r.skipped).toEqual({ noEvent: 0, oldClip: 0, noLink: 0, opposition: 0, unknownStat: 0, sameMoment: 0 })
  })
  it('sends a numeric event id as a string and still matches it', () => {
    expect(plan([clip({ eventId: 10 })], [ev({ id: 10 })]).send[0].eventId).toBe('10')
    expect(plan([clip({ eventId: '10' })], [ev({ id: 10 })]).send[0].eventId).toBe('10')
    expect(plan([clip({ eventId: 10 })], [ev({ id: '10' })]).send[0].eventId).toBe('10')
  })
  it('counts a clip with no eventId as oldClip', () => {
    expect(plan([clip({ eventId: undefined })], [ev()]).skipped.oldClip).toBe(1)
  })
  it('counts a clip whose event is gone as noEvent', () => {
    expect(plan([clip({ eventId: 99 })], [ev()]).skipped.noEvent).toBe(1)
  })
  it('counts opposition players and the opp pseudo-player', () => {
    const r = plan([clip({ id: 1 }), clip({ id: 2, eventId: 11 })], [ev({ playerId: 4 }), ev({ id: 11, playerId: 'opp' })])
    expect(r.skipped.opposition).toBe(2)
    expect(r.send).toHaveLength(0)
  })
  it('counts a home player with no engineRoomId as noLink', () => {
    expect(plan([clip()], [ev({ playerId: 3 })]).skipped.noLink).toBe(1)
  })
  it('counts unknown stats and metres as unknownStat', () => {
    const r = plan([clip({ id: 1 }), clip({ id: 2, eventId: 11 })], [ev({ statKey: 'banana' }), ev({ id: 11, statKey: 'metres' })])
    expect(r.skipped.unknownStat).toBe(2)
  })
  it('gives half null unless the event half is 1 or 2', () => {
    expect(plan([clip()], [ev({ half: 2 })]).send[0].half).toBe(2)
    expect(plan([clip()], [ev({ half: 3 })]).send[0].half).toBeNull()
    expect(plan([clip()], [ev({ half: undefined })]).send[0].half).toBeNull()
  })
  it("uses the event's current player and stat when retagged", () => {
    const r = plan([clip({ playerId: 1, statKey: 'tackle' })], [ev({ playerId: 2, statKey: 'carry' })])
    expect(r.send[0].engineRoomId).toBe('er-b')
    expect(r.send[0].stat).toBe('carry')
  })
  it('rounds to 0.1 and clamps duration to 0.5..40', () => {
    const r = plan(
      [clip({ id: 1, inPoint: 10.04, outPoint: 15.26 }), clip({ id: 2, eventId: 11, inPoint: 10, outPoint: 10.1 }), clip({ id: 3, eventId: 12, inPoint: 0, outPoint: 100 })],
      [ev(), ev({ id: 11 }), ev({ id: 12 })],
    )
    expect(r.send.map((s) => s.startSeconds)).toEqual([10, 10, 0])
    expect(r.send.map((s) => s.durationSeconds)).toEqual([5.2, 0.5, 40])
  })
  it('still sends a clip whose fingerprint matches, counting it as sent before; resends when the inPoint moved', () => {
    const sent = clip({ engineRoom: { fingerprint: 'er-a|tackle|95.0|10.0' } })
    const r = plan([sent], [ev()])
    expect(r.sentBefore).toBe(1)
    expect(r.send).toHaveLength(1)
    const moved = plan([{ ...sent, inPoint: 94, outPoint: 105 }], [ev()])
    expect(moved.sentBefore).toBe(0)
    expect(moved.send).toHaveLength(1)
  })
  it('sends only the last of two clips of the same moment', () => {
    const r = plan([clip({ id: 1 }), clip({ id: 2, inPoint: 90 }), clip({ id: 3, eventId: 11 })], [ev(), ev({ id: 11 })])
    expect(r.send.map((s) => s.clipId)).toEqual([2, 3])
    expect(r.skipped.sameMoment).toBe(1)
  })
  it('does not count a dropped same-moment clip as sent before', () => {
    const r = plan([clip({ id: 1, engineRoom: { fingerprint: 'er-a|tackle|95.0|10.0' } }), clip({ id: 2, inPoint: 90 })], [ev()])
    expect(r.sentBefore).toBe(0)
  })
})

const emptySkips = { noEvent: 0, oldClip: 0, noLink: 0, opposition: 0, unknownStat: 0, sameMoment: 0 }

describe('sendClipsCheck', () => {
  it('needs a saved session', () => {
    expect(sendClipsCheck('', { send: [{}], sentBefore: 0, skipped: emptySkips })).toEqual({
      ok: false,
      message: 'Save the session first (💾) so Engine Room can recognise it if you send it again.',
    })
  })
  it('names skip reasons when nothing can be sent', () => {
    const r = sendClipsCheck('s1', { send: [], sentBefore: 0, skipped: { ...emptySkips, noLink: 2, oldClip: 1 } })
    expect(r.ok).toBe(false)
    expect(r.message).toContain('2 for players marked Not one of ours')
    expect(r.message).toContain('1 not made from a tag')
  })
  it('uses the singular for one Not-one-of-ours skip', () => {
    const r = sendClipsCheck('s1', { send: [], sentBefore: 0, skipped: { ...emptySkips, noLink: 1 } })
    expect(r.message).toContain('1 for a player marked Not one of ours')
  })
  it('says nothing can be sent when nothing is sendable', () => {
    const r = sendClipsCheck('s1', { send: [], sentBefore: 0, skipped: emptySkips })
    expect(r).toEqual({ ok: false, message: 'No clips can be sent.' })
  })
  it('names the same-moment skip', () => {
    const r = sendClipsCheck('s1', { send: [{}], sentBefore: 0, skipped: { ...emptySkips, sameMoment: 2 } })
    expect(r.confirm).toContain('2 skipped: 2 duplicates of the same moment.')
  })
  it('says how many were sent before', () => {
    const r = sendClipsCheck('s1', { send: new Array(21).fill({}), sentBefore: 6, skipped: emptySkips })
    expect(r.confirm).toBe("Send 21 clips to Engine Room? 6 were sent before; Engine Room skips any it already has. They're sent without sound. A coach checks them before players see them.")
  })
  it('builds the confirm text', () => {
    const send = new Array(21).fill({})
    expect(sendClipsCheck('s1', { send, sentBefore: 0, skipped: emptySkips })).toEqual({
      ok: true,
      confirm: "Send 21 clips to Engine Room? They're sent without sound. A coach checks them before players see them.",
    })
  })
  it('adds a skipped line', () => {
    const r = sendClipsCheck('s1', { send: [{}], sentBefore: 0, skipped: { ...emptySkips, noLink: 2, oldClip: 1 } })
    expect(r.confirm).toContain('Send 1 clip to Engine Room?')
    expect(r.confirm).toContain('3 skipped: 2 for players marked Not one of ours, 1 not made from a tag (make them in Clip Builder).')
  })
})

describe('sendClipsResultMessage', () => {
  it('reports sent and already', () => {
    expect(sendClipsResultMessage({ sent: 21, already: 2, failed: 0, skipped: emptySkips })).toBe('21 clips sent. 2 were already there.')
  })
  it('reports a stop with an error', () => {
    expect(sendClipsResultMessage({ sent: 8, already: 0, failed: 13, skipped: emptySkips, error: 'No connection' }))
      .toBe('8 of 21 sent before it stopped: No connection')
  })
  it('shows the first clip error with the failed count', () => {
    expect(sendClipsResultMessage({ sent: 19, already: 0, failed: 2, skipped: emptySkips, firstError: 'That clip is too big.' }))
      .toBe('19 clips sent. 2 failed: That clip is too big.')
  })
  it('reports failed clips without an error', () => {
    expect(sendClipsResultMessage({ sent: 5, already: 0, failed: 1, skipped: emptySkips })).toContain('1 failed')
  })
})

describe('summariseClipResults', () => {
  const r = (status, error) => ({ status, error })
  it('counts sent, already and failed, and keeps the first error', () => {
    expect(summariseClipResults([r('sent'), r('already'), r('failed', 'Too big.'), r('failed', 'Other.')], 4, false))
      .toEqual({ sent: 1, already: 1, failed: 2, firstError: 'Too big.' })
  })
  it('when stopped, failed is clips not sent and not already, including never attempted', () => {
    expect(summariseClipResults([r('sent'), r('already'), r('failed', 'x')], 10, true))
      .toEqual({ sent: 1, already: 1, failed: 8, firstError: 'x' })
  })
  it('has no firstError when nothing failed', () => {
    expect(summariseClipResults([r('sent')], 1, false).firstError).toBeNull()
  })
})
