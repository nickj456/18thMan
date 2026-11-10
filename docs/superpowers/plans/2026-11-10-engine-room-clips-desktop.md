# Send Clips to Engine Room (18thMan Analyst) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 18thMan Analyst gets two buttons: **SEND STATS** (today's Send to Engine Room, renamed) and **SEND CLIPS**. Send Clips cuts each Clip Builder clip with no sound at 720p and uploads it to Engine Room for the right player.

**Architecture:**
- **Clips remember their event.** Clip Builder clips record the event they came from.
- **Pure checks in the renderer.** A pure renderer module decides which clips can be sent and why others are skipped.
- **Work in the main process.** For each clip, the main process encodes it with ffmpeg-static to a temp file, asks Engine Room for an upload slot, PUTs the file, and confirms. Progress goes back over IPC.
- **What was sent is saved.** Sent clips are recorded on the clip in the session, so they are skipped next time.

**Tech Stack:** Electron 33 (CommonJS main), React 18 + Vite, Vitest (`src/**/*.test.{js,mjs}`), ffmpeg-static.

**Spec:** `docs/superpowers/specs/2026-11-10-match-clips-design.md` in the Engine Room repo (ENGINE_ROOM_DIR). The Engine Room side, with the exact API contract, is in `docs/superpowers/plans/2026-11-10-match-clips-engine-room.md` in the same repo (Task 2, "Wire contract").

**Working copy:** a separate worktree, branch `feat/engine-room-clips` off `origin/main` (v1.15.0). Run `npm ci` once. Never touch the maintainer's own checkout of this repo: they have their own branch and edit there.

## Global Constraints

- **The repo is public.** No personal paths, names, codes or data in committed files. That includes removing the existing old hard-coded local-path default in `scripts/engine-room-contract-check.mjs`: require `ENGINE_ROOM_DIR` and exit with a message if it's not set.
- **Network calls only in the main process** (`src/main/engineRoomClient.js`). Requests to Engine Room are https only, except `localhost` and `127.0.0.1`, with `redirect: 'error'`. Upload addresses follow the same rule.
- **No sound in any uploaded file.** ffmpeg's `-an` must be there, and a test asserts it.
- **Buttons show only when Engine Room is set up.** Both appear only when `engineRoomOn` is true (`engineRoomEnabled`).
- **Exact wire contract:**
  - `POST {url}/api/analyst/clips` with the body `{ matchRef, engineRoomId, eventId, stat, half, startSeconds, durationSeconds }`.
    - 200 returns `{ status: 'upload', clipId, uploadUrl }` or `{ status: 'already', clipId }`.
    - Errors return `{ error }` with 400, 401, 404 or 503.
  - Then `PUT uploadUrl` with the mp4 bytes and `content-type: video/mp4`.
  - Then `POST {url}/api/analyst/clips/done` with `{ clipId }`, which returns 200 `{ status: 'ready' }` or 400 `{ error }`.
  - `matchRef` is the session ID, the same `ref` that Send Stats sends.
- **Version.** `package.json` version becomes `1.16.0`. Don't tag or release; the maintainer decides that.

## Review Focus

1. **A clip whose event was deleted or retagged since it was made.**
   - Deleted event: the clip is skipped with a reason.
   - Event moved to another player or stat: the clip is sent with the event's current player and stat. Its fingerprint changes, so Engine Room replaces the old clip.
   - Tested in Task 1.
2. **Sending stops part way** (network drops, Engine Room 401, Veo failing).
   - Clips already sent stay marked sent.
   - The rest are untouched.
   - The temp files are deleted.
   - The error message says what to do.
   - Tested in Task 2.
3. **The session isn't saved, or the match isn't in Engine Room yet.**
   - No session ID: "Save the session first".
   - Engine Room 404: "Send Stats for this match first."
   - Tested in Tasks 1 and 2.
4. **Old sessions whose clips have no `eventId`.** They are skipped as "made before this update: make them again in Clip Builder" and never crash. Tested in Task 1.
5. **The same clip pressed twice in a row.** The second press sends nothing, because the fingerprint matches `engineRoom.fingerprint`. Tested in Task 1.

---

### Task 1: Clips remember their event; which clips can be sent

**Files:**
- Modify: `src/renderer/components/ClipBuilder.jsx`. Each new clip also stores `eventId: ev.id`, `statKey: ev.statKey` and `playerId: ev.playerId`.
- Create: `src/renderer/utils/engineRoomClips.js`
- Test: `src/renderer/utils/engineRoomClips.test.mjs`

