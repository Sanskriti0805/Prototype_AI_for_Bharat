import { Router } from 'express'
import { ScanCommand } from '@aws-sdk/lib-dynamodb'
import { dynamo, TABLES } from '../config/dynamodb.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { requireOwnPanchayat } from '../lib/records.js'
import { analyzePanchayat } from '../lib/patterns.js'

const router = Router()
router.use(requireAuth)

/** POST /api/integration/analyze — run pattern detection for a panchayat (admin) */
router.post('/analyze', requireRole('admin'), async (req, res) => {
  try {
    return res.json(await analyzePanchayat(req.body.panchayatId))
  } catch (err) {
    return res.status(500).json({ error: 'Analysis failed' })
  }
})

/** GET /api/integration/alerts/:panchayatId */
router.get('/alerts/:panchayatId', requireOwnPanchayat, async (req, res) => {
  try {
    // TODO: replace with proper GSI query
    const result = await dynamo.send(new ScanCommand({ TableName: TABLES.ALERTS }))
    const alerts = (result.Items || []).filter(a => a.panchayatId === req.params.panchayatId && !a.resolved)
    return res.json({ alerts })
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch alerts' })
  }
})

export default router
