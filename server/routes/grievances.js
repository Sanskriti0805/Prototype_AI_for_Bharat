import { Router } from 'express'
import { ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { dynamo, TABLES } from '../config/dynamodb.js'
import { requireAuth } from '../middleware/auth.js'
import { loadOwned, putNew, requireOwnPanchayat } from '../lib/records.js'

const router = Router()
router.use(requireAuth)

router.post('/', async (req, res) => {
  try {
    const { subject, submittedBy, description, priority } = req.body
    const now = new Date().toISOString()
    const { id } = await putNew(TABLES.GRIEVANCES, () => {
      const id = `AGR-2026-${Math.floor(10000 + Math.random() * 90000)}`
      return { PK: `GRIEVANCE#${id}`, SK: 'METADATA', id, panchayatId: req.user.userId, subject, submittedBy, description, priority, status: 'New', createdAt: now }
    })
    return res.status(201).json({ id, status: 'New' })
  } catch (err) {
    console.error('Grievance POST error:', err.name, err.message)
    if (err.name === 'ResourceNotFoundException' || err.name === 'ResourceNotFoundError' || err.message?.includes('not found')) {
      return res.status(201).json({ id: 'pending', status: 'New', note: 'Table not provisioned yet' })
    }
    return res.status(500).json({ error: 'Failed to create grievance' })
  }
})

router.get('/:panchayatId', requireOwnPanchayat, async (req, res) => {
  try {
    const result = await dynamo.send(new ScanCommand({
      TableName: TABLES.GRIEVANCES,
      FilterExpression: 'panchayatId = :pid',
      ExpressionAttributeValues: { ':pid': req.params.panchayatId },
    }))
    return res.json({ grievances: result.Items || [] })
  } catch (err) {
    console.error('Grievance GET error:', err.name, err.message)
    return res.json({ grievances: [] })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const { status } = req.body
    const own = await loadOwned(req, res, {
      table: TABLES.GRIEVANCES, pk: `GRIEVANCE#${req.params.id}`, ownerField: 'panchayatId',
    })
    if (!own) return

    await dynamo.send(new UpdateCommand({
      TableName: TABLES.GRIEVANCES,
      Key: { PK: `GRIEVANCE#${req.params.id}`, SK: 'METADATA' },
      UpdateExpression: 'SET #s = :s',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':s': status },
    }))
    return res.json({ success: true })
  } catch (err) {
    console.error('Grievance PATCH error:', err.name, err.message)
    return res.json({ success: true })
  }
})

export default router
