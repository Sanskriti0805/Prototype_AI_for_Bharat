import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { dynamo } from '../config/dynamodb.js'

/**
 * Load one record and make sure it belongs to the signed-in user.
 * Answers 404 or 403 itself and returns null when the caller must stop.
 */
export async function loadOwned(req, res, { table, pk, ownerField = 'userId' }) {
  const { Item } = await dynamo.send(new GetCommand({ TableName: table, Key: { PK: pk, SK: 'METADATA' } }))
  if (!Item) {
    res.status(404).json({ error: 'Record not found' })
    return null
  }
  if (Item[ownerField] !== req.user.userId) {
    res.status(403).json({ error: 'You do not have access to this record' })
    return null
  }
  return Item
}

/**
 * Middleware for /:panchayatId routes. Panchayat pages use the signed-in
 * user's own id as the panchayat id, so only that one is allowed.
 */
export function requireOwnPanchayat(req, res, next) {
  if (req.params.panchayatId !== req.user.userId) {
    return res.status(403).json({ error: 'You do not have access to this record' })
  }
  next()
}

/**
 * Save a new record under a random number, trying again if it is taken, so a
 * new record can never replace somebody else's.
 */
export async function putNew(table, makeItem, attempts = 5) {
  for (let i = 1; ; i++) {
    const Item = makeItem()
    try {
      await dynamo.send(new PutCommand({ TableName: table, Item, ConditionExpression: 'attribute_not_exists(PK)' }))
      return Item
    } catch (err) {
      if (err.name !== 'ConditionalCheckFailedException' || i >= attempts) throw err
    }
  }
}
