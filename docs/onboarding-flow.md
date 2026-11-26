# What a new coach actually goes through

Read from the code on 25 September 2026, against the live numbers from the same
day: 88 signed up, 20 have used the AI coach, 13 have ever saved a drill, 4 have
a trial on record, 7 are on a paid plan — six of those being seats covered by a
single club subscription, and one an individual coach.

This is what the code does, not what anyone believes it does. The two differ in
one important place.

---

## The trial does not fire after five drills

It fires on the **first attempt to save a drill**, and a free coach cannot save
one at all.

`canCreateDrill` in `web/src/lib/subscription.ts`:

```ts
if (tier !== 'free') return { allowed: true, tier, count }
return { allowed: false, tier, count }   // free tier: never allowed
```

`saveDrillDesign` in `web/src/app/(discover)/drills/designer-actions.ts` catches
that refusal and, rather than blocking, quietly activates the one-time 48-hour
trial and lets that save through. Its own comment says the older three-drill
trigger "can never happen now, since a genuinely free coach can't reach a 3rd
saved drill".

So the gate is not five drills, or three. **It is the first save.** Everything
that has been decided on the "five drills unlocks a trial" understanding was
decided on a premise the code does not hold.

It also explains a figure that otherwise looks broken: 13 coaches have saved a
drill but only 4 have a trial on record. If every free coach's first save starts
a trial, the other 9 were never free — they are the club's seats, plus admin and
owner accounts. **Roughly four free coaches in six months have ever tried to save
anything**, and one of those is Nick's brother on a comped account.

---

## The flow

```mermaid
flowchart TD
    A["Sign up: email, password, username"] --> B["Supabase sends confirmation email"]
    A --> C["18thMan sends welcome email<br/>button: Go to your dashboard"]

    C -.->|"clicked before confirming"| D["/dashboard"]
    D --> E["not signed in, bounced to /login"]
    E --> F["raw Supabase error<br/>no mention of confirming"]
    F --> X1(["12 of 88 never confirmed"])

    B -->|"clicked"| G["/auth/callback then /dashboard"]
    G --> H["Onboarding checklist<br/>3 steps, dismissable"]
    H --> I["Step 1: Create your first drill"]
    I --> J["Drill designer"]
    J --> K["Save"]

    K --> L{"free tier?"}
    L -->|"no"| M["saved"]
    L -->|"yes"| N["save refused by canCreateDrill"]
    N --> O["48-hour trial auto-activates<br/>and this save goes through"]
    O --> P["trial start email sent<br/>not recorded anywhere"]
    P --> Q["48 hours pass"]

    Q --> R["warning email at T minus 24h"]
    Q --> S["expiry email at T plus 0"]
    R --> X2(["neither ever sends: cron bug"])
    S --> X2

    Q --> T["trial ends silently"]
    T --> U{"returns and saves<br/>another drill?"}
    U -->|"no"| X3(["never sees an upgrade prompt"])
    U -->|"yes"| V["error: upgrade required"]
    V --> W["/pricing"]
    W --> Y(["page views not recorded here"])

    style X1 fill:#3a2320,stroke:#e2655f,color:#f0d8d6
    style X2 fill:#3a2320,stroke:#e2655f,color:#f0d8d6
    style X3 fill:#3a2320,stroke:#e2655f,color:#f0d8d6
    style Y fill:#3a3327,stroke:#e3b341,color:#efe3c8
```

---

## Where it breaks, in order of how much it costs

### 1. The welcome email arrives before the account works

`signup` in `web/src/app/(auth)/signup/actions.ts` calls `sendWelcomeEmail`
immediately, before the user has confirmed. Its button says **"Go to your
dashboard"** and links to `/dashboard`.

Two emails land within seconds of each other. One confirms the account; the
other is friendlier, branded, and leads to a door that is locked. `(app)/layout`
bounces an unauthenticated visitor to `/login`, and `login/actions.ts` renders
whatever Supabase returned with no special case for an unconfirmed account — so
the coach is told something generic and has no idea what to do about it.

**12 of 88 never confirmed.** That is 14% lost before anything else in this
document applies.

### 2. Step one of onboarding walks straight into the paywall

The checklist's first step is "Create your first drill". A free coach follows it,
builds something, presses Save — and that single click spends their one-time
48-hour trial. They are not asked and not warned. The only notice is an email
that is not recorded, so nobody can say whether it arrives.

A coach who was browsing rather than committing has now burned the trial, and it
expires two days later whether they come back or not.

### 3. Nobody is ever told the trial is ending, or has ended

`vercel.json` runs the expiry job **once a day at midnight UTC**. The job's code
is written for an hourly run and only looks at one-hour windows, so a warning
only goes out if a trial ends between 00:00 and 01:00, and an expiry email only
between 23:00 and midnight. Both are missed for almost every trial.

`trial_warning_sent_at` is empty for all four coaches who have trialled. **No
trial in the product's history has ever produced a warning or an expiry email.**

Fixing it is not a change to trial mechanics — it is a bug. Either run the job
hourly, or widen the windows to 24 hours so the daily run catches everything.

### 4. The only upgrade prompt is behind an action nobody takes

Once the trial has lapsed, nothing changes visibly. The single prompt is the
error returned by the *next* drill save. None of the four ever attempted one, so
none of them ever saw an upgrade prompt. They were never asked to pay.

### 5. /pricing is the one page not being measured

`PageViewTracker` is mounted in `(app)/layout.tsx` and has recorded every in-app
page since 2 August. `/pricing` sits outside that route group, so it is the one
page with no record. Whether anybody has ever looked at the prices cannot be
answered — while everything they did inside the app can be.

---

## What the free tier actually offers

| | Free | Trial (48h) | Coach | Club |
|---|---|---|---|---|
| Save a drill | **no** | yes | yes | yes |
| AI coach messages | 5 a day | unlimited | unlimited | unlimited |
| Club-only features | no | yes | no | yes |

A free coach can design a drill on screen and cannot keep it. The first save is
the paywall, wearing a trial as a costume.

### The trial is the wrong tier

`hasClubAccess` is true for `club` and `trial`, and false for `coach`:

```ts
export function hasClubAccess(tier: EffectiveTier): boolean {
  return tier === 'club' || tier === 'trial'
}
```

So the 48 hours grants **Club**, the top tier — private drills, coaching groups,
collaborative sessions, GameSense. What an individual is then invited to buy is
Coach Pro at £9.99, which does not include any of them.

A coach who used the trial properly spent two days with features the thing on
offer does not have. Whatever they liked most may well be the part that goes
away when they pay. Nobody has reported this because nobody has ever been asked
to pay — but it is a reason to be careful about reading a future conversion rate
as a verdict on price.

That is worth holding next to the usage: **20 coaches have used the AI coach and
13 have ever saved a drill.** The thing people reach for is the one with a daily
limit rather than a wall, and it is the only part of the product a free account
can actually use twice.

---

## What this does not tell you

The numbers here are counts. They cannot say why somebody stopped, only where.
Two things would change that and neither exists yet:

- **The drill-count distribution.** Of the 13 who saved a drill, how many saved
  one and never returned? The gate is the first save, so this now measures
  something different from what it would have: whether a trial save is a coach
  committing or a coach finding out the hard way.
- **A record of what has been sent.** `email_sends` has 867 rows and not one
  recorded open or click, and the trial start email is not logged at all. Until
  that is fixed, "did they ignore it" and "did it arrive" are the same answer.
