# 18th Man Metrics Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone, password-gated Next.js dashboard that reads 18th Man's Supabase database (read-only, service role) to show sign-up, activity, and revenue metrics.

**Architecture:** A brand-new repo (`18th-man-dashboard`), separate from the 18th Man app and its Vercel deployment. Server Components query Supabase directly via the service role key. Metric computation is split into pure aggregation functions (unit-tested with fixture data) and thin Supabase-fetching wrappers (not unit-tested — verified by running the app). A single shared-password cookie gate protects the whole app via `proxy.ts` middleware.

**Tech Stack:** Next.js (App Router, TypeScript), Tailwind CSS + shadcn/ui, Recharts, `@supabase/supabase-js`, Vitest.

**Repo location:** `c:\Users\nickj\18th-man-dashboard` (sibling to `c:\Users\nickj\18th Man`). All file paths below are relative to that new repo's root unless stated otherwise.

**Reads from:** the existing 18th Man Supabase project (same project, no schema changes). Relevant tables/columns confirmed in `18th Man/web/supabase/migrations/`:
- `profiles(id, role, created_at)` — `role` is enum `'admin' | 'coach' | 'viewer'`
- `drills(id, created_at)`
- `session_plans(id, created_at)`
- `messages(id, created_at)`
- `podcasts(id, play_count)` — cumulative counter only, **no per-play timestamp**, so podcast plays are a single total, not a time series
- `products(id, title)`
- `purchases(id, created_at, amount_paid_cents, status, product_id)` — `status` is `'completed' | 'refunded'`
- `clubs(id, name, subscription_tier)` — `subscription_tier` is enum `'free' | 'club'`

## Global Constraints

