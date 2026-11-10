// Contract smoke test: build payloads the way the app does, then run them through Engine Room's real parsers.
// Read-only towards the Engine Room repo. Run with the Engine Room repo path in ENGINE_ROOM_DIR:
//   ENGINE_ROOM_DIR=/path/to/engine-room-repo npx tsx scripts/engine-room-contract-check.mjs
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildMatchPayload, ENGINE_ROOM_KEYS } from '../src/renderer/utils/engineRoom.js'
import { planClipSend } from '../src/renderer/utils/engineRoomClips.js'

const engineRoomDir = process.env.ENGINE_ROOM_DIR
if (!engineRoomDir) {
  console.error('Set ENGINE_ROOM_DIR to the Engine Room repo folder, e.g. ENGINE_ROOM_DIR=/path/to/engine-room-repo npx tsx scripts/engine-room-contract-check.mjs')
  process.exit(1)
}
const { parseAnalystMatch } = await import(pathToFileURL(join(engineRoomDir, 'lib', 'analyst.ts')).href)
const { parseClipSlot } = await import(pathToFileURL(join(engineRoomDir, 'lib', 'analyst-clips.ts')).href)

const today = new Date().toISOString().slice(0, 10)
const players = [
  { id: 1, number: 1, name: 'Leo', engineRoomId: '3f2b8c1e-7d4a-4e9b-9a51-2c6f0d8e1b77', isOpposition: false },
  { id: 2, number: 11, name: 'J. Smith', engineRoomId: null, isOpposition: false },
]
const ev = (playerId, statKey, meterage) => ({ playerId, statKey, ...(meterage !== undefined ? { meterage } : {}) })
const events = [
  ev(1, 'carry', 8), ev(1, 'carry', 12), ev(1, 'tackle'), ev(1, 'tackle'), ev(1, 'try'),
  ev(2, 'carry', 5), ev('opp', 'try'),
]
const info = { opposition: 'Hunslet', date: today, ourScore: '24', oppScore: '18' }

const payload = buildMatchPayload('lx2abc', info, players, events)
console.log('PAYLOAD', JSON.stringify(payload))
console.log('ACCEPTED', JSON.stringify(parseAnalystMatch(payload, today)))

try {
  parseAnalystMatch(buildMatchPayload('lx2abc', { ...info, opposition: '' }, players, events), today)
  console.log('BAD PAYLOAD WAS NOT REJECTED')
  process.exitCode = 1
} catch (e) {
  console.log('REJECTED (expected):', e.message)
}

// Clips: one line from planClipSend, mapped to the wire body the main process posts.
const clipEvents = [{ id: 10, timestamp: 100, half: 1, playerId: 1, statKey: 'tackle' }]
const clips = [{ id: 1, inPoint: 95, outPoint: 105, eventId: 10 }]
const { send } = planClipSend(clips, clipEvents, players, ENGINE_ROOM_KEYS)
const toBody = (line) => ({
  matchRef: 'lx2abc',
  engineRoomId: line.engineRoomId,
  eventId: line.eventId,
  stat: line.stat,
  half: line.half,
  startSeconds: line.startSeconds,
  durationSeconds: line.durationSeconds,
})
if (send.length !== 1) {
  console.log('planClipSend did not produce one line')
  process.exitCode = 1
} else {
  const body = toBody(send[0])
  console.log('CLIP BODY', JSON.stringify(body))
  console.log('CLIP ACCEPTED', JSON.stringify(parseClipSlot(body)))
  try {
    parseClipSlot({ ...body, stat: 'metres' })
    console.log('METRES CLIP WAS NOT REJECTED')
    process.exitCode = 1
  } catch (e) {
    console.log('METRES CLIP REJECTED (expected):', e.message)
  }
}
