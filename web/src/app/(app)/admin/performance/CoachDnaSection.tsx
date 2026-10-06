import Link from 'next/link'
import {
  getCoachDnaAttempts,
  getCoachDnaParticipants,
  getCoachProfiles,
  getFeedbackRequests,
  getFeedbackResponses,
  getPageViews,
} from './data'
import {
  aggregateCoachDnaTotals,
  aggregateCompletionsByDay,
  buildCoachDnaRows,
  countCoachDnaHubViews,
  type CoachDnaUserRow,
} from '@/lib/metrics/coach-dna'
import { labelFor } from '@/lib/coach-dna/categories'
import { StatTile, TimeSeriesChart, ErrorNote } from './components'

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function percent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`
}

export async function CoachDnaTiles() {
  let tiles: { label: string; value: string | number }[] = []
  let errorMessage: string | null = null

  try {
    const [attempts, feedbackRequests, feedbackResponses, views] = await Promise.all([
      getCoachDnaAttempts(),
      getFeedbackRequests(),
      getFeedbackResponses(),
      getPageViews(),
    ])
    const totals = aggregateCoachDnaTotals({ attempts, feedbackRequests, feedbackResponses })
    tiles = [
      { label: 'Coaches started', value: totals.started },
      { label: 'Coaches completed', value: totals.completed },
      { label: 'Completion rate', value: percent(totals.completionRate) },
      { label: 'Feedback links created', value: totals.feedbackRequests },
      { label: 'Feedback responses', value: totals.feedbackResponses },
      { label: 'Hub views (last 30 days)', value: countCoachDnaHubViews(views) },
    ]
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Failed to load Coach DNA usage'
  }

  if (errorMessage) {
    return <ErrorNote label="Coach DNA usage" message={errorMessage} />
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {tiles.map((t) => (
        <StatTile key={t.label} label={t.label} value={t.value} />
      ))}
    </div>
  )
}

export async function CoachDnaCompletionsChart() {
  let data: { date: string; value: number }[] = []
  let errorMessage: string | null = null

  try {
    const attempts = await getCoachDnaAttempts()
    data = aggregateCompletionsByDay(attempts).map((d) => ({ date: d.date, value: d.count }))
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Failed to load Coach DNA completions'
  }

  if (errorMessage) {
    return <ErrorNote label="Self-assessments completed per day" message={errorMessage} />
  }

  return <TimeSeriesChart data={data} label="Self-assessments completed per day" />
}

function feedbackSummary(row: CoachDnaUserRow): string {
  if (row.feedbackRequests === 0) return '—'
  const links = `${row.feedbackRequests} link${row.feedbackRequests === 1 ? '' : 's'}`
  const responses = `${row.feedbackResponses} response${row.feedbackResponses === 1 ? '' : 's'}`
  return `${links} · ${responses}`
}

export async function CoachDnaCoachesTable() {
  let rows: CoachDnaUserRow[] = []
  let errorMessage: string | null = null

  try {
    const [attempts, profiles, coachProfiles, feedbackRequests, feedbackResponses] = await Promise.all([
      getCoachDnaAttempts(),
      getCoachDnaParticipants(),
      getCoachProfiles(),
      getFeedbackRequests(),
      getFeedbackResponses(),
    ])
    rows = buildCoachDnaRows({ attempts, profiles, coachProfiles, feedbackRequests, feedbackResponses })
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Failed to load Coach DNA coaches'
  }

  if (errorMessage) {
    return <ErrorNote label="Who has used Coach DNA" message={errorMessage} />
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <p className="text-xs font-semibold text-zinc-500 uppercase tracking-widest mb-4">
        Who has used Coach DNA
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">No coach has started the self-assessment yet.</p>
      ) : (
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500 uppercase tracking-wider border-b border-zinc-800">
                <th className="py-2 pr-4 font-medium">Coach</th>
                <th className="py-2 pr-4 font-medium">Club</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Started</th>
                <th className="py-2 pr-4 font-medium">Completed</th>
                <th className="py-2 pr-4 font-medium">Type</th>
                <th className="py-2 font-medium text-right">Feedback</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.coachId} className="border-b border-zinc-800/60 last:border-0">
                  <td className="py-2.5 pr-4">
                    <Link
                      href={r.username ? `/admin/users?q=${encodeURIComponent(r.username)}` : '/admin/users'}
                      className="text-white hover:text-indigo-300 transition-colors"
                    >
                      {r.displayName ?? r.username ?? 'Unknown coach'}
                    </Link>
                    {r.username && <span className="block text-xs text-zinc-500">@{r.username}</span>}
                  </td>
                  <td className="py-2.5 pr-4 text-zinc-400">{r.clubName ?? '—'}</td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    {r.status === 'completed' ? (
                      <span className="text-emerald-400">Completed</span>
                    ) : (
                      <span className="text-amber-400">In progress</span>
                    )}
                    {r.attempts > 1 && (
                      <span className="block text-xs text-zinc-500">{r.attempts} attempts</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-zinc-400 whitespace-nowrap">{formatDay(r.firstStartedAt)}</td>
                  <td className="py-2.5 pr-4 text-zinc-400 whitespace-nowrap">
                    {r.lastCompletedAt ? formatDay(r.lastCompletedAt) : '—'}
                  </td>
                  <td className="py-2.5 pr-4 text-zinc-300">{r.archetype ? labelFor(r.archetype) : '—'}</td>
                  <td className="py-2.5 text-right text-zinc-400 whitespace-nowrap">{feedbackSummary(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