- Next.js App Router only, TypeScript strict mode.
- Tailwind CSS + shadcn/ui for all UI; dark mode as default (match 18th Man's convention).
- Recharts for all charts.
- `SUPABASE_SERVICE_ROLE_KEY` is a server-only env var — never imported into a Client Component, never sent to the browser.
- No migrations, no schema changes, no RLS changes to the 18th Man Supabase project — this app is strictly read-only against existing tables.
- Single shared password via `DASHBOARD_PASSWORD` env var — no user accounts, no Supabase Auth in this app.
- Every metrics page section (KPI tile, chart) has its own loading/empty/error state — one failed query must not blank the whole page.
- Vitest for unit tests. Pure aggregation functions (in `src/lib/metrics/`) must be unit-tested with fixture rows — no live DB in tests.

---

### Task 1: Scaffold the repo

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `postcss.config.mjs`
- Create: `tailwind.config.ts`
- Create: `vitest.config.ts`
- Create: `src/app/layout.tsx`
- Create: `src/app/globals.css`
- Create: `src/app/page.tsx` (placeholder, replaced in Task 11)
- Create: `.env.example`
- Create: `.gitignore`
- Create: `README.md`

**Interfaces:**
- Produces: a buildable Next.js app skeleton that later tasks add files into.

- [ ] **Step 1: Create the repo directory and initialize git**

```bash
mkdir "c:/Users/nickj/18th-man-dashboard"
cd "c:/Users/nickj/18th-man-dashboard"
git init
```

- [ ] **Step 2: Scaffold with create-next-app**

```bash
npx create-next-app@latest . --typescript --tailwind --app --no-src-dir=false --import-alias "@/*" --eslint --use-npm
```

When prompted, accept defaults (App Router: yes, `src/` directory: yes, Turbopack: yes if offered).

- [ ] **Step 3: Install additional dependencies**

```bash
npm install @supabase/supabase-js recharts
npm install -D vitest @vitejs/plugin-react
```

- [ ] **Step 4: Initialize shadcn/ui**

```bash
npx shadcn@latest init -d
npx shadcn@latest add button card input label
```

- [ ] **Step 5: Add Vitest config**

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
```

Add to `package.json` scripts: `"test": "vitest run"`.

- [ ] **Step 6: Add `.env.example`**

```
# 18th Man Supabase project (read-only usage in this app)
NEXT_PUBLIC_SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

# Shared password protecting this dashboard, and HMAC secret for the session cookie
DASHBOARD_PASSWORD=
```

- [ ] **Step 7: Write README**

```markdown
# 18th Man Metrics Dashboard

Internal, password-gated dashboard showing sign-up, activity, and revenue
metrics for 18th Man. Reads the 18th Man Supabase project read-only via the
service role key. Not part of the 18th Man app or its deployment.

## Setup

1. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` from the 18th Man Supabase project settings
   - `DASHBOARD_PASSWORD` — any password you choose; also used as the session cookie HMAC secret
2. `npm install`
3. `npm run dev`

## Testing

`npm run test` — unit tests cover the pure aggregation functions in `src/lib/metrics/`.
```

- [ ] **Step 8: Verify the app builds**

```bash
npm run build
```

Expected: build succeeds with no errors.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js app with Tailwind, shadcn/ui, Recharts, Vitest"
```

---

### Task 2: Session token — sign/verify (pure functions)

**Files:**
- Create: `src/lib/auth/session.ts`
- Test: `src/lib/auth/session.test.ts`

**Interfaces:**
- Produces:
  - `createSessionToken(secret: string, now?: number): string`
  - `verifySessionToken(token: string, secret: string, now?: number): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/auth/session.test.ts
import { describe, it, expect } from 'vitest'
import { createSessionToken, verifySessionToken } from './session'

describe('session token', () => {
  const secret = 'test-secret'

  it('verifies a freshly created token', () => {
    const now = 1_700_000_000_000
    const token = createSessionToken(secret, now)
    expect(verifySessionToken(token, secret, now)).toBe(true)
  })

  it('verifies a token that has not yet expired', () => {
    const now = 1_700_000_000_000
    const token = createSessionToken(secret, now)
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000
    expect(verifySessionToken(token, secret, now + thirtyDaysMs - 1000)).toBe(true)
  })

  it('rejects an expired token', () => {
    const now = 1_700_000_000_000
    const token = createSessionToken(secret, now)
    const thirtyOneDaysMs = 31 * 24 * 60 * 60 * 1000
    expect(verifySessionToken(token, secret, now + thirtyOneDaysMs)).toBe(false)
  })

  it('rejects a token signed with a different secret', () => {
    const now = 1_700_000_000_000
    const token = createSessionToken('other-secret', now)
    expect(verifySessionToken(token, secret, now)).toBe(false)
  })

  it('rejects a malformed token', () => {
    expect(verifySessionToken('not-a-real-token', secret)).toBe(false)
    expect(verifySessionToken('', secret)).toBe(false)
  })

  it('rejects a token with a tampered expiry', () => {
    const now = 1_700_000_000_000
    const token = createSessionToken(secret, now)
    const [, sig] = token.split('.')
    const tampered = `${now + 999999999}.${sig}`
    expect(verifySessionToken(tampered, secret, now)).toBe(false)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run src/lib/auth/session.test.ts
```

Expected: FAIL — `session.ts` does not exist yet.

- [ ] **Step 3: Implement**

```ts
// src/lib/auth/session.ts
import { createHmac, timingSafeEqual } from 'crypto'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

function sign(expiresAt: number, secret: string): string {
  return createHmac('sha256', secret).update(String(expiresAt)).digest('hex')
}

export function createSessionToken(secret: string, now: number = Date.now()): string {
  const expiresAt = now + THIRTY_DAYS_MS
  return `${expiresAt}.${sign(expiresAt, secret)}`
}

export function verifySessionToken(
  token: string,
  secret: string,
  now: number = Date.now()
): boolean {
  const parts = token.split('.')
  if (parts.length !== 2) return false

  const [expiresAtRaw, signature] = parts
  const expiresAt = Number(expiresAtRaw)
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false

  const expectedSignature = sign(expiresAt, secret)
  const actual = Buffer.from(signature, 'hex')
  const expected = Buffer.from(expectedSignature, 'hex')
  if (actual.length !== expected.length) return false

  return timingSafeEqual(actual, expected)
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run src/lib/auth/session.test.ts
```

Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth/session.ts src/lib/auth/session.test.ts
git commit -m "feat: add session token signing/verification"
```

---

### Task 3: Password login page, login/logout routes, and middleware gate

**Files:**
- Create: `src/app/login/page.tsx`
- Create: `src/app/api/login/route.ts`
- Create: `src/app/api/logout/route.ts`
- Create: `proxy.ts`

**Interfaces:**
- Consumes: `createSessionToken`, `verifySessionToken` from `src/lib/auth/session.ts` (Task 2)
- Produces: cookie name constant `SESSION_COOKIE = 'dashboard_session'`, exported from `src/lib/auth/session.ts` for reuse

- [ ] **Step 1: Add the cookie name constant**

Add to `src/lib/auth/session.ts`:

```ts
export const SESSION_COOKIE = 'dashboard_session'
```

- [ ] **Step 2: Write the login API route**

```ts
// src/app/api/login/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { createSessionToken, SESSION_COOKIE } from '@/lib/auth/session'

export async function POST(request: NextRequest) {
  const { password } = await request.json()
  const expected = process.env.DASHBOARD_PASSWORD ?? ''

  const a = Buffer.from(String(password ?? ''))
  const b = Buffer.from(expected)
  const matches = a.length === b.length && expected.length > 0 && timingSafeEqual(a, b)

  if (!matches) {
    return NextResponse.json({ error: 'Incorrect password' }, { status: 401 })
  }

  const token = createSessionToken(expected)
  const response = NextResponse.json({ ok: true })
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  })
  return response
}
```

- [ ] **Step 3: Write the logout API route**

```ts
// src/app/api/logout/route.ts
import { NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/auth/session'

export async function POST() {
  const response = NextResponse.json({ ok: true })
  response.cookies.delete(SESSION_COOKIE)
  return response
}
```

- [ ] **Step 4: Write the login page**

```tsx
// src/app/login/page.tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export default function LoginPage() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)

    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })

    setSubmitting(false)

    if (!res.ok) {
      setError('Incorrect password')
      return
    }

    router.push('/')
    router.refresh()
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>18th Man Dashboard</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
```

- [ ] **Step 5: Write the middleware gate**

```ts
// proxy.ts
import { NextRequest, NextResponse } from 'next/server'
import { verifySessionToken, SESSION_COOKIE } from '@/lib/auth/session'

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname.startsWith('/login') || pathname.startsWith('/api/login')) {
    return NextResponse.next()
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value
  const secret = process.env.DASHBOARD_PASSWORD ?? ''
  const isValid = !!token && !!secret && verifySessionToken(token, secret)

  if (!isValid) {
    const loginUrl = new URL('/login', request.url)
    return NextResponse.redirect(loginUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
```

- [ ] **Step 6: Manual verification**

```bash
npm run dev
```

Visit `http://localhost:3000` — expect a redirect to `/login`. Set `DASHBOARD_PASSWORD=test123` in `.env.local`, sign in with the correct password, and expect redirect to `/` with the cookie set. Sign in with the wrong password and expect the "Incorrect password" error.

- [ ] **Step 7: Commit**

```bash
git add proxy.ts src/app/login src/app/api/login src/app/api/logout src/lib/auth/session.ts
git commit -m "feat: add password-gated session auth"
```

---

### Task 4: Supabase service-role client

**Files:**
- Create: `src/lib/supabase/service-client.ts`

**Interfaces:**
- Produces: `getServiceClient(): SupabaseClient` — a singleton service-role client, server-only.

- [ ] **Step 1: Implement**

```ts
// src/lib/supabase/service-client.ts
import 'server-only'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export function getServiceClient(): SupabaseClient {
  if (client) return client

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  }

  client = createClient(url, key, {
    auth: { persistSession: false },
  })
  return client
}
```

- [ ] **Step 2: Install the `server-only` package**

```bash
npm install server-only
```

- [ ] **Step 3: Verify the build still succeeds**

```bash
npm run build
```

Expected: succeeds (no route uses this client yet, so this just confirms no syntax/type errors).

- [ ] **Step 4: Commit**

```bash
git add src/lib/supabase/service-client.ts package.json package-lock.json
git commit -m "feat: add Supabase service-role client"
```

---

### Task 5: Growth metrics — pure aggregation functions

**Files:**
- Create: `src/lib/metrics/growth.ts`
- Test: `src/lib/metrics/growth.test.ts`

**Interfaces:**
- Produces:
  - `type SignupRow = { created_at: string; role: 'admin' | 'coach' | 'viewer' }`
  - `aggregateSignupsByDay(rows: SignupRow[]): { date: string; count: number }[]`
  - `aggregateCumulativeUsers(rows: SignupRow[]): { date: string; total: number }[]`
  - `aggregateRoleBreakdown(rows: SignupRow[]): { role: string; count: number }[]`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/metrics/growth.test.ts
import { describe, it, expect } from 'vitest'
import {
  aggregateSignupsByDay,
  aggregateCumulativeUsers,
  aggregateRoleBreakdown,
  type SignupRow,
} from './growth'

const rows: SignupRow[] = [
  { created_at: '2026-07-01T10:00:00Z', role: 'coach' },
  { created_at: '2026-07-01T14:00:00Z', role: 'viewer' },
  { created_at: '2026-07-02T09:00:00Z', role: 'coach' },
  { created_at: '2026-07-03T09:00:00Z', role: 'admin' },
]

describe('aggregateSignupsByDay', () => {
  it('groups sign-ups by calendar day, sorted ascending', () => {
    expect(aggregateSignupsByDay(rows)).toEqual([
      { date: '2026-07-01', count: 2 },
      { date: '2026-07-02', count: 1 },
      { date: '2026-07-03', count: 1 },
    ])
  })

  it('returns an empty array for no rows', () => {
    expect(aggregateSignupsByDay([])).toEqual([])
  })
})

describe('aggregateCumulativeUsers', () => {
  it('produces a running total by day', () => {
    expect(aggregateCumulativeUsers(rows)).toEqual([
      { date: '2026-07-01', total: 2 },
      { date: '2026-07-02', total: 3 },
      { date: '2026-07-03', total: 4 },
    ])
  })
})

describe('aggregateRoleBreakdown', () => {
  it('counts users per role', () => {
    expect(aggregateRoleBreakdown(rows)).toEqual([
      { role: 'admin', count: 1 },
      { role: 'coach', count: 2 },
      { role: 'viewer', count: 1 },
    ])
  })

  it('returns an empty array for no rows', () => {
    expect(aggregateRoleBreakdown([])).toEqual([])
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run src/lib/metrics/growth.test.ts
```

Expected: FAIL — `growth.ts` does not exist yet.

- [ ] **Step 3: Implement**

```ts
// src/lib/metrics/growth.ts
export type SignupRow = {
  created_at: string
  role: 'admin' | 'coach' | 'viewer'
}

function dayKey(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10)
}

export function aggregateSignupsByDay(rows: SignupRow[]): { date: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = dayKey(row.created_at)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))
}

export function aggregateCumulativeUsers(rows: SignupRow[]): { date: string; total: number }[] {
  const byDay = aggregateSignupsByDay(rows)
  let running = 0
  return byDay.map(({ date, count }) => {
    running += count
    return { date, total: running }
  })
}

export function aggregateRoleBreakdown(rows: SignupRow[]): { role: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    counts.set(row.role, (counts.get(row.role) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([role, count]) => ({ role, count }))
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run src/lib/metrics/growth.test.ts
```

Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/metrics/growth.ts src/lib/metrics/growth.test.ts
git commit -m "feat: add growth metrics aggregation functions"
```

---

### Task 6: Growth data fetcher, shared chart components, and Growth page

**Files:**
- Create: `src/lib/data/growth.ts`
- Create: `src/components/kpi-tile.tsx`
- Create: `src/components/time-series-chart.tsx`
- Create: `src/app/(dashboard)/layout.tsx`
- Create: `src/app/(dashboard)/growth/page.tsx`

**Interfaces:**
- Consumes: `getServiceClient` (Task 4), `SignupRow`/`aggregateSignupsByDay`/`aggregateCumulativeUsers`/`aggregateRoleBreakdown` (Task 5)
- Produces:
  - `getSignups(): Promise<SignupRow[]>`
  - `<KpiTile label={string} value={string | number} />`
  - `<TimeSeriesChart data={{ date: string; value: number }[]} label={string} />`

- [ ] **Step 1: Write the data fetcher**

```ts
// src/lib/data/growth.ts
import { getServiceClient } from '@/lib/supabase/service-client'
import type { SignupRow } from '@/lib/metrics/growth'

export async function getSignups(): Promise<SignupRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase
    .from('profiles')
    .select('created_at, role')
    .order('created_at', { ascending: true })

  if (error) throw new Error(`Failed to load signups: ${error.message}`)
  return data as SignupRow[]
}
```

- [ ] **Step 2: Write the KpiTile component**

```tsx
// src/components/kpi-tile.tsx
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export function KpiTile({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold">{value}</p>
      </CardContent>
    </Card>
  )
}
```

- [ ] **Step 3: Write the TimeSeriesChart component**

```tsx
// src/components/time-series-chart.tsx
'use client'

import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type Point = { date: string; value: number }

export function TimeSeriesChart({ data, label }: { data: Point[]; label: string }) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{label}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">No data yet for this period.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
            <XAxis dataKey="date" fontSize={12} />
            <YAxis fontSize={12} allowDecimals={false} />
            <Tooltip />
            <Line type="monotone" dataKey="value" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  )
}
```

- [ ] **Step 4: Write the dashboard layout with nav**

```tsx
// src/app/(dashboard)/layout.tsx
import Link from 'next/link'

const links = [
  { href: '/', label: 'Overview' },
  { href: '/growth', label: 'Growth' },
  { href: '/activity', label: 'Activity' },
  { href: '/revenue', label: 'Revenue' },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <nav className="border-b">
        <div className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-4">
          <span className="font-semibold">18th Man Dashboard</span>
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="text-sm text-muted-foreground hover:text-foreground">
              {link.label}
            </Link>
          ))}
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  )
}
```

- [ ] **Step 5: Write the Growth page**

```tsx
// src/app/(dashboard)/growth/page.tsx
import { getSignups } from '@/lib/data/growth'
import {
  aggregateSignupsByDay,
  aggregateCumulativeUsers,
  aggregateRoleBreakdown,
} from '@/lib/metrics/growth'
import { TimeSeriesChart } from '@/components/time-series-chart'
import { KpiTile } from '@/components/kpi-tile'

export default async function GrowthPage() {
  let signups: Awaited<ReturnType<typeof getSignups>> = []
  let loadError: string | null = null

  try {
    signups = await getSignups()
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'Failed to load growth data'
  }

  if (loadError) {
    return <p className="text-sm text-destructive">{loadError}</p>
  }

  const byDay = aggregateSignupsByDay(signups).map((d) => ({ date: d.date, value: d.count }))
  const cumulative = aggregateCumulativeUsers(signups).map((d) => ({ date: d.date, value: d.total }))
  const roleBreakdown = aggregateRoleBreakdown(signups)

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Growth</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {roleBreakdown.map((r) => (
          <KpiTile key={r.role} label={`${r.role} accounts`} value={r.count} />
        ))}
      </div>
      <TimeSeriesChart data={byDay} label="Sign-ups per day" />
      <TimeSeriesChart data={cumulative} label="Cumulative users" />
    </div>
  )
}
```

- [ ] **Step 6: Manual verification**

```bash
npm run dev
```

Sign in, visit `/growth`. Expect either real charts (if `.env.local` points at a Supabase project with data) or the "No data yet" empty state — not a crash.

- [ ] **Step 7: Commit**

```bash
git add src/lib/data/growth.ts src/components/kpi-tile.tsx src/components/time-series-chart.tsx "src/app/(dashboard)"
git commit -m "feat: add Growth page with sign-up charts"
```

---

### Task 7: Activity metrics — pure aggregation functions

**Files:**
- Create: `src/lib/metrics/activity.ts`
- Test: `src/lib/metrics/activity.test.ts`

**Interfaces:**
- Produces:
  - `type TimestampedRow = { created_at: string }`
  - `aggregateCountByDay(rows: TimestampedRow[]): { date: string; count: number }[]` (generic — reused for drills, session plans, messages)

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/metrics/activity.test.ts
import { describe, it, expect } from 'vitest'
import { aggregateCountByDay, type TimestampedRow } from './activity'

describe('aggregateCountByDay', () => {
  it('groups arbitrary timestamped rows by calendar day', () => {
    const rows: TimestampedRow[] = [
      { created_at: '2026-07-01T08:00:00Z' },
      { created_at: '2026-07-01T20:00:00Z' },
      { created_at: '2026-07-02T08:00:00Z' },
    ]
    expect(aggregateCountByDay(rows)).toEqual([
      { date: '2026-07-01', count: 2 },
      { date: '2026-07-02', count: 1 },
    ])
  })

  it('returns an empty array for no rows', () => {
    expect(aggregateCountByDay([])).toEqual([])
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run src/lib/metrics/activity.test.ts
```

Expected: FAIL — `activity.ts` does not exist yet.

- [ ] **Step 3: Implement**

```ts
// src/lib/metrics/activity.ts
export type TimestampedRow = { created_at: string }

function dayKey(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10)
}

export function aggregateCountByDay(rows: TimestampedRow[]): { date: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = dayKey(row.created_at)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run src/lib/metrics/activity.test.ts
```

Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/metrics/activity.ts src/lib/metrics/activity.test.ts
git commit -m "feat: add activity metrics aggregation function"
```

---

### Task 8: Activity data fetchers and Activity page

**Files:**
- Create: `src/lib/data/activity.ts`
- Create: `src/app/(dashboard)/activity/page.tsx`

**Interfaces:**
- Consumes: `getServiceClient` (Task 4), `aggregateCountByDay`/`TimestampedRow` (Task 7), `TimeSeriesChart`/`KpiTile` (Task 6)
- Produces:
  - `getDrillsCreated(): Promise<TimestampedRow[]>`
  - `getSessionPlansCreated(): Promise<TimestampedRow[]>`
  - `getMessagesSent(): Promise<TimestampedRow[]>`
  - `getPodcastPlayTotal(): Promise<number>`

- [ ] **Step 1: Write the data fetchers**

```ts
// src/lib/data/activity.ts
import { getServiceClient } from '@/lib/supabase/service-client'
import type { TimestampedRow } from '@/lib/metrics/activity'

export async function getDrillsCreated(): Promise<TimestampedRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('drills').select('created_at')
  if (error) throw new Error(`Failed to load drills: ${error.message}`)
  return data as TimestampedRow[]
}

export async function getSessionPlansCreated(): Promise<TimestampedRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('session_plans').select('created_at')
  if (error) throw new Error(`Failed to load session plans: ${error.message}`)
  return data as TimestampedRow[]
}

export async function getMessagesSent(): Promise<TimestampedRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('messages').select('created_at')
  if (error) throw new Error(`Failed to load messages: ${error.message}`)
  return data as TimestampedRow[]
}

export async function getPodcastPlayTotal(): Promise<number> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('podcasts').select('play_count')
  if (error) throw new Error(`Failed to load podcast plays: ${error.message}`)
  return (data as { play_count: number }[]).reduce((sum, row) => sum + row.play_count, 0)
}
```

- [ ] **Step 2: Write the Activity page**

Each section is fetched and rendered independently so one failure doesn't blank the page.

```tsx
// src/app/(dashboard)/activity/page.tsx
import {
  getDrillsCreated,
  getSessionPlansCreated,
  getMessagesSent,
  getPodcastPlayTotal,
} from '@/lib/data/activity'
import { aggregateCountByDay } from '@/lib/metrics/activity'
import { TimeSeriesChart } from '@/components/time-series-chart'
import { KpiTile } from '@/components/kpi-tile'

async function ActivityChart({
  label,
  fetcher,
}: {
  label: string
  fetcher: () => Promise<{ created_at: string }[]>
}) {
  try {
    const rows = await fetcher()
    const byDay = aggregateCountByDay(rows).map((d) => ({ date: d.date, value: d.count }))
    return <TimeSeriesChart data={byDay} label={label} />
  } catch (err) {
    return (
      <p className="text-sm text-destructive">
        {label}: {err instanceof Error ? err.message : 'failed to load'}
      </p>
    )
  }
}

async function PodcastPlaysTile() {
  try {
    const total = await getPodcastPlayTotal()
    return <KpiTile label="Total podcast plays" value={total} />
  } catch (err) {
    return (
      <p className="text-sm text-destructive">
        Podcast plays: {err instanceof Error ? err.message : 'failed to load'}
      </p>
    )
  }
}

export default function ActivityPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Activity</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {/* @ts-expect-error Async Server Component */}
        <PodcastPlaysTile />
      </div>
      {/* @ts-expect-error Async Server Component */}
      <ActivityChart label="Drills created per day" fetcher={getDrillsCreated} />
      {/* @ts-expect-error Async Server Component */}
      <ActivityChart label="Session plans created per day" fetcher={getSessionPlansCreated} />
      {/* @ts-expect-error Async Server Component */}
      <ActivityChart label="Messages sent per day" fetcher={getMessagesSent} />
    </div>
  )
}
```

Note: on current Next.js/React versions, async Server Components used directly as JSX (`<ActivityChart ... />`) do not need the `@ts-expect-error` comment — remove it if `npm run build` reports it as unused/unnecessary.

- [ ] **Step 3: Manual verification**

```bash
npm run dev
```

Visit `/activity`. Expect each section (podcast plays tile, three charts) to render independently — if one query errors, only that section shows an inline error, the rest still render.

- [ ] **Step 4: Run the full build to catch type errors**

```bash
npm run build
```

Expected: succeeds. Remove any `@ts-expect-error` comments the build flags as unnecessary.

- [ ] **Step 5: Commit**

```bash
git add src/lib/data/activity.ts "src/app/(dashboard)/activity"
git commit -m "feat: add Activity page with drills/session-plans/messages/podcast metrics"
```

---

### Task 9: Revenue metrics — pure aggregation functions

**Files:**
- Create: `src/lib/metrics/revenue.ts`
- Test: `src/lib/metrics/revenue.test.ts`

**Interfaces:**
- Produces:
  - `type PurchaseRow = { created_at: string; amount_paid_cents: number; status: 'completed' | 'refunded'; product_id: string }`
  - `type ProductRow = { id: string; title: string }`
  - `type ClubRow = { subscription_tier: 'free' | 'club' }`
  - `aggregateRevenueByDay(purchases: PurchaseRow[]): { date: string; cents: number }[]` — completed purchases only
  - `aggregateRevenueByProduct(purchases: PurchaseRow[], products: ProductRow[]): { productTitle: string; cents: number }[]` — completed purchases only
  - `countActiveClubSubscriptions(clubs: ClubRow[]): number`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/metrics/revenue.test.ts
import { describe, it, expect } from 'vitest'
import {
  aggregateRevenueByDay,
  aggregateRevenueByProduct,
  countActiveClubSubscriptions,
  type PurchaseRow,
  type ProductRow,
  type ClubRow,
} from './revenue'

const purchases: PurchaseRow[] = [
  { created_at: '2026-07-01T10:00:00Z', amount_paid_cents: 500, status: 'completed', product_id: 'p1' },
  { created_at: '2026-07-01T12:00:00Z', amount_paid_cents: 1000, status: 'completed', product_id: 'p2' },
  { created_at: '2026-07-02T10:00:00Z', amount_paid_cents: 700, status: 'refunded', product_id: 'p1' },
]

const products: ProductRow[] = [
  { id: 'p1', title: 'Attack Shape Pack' },
  { id: 'p2', title: 'Defensive Drills Bundle' },
]

describe('aggregateRevenueByDay', () => {
  it('sums completed purchases by day, excluding refunds', () => {
    expect(aggregateRevenueByDay(purchases)).toEqual([{ date: '2026-07-01', cents: 1500 }])
  })

  it('returns an empty array when there are no completed purchases', () => {
    const onlyRefunded: PurchaseRow[] = [
      { created_at: '2026-07-01T10:00:00Z', amount_paid_cents: 500, status: 'refunded', product_id: 'p1' },
    ]
    expect(aggregateRevenueByDay(onlyRefunded)).toEqual([])
  })
})

describe('aggregateRevenueByProduct', () => {
  it('sums completed purchase revenue per product title', () => {
    expect(aggregateRevenueByProduct(purchases, products)).toEqual([
      { productTitle: 'Attack Shape Pack', cents: 500 },
      { productTitle: 'Defensive Drills Bundle', cents: 1000 },
    ])
  })

  it('falls back to the product id when no matching product is found', () => {
    const orphaned: PurchaseRow[] = [
      { created_at: '2026-07-01T10:00:00Z', amount_paid_cents: 300, status: 'completed', product_id: 'missing' },
    ]
    expect(aggregateRevenueByProduct(orphaned, products)).toEqual([
      { productTitle: 'missing', cents: 300 },
    ])
  })
})

describe('countActiveClubSubscriptions', () => {
  it('counts clubs on the paid tier', () => {
    const clubs: ClubRow[] = [
      { subscription_tier: 'club' },
      { subscription_tier: 'free' },
      { subscription_tier: 'club' },
    ]
    expect(countActiveClubSubscriptions(clubs)).toBe(2)
  })

  it('returns 0 for no clubs', () => {
    expect(countActiveClubSubscriptions([])).toBe(0)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run src/lib/metrics/revenue.test.ts
```

Expected: FAIL — `revenue.ts` does not exist yet.

- [ ] **Step 3: Implement**

```ts
// src/lib/metrics/revenue.ts
export type PurchaseRow = {
  created_at: string
  amount_paid_cents: number
  status: 'completed' | 'refunded'
  product_id: string
}

export type ProductRow = { id: string; title: string }
export type ClubRow = { subscription_tier: 'free' | 'club' }

function dayKey(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10)
}

export function aggregateRevenueByDay(purchases: PurchaseRow[]): { date: string; cents: number }[] {
  const totals = new Map<string, number>()
  for (const purchase of purchases) {
    if (purchase.status !== 'completed') continue
    const key = dayKey(purchase.created_at)
    totals.set(key, (totals.get(key) ?? 0) + purchase.amount_paid_cents)
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, cents]) => ({ date, cents }))
}

export function aggregateRevenueByProduct(
  purchases: PurchaseRow[],
  products: ProductRow[]
): { productTitle: string; cents: number }[] {
  const titleById = new Map(products.map((p) => [p.id, p.title]))
  const totals = new Map<string, number>()
  for (const purchase of purchases) {
    if (purchase.status !== 'completed') continue
    const title = titleById.get(purchase.product_id) ?? purchase.product_id
    totals.set(title, (totals.get(title) ?? 0) + purchase.amount_paid_cents)
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productTitle, cents]) => ({ productTitle, cents }))
}

export function countActiveClubSubscriptions(clubs: ClubRow[]): number {
  return clubs.filter((c) => c.subscription_tier === 'club').length
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run src/lib/metrics/revenue.test.ts
```

Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/metrics/revenue.ts src/lib/metrics/revenue.test.ts
git commit -m "feat: add revenue metrics aggregation functions"
```

---

### Task 10: Revenue data fetchers and Revenue page

**Files:**
- Create: `src/lib/data/revenue.ts`
- Create: `src/app/(dashboard)/revenue/page.tsx`

**Interfaces:**
- Consumes: `getServiceClient` (Task 4), `PurchaseRow`/`ProductRow`/`ClubRow`/`aggregateRevenueByDay`/`aggregateRevenueByProduct`/`countActiveClubSubscriptions` (Task 9), `TimeSeriesChart`/`KpiTile` (Task 6)
- Produces:
  - `getPurchases(): Promise<PurchaseRow[]>`
  - `getProducts(): Promise<ProductRow[]>`
  - `getClubs(): Promise<ClubRow[]>`

Note: per 18th Man's security rules, `clubs` has no wildcard SELECT grant for `stripe_customer_id`/`stripe_subscription_id` — always select explicit columns, never `select('*')`.

- [ ] **Step 1: Write the data fetchers**

```ts
// src/lib/data/revenue.ts
import { getServiceClient } from '@/lib/supabase/service-client'
import type { PurchaseRow, ProductRow, ClubRow } from '@/lib/metrics/revenue'

export async function getPurchases(): Promise<PurchaseRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase
    .from('purchases')
    .select('created_at, amount_paid_cents, status, product_id')
  if (error) throw new Error(`Failed to load purchases: ${error.message}`)
  return data as PurchaseRow[]
}

export async function getProducts(): Promise<ProductRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('products').select('id, title')
  if (error) throw new Error(`Failed to load products: ${error.message}`)
  return data as ProductRow[]
}

export async function getClubs(): Promise<ClubRow[]> {
  const supabase = getServiceClient()
  const { data, error } = await supabase.from('clubs').select('subscription_tier')
  if (error) throw new Error(`Failed to load clubs: ${error.message}`)
  return data as ClubRow[]
}
```

- [ ] **Step 2: Write the Revenue page**

```tsx
// src/app/(dashboard)/revenue/page.tsx
import { getPurchases, getProducts, getClubs } from '@/lib/data/revenue'
import {
  aggregateRevenueByDay,
  aggregateRevenueByProduct,
  countActiveClubSubscriptions,
} from '@/lib/metrics/revenue'
import { TimeSeriesChart } from '@/components/time-series-chart'
import { KpiTile } from '@/components/kpi-tile'

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

export default async function RevenuePage() {
  let purchases: Awaited<ReturnType<typeof getPurchases>> = []
  let products: Awaited<ReturnType<typeof getProducts>> = []
  let clubs: Awaited<ReturnType<typeof getClubs>> = []
  let loadError: string | null = null

  try {
    ;[purchases, products, clubs] = await Promise.all([getPurchases(), getProducts(), getClubs()])
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'Failed to load revenue data'
  }

  if (loadError) {
    return <p className="text-sm text-destructive">{loadError}</p>
  }

  const byDay = aggregateRevenueByDay(purchases).map((d) => ({ date: d.date, value: d.cents / 100 }))
  const byProduct = aggregateRevenueByProduct(purchases, products)
  const totalRevenueCents = purchases
    .filter((p) => p.status === 'completed')
    .reduce((sum, p) => sum + p.amount_paid_cents, 0)
  const activeClubSubs = countActiveClubSubscriptions(clubs)

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Revenue</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <KpiTile label="Total revenue" value={formatCents(totalRevenueCents)} />
        <KpiTile label="Active club subscriptions" value={activeClubSubs} />
      </div>
      <TimeSeriesChart data={byDay} label="Revenue per day ($)" />
      <div className="space-y-2">
        <h2 className="text-lg font-medium">Revenue by product</h2>
        {byProduct.length === 0 ? (
          <p className="text-sm text-muted-foreground">No completed purchases yet.</p>
        ) : (
          <ul className="space-y-1">
            {byProduct.map((p) => (
              <li key={p.productTitle} className="flex justify-between text-sm">
                <span>{p.productTitle}</span>
                <span className="font-medium">{formatCents(p.cents)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Manual verification**

```bash
npm run dev
```

Visit `/revenue`. Expect KPI tiles, a revenue-per-day chart, and a per-product revenue list, all rendering without a crash regardless of whether there's data.

- [ ] **Step 4: Commit**

```bash
git add src/lib/data/revenue.ts "src/app/(dashboard)/revenue"
git commit -m "feat: add Revenue page with purchases, product breakdown, and club subscriptions"
```

---

### Task 11: Overview page

**Files:**
- Modify: `src/app/(dashboard)/page.tsx` (or create it — replaces the Task 1 placeholder `src/app/page.tsx`, which should be deleted since the route now lives under the `(dashboard)` group)
- Delete: `src/app/page.tsx`

**Interfaces:**
- Consumes: `getSignups` (Task 6), `getPurchases`/`getClubs` (Task 10), `aggregateSignupsByDay`/`aggregateCumulativeUsers` (Task 5), `aggregateRevenueByDay`/`countActiveClubSubscriptions` (Task 9), `KpiTile` (Task 6)

- [ ] **Step 1: Delete the placeholder root page**

```bash
rm src/app/page.tsx
```

- [ ] **Step 2: Write the Overview page**

```tsx
// src/app/(dashboard)/page.tsx
import { getSignups } from '@/lib/data/growth'
import { getPurchases, getClubs } from '@/lib/data/revenue'
import { aggregateSignupsByDay } from '@/lib/metrics/growth'
import { aggregateRevenueByDay, countActiveClubSubscriptions } from '@/lib/metrics/revenue'
import { KpiTile } from '@/components/kpi-tile'

function daysAgo(n: number): Date {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - n)
  return d
}

function isWithin(dateStr: string, since: Date): boolean {
  return new Date(dateStr) >= since
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

export default async function OverviewPage() {
  let signups: Awaited<ReturnType<typeof getSignups>> = []
  let purchases: Awaited<ReturnType<typeof getPurchases>> = []
  let clubs: Awaited<ReturnType<typeof getClubs>> = []
  let loadError: string | null = null

  try {
    ;[signups, purchases, clubs] = await Promise.all([getSignups(), getPurchases(), getClubs()])
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'Failed to load overview data'
  }

  if (loadError) {
    return <p className="text-sm text-destructive">{loadError}</p>
  }

  const totalUsers = signups.length
  const signupsLast7d = signups.filter((s) => isWithin(s.created_at, daysAgo(7))).length
  const signupsLast30d = signups.filter((s) => isWithin(s.created_at, daysAgo(30))).length

  const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
  const revenueByDay = aggregateRevenueByDay(purchases)
  const revenueThisMonthCents = revenueByDay
    .filter((d) => new Date(d.date) >= startOfMonth)
    .reduce((sum, d) => sum + d.cents, 0)

  const activeClubSubs = countActiveClubSubscriptions(clubs)

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Overview</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Total users" value={totalUsers} />
        <KpiTile label="Sign-ups (7d)" value={signupsLast7d} />
        <KpiTile label="Sign-ups (30d)" value={signupsLast30d} />
        <KpiTile label="Active club subscriptions" value={activeClubSubs} />
        <KpiTile label="Revenue (this month)" value={formatCents(revenueThisMonthCents)} />
      </div>
    </div>
  )
}
```

Note: `aggregateSignupsByDay` is imported but unused directly on this page (the 7d/30d counts are computed inline against raw `signups`); remove the unused import if `npm run build`/lint flags it.

- [ ] **Step 3: Manual verification**

```bash
npm run dev
```

Visit `/`. Expect the Overview KPI tiles to render, and nav links to Growth/Activity/Revenue to all work.

- [ ] **Step 4: Run full build and test suite**

```bash
npm run build
npm run test
```

Expected: both succeed with no errors.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add Overview page with headline KPIs"
```

---

### Task 12: Create the GitHub repo and push

**Files:** none (repo/CI setup only)

- [ ] **Step 1: Create `.gitignore` entries for env files** (verify `create-next-app` already ignored `.env*.local` — if not, add it)

```bash
cat .gitignore | grep -q '.env' || echo ".env*.local" >> .gitignore
```

- [ ] **Step 2: Create the GitHub repo and push**

```bash
gh repo create 18th-man-dashboard --private --source=. --remote=origin --push
```

- [ ] **Step 3: Verify**

```bash
git remote -v
git log --oneline -5
```

Expected: `origin` points at the new GitHub repo, and recent commits from Tasks 1–11 are visible.

- [ ] **Step 4: Report next manual steps to the user**

This step has no commands to run — tell the user that before deploying, they need to:
1. Create a new Vercel project pointed at this repo
2. Set `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (from the 18th Man Supabase project settings), and `DASHBOARD_PASSWORD` as env vars on that Vercel project
3. Deploy

---

## Self-Review Notes

- **Spec coverage:** All four pages from the spec (Overview, Growth, Activity, Revenue) are covered (Tasks 6, 8, 10, 11). Auth gate covered (Tasks 2–3). Service-role read-only access covered (Task 4). Standalone repo + GitHub push covered (Task 12). Out-of-scope items (page traffic, multi-user auth, alerting, export) are correctly excluded.
- **Schema accuracy:** All table/column names were verified directly against the 18th Man migration files rather than assumed. `podcasts.play_count` was found to have no per-play timestamp, so the plan uses it as a single total (not a time series) — this is called out explicitly rather than left as a silent gap.
- **Type consistency:** `SignupRow`, `TimestampedRow`, `PurchaseRow`, `ProductRow`, and `ClubRow` are defined once each (in the relevant `metrics/*.ts` file) and imported everywhere else they're used — no redefinitions with drifted shapes.
