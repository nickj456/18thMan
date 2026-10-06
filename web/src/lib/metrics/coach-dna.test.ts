import { describe, it, expect } from 'vitest'
import { aggregateCoachDnaTotals, type AttemptRow } from './coach-dna'

const attempt = (over: Partial<AttemptRow>): AttemptRow => ({
  coach_id: 'c1',
  assessment_type: 'self_assessment',
  started_at: '2026-09-01T10:00:00Z',
  completed_at: null,
  ...over,
})

describe('aggregateCoachDnaTotals', () => {
  it('counts each coach once however many attempts they have', () => {
    const attempts = [
      attempt({ coach_id: 'c1', completed_at: '2026-09-01T10:20:00Z' }),
      attempt({ coach_id: 'c1', started_at: '2026-09-20T10:00:00Z' }),
      attempt({ coach_id: 'c2' }),
    ]
    const totals = aggregateCoachDnaTotals({ attempts, feedbackRequests: [], feedbackResponses: [] })
    expect(totals.started).toBe(2)
    expect(totals.completed).toBe(1)
  })

  it('reports the completion rate as completed over started', () => {
    const attempts = [
      attempt({ coach_id: 'c1', completed_at: '2026-09-01T10:20:00Z' }),
      attempt({ coach_id: 'c2' }),
      attempt({ coach_id: 'c3' }),
      attempt({ coach_id: 'c4' }),
    ]
    const totals = aggregateCoachDnaTotals({ attempts, feedbackRequests: [], feedbackResponses: [] })
    expect(totals.completionRate).toBe(0.25)
  })

  it('has no completion rate when nobody has started', () => {
    const totals = aggregateCoachDnaTotals({ attempts: [], feedbackRequests: [], feedbackResponses: [] })
    expect(totals.started).toBe(0)
    expect(totals.completed).toBe(0)
    expect(totals.completionRate).toBeNull()
  })

  it('ignores attempts that are not the self-assessment', () => {
    const attempts = [
      attempt({ coach_id: 'c1', assessment_type: 'player_voice', completed_at: '2026-09-01T10:20:00Z' }),
    ]
    const totals = aggregateCoachDnaTotals({ attempts, feedbackRequests: [], feedbackResponses: [] })
    expect(totals.started).toBe(0)
    expect(totals.completed).toBe(0)
  })

  it('counts feedback links created and responses received', () => {
    const totals = aggregateCoachDnaTotals({
      attempts: [],
      feedbackRequests: [
        { id: 'r1', coach_id: 'c1', created_at: '2026-09-02T10:00:00Z' },
        { id: 'r2', coach_id: 'c1', created_at: '2026-09-03T10:00:00Z' },
      ],
      feedbackResponses: [
        { feedback_request_id: 'r1', submitted_at: '2026-09-02T12:00:00Z' },
        { feedback_request_id: 'r1', submitted_at: '2026-09-02T13:00:00Z' },
        { feedback_request_id: 'r2', submitted_at: '2026-09-03T12:00:00Z' },
      ],
    })
    expect(totals.feedbackRequests).toBe(2)
    expect(totals.feedbackResponses).toBe(3)
  })
})

describe('aggregateCompletionsByDay', () => {
  it('buckets completed self-assessments by the day they were completed', async () => {
    const { aggregateCompletionsByDay } = await import('./coach-dna')
    const attempts = [
      attempt({ coach_id: 'c1', started_at: '2026-08-31T22:00:00Z', completed_at: '2026-09-01T00:10:00Z' }),
      attempt({ coach_id: 'c2', completed_at: '2026-09-01T18:00:00Z' }),
      attempt({ coach_id: 'c3', completed_at: '2026-09-03T09:00:00Z' }),
    ]
    expect(aggregateCompletionsByDay(attempts)).toEqual([
      { date: '2026-09-01', count: 2 },
      { date: '2026-09-03', count: 1 },
    ])
  })

  it('leaves out attempts still in progress and attempts of other types', async () => {
    const { aggregateCompletionsByDay } = await import('./coach-dna')
    const attempts = [
      attempt({ coach_id: 'c1' }),
      attempt({ coach_id: 'c2', assessment_type: 'peer_observation', completed_at: '2026-09-01T18:00:00Z' }),
    ]
    expect(aggregateCompletionsByDay(attempts)).toEqual([])
  })
})

describe('countCoachDnaHubViews', () => {
  it('counts views of the Coach DNA pages and nothing else', async () => {
    const { countCoachDnaHubViews } = await import('./coach-dna')
    const views = [
      { path: '/coach-dna', created_at: '2026-09-01T10:00:00Z' },
      { path: '/coach-dna/feedback', created_at: '2026-09-01T10:01:00Z' },
      { path: '/coach-dna/assessment/abc', created_at: '2026-09-01T10:02:00Z' },
      { path: '/dashboard', created_at: '2026-09-01T10:03:00Z' },
      { path: '/coach-dnax', created_at: '2026-09-01T10:04:00Z' },
    ]
    expect(countCoachDnaHubViews(views)).toBe(3)
  })

  it('still counts views recorded under the old admin address', async () => {
    const { countCoachDnaHubViews } = await import('./coach-dna')
    const views = [
      { path: '/admin/coach-dna', created_at: '2026-09-01T10:00:00Z' },
      { path: '/admin/coach-dna/feedback/new', created_at: '2026-09-01T10:01:00Z' },
      { path: '/admin', created_at: '2026-09-01T10:02:00Z' },
    ]
    expect(countCoachDnaHubViews(views)).toBe(2)
  })
})

