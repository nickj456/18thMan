import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'
import fs from 'fs'
import os from 'os'
import path from 'path'
const require = createRequire(import.meta.url)
const { clipEncodeArgs, sendClips, runFfmpeg, VEO_FAILED } = require('./clipUpload.js')

const settings = { url: 'https://er.example.com', code: 'abc' }
const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const line = (n) => ({ clipId: `c${n}`, engineRoomId: 'p1', eventId: `e${n}`, stat: 'goal', half: 1, startSeconds: 10, durationSeconds: 12, inPoint: 10, outPoint: 22, fingerprint: `f${n}` })
const UP = 'https://storage.example.com/put/x'

function setup() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipup-'))
  const written = []
  const encode = vi.fn(async (args) => { const out = args[args.length - 1]; fs.writeFileSync(out, 'mp4data'); written.push(out); return { success: true } })
  return { tmpDir, written, encode }
}
// routes fetch by url: slot / put / done
function fakeFetch({ slot, done, put } = {}) {
  return vi.fn(async (url, opts) => {
    if (url.endsWith('/api/analyst/clips/done')) return done ? done(opts) : res({ status: 'ready' })
    if (url.endsWith('/api/analyst/clips')) return slot(opts)
    return put ? put(url, opts) : res({}, 200)
  })
}
const uploadSlot = (n) => () => res({ status: 'upload', clipId: `er${n}`, uploadUrl: UP })

describe('clipEncodeArgs', () => {
  const base = { source: 'in.mp4', startSeconds: 5, durationSeconds: 10, output: 'out.mp4' }
  it('is silent, scaled, and never stream-copies', () => {
    const a = clipEncodeArgs(base)
    expect(a).toContain('-an')
    expect(a).toContain('-sn')
    expect(a).toContain('-dn')
    expect(a.slice(a.indexOf('-map_metadata'), a.indexOf('-map_metadata') + 2)).toEqual(['-map_metadata', '-1'])
    expect(a).toContain("scale=-2:'min(720,ih)'")
    expect(a.join(' ')).not.toContain('-c copy')
    expect(a.slice(-1)[0]).toBe('out.mp4')
    expect(a).not.toContain('-reconnect')
  })
  it('adds reconnect flags before -i for web sources', () => {
    const a = clipEncodeArgs({ ...base, fromWeb: true })
    expect(a.indexOf('-reconnect')).toBeLessThan(a.indexOf('-i'))
    expect(a.indexOf('-rw_timeout')).toBeGreaterThan(-1)
    expect(a.indexOf('-rw_timeout')).toBeLessThan(a.indexOf('-i'))
    expect(clipEncodeArgs(base)).not.toContain('-rw_timeout')
  })
})

describe('runFfmpeg', () => {
  const fakeProc = () => {
    const h = {}
    return { kill: vi.fn(), stderr: { on: () => {} }, on: (e, f) => { h[e] = f }, emit: (e, v) => h[e](v) }
  }
  it('kills a stalled process and reports timed out', async () => {
    const proc = fakeProc()
    const out = await runFfmpeg({ spawn: () => proc, ffmpegPath: 'ff', args: [], timeoutMs: 20 })
    expect(out).toEqual({ success: false, error: 'timed out' })
    expect(proc.kill).toHaveBeenCalled()
  })
  it('resolves success on exit 0 without killing', async () => {
    const proc = fakeProc()
    const p = runFfmpeg({ spawn: () => proc, ffmpegPath: 'ff', args: [], timeoutMs: 1000 })
    proc.emit('close', 0)
    expect(await p).toEqual({ success: true })
    expect(proc.kill).not.toHaveBeenCalled()
  })
  it('a timed-out web encode makes sendClips stop with the Veo message', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipup-'))
    const encode = (args) => runFfmpeg({ spawn: () => fakeProc(), ffmpegPath: 'ff', args, timeoutMs: 20 })
    const fetchImpl = fakeFetch({ slot: uploadSlot(1) })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'https://cdn.example.com/v.mp4', clips: [line(1)], encode, fetchImpl, tmpDir })
    expect(out.error).toBe(VEO_FAILED)
  })
})

