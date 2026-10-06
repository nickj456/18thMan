export type AttemptRow = {
  coach_id: string
  assessment_type: string
  started_at: string
  completed_at: string | null
}

export type FeedbackRequestRow = { id: string; coach_id: string; created_at: string }

export type FeedbackResponseRow = { feedback_request_id: string; submitted_at: string }

export type CoachDnaTotals = {
  /** Distinct coaches with at least one self-assessment attempt. */
  started: number
  /** Distinct coaches with at least one completed self-assessment. */
  completed: number
  /** `completed / started`, or null when nobody has started. */
  completionRate: number | null
  feedbackRequests: number
  feedbackResponses: number
}

const SELF_ASSESSMENT = 'self_assessment'

function selfAssessments(attempts: AttemptRow[]): AttemptRow[] {
  return attempts.filter((a) => a.assessment_type === SELF_ASSESSMENT)
}

export function aggregateCoachDnaTotals(input: {
  attempts: AttemptRow[]
  feedbackRequests: FeedbackRequestRow[]
  feedbackResponses: FeedbackResponseRow[]
}): CoachDnaTotals {
  const started = new Set<string>()
  const completed = new Set<string>()
  for (const a of selfAssessments(input.attempts)) {
    started.add(a.coach_id)
    if (a.completed_at) completed.add(a.coach_id)
  }
  return {
    started: started.size,
    completed: completed.size,
    completionRate: started.size === 0 ? null : completed.size / started.size,
    feedbackRequests: input.feedbackRequests.length,
    feedbackResponses: input.feedbackResponses.length,
  }
}

/** Completed self-assessments per calendar day, oldest first. */
export function aggregateCompletionsByDay(attempts: AttemptRow[]): { date: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const a of selfAssessments(attempts)) {
    if (!a.completed_at) continue
    const day = a.completed_at.slice(0, 10)
    counts.set(day, (counts.get(day) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))
}

export type PathViewRow = { path: string }

/**
 * Coach DNA lived under /admin/coach-dna until v1.12.2.0, so views recorded
 * before the move still carry that path and are counted the same.
 */
const HUB_PREFIXES = ['/coach-dna', '/admin/coach-dna']

export function countCoachDnaHubViews(rows: PathViewRow[]): number {
  let total = 0
  for (const row of rows) {
    if (HUB_PREFIXES.some((p) => row.path === p || row.path.startsWith(p + '/'))) total += 1
  }
  return total
}

export type ParticipantProfileRow = {
  id: string
  username: string | null
  display_name: string | null
  /** Resolved by the fetcher from `clubs.name`, falling back to the free-text `profiles.club`. */
  club_name: string | null
}

export type CoachProfileRow = { user_id: string; primary_profile_type: string | null }

export type CoachDnaUserRow = {
  coachId: string
  username: string | null
  displayName: string | null
  clubName: string | null
  status: 'completed' | 'in_progress'
  firstStartedAt: string
  lastCompletedAt: string | null
  /** The most recent start or completion — what the list is ordered by. */
  lastActivityAt: string
  attempts: number
  /** Category slug of the primary archetype, e.g. `motivator`; label it with `labelFor`. */
  archetype: string | null
  feedbackRequests: number
  feedbackResponses: number
}

export function buildCoachDnaRows(input: {
  attempts: AttemptRow[]
  profiles: ParticipantProfileRow[]
  coachProfiles: CoachProfileRow[]
  feedbackRequests: FeedbackRequestRow[]
  feedbackResponses: FeedbackResponseRow[]
}): CoachDnaUserRow[] {
  const profileById = new Map(input.profiles.map((p) => [p.id, p]))
  const archetypeByCoach = new Map(input.coachProfiles.map((c) => [c.user_id, c.primary_profile_type]))

  const requestsByCoach = new Map<string, number>()
  const coachByRequest = new Map<string, string>()
  for (const r of input.feedbackRequests) {
    requestsByCoach.set(r.coach_id, (requestsByCoach.get(r.coach_id) ?? 0) + 1)
    coachByRequest.set(r.id, r.coach_id)
  }
  const responsesByCoach = new Map<string, number>()
  for (const r of input.feedbackResponses) {
    const coachId = coachByRequest.get(r.feedback_request_id)
    if (!coachId) continue
    responsesByCoach.set(coachId, (responsesByCoach.get(coachId) ?? 0) + 1)
  }

  const rows = new Map<string, CoachDnaUserRow>()
  for (const a of selfAssessments(input.attempts)) {
    const profile = profileById.get(a.coach_id)
    const row = rows.get(a.coach_id) ?? {
      coachId: a.coach_id,
      username: profile?.username ?? null,
      displayName: profile?.display_name ?? null,
      clubName: profile?.club_name ?? null,
      status: 'in_progress' as const,
      firstStartedAt: a.started_at,
      lastCompletedAt: null,
      lastActivityAt: a.started_at,
      attempts: 0,
      archetype: archetypeByCoach.get(a.coach_id) ?? null,
      feedbackRequests: requestsByCoach.get(a.coach_id) ?? 0,
      feedbackResponses: responsesByCoach.get(a.coach_id) ?? 0,
    }
    row.attempts += 1
    if (a.started_at < row.firstStartedAt) row.firstStartedAt = a.started_at
    if (a.started_at > row.lastActivityAt) row.lastActivityAt = a.started_at
    if (a.completed_at) {
      row.status = 'completed'
      if (!row.lastCompletedAt || a.completed_at > row.lastCompletedAt) row.lastCompletedAt = a.completed_at
      if (a.completed_at > row.lastActivityAt) row.lastActivityAt = a.completed_at
    }
    rows.set(a.coach_id, row)
  }

  return [...rows.values()].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
}

const CARD_FALLBACK = 'Coaching self-assessment and 360 feedback'

/** The one-line description under the Coach DNA card on the admin dashboard. */
export function describeCoachDnaCard(totals: { started: number; completed: number }): string {
  if (totals.started === 0) return CARD_FALLBACK
  const noun = totals.completed === 1 ? 'coach' : 'coaches'
  const inProgress = totals.started - totals.completed
  const head = `${totals.completed} ${noun} completed`
  return inProgress > 0 ? `${head} · ${inProgress} in progress` : head
}
