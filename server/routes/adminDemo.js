/**
 * The admin dashboard as seen by the public demo account.
 * Same paths and shapes as admin.js, but built only from made-up data.
 * This file must never import the database or the mailer.
 */
import { Router } from 'express'
import { demoData } from '../data/adminDemo.js'
import { buildStats, caseSummary, meetingSummary, newestFirst } from '../lib/adminViews.js'

const router = Router()

router.get('/stats', (_req, res) => res.json(buildStats(demoData())))

router.get('/cases', (_req, res) => {
  const { cases, people } = demoData()
  return res.json({ cases: newestFirst(cases).map(c => caseSummary(c, people[c.userId])), total: cases.length })
})

router.get('/cases/:caseId', (req, res) => {
  const { cases, people, timeline } = demoData()
  const found = cases.find(c => c.caseId === req.params.caseId)
  if (!found) return res.status(404).json({ error: 'Case not found' })
  return res.json({ ...found, timeline: timeline(found), user: people[found.userId] })
})

router.get('/grievances', (_req, res) => {
  const { grievances } = demoData()
  return res.json({ grievances, total: grievances.length })
})

router.get('/meetings', (_req, res) => {
  const { meetings } = demoData()
  return res.json({ meetings: meetings.map(meetingSummary), total: meetings.length })
})

router.get('/meetings/:panchayatId/:sk', (req, res) => {
  const found = demoData().meetings.find(m => m.panchayatId === req.params.panchayatId && m.SK === req.params.sk)
  if (!found) return res.status(404).json({ error: 'Meeting not found' })
  return res.json(found)
})

router.get('/budget', (_req, res) => {
  const { budgets } = demoData()
  return res.json({ budgets, total: budgets.length })
})

// Everything else, including sending email
router.use((_req, res) => res.status(403).json({ error: 'This is a demo account: it only shows sample data and cannot send or change anything' }))

export default router