describe('sendClips', () => {
  it('asks for the slot before encoding, uploads, confirms and cleans up', async () => {
    const { tmpDir, written, encode } = setup()
    const order = []
    const fetchImpl = fakeFetch({ slot: (o) => { order.push('slot'); return uploadSlot(1)(o) } })
    encode.mockImplementationOnce(async (args) => { order.push('encode'); fs.writeFileSync(args.slice(-1)[0], 'x'); written.push(args.slice(-1)[0]); return { success: true } })
    const onProgress = vi.fn()
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1)], encode, fetchImpl, tmpDir, onProgress })
    expect(order).toEqual(['slot', 'encode'])
    expect(out).toEqual({ results: [{ clipId: 'c1', status: 'sent', erClipId: 'er1', fingerprint: 'f1' }], error: null })
    const put = fetchImpl.mock.calls.find(([u]) => u === UP)
    expect(put[1].method).toBe('PUT')
    expect(put[1].headers['content-type']).toBe('video/mp4')
    expect(put[1].redirect).toBe('error')
    const slotBody = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(slotBody).toEqual({ matchRef: 'S1', engineRoomId: 'p1', eventId: 'e1', stat: 'goal', half: 1, startSeconds: 10, durationSeconds: 12 })
    expect(onProgress).toHaveBeenLastCalledWith({ done: 1, total: 1 })
    expect(written.length).toBe(1)
    expect(fs.existsSync(written[0])).toBe(false)
  })

  it('skips encode and upload on an already answer', async () => {
    const { tmpDir, encode } = setup()
    const fetchImpl = fakeFetch({ slot: () => res({ status: 'already', clipId: 'erX' }) })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1)], encode, fetchImpl, tmpDir })
    expect(out.results).toEqual([{ clipId: 'c1', status: 'already', erClipId: 'erX', fingerprint: 'f1' }])
    expect(encode).not.toHaveBeenCalled()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, 'Wrong or old connection code.'],
    [404, 'Send Stats for this match first.'],
    [503, 'Engine Room had a problem. Try again in a minute.'],
  ])('stops early on %i keeping earlier results', async (status, msg) => {
    const { tmpDir, encode } = setup()
    let n = 0
    const fetchImpl = fakeFetch({ slot: (o) => (++n === 1 ? uploadSlot(1)(o) : res({ error: msg }, status)) })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1), line(2), line(3)], encode, fetchImpl, tmpDir })
    expect(out.error).toBe(msg)
    expect(out.results.map((r) => [r.clipId, r.status])).toEqual([['c1', 'sent']])
    expect(fs.readdirSync(tmpDir)).toEqual([])
  })

  it('stops with the unreachable text when the network drops', async () => {
    const { tmpDir, encode } = setup()
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1)], encode, fetchImpl, tmpDir })
    expect(out).toEqual({ results: [], error: "Couldn't reach Engine Room. Check the address and your internet." })
  })

  it('stops with the Veo message when a web encode fails, and cleans up', async () => {
    const { tmpDir } = setup()
    const encode = vi.fn(async () => ({ success: false, error: 'boom' }))
    const fetchImpl = fakeFetch({ slot: uploadSlot(1) })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'https://cdn.example.com/v.mp4', clips: [line(1), line(2)], encode, fetchImpl, tmpDir })
    expect(out.error).toBe("Couldn't read the video from Veo. Open the downloaded match video in the Analyst, then press Send Clips again.")
    expect(out.results).toEqual([])
    expect(encode).toHaveBeenCalledTimes(1)
    expect(encode.mock.calls[0][0]).toContain('-reconnect')
  })

  it('marks a local encode failure failed and carries on', async () => {
    const { tmpDir, written } = setup()
    let calls = 0
    const encode = vi.fn(async (args) => {
      if (++calls === 1) return { success: false, error: 'bad frame' }
      fs.writeFileSync(args.slice(-1)[0], 'x'); written.push(args.slice(-1)[0]); return { success: true }
    })
    let n = 0
    const fetchImpl = fakeFetch({ slot: () => { n++; return res({ status: 'upload', clipId: `er${n}`, uploadUrl: UP }) } })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1), line(2)], encode, fetchImpl, tmpDir })
    expect(out.error).toBeNull()
    expect(out.results.map((r) => [r.clipId, r.status])).toEqual([['c1', 'failed'], ['c2', 'sent']])
    expect(out.results[0].error).toBe('bad frame')
  })

  it('marks a done-step 400 failed with the message and carries on', async () => {
    const { tmpDir, encode } = setup()
    let d = 0
    const fetchImpl = fakeFetch({
      slot: (o) => uploadSlot(1)(o),
      done: () => (++d === 1 ? res({ error: 'File not found.' }, 400) : res({ status: 'ready' })),
    })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1), line(2)], encode, fetchImpl, tmpDir })
    expect(out.error).toBeNull()
    expect(out.results[0]).toMatchObject({ clipId: 'c1', status: 'failed', error: 'File not found.' })
    expect(out.results[1].status).toBe('sent')
  })

  it('refuses an insecure upload address', async () => {
    const { tmpDir, encode } = setup()
    const fetchImpl = fakeFetch({ slot: () => res({ status: 'upload', clipId: 'er1', uploadUrl: 'http://storage.example.com/put' }) })
    const out = await sendClips({ settings, matchRef: 'S1', source: 'v.mp4', clips: [line(1)], encode, fetchImpl, tmpDir })
    expect(out.results[0]).toMatchObject({ status: 'failed', error: "Engine Room gave an upload address that isn't secure." })
    expect(fetchImpl.mock.calls.some(([u]) => u.startsWith('http://'))).toBe(false)
    expect(fs.readdirSync(tmpDir)).toEqual([])
  })
})
