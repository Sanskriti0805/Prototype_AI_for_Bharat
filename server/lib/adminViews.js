/** Shapes used by the admin dashboard — shared by the live and demo routes. */

const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

export const newestFirst = (items) =>
  [...(items || [])].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))

export function buildStats({ cases, grievances, alerts: allAlerts, meetings }) {
  const alerts = allAlerts.filter(a => !a.resolved)

  const now = new Date()
  const monthly = {}
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    monthly[key] = { month: MONTH_LABELS[d.getMonth()], cases: 0, grievances: 0 }
  }
  cases.forEach(c => { const m = monthly[c.createdAt?.slice(0, 7)]; if (m) m.cases++ })
  grievances.forEach(g => { const m = monthly[g.createdAt?.slice(0, 7)]; if (m) m.grievances++ })

  const typeMap = {}
  cases.forEach(c => { const t = c.type || 'Other'; typeMap[t] = (typeMap[t] || 0) + 1 })
  const caseTypes = Object.entries(typeMap).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([type, count]) => ({ type, count }))

  const panchayats = new Set([...cases, ...grievances].map(r => r.panchayatId).filter(Boolean))

  return {
    stats: {
      totalCases: cases.length, totalGrievances: grievances.length,
      totalMeetings: meetings.length, activePanchayats: panchayats.size,
      openAlerts: alerts.length, resolvedCases: cases.filter(c => c.status === 'Resolved').length,
    },
    monthly: Object.values(monthly),
    caseTypes,
    statusBreakdown: cases.reduce((m, c) => { const s = c.status || 'Filed'; m[s] = (m[s] || 0) + 1; return m }, {}),
    alerts: newestFirst(alerts).slice(0, 10).map(a => ({
      id: a.PK, panchayat: a.panchayatId || 'Unknown', message: a.message || '',
      severity: a.severity || 'warning', type: a.type || 'PATTERN',
      count: a.count || 0, createdAt: a.createdAt, time: formatRelativeTime(a.createdAt),
    })),
  }
}

export const caseSummary = (c, u = {}) => ({
  caseId:         c.caseId,
  type:           c.type || 'Unknown',
  status:         c.status || 'Filed',
  panchayatId:    c.panchayatId || '—',
  language:       c.language || 'en',
  lawCited:       c.lawCited || null,
  isSigned:       c.isSigned || false,
  maskedAadhaar:  c.maskedAadhaar || null,
  dispatchedAt:   c.dispatchedAt || null,
  respondentEmail:c.respondentEmail || null,
  createdAt:      c.createdAt,
  updatedAt:      c.updatedAt,
  // First 200 chars as gist
  gist:           (c.description || c.transcript || '').slice(0, 200),
  // User info
  userId:         c.userId || null,
  userName:       u.name || u.displayName || null,
  userEmail:      u.email || null,
  userPhone:      u.phone || null,
})

export const meetingSummary = ({ meetingId, meetingDate, location, attendees, meetingType, panchayatId, createdAt, SK, PK }) =>
  ({ meetingId, meetingDate, location, attendees, meetingType, panchayatId, createdAt, SK, PK })

function formatRelativeTime(iso) {
  if (!iso) return ''
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}