describe('buildCoachDnaRows', () => {
  const profiles = [
    { id: 'c1', username: 'sam', display_name: 'Sam Rowe', club_name: 'Oldham RL' },
    { id: 'c2', username: 'jo', display_name: null, club_name: null },
    { id: 'c3', username: 'alex', display_name: 'Alex Day', club_name: 'Saddleworth' },
  ]

  it('lists one row per coach who has started, named from their profile', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const rows = buildCoachDnaRows({
      attempts: [attempt({ coach_id: 'c1' }), attempt({ coach_id: 'c2' })],
      profiles,
      coachProfiles: [],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(rows.map((r) => r.coachId).sort()).toEqual(['c1', 'c2'])
    const sam = rows.find((r) => r.coachId === 'c1')!
    expect(sam.username).toBe('sam')
    expect(sam.displayName).toBe('Sam Rowe')
    expect(sam.clubName).toBe('Oldham RL')
  })

  it('marks a coach completed once any attempt finishes and keeps the latest completion', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const [row] = buildCoachDnaRows({
      attempts: [
        attempt({ coach_id: 'c1', started_at: '2026-08-01T10:00:00Z', completed_at: '2026-08-01T10:20:00Z' }),
        attempt({ coach_id: 'c1', started_at: '2026-09-15T10:00:00Z', completed_at: '2026-09-15T10:25:00Z' }),
        attempt({ coach_id: 'c1', started_at: '2026-09-20T10:00:00Z' }),
      ],
      profiles,
      coachProfiles: [],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(row.status).toBe('completed')
    expect(row.firstStartedAt).toBe('2026-08-01T10:00:00Z')
    expect(row.lastCompletedAt).toBe('2026-09-15T10:25:00Z')
    expect(row.attempts).toBe(3)
  })

  it('marks a coach in progress when nothing has been completed', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const [row] = buildCoachDnaRows({
      attempts: [attempt({ coach_id: 'c2', started_at: '2026-09-20T10:00:00Z' })],
      profiles,
      coachProfiles: [],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(row.status).toBe('in_progress')
    expect(row.lastCompletedAt).toBeNull()
  })

  it('takes the archetype from the coach profile and leaves it empty without one', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const rows = buildCoachDnaRows({
      attempts: [attempt({ coach_id: 'c1', completed_at: '2026-09-01T10:20:00Z' }), attempt({ coach_id: 'c2' })],
      profiles,
      coachProfiles: [{ user_id: 'c1', primary_profile_type: 'motivator' }],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(rows.find((r) => r.coachId === 'c1')!.archetype).toBe('motivator')
    expect(rows.find((r) => r.coachId === 'c2')!.archetype).toBeNull()
  })

  it('tallies feedback links and the responses to them per coach', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const rows = buildCoachDnaRows({
      attempts: [attempt({ coach_id: 'c1', completed_at: '2026-09-01T10:20:00Z' }), attempt({ coach_id: 'c2' })],
      profiles,
      coachProfiles: [],
      feedbackRequests: [
        { id: 'r1', coach_id: 'c1', created_at: '2026-09-02T10:00:00Z' },
        { id: 'r2', coach_id: 'c1', created_at: '2026-09-03T10:00:00Z' },
      ],
      feedbackResponses: [
        { feedback_request_id: 'r1', submitted_at: '2026-09-02T12:00:00Z' },
        { feedback_request_id: 'r2', submitted_at: '2026-09-03T12:00:00Z' },
        { feedback_request_id: 'r2', submitted_at: '2026-09-03T13:00:00Z' },
      ],
    })
    const sam = rows.find((r) => r.coachId === 'c1')!
    const jo = rows.find((r) => r.coachId === 'c2')!
    expect(sam.feedbackRequests).toBe(2)
    expect(sam.feedbackResponses).toBe(3)
    expect(jo.feedbackRequests).toBe(0)
    expect(jo.feedbackResponses).toBe(0)
  })

  it('orders coaches by their most recent activity, newest first', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const rows = buildCoachDnaRows({
      attempts: [
        attempt({ coach_id: 'c1', started_at: '2026-07-01T10:00:00Z', completed_at: '2026-07-01T10:20:00Z' }),
        attempt({ coach_id: 'c2', started_at: '2026-09-20T10:00:00Z' }),
        attempt({ coach_id: 'c3', started_at: '2026-08-01T10:00:00Z', completed_at: '2026-09-25T10:20:00Z' }),
      ],
      profiles,
      coachProfiles: [],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(rows.map((r) => r.coachId)).toEqual(['c3', 'c2', 'c1'])
  })

  it('ignores attempts of other types when deciding who has started', async () => {
    const { buildCoachDnaRows } = await import('./coach-dna')
    const rows = buildCoachDnaRows({
      attempts: [attempt({ coach_id: 'c3', assessment_type: 'player_voice' })],
      profiles,
      coachProfiles: [],
      feedbackRequests: [],
      feedbackResponses: [],
    })
    expect(rows).toEqual([])
  })
})

describe('describeCoachDnaCard', () => {
  it('reads as completed and in-progress counts', async () => {
    const { describeCoachDnaCard } = await import('./coach-dna')
    expect(describeCoachDnaCard({ started: 5, completed: 3 })).toBe('3 coaches completed · 2 in progress')
  })

  it('uses the singular for one coach', async () => {
    const { describeCoachDnaCard } = await import('./coach-dna')
    expect(describeCoachDnaCard({ started: 1, completed: 1 })).toBe('1 coach completed')
  })

  it('leaves the in-progress part off when there is none', async () => {
    const { describeCoachDnaCard } = await import('./coach-dna')
    expect(describeCoachDnaCard({ started: 4, completed: 4 })).toBe('4 coaches completed')
  })

  it('falls back to the feature description before anyone has started', async () => {
    const { describeCoachDnaCard } = await import('./coach-dna')
    expect(describeCoachDnaCard({ started: 0, completed: 0 })).toBe('Coaching self-assessment and 360 feedback')
  })
})
