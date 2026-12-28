import { Router } from 'express'
import { ScanCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { dynamo, TABLES } from '../config/dynamodb.js'
import nodemailer from 'nodemailer'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { buildStats, caseSummary, meetingSummary, newestFirst } from '../lib/adminViews.js'
import adminDemoRoutes from './adminDemo.js'

const router = Router()

// The public demo admin is answered entirely from sample data and never
// reaches the handlers below. requireRole rejects demo sessions as well.
router.use(requireAuth)
router.use((req, res, next) =>
  req.user.demo && req.user.role === 'admin' ? adminDemoRoutes(req, res, next) : next()
)
router.use(requireRole('admin'))

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/stats  (existing — unchanged)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/stats', async (req, res) => {
  try {
    const [casesRes, grievancesRes, alertsRes, meetingsRes] = await Promise.all([
      dynamo.send(new ScanCommand({ TableName: TABLES.CASES })),
      dynamo.send(new ScanCommand({ TableName: TABLES.GRIEVANCES })),
      dynamo.send(new ScanCommand({ TableName: TABLES.ALERTS })),
      dynamo.send(new ScanCommand({ TableName: TABLES.MEETINGS })),
    ])

    return res.json(buildStats({
      cases: casesRes.Items || [],
      grievances: grievancesRes.Items || [],
      alerts: alertsRes.Items || [],
      meetings: meetingsRes.Items || [],
    }))
  } catch (err) {
    console.error('Admin stats error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/cases  — all cases, newest first, with merged user info
// ─────────────────────────────────────────────────────────────────────────────
router.get('/cases', async (req, res) => {
  try {
    const [casesRes, usersRes] = await Promise.all([
      dynamo.send(new ScanCommand({
        TableName: TABLES.CASES,
        FilterExpression: 'SK = :sk',
        ExpressionAttributeValues: { ':sk': 'METADATA' },
      })),
      dynamo.send(new ScanCommand({ TableName: TABLES.USERS })).catch(() => ({ Items: [] })),
    ])

    // Build userId → user map
    const userMap = {}
    ;(usersRes.Items || []).forEach(u => {
      const uid = u.userId || (u.PK ? u.PK.replace('USER#', '') : null)
      if (uid) userMap[uid] = u
    })

    const cases = newestFirst(casesRes.Items).map(c => caseSummary(c, userMap[c.userId]))

    return res.json({ cases, total: cases.length })
  } catch (err) {
    console.error('Admin /cases error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/cases/:caseId  — full case detail + timeline events
// ─────────────────────────────────────────────────────────────────────────────
router.get('/cases/:caseId', async (req, res) => {
  try {
    const result = await dynamo.send(new ScanCommand({
      TableName: TABLES.CASES,
      FilterExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': `CASE#${req.params.caseId}` },
    }))

    const items    = result.Items || []
    const metadata = items.find(i => i.SK === 'METADATA')
    const events   = items
      .filter(i => i.SK?.startsWith('EVENT#'))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))

    if (!metadata) return res.status(404).json({ error: 'Case not found' })

    // Try to fetch user row
    let user = {}
    if (metadata.userId) {
      try {
        const ur = await dynamo.send(new ScanCommand({
          TableName: TABLES.USERS,
          FilterExpression: 'userId = :uid',
          ExpressionAttributeValues: { ':uid': metadata.userId },
        }))
        user = ur.Items?.[0] || {}
      } catch { /* graceful */ }
    }

    return res.json({
      ...metadata,
      timeline: events,
      user: {
        name:  user.name || user.displayName || null,
        email: user.email || null,
        phone: user.phone || null,
      },
    })
  } catch (err) {
    console.error('Admin case detail error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/admin/cases/:caseId/followup  — send follow-up email
// Body: { toEmail, message, adminName }
// ─────────────────────────────────────────────────────────────────────────────
router.post('/cases/:caseId/followup', async (req, res) => {
  try {
    const { caseId } = req.params
    const { toEmail, message, adminName = 'IntegratedGov Admin' } = req.body

    if (!toEmail || !message) {
      return res.status(400).json({ error: 'toEmail and message are required' })
    }

    const transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST || 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    })

    const sentAt   = new Date().toISOString()
    const divider  = '─'.repeat(60)
    const emailBody = [
      `Follow-up on Your Complaint — Case ID: ${caseId}`,
      divider,
      '',
      message,
      '',
      divider,
      `Sent by: ${adminName} via IntegratedGov AI Platform`,
      `Case Reference: ${caseId}`,
      `Sent At: ${new Date(sentAt).toLocaleString('en-IN')}`,
      divider,
    ].join('\n')

    await transporter.sendMail({
      from:    `"IntegratedGov Admin" <${process.env.MAIL_USER}>`,
      to:      toEmail,
      subject: `Follow-up on Your Complaint [Case: ${caseId}]`,
      text:    emailBody,
    })

    // Write timeline event on the case
    const eventId = `EVT${Date.now()}`
    await dynamo.send(new PutCommand({
      TableName: TABLES.CASES,
      Item: {
        PK:          `CASE#${caseId}`,
        SK:          `EVENT#${eventId}`,
        eventId,
        description: `Admin follow-up email sent to ${toEmail}: "${message.slice(0, 120)}${message.length > 120 ? '…' : ''}"`,
        eventType:   'admin_followup',
        createdAt:   sentAt,
      },
    }))

    return res.json({ success: true, sentAt })
  } catch (err) {
    console.error('Admin followup error:', err)
    return res.status(500).json({ error: 'Failed to send follow-up: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/grievances  — all panchayat grievances
// ─────────────────────────────────────────────────────────────────────────────
router.get('/grievances', async (req, res) => {
  try {
    const result = await dynamo.send(new ScanCommand({
      TableName: TABLES.GRIEVANCES,
      FilterExpression: 'SK = :sk',
      ExpressionAttributeValues: { ':sk': 'METADATA' },
    }))
    const grievances = newestFirst(result.Items)
    return res.json({ grievances, total: grievances.length })
  } catch (err) {
    console.error('Admin /grievances error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/meetings  — all panchayat meetings (lightweight list)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/meetings', async (req, res) => {
  try {
    const result = await dynamo.send(new ScanCommand({ TableName: TABLES.MEETINGS }))
    const meetings = newestFirst(result.Items).map(meetingSummary)
    return res.json({ meetings, total: meetings.length })
  } catch (err) {
    console.error('Admin /meetings error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/meetings/:panchayatId/:sk  — full meeting detail incl. minutes
// ─────────────────────────────────────────────────────────────────────────────
router.get('/meetings/:panchayatId/:sk', async (req, res) => {
  try {
    const { GetCommand } = await import('@aws-sdk/lib-dynamodb')
    const result = await dynamo.send(new GetCommand({
      TableName: TABLES.MEETINGS,
      Key: {
        PK: `PANCHAYAT#${req.params.panchayatId}`,
        SK: decodeURIComponent(req.params.sk),
      },
    }))
    if (!result.Item) return res.status(404).json({ error: 'Meeting not found' })
    return res.json(result.Item)
  } catch (err) {
    console.error('Admin meeting detail error:', err)
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/budget  — all panchayat budget records
// ─────────────────────────────────────────────────────────────────────────────
router.get('/budget', async (req, res) => {
  try {
    const result = await dynamo.send(new ScanCommand({ TableName: TABLES.BUDGET }))
    const budgets = (result.Items || []).sort((a,b) => (b.updatedAt||'').localeCompare(a.updatedAt||''))
    return res.json({ budgets, total: budgets.length })
  } catch (err) {
    console.error('Admin /budget error:', err)
    return res.status(500).json({ error: err.message })
  }
})

export default router
