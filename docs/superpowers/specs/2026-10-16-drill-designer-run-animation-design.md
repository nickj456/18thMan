# Drill designer: run-based animation and whiteboard background

Date: 2026-10-16
Status: draft for Nick's approval

## Why

Nick built a standalone Play Designer (`web/public/play-designer/index.html`, live at `/play-designer`) and finds it much easier to animate with than the drill designer's keyframe timeline. The difference is the model: in the Play Designer you **draw each player's run** and add **passes between players**, and the animation falls out of the drawing. In the drill designer you scrub to a time, move every player, add a keyframe, and repeat.

He also likes the Play Designer's **whiteboard look** (marker fonts, hand-drawn lines, 18 logo on the board).

The standalone tool can't replace the drill designer directly: it saves to browser `localStorage`, uses a different data shape, and none of the library, trial, approval, preview, session or PDF plumbing works with it. So we bring its animation model and look *into* the existing React Konva drill designer, which keeps all of that plumbing.

Success: a coach animates a drill by drawing runs and passes, saves it to the library exactly as today, and it plays back on library cards and the drill page.

## Goals

1. Replace the keyframe timeline in the drill designer with run-based animation:
   - **Draw run**: pick a player, click points on the canvas to lay a path; the player follows it (smoothed curve, ease in/out) between a start and end time.
   - **Pass**: click the passer then the receiver; the ball travels between them starting at a set time over a set flight duration. Pass line draws as the ball travels.
   - **Ball start**: one player starts with the ball.
   - Per-move controls: move starts (s), move ends (s). Per-player: highlight runs in orange. Per-pass controls: starts at (s), flight (s).
   - Playback bar: play/pause, back to start, scrub slider, current time / total, loop toggle, "show plan" toggle (ghosted full paths while playing).
   - Total drill length in seconds.
   - **Several moves per player** (Nick, 2026-10-16). A player can run, stop, and run again later, e.g. a dummy runner goes forward from 1–3s, waits, then cuts back from 5–7s. With a player selected, "Add another move" starts a new path from where the previous move ends, with its own start and end times. Between moves the player stands still.
   - **Group moves** (Nick). Select several players (drag a box, or shift-click), then draw one move: each selected player gets that move added to their own list, same direction, distance and timing, so a line keeps its shape (e.g. a defensive line or support players drifting up as the ball goes forward). After that each player's move is independent and can be edited on its own.
   - **Zoom while designing** (Nick). Zoom in and pan around the canvas while editing (scroll wheel / pinch and +/− buttons, drag to pan), mainly so players can be placed accurately on the full-pitch view. Editor-only: the saved drill, preview image and library playback always show the whole canvas.
   - **Pitch size on the full-pitch view** (Nick). A size control enlarges the pitch drawing so the coach can make it as big as they want; parts past the edge are cut off. Unlike zoom, this is saved with the drill and shows in previews and playback. *(Claude's reading of "expand the pitch to the size they want"; confirm in the test version.)*
   - **Selection highlight scales with the player** (Nick). The Play Designer draws a fixed-size ring (radius 38, `index.html` ~line 553) that looks huge on small players. In the drill designer, any selection ring or highlight is sized from the player's current size (and stays sensible when zoomed).
   - **One screen, no page scroll** (Nick). On desktop and landscape tablet the whole designer fits the window: the canvas takes the space left and keeps its shape; side panels scroll on their own if they overflow. Page scrolling while drawing makes it hard to use.
   - **Devices** (Nick agreed, 2026-10-16). Desktop and tablet are for building drills; phones are for viewing and playing back only. On tablet: pinch to zoom, two-finger drag to pan, a "select several" toggle (no shift key), and touch-sized controls. On a phone-width screen the designer shows "Open on a tablet or computer to edit" instead of the editor; library playback works on phones as normal.
2. Add a **whiteboard** background option alongside the existing pitch backgrounds (full / half / blank / in-goal). Coaches choose per drill.
3. Saving, the free-tier 48h trial on first save, approval of public drills, club-only drills, preview images, sessions and PDFs all keep working unchanged.
4. New-style animated drills play back on library cards (`DrillCard` / `DrillCardAnimateButton`) and the drill detail page (`DrillImage` → `DrillAnimationModal`).

## Non-goals (this version)

- **Video export.** Comes later. When it does, export is only available on a drill that has been saved to the library (Nick: "force them to save it first so we build up our library").
- Portrait canvas. The Play Designer is 1080×1350 portrait; the drill designer stays 900×600 landscape so library cards, previews, sessions and PDFs don't change layout. *(Claude's call.)*
- Multiple plays / playlists, JSON backup/load files, browser-only saving — those are Play Designer features that don't apply to library drills.
- Timed notes/circles (Play Designer notes fade in at a time). Existing text and zone tools stay as they are, untimed. *(Claude's call.)*
- Title/subtitle drawn on the board. The drill already has a title on its page. *(Claude's call.)*
- Changing the separate Remotion project in `/remotion`.

## Anti-goals

- Breaking the 20 existing keyframe-animated drills in the library (17 public + approved, 6 authors, newest 2026-09-19). They must keep playing exactly as they do today.
- Losing the trial-on-first-save moment or any upsell path — free coaches are the primary conversion target.
- A second, parallel designer. After this ships there is one drill designer.

## Decisions Nick made

- Run/pass animation replaces the keyframe timeline.
- Coaches **pick** whiteboard or pitch per drill; pitch is not removed.
- Existing keyframe-animated drills are **not editable** any more. They keep playing in the library.
- Video export later, gated on the drill being saved.
- He wants to see it working before it goes live: a rough throwaway version first, then the real build on a Vercel preview link. Nothing merges to `main` until he approves.

## Calls Claude made (Nick agreed to the playback, but check these)

- **"Make a new version"** on a locked legacy drill: opens the designer with a copy (players and equipment at their starting positions, no animation, same title/metadata). It saves as a new drill through the normal create path (so `canCreateDrill` and trial gating apply). The original is untouched.
- The lock applies to all 20 legacy-animated drills, including the 3 private ones, so the rule is simple.
- Equipment (cones, tackle bags, shields, flags, discs, ladder), arrows/lines, zones and text work on both backgrounds.
- On the whiteboard background, attackers draw as marker **O** (ink) and defenders as marker **X** (blue), matching the Play Designer. On pitch backgrounds, players draw as today.
- Fonts: Permanent Marker / Kalam / Barlow Semi Condensed, self-hosted from the files already in `web/public/play-designer/fonts/` (copy into the app's font setup; no Google Fonts).
- A player's moves can't overlap in time: a new move's start time defaults to just after the previous move ends, and the controls stop a move starting before the previous one ends.
- Multi-select also works for dragging starting positions, so a group can be repositioned together before any moves are drawn.
- **The moving ball is not an element.** It comes from "starts with the ball" plus passes, and is drawn attached to whoever holds it (Play Designer `ballState()`). The existing `ball` tool stays as static equipment (e.g. a ball on the ground at a station) and is never moved by passes.
- New tool shortcuts must not reuse R and P: those are already arrow and line in `tools.tsx`.
- A drill with exactly one keyframe is not legacy (rule is `>= 2`). It opens in the new designer and the stray keyframe is dropped on save.
- "Make a new version" takes starting positions from time 0 of the legacy animation.
- The saved preview image (`canvas_preview_url`, used in sessions/PDFs) shows the **full plan**: every run drawn as its finished path with arrowhead, passes as dashed lines. Not a mid-animation frame.

## Constraints (from CLAUDE.md and the codebase)

- React Konva only for the canvas. Port the Play Designer's maths (spline through path points, ease in/out, ball position over passes); don't embed its `<canvas>` code.
- Undo history stays the single-value reducer in `components/designer/history.ts`. Runs and passes are part of the state it snapshots.
- New tools go through `components/designer/tools.tsx` (`ToolType`, one `TOOL_GROUPS` entry, glyph, shortcut, `ALL_TOOLS` in `tools.test.ts`). Play Designer shortcuts were R (run) and P (pass); check they don't clash with existing ones.
- `canvas_json` stays JSONB in `drills`. No migration needed for the new fields; no change to RLS.
- Server-side enforcement of the lock (below) — never trust the client.
- Tests for new pure functions, both branches of new conditionals, and the lock.

## Data shape

Extend `CanvasState` in `components/designer/types.ts` with optional fields. Exact naming is the builder's, but roughly:

```ts
type PitchBackground = 'full' | 'half' | 'blank' | 'ingoal' | 'whiteboard'

interface Move {
  path: { x: number; y: number }[]   // points after where the previous move ended
                                     // (or the element's start x/y for the first move)
  start: number              // seconds
  end: number                // seconds, > start; moves in time order, no overlap
}

interface Run {
  elementId: string          // attacker/defender element; one Run per element
  moves: Move[]
  highlight?: boolean
}

interface Pass {
  id: string
  from: string               // elementId
  to: string                 // elementId
  at: number                 // seconds
  flight: number             // seconds
}

interface CanvasState {
  // existing fields unchanged …
  keyframes?: Keyframe[]     // legacy only; never written by the new designer
  runs?: Run[]
  passes?: Pass[]
  ballStartId?: string
  lengthSeconds?: number
}
```

**Legacy detection** (one shared helper, used client and server): a drill is *legacy-animated* when `keyframes?.length >= 2`. That is the same test `DrillImage.tsx:51` already uses for showing the play button.

Animation maths (position along path at time t, ball position at time t) should be pure functions in their own module with unit tests, shared by the editor, library playback and preview rendering.

## Behaviour by area

**Designer (`/drills/new`, `/drills/[id]/edit`)**
- Timeline UI (`Timeline.tsx`) and keyframe editing are removed. The playback bar replaces it.
- Background picker gains "Whiteboard".
- Unsaved-changes guard and undo/redo cover runs and passes.

**Edit page for a legacy-animated drill**
- Does not open the editable designer. Shows the drill (with its existing playback), a short message that its drawing and animation use the old style and can't be changed, and a "Make a new version" button.
- **Details stay editable** (Nick, 2026-10-16): the author can still change title, description, category, difficulty, age group, player count, video links and visibility through a details form on that page.
- Server-side, the drawing is what's locked: when saving a legacy-animated drill, `updateDrillDesign` (or a details-only action) keeps the stored `canvas_json` and preview URLs from the DB and ignores any canvas sent by the client. Re-read the row; don't trust the client's claim about whether it's legacy. Visibility and approval behave exactly as `updateDrillDesign` does today.

**Library playback**
- `DrillImage`, `DrillCard`, `DrillCardAnimateButton`, `DrillAnimationModal` show the play button for either legacy keyframes or new runs/passes, and play each with the right renderer. Legacy playback path (`DrillAnimationComp` via `@remotion/player`) stays as it is.
- How new-style playback renders (a second Remotion composition, or Konva playback) is the builder's choice, as long as it matches what the designer shows.

**Everything that only uses preview URLs** (sessions, PDFs, share pages, profile, dashboard, weekly focus, admin) — no change beyond the preview image looking different for new drills.

**Help content** — update `lib/help/platform-guide.md` (and any how-to/FAQ copy) that describes keyframes. Marketing copy mentioning the timeline (`app/page.tsx`, `coaches/FeatureGrid.tsx`, `analyst/page.tsx`, groups block page) — check and update wording.

## Rollout

1. **Rough version (throwaway spike)**: just enough of the designer with draw-run (including several moves per player and group moves), pass, playback, zoom and the whiteboard background for Nick to click around and confirm it feels right. Runs **locally** (`npm run dev`, localhost); nothing pushed. Not merged. The plan pauses here for Nick's go-ahead, and what the spike teaches can change later phases.
2. **Real build** on its own branch with tests, following an implementation plan.
3. **Preview**: Vercel preview link; Nick draws drills, saves to library, adds to a session, checks a legacy drill is locked.
4. Merge to `main` only on Nick's approval.

## Left to the builder

- Exact field names and module layout.
- New-style playback renderer for library cards/modal.
- Spline/ease implementation details (port from Play Designer `index.html` lines ~156–230).
- Whiteboard rendering details (board texture, frame, logo placement and size) within the Play Designer's look.
- Default run timing for a new run (Play Designer used start 1s, end 60% of length) and default drill length.

## Open

- What happens to the standalone `/play-designer` page and its sidebar link (currently built on the working tree, not committed) once this ships: keep, or remove.