**Interfaces:**
- Produces:
  ```js
  // One line per clip that can go, using the event's *current* player, stat and half.
  export function clipFingerprint({ engineRoomId, stat, startSeconds, durationSeconds }) // `${id}|${stat}|${start.toFixed(1)}|${dur.toFixed(1)}`
  export function planClipSend(clips, events, players, engineRoomKeys)
  // -> { send: [{ clipId, engineRoomId, eventId, stat, half, startSeconds, durationSeconds, inPoint, outPoint, fingerprint }],
  //      already: number,
  //      skipped: { noEvent: number, oldClip: number, noLink: number, opposition: number, unknownStat: number } }
  export function sendClipsCheck(sessionId, plan) // -> { ok: false, message } | { ok: true, confirm }
  export function sendClipsResultMessage({ sent, already, failed, skipped, error }) // the notice afterwards
  ```
  - A clip with no `eventId` counts as `oldClip`.
  - A clip whose event no longer exists counts as `noEvent`.
  - Opposition players and `p.id === 'opp'` count as `opposition`.
  - A home player without `engineRoomId` counts as `noLink`.
  - A stat outside `engineRoomKeys`, or `'metres'`, counts as `unknownStat`.
  - `half` comes from `event.half`: 1 or 2, else null.
  - A clip whose `clip.engineRoom?.fingerprint` equals the new fingerprint counts in `already` and is not in `send`.
  - `startSeconds` and `durationSeconds` are rounded to 0.1. `durationSeconds` is clamped to the range 0.5 to 40.

- [ ] **Step 1: Write failing tests** (`engineRoomClips.test.mjs`):
  - Each skip reason above.
  - The event's current player is used when the event has been retagged since the clip was made.
  - `already` when the fingerprint matches, and back to `send` when the inPoint has moved.
  - **`sendClipsCheck`:**
    - No session ID: `{ ok:false, message: 'Save the session first (💾) so Engine Room can recognise it if you send it again.' }`
    - Nothing to send: `{ ok:false }` with a message naming the skip reasons.
    - Otherwise `confirm` reads "Send 21 clips to Engine Room? They're sent without sound. A coach checks them before players see them." plus a skipped line when any were skipped, for example "3 skipped: 2 with no Engine Room link, 1 made before this update (make it again in Clip Builder)."
  - **`sendClipsResultMessage`:** for example "21 clips sent. 2 were already there." and, on error, "8 of 21 sent before it stopped: <error>".
- [ ] **Step 2: Run them to see them fail.** `npx vitest run src/renderer/utils/engineRoomClips.test.mjs`
- [ ] **Step 3: Implement `engineRoomClips.js`** and the ClipBuilder change. Reuse `ENGINE_ROOM_KEYS` from `utils/engineRoom.js` as `engineRoomKeys`.
- [ ] **Step 4: Run them to see them pass.** Commit `feat(engine-room): clips remember their event, and work out which can be sent`.

---

### Task 2: Main process: cut, upload, confirm

**Files:**
- Create: `src/main/clipUpload.js` (CommonJS)
- Modify: `src/main/engineRoomClient.js`. Add `requestClipSlot(settings, body, fetchImpl)`, `uploadClip(uploadUrl, bytes, fetchImpl)` and `confirmClip(settings, clipId, fetchImpl)`.
- Modify: `src/main/main.js`. Add IPC `engineRoom:sendClips` and move the Veo resolver body into a reusable `resolveVeoVideo(veoUrl)`.
- Modify: `src/main/preload.js`. Add `sendClipsToEngineRoom(args)` and `onEngineRoomClipProgress(cb)` (returns an unsubscribe).
- Test: `src/main/clipUpload.test.mjs`, `src/main/engineRoomClient.test.mjs` (extend)

**Interfaces:**
- Consumes: the `send` lines from Task 1, plus `matchRef`.
- Produces:
  ```js
  // src/main/clipUpload.js
  function clipEncodeArgs({ source, startSeconds, durationSeconds, output, fromWeb }) // -> string[] for ffmpeg
  async function sendClips({ settings, matchRef, source, clips, encode, fetchImpl, tmpDir, onProgress })
  // -> { results: [{ clipId (the desktop clip id), status: 'sent' | 'already' | 'failed', erClipId, fingerprint, error? }],
  //      error: string | null }   // error set when it stopped early
  module.exports = { clipEncodeArgs, sendClips }
  ```
  - `encode(args) -> Promise<{ success, error? }>` is injected. `main.js` passes a spawn of `getFfmpegPath()`, and tests pass a fake.
  - `clipEncodeArgs`:
    - `-y -ss <start> -i <source> -t <duration> -an -vf scale=-2:'min(720,ih)' -c:v libx264 -preset veryfast -crf 28 -maxrate 2M -bufsize 4M -pix_fmt yuv420p -movflags +faststart -f mp4 <output>`.
    - When `fromWeb`, add `-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5` before `-i`.
  - `uploadClip` refuses a non-https address unless the host is localhost. It uses `PUT` with `content-type: video/mp4` and `redirect: 'error'`, and a 60 s timeout.

