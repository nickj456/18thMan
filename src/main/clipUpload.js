// Cuts short, silent clips with ffmpeg and sends them to Engine Room. Main process only.
const fs = require('fs')
const path = require('path')
const client = require('./engineRoomClient')

const ENCODE_TIMEOUT_MS = 3 * 60 * 1000
const VEO_FAILED = "Couldn't read the video from Veo. Open the downloaded match video in the Analyst, then press Send Clips again."

function clipEncodeArgs({ source, startSeconds, durationSeconds, output, fromWeb }) {
  return [
    '-y',
    '-ss', String(startSeconds),
    ...(fromWeb ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '30000000'] : []),
    '-i', source,
    '-t', String(durationSeconds),
    '-an', '-sn', '-dn', '-map_metadata', '-1',
    '-vf', "scale=-2:'min(720,ih)'",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
    '-maxrate', '2M', '-bufsize', '4M',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-f', 'mp4',
    output,
  ]
}

// Only a 400 from Engine Room is about this one clip; anything else (401, 404, 503, no answer) ends the send.
const isClipOnly = (r) => r.clipOnly === true || r.status === 400

// Runs ffmpeg with a kill timer so a stalled stream can't hang the send. spawn is injected for tests.
function runFfmpeg({ spawn, ffmpegPath, args, timeoutMs = ENCODE_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    let settled = false
    let stderr = ''
    const finish = (r) => { if (settled) return; settled = true; clearTimeout(timer); resolve(r) }
    let proc
    const timer = setTimeout(() => {
      try { proc && proc.kill() } catch {}
      finish({ success: false, error: 'timed out' })
    }, timeoutMs)
    try { proc = spawn(ffmpegPath, args) } catch (err) { return finish({ success: false, error: err.message }) }
    proc.stderr.on('data', (c) => { stderr = (stderr + c.toString()).slice(-600) })
    proc.on('close', (code) => finish(code === 0 ? { success: true } : { success: false, error: stderr || `ffmpeg exited ${code}` }))
    proc.on('error', (err) => finish({ success: false, error: err.message }))
  })
}

async function sendClips({ settings, matchRef, source, clips, encode, fetchImpl = fetch, tmpDir, onProgress }) {
  const results = []
  const total = clips.length
  const progress = () => { if (onProgress) onProgress({ done: results.length, total }) }
  const fromWeb = /^https?:\/\//i.test(String(source || ''))
  progress()

  for (const clip of clips) {
    const base = { clipId: clip.clipId, fingerprint: clip.fingerprint }
    const failClip = (error) => { results.push({ ...base, status: 'failed', error }); progress() }
    let tmpFile = null
    try {
      const slot = await client.requestClipSlot(settings, {
        matchRef,
        engineRoomId: clip.engineRoomId,
        eventId: clip.eventId,
        stat: clip.stat,
        half: clip.half,
        startSeconds: clip.startSeconds,
        durationSeconds: clip.durationSeconds,
      }, fetchImpl)
      if (!slot.success) {
        if (isClipOnly(slot)) { failClip(slot.error); continue }
        return { results, error: slot.error }
      }
      if (slot.status === 'already') {
        results.push({ ...base, status: 'already', erClipId: slot.clipId }); progress()
        continue
      }

      const safe = String(clip.clipId).replace(/[^a-zA-Z0-9_-]/g, '_')
      tmpFile = path.join(tmpDir, `er-clip-${safe}-${Date.now()}.mp4`)
      const enc = await encode(clipEncodeArgs({
        source, startSeconds: clip.startSeconds, durationSeconds: clip.durationSeconds, output: tmpFile, fromWeb,
      }))
      if (!enc || !enc.success) {
        if (fromWeb) return { results, error: VEO_FAILED }
        failClip((enc && enc.error) || "Couldn't cut this clip from the video."); continue
      }

      let bytes
      try { bytes = await fs.promises.readFile(tmpFile) } catch { failClip("Couldn't read the cut clip."); continue }
      const up = await client.uploadClip(slot.uploadUrl, bytes, fetchImpl)
      if (!up.success) {
        if (isClipOnly(up)) { failClip(up.error); continue }
        return { results, error: up.error }
      }

      const done = await client.confirmClip(settings, slot.clipId, fetchImpl)
      if (!done.success) {
        if (isClipOnly(done)) { failClip(done.error); continue }
        return { results, error: done.error }
      }
      results.push({ ...base, status: 'sent', erClipId: slot.clipId }); progress()
    } finally {
      if (tmpFile) { try { fs.rmSync(tmpFile, { force: true }) } catch {} }
    }
  }
  return { results, error: null }
}

module.exports = { clipEncodeArgs, sendClips, runFfmpeg, VEO_FAILED }
