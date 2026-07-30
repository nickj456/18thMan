# Internal Metrics Dashboard — Design

**Date:** 2026-07-30
**Status:** Approved

## Purpose

Nick wants visibility into how 18th Man is performing — sign-ups, engagement, and revenue — without digging through Supabase manually. This is an internal tool for Nick only, not a user-facing feature.

## Scope decision

Two separate concerns were identified and deliberately split:

1. **Page-level web traffic** (page views, top pages, visitor counts) — out of scope for this project. Use **Vercel Analytics** (already available on the 18th Man Vercel project) instead of building custom tracking. This is a solved problem and not worth reinventing.
2. **Business/product metrics** (sign-ups, activity, revenue) — this is what this spec covers. This data lives only in 18th Man's Supabase tables and isn't something an off-the-shelf analytics tool knows about.

## Architecture

A new, standalone repository and Vercel project — **not** part of the 18th Man codebase or deployment. It reads from the *same* Supabase project as 18th Man (read-only) but ships and deploys independently.

- **Repo:** new GitHub repo, created via `gh repo create`, local folder as a sibling to `18th Man/` (e.g. `18th-man-dashboard/`)
- **Stack:** Next.js (App Router) + Tailwind + shadcn/ui — matches 18th Man conventions Nick already knows
- **Deployment:** new, separate Vercel project
- **Charts:** Recharts, following the same visual conventions as the `dataviz` skill (consistent categorical/sequential palettes, accessible contrast, dark-mode aware since 18th Man defaults to dark)

## Auth

Single shared password, not a user system:

- `DASHBOARD_PASSWORD` env var
- A login page posts the password to a Route Handler, which sets a signed, httpOnly cookie on success
- `proxy.ts` (Next.js middleware) checks the cookie on every request and redirects to `/login` if missing/invalid
- No Supabase Auth, no user table, no roles — this is a single-operator internal tool

## Data access

- Server Components query Supabase directly using the **service role key**, stored only as a server-side Vercel env var (`SUPABASE_SERVICE_ROLE_KEY`), never sent to the client
- Service role bypasses RLS — appropriate here since this is a trusted, single-operator, read-only internal tool with no user-facing surface
- No new tables, no migrations, no changes to the 18th Man schema or RLS policies
- Queries are computed fresh server-side per page load; no caching layer in v1 (add later if query volume/latency becomes a problem)

## Pages (v1)

### 1. Overview
KPI tiles: total users, new sign-ups (7d / 30d), active clubs, revenue this month (MTD).

### 2. Growth
- Sign-ups over time (daily, with weekly rollup toggle), from `profiles.created_at`
- Cumulative user count
- Breakdown by role: coach / viewer / admin

### 3. Activity
Engagement over time, to show usage beyond just sign-ups:
- Drills created (`drills.created_at`)
- Session plans created (`session_plans`)
- Messages sent (`messages`)
- Podcast plays (`podcast_saves` / plays table from migration 042)

### 4. Revenue
- Purchases over time and revenue by product (`purchases`, `products`)
- Active club subscriptions by tier (`clubs`)

## Error/empty/loading states

Each page follows 18th Man's existing convention: explicit loading skeleton, empty state (e.g. "No sign-ups yet this period"), and error state per data section — sections fail independently so one broken query doesn't blank the whole page.

## Testing

Given this is a low-risk internal tool (no user-facing surface, read-only), testing focuses on the aggregation query functions themselves (pure functions taking rows → chart data), not full page/component coverage. Each metrics query gets a unit test with representative fixture data.

## Out of scope for v1

- Page-level traffic/usage analytics (handled by Vercel Analytics)
- Multi-user access / roles
- Alerting or scheduled reports
- Historical data export