- [ ] **Step 1: Write failing tests.**
  - **`clipEncodeArgs`:** contains `-an` and the scale filter, and never `-c copy`.
  - **`sendClips` happy path** with a fake `fetchImpl` and a fake `encode` that writes a small file:
    - asks for the slot before encoding
    - an 'already' answer skips the encode and upload
    - 'upload' encodes, PUTs, confirms and reports 'sent'
    - `onProgress` gets `{ done, total }`
    - every temp file is deleted
  - **Stops early, keeping earlier results:**
    - 401 → `error` = Engine Room's message.
    - 404 → "Send Stats for this match first."
    - 503 → Engine Room's message.
    - Unreachable → the existing UNREACHABLE text.
  - **Encode failure:**
    - `fromWeb` true stops with "Couldn't read the video from Veo. Open the downloaded match video in the Analyst, then press Send Clips again."
    - A local file failure marks that clip 'failed' and carries on.
  - **Other cases:**
    - a done-step 400 marks that clip 'failed' with Engine Room's message and carries on
    - an `http://` upload address that isn't localhost → 'failed' "Engine Room gave an upload address that isn't secure."
- [ ] **Step 2: Implement.**
  - `engineRoomClient` reuses its `request()` for the JSON calls. The 404 message comes from Engine Room's body.
  - **The IPC handler `engineRoom:sendClips`, given `{ matchRef, video: { path, veoUrl }, clips }`:**
    - Source is `video.path` if set. Otherwise it is `(await resolveVeoVideo(video.veoUrl)).url`, with `fromWeb` true.
    - With no source at all, it returns `{ results: [], error: 'Open the match video first.' }`.
    - Progress goes out on `engineRoom:clipProgress`.
    - `tmpDir` is `app.getPath('temp')`.
- [ ] **Step 3: Run the tests.** `npx vitest run src/main` → PASS.
- [ ] **Step 4: Commit.** `feat(engine-room): cut clips without sound and upload them to Engine Room`

---

### Task 3: The two buttons, saving what was sent, contract check, version

**Files:**
- Modify: `src/renderer/components/Header.jsx`.
  - Rename `SEND TO ENGINE ROOM` to **SEND STATS**. The handler and confirm text stay as they are, apart from the word "Send to Engine Room?" becoming "Send stats to Engine Room?".
  - Add **SEND CLIPS** next to it.
  - While sending, the button reads "SENDING 4/21…" and is disabled.
- Modify: `src/renderer/utils/engineRoom.js`. Update `SEND_CONFIRM_MESSAGE` wording to match the rename.
- Modify: `src/renderer/App.jsx`. Pass `clips`, `videoFile` and a `markClipsSent(results)` callback to Header. For each 'sent' or 'already' result, `markClipsSent` sets `clip.engineRoom = { fingerprint, clipId: erClipId, sentAt }` and marks the session dirty, so the next save keeps it. Saving already includes `clips`.
- Modify: `scripts/engine-room-contract-check.mjs`.
  - `ENGINE_ROOM_DIR` is required.
  - Also import `parseClipSlot` from `${ENGINE_ROOM_DIR}/lib/analyst-clips.ts`.
  - Check that one `planClipSend` line, mapped to the wire body, is accepted, and that a `'metres'` one is rejected.
- Modify: `package.json`. Version `1.16.0`.
- Modify: `src/renderer/utils/engineRoom.test.mjs` (rename wording).

**Interfaces:**
- Consumes: `planClipSend`, `sendClipsCheck`, `sendClipsResultMessage` (Task 1), and `window.electron.sendClipsToEngineRoom` and `onEngineRoomClipProgress` (Task 2).

- [ ] **Step 1: Update the wording tests** in `engineRoom.test.mjs`. Run them to see them fail, then make the rename.
- [ ] **Step 2: Wire SEND CLIPS** in Header.
  - Plan the send, check it and confirm it.
  - Call IPC with `{ matchRef: currentSessionId, video: { path: videoFile?.path ?? null, veoUrl: videoFile?.veoUrl ?? null }, clips: plan.send }`.
  - Subscribe to progress, then unsubscribe in `finally`.
  - Call `markClipsSent(results)`.
  - Show `sendClipsResultMessage`: as 'error' when `error` is set, otherwise as success.
- [ ] **Step 3: Run the checks.**
  - `npx vitest run` → all pass.
  - `npm run build` (Vite) → builds.
  - `ENGINE_ROOM_DIR=<path to the Engine Room repo> npx tsx scripts/engine-room-contract-check.mjs` → accepted and rejected as expected. Run this once Engine Room Task 2 is merged into `feat/match-clips`.
- [ ] **Step 4: Commit.** `feat(engine-room): SEND STATS and SEND CLIPS buttons; v1.16.0`
