import { describe, it, expect } from 'vitest'
import { NOT_OURS, playersNeedingLink, playersNeedingLinkForClips, suggestLinks, linkOptions, applyLinks, allChosen } from './engineRoomLink'

const p = (id, name, extra = {}) => ({ id, number: id, name, isOpposition: false, engineRoomId: null, ...extra })
const OPP = { id: 'opp', number: 0, name: 'Opposition', isOpposition: true }
const ev = (playerId) => ({ id: `e${playerId}`, playerId, statKey: 'tackle' })
const squad = [
  { id: 'a', name: 'J. Smith', position: 'back', sameName: false },
  { id: 'b', name: 'Sam Lee', position: 'forward', sameName: true },
  { id: 'c', name: 'Sam Lee', position: 'back', sameName: true },
]

describe('playersNeedingLink', () => {
  it('returns tagged home players with no link and not skipped', () => {
    const players = [p(1, 'A'), p(2, 'B', { engineRoomId: 'x' }), p(3, 'C', { engineRoomSkip: true }), p(4, 'D'), OPP]
    const events = [ev(1), ev(2), ev(3), ev('opp')]
    expect(playersNeedingLink(players, events).map((x) => x.id)).toEqual([1])
  })
  it('is empty when nobody is tagged', () => {
    expect(playersNeedingLink([p(1, 'A')], [])).toEqual([])
  })
})

describe('suggestLinks', () => {
  it('picks a unique case-insensitive trimmed name match', () => {
    const needing = [p(1, ' j. smith ')]
    expect(suggestLinks(needing, squad, needing)).toEqual({ 1: 'a' })
  })
  it('leaves ambiguous and unmatched names unchosen', () => {
    const needing = [p(1, 'Sam Lee'), p(2, 'Nobody')]
    expect(suggestLinks(needing, squad, needing)).toEqual({})
  })
  it('never suggests an id already linked to another session player', () => {
    const players = [p(1, 'J. Smith'), p(2, 'Other', { engineRoomId: 'a' })]
    expect(suggestLinks([players[0]], squad, players)).toEqual({})
  })
  it('gives a squad player to only one of two same-named rows', () => {
    const needing = [p(1, 'J. Smith'), p(2, 'J. Smith')]
    expect(suggestLinks(needing, squad, needing)).toEqual({ 1: 'a' })
  })
})

describe('linkOptions', () => {
  it('excludes ids linked elsewhere and chosen in other rows, keeps own choice', () => {
    const players = [p(1, 'A'), p(2, 'B'), p(3, 'C', { engineRoomId: 'c' })]
    const choices = { 1: 'a', 2: 'b' }
    expect(linkOptions(1, choices, squad, players)).toEqual(['a'])
    expect(linkOptions(2, choices, squad, players)).toEqual(['b'])
    expect(linkOptions(2, {}, squad, players)).toEqual(['a', 'b'])
  })
  it('ignores the not-ours choice', () => {
    expect(linkOptions(1, { 2: NOT_OURS }, squad, [p(1, 'A'), p(2, 'B')])).toEqual(['a', 'b', 'c'])
  })
})

describe('applyLinks', () => {
  it('sets engineRoomId, sets skip, keeps names, leaves the rest, does not mutate', () => {
    const players = [p(1, 'A', { engineRoomSkip: true }), p(2, 'B'), p(3, 'C'), OPP]
    const before = JSON.stringify(players)
    const out = applyLinks(players, { 1: 'a', 2: NOT_OURS })
    expect(JSON.stringify(players)).toBe(before)
    expect(out[0]).toMatchObject({ name: 'A', engineRoomId: 'a', engineRoomSkip: false })
    expect(out[1]).toMatchObject({ name: 'B', engineRoomId: null, engineRoomSkip: true })
    expect(out[2]).toBe(players[2])
    expect(out[3]).toBe(OPP)
  })
})

describe('allChosen', () => {
  it('needs every row chosen', () => {
    const needing = [p(1, 'A'), p(2, 'B')]
    expect(allChosen(needing, { 1: 'a' })).toBe(false)
    expect(allChosen(needing, { 1: 'a', 2: NOT_OURS })).toBe(true)
  })
})

describe('playersNeedingLinkForClips', () => {
  const clip = (id, eventId) => ({ id, eventId })
  const evt = (id, playerId) => ({ id, playerId, statKey: 'tackle' })
  it('returns only players behind tag-based clips that would be skipped for no link', () => {
    const players = [p(1, 'A'), p(2, 'B'), p(3, 'C', { engineRoomId: 'x' }), p(4, 'D', { engineRoomSkip: true }), p(5, 'E'), OPP]
    const events = [evt(10, 1), evt(11, 3), evt(12, 4), evt(13, 5), evt(14, 'opp'), evt(15, 2)]
    const clips = [clip('a', 10), clip('b', 11), clip('c', 12), clip('d', 14), clip('e', 99), clip('f', null), clip('g', 10)]
    expect(playersNeedingLinkForClips(clips, events, players).map((x) => x.id)).toEqual([1])
  })
  it('is empty with no clips', () => {
    expect(playersNeedingLinkForClips([], [evt(1, 1)], [p(1, 'A')])).toEqual([])
  })
})
