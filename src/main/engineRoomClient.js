// Engine Room API client. Runs in the main process only.
const TIMEOUT_MS = 15000
const NOT_SET_UP = "Engine Room isn't set up. Open ⚙ Settings → Engine Room."
const UNREACHABLE = "Couldn't reach Engine Room. Check the address and your internet."
const HTTPS_ONLY = 'Use the https:// address for Engine Room.'
const NOT_ENGINE_ROOM = "That address isn't Engine Room. Check it in ⚙ Settings → Engine Room."
const UPLOAD_TIMEOUT_MS = 60000
const INSECURE_UPLOAD = "Engine Room gave an upload address that isn't secure."
const SERVER_PROBLEM = 'Engine Room had a problem. Try again in a minute.'
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

// The connection code travels in the header, so only https (or a dev server on this machine) may carry it.
function addressAllowed(url) {
  let parsed
  try { parsed = new URL(url) } catch { return false }
  if (parsed.protocol === 'https:') return true
  return parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname)
}

// Like request(), but a failed result also carries the HTTP status (undefined when no response came back).
async function requestWithStatus(settings, path, method, body, fetchImpl) {
  const url = settings && typeof settings.url === 'string' ? settings.url.trim() : ''
  const code = settings && typeof settings.code === 'string' ? settings.code.trim() : ''
  if (!url || !code) return { success: false, error: NOT_SET_UP }
  if (!addressAllowed(url)) return { success: false, error: HTTPS_ONLY }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, '')}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${code}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
      redirect: 'error',
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      const body = json && typeof json.error === 'string' && json.error ? json.error : null
      if (res.status >= 500 && (!body || body === 'failed')) return { success: false, error: SERVER_PROBLEM, status: res.status }
      const error = body || `HTTP ${res.status}`
      return { success: false, error, status: res.status }
    }
    return { success: true, json }
  } catch {
    return { success: false, error: UNREACHABLE }
  } finally {
    clearTimeout(timer)
  }
}

async function request(settings, path, method, body, fetchImpl) {
  const r = await requestWithStatus(settings, path, method, body, fetchImpl)
  if (r.success) return r
  return { success: false, error: r.error }
}

async function getSquad(settings, fetchImpl = fetch) {
  const r = await request(settings, '/api/analyst/squad', 'GET', undefined, fetchImpl)
  if (!r.success) return r
  if (!Array.isArray(r.json?.players)) return { success: false, error: NOT_ENGINE_ROOM }
  return { success: true, players: r.json.players }
}

async function sendMatch(settings, payload, fetchImpl = fetch) {
  const r = await request(settings, '/api/analyst/match', 'POST', payload, fetchImpl)
  if (!r.success) return r
  if (typeof r.json?.matchId !== 'string') return { success: false, error: NOT_ENGINE_ROOM }
  return { success: true, message: r.json.message, unknown: r.json.unknown }
}

// Ask Engine Room where to put one clip. -> { success, status: 'upload'|'already', clipId, uploadUrl? } or { success:false, error, status? }
async function requestClipSlot(settings, body, fetchImpl = fetch) {
  const r = await requestWithStatus(settings, '/api/analyst/clips', 'POST', body, fetchImpl)
  if (!r.success) return r
  const j = r.json
  if (typeof j?.clipId !== 'string') return { success: false, error: NOT_ENGINE_ROOM }
  if (j.status === 'already') return { success: true, status: 'already', clipId: j.clipId }
  if (j.status === 'upload' && typeof j.uploadUrl === 'string') {
    return { success: true, status: 'upload', clipId: j.clipId, uploadUrl: j.uploadUrl }
  }
  return { success: false, error: NOT_ENGINE_ROOM }
}

// PUT the mp4 to the upload address Engine Room handed out (Supabase's host, not Engine Room's).
// A failure with clipOnly set belongs to this clip alone; without it the whole send should stop.
async function uploadClip(uploadUrl, bytes, fetchImpl = fetch) {
  if (!addressAllowed(uploadUrl)) return { success: false, error: INSECURE_UPLOAD, clipOnly: true }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS)
  try {
    const res = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'video/mp4' },
      body: bytes,
      signal: controller.signal,
      redirect: 'error',
    })
    if (!res.ok) return { success: false, error: `The upload failed (HTTP ${res.status}).`, clipOnly: true }
    return { success: true }
  } catch {
    return { success: false, error: UNREACHABLE }
  } finally {
    clearTimeout(timer)
  }
}

async function confirmClip(settings, clipId, fetchImpl = fetch) {
  const r = await requestWithStatus(settings, '/api/analyst/clips/done', 'POST', { clipId }, fetchImpl)
  if (!r.success) return r
  if (r.json?.status !== 'ready') return { success: false, error: NOT_ENGINE_ROOM }
  return { success: true }
}

module.exports = { getSquad, sendMatch, requestClipSlot, uploadClip, confirmClip, UNREACHABLE }
