import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb'
import { dynamo, TABLES } from '../config/dynamodb.js'

const MGNREGA_THRESHOLD = 5

/** Scan recent cases for a panchayat, fire an alert if the MGNREGA threshold is crossed. */
export async function analyzePanchayat(panchayatId) {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()

  // TODO: real GSI filter by panchayatId + createdAt
  const result = await dynamo.send(new ScanCommand({ TableName: TABLES.CASES }))
  const cases = (result.Items || []).filter(
    c => c.panchayatId === panchayatId && c.createdAt > thirtyDaysAgo
  )

  const mgnregaCases = cases.filter(c => c.type === 'MGNREGA Wage Dispute')
  const alertFired = mgnregaCases.length >= MGNREGA_THRESHOLD

  if (alertFired) {
    await dynamo.send(new PutCommand({
      TableName: TABLES.ALERTS,
      Item: {
        PK: `ALERT#${panchayatId}#MGNREGA#${Date.now()}`,
        SK: 'ALERT',
        panchayatId,
        type: 'MGNREGA_PATTERN',
        count: mgnregaCases.length,
        message: `${mgnregaCases.length} MGNREGA wage complaints detected this month. Consider escalating to BDO for payment release.`,
        severity: 'warning',
        createdAt: new Date().toISOString(),
        resolved: false,
      },
    }))
  }

  return { analyzed: cases.length, mgnregaCount: mgnregaCases.length, alertFired }
}
