# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Rugby league coaches — from grassroots/junior team coaches to club coaching staff — who need to design drills, plan training sessions, and coordinate with other coaches at their club or region. Three roles exist: `admin` (club/platform administrators), `coach` (primary active user — creates drills, plans sessions, uses AI chat), and `viewer` (read-only access to community discussions and the drill library).

## Product Purpose

18th Man replaces the stitched-together mix of tools coaches currently use (spreadsheets, generic diagramming apps, group chats, printed session sheets) with a single rugby-league-specific platform: a visual drill designer, an AI coaching assistant, session planning with PDF export, and a coaching community (direct messages + discussions) in one place.

## Positioning

The all-in-one workflow is the mechanism a competitor can't truthfully copy piecemeal: a rugby-league-specific drill designer (React Konva canvas with rugby pitch backgrounds, position/equipment icons), session planning, an AI coach, and a coaching community all share the same drill library and data model — a coach builds a drill once and it flows into sessions, chat context, and the community without re-entering it in a different tool.

## Operating Context

- Coaches build drills and sessions ahead of training (desktop-first, tablet-accessible design work) and may reference/print session plans pitch-side.
- Club structures matter: coaches can be affiliated with a club, and club-specific/private drill libraries and coach groups exist for internal terminology and proprietary moves.
- YouTube is a common source of drill inspiration — coaches import a video URL and the AI generates a structured coaching guide (overview, coaching points, cues, variations) from the transcript.
- A public storefront (`/shop`) sells PDFs/videos/bundles to logged-out visitors via Stripe guest checkout, alongside subscription-tier-gated access for members.

## Capabilities and Constraints

- Drill designer is desktop-first; a simplified mobile version is an acknowledged future gap, not yet built.
- Both light and dark themes are implemented (`ThemeProvider` + sidebar toggle); dark is the deliberate default for this coaching/dashboard tool, but light mode is a fully supported first-class mode, not a gap.
- Three conversation types (AI assistant, DMs, community discussions) share one `conversations`/`messages` schema.
- Auth, RLS, and role checks are always server-side via Supabase — no client-only permission logic.

## Brand Commitments

Name is "18th Man" (rugby league reference — the notional extra squad member/coach). No further binding visual or voice constraints confirmed yet.

## Evidence on Hand

No testimonials, published user counts, or case studies exist yet — do not fabricate them. Real product evidence is the shipped feature set itself (marked `✅` in [IDEAS.md](IDEAS.md)): coach groups, club lockdown mode, club-specific drills/moves, YouTube channel attribution, PDF session export. Future work should reference actual schema/tables and shipped routes as ground truth rather than inventing example content.

## Product Principles

- One drill, one canonical record — the drill designer, session planner, AI chat, and community all read from the same drill/session data rather than duplicating it per feature.
- Server-side truth for permissions and money — role checks and club billing authorization never rely on client state (see [CLAUDE.md](CLAUDE.md) security rules).
- Desktop-first for creation, tablet-usable for review — drill/session authoring assumes a coach at a larger screen; consuming drills pitch-side should still work on a tablet.
- Ship real workflows end-to-end, not demos — features like YouTube import and PDF export are expected to work against real content, not placeholder states.

## Accessibility & Inclusion

No product-specific accessibility requirement beyond standard WCAG-conscious web practice.
