/**
 * Test harness: runs the real Express app against a local in-memory DynamoDB
 * (dynalite). Nothing here talks to AWS — the endpoint is checked before use.
 */
import { once } from 'node:events'
import dynalite from 'dynalite'

const db = dynalite({ createTableMs: 0, deleteTableMs: 0 })
db.listen(0, '127.0.0.1')
await once(db, 'listening')

// Set before importing the app: dotenv never overrides variables that exist.
Object.assign(process.env, {
  AWS_ENDPOINT_URL_DYNAMODB: `http://127.0.0.1:${db.address().port}`,
  AWS_ENDPOINT_URL: 'http://127.0.0.1:9', // every other AWS service: nowhere
  AWS_REGION: 'local',
  AWS_ACCESS_KEY_ID: 'test',
  AWS_SECRET_ACCESS_KEY: 'test',
  JWT_SECRET: 'test-only-secret-that-is-long-enough-1234567890',
  MAIL_HOST: '127.0.0.1',
  MAIL_USER: 'test@example.test',
  MAIL_PASS: 'test',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  PORT: '0',
})

const { dynamo, TABLES } = await import('../config/dynamodb.js')
const endpoint = await dynamo.config.endpointProvider({
  ...(await endpointParams()),
})
if (endpoint.url.hostname !== '127.0.0.1') {
  throw new Error(`Tests must use the local database, got ${endpoint.url.hostname}`)
}

async function endpointParams() {
  const custom = await dynamo.config.endpoint?.()
  return {
    Region: 'local',
    Endpoint: custom ? `${custom.protocol}//${custom.hostname}:${custom.port}` : process.env.AWS_ENDPOINT_URL_DYNAMODB,
  }
}

const { CreateTableCommand } = await import('@aws-sdk/client-dynamodb')
const { PutCommand, GetCommand } = await import('@aws-sdk/lib-dynamodb')
await Promise.all(Object.values(TABLES).map((TableName) => dynamo.send(new CreateTableCommand({
  TableName,
  BillingMode: 'PAY_PER_REQUEST',
  KeySchema: [
    { AttributeName: 'PK', KeyType: 'HASH' },
    { AttributeName: 'SK', KeyType: 'RANGE' },
  ],
  AttributeDefinitions: [
    { AttributeName: 'PK', AttributeType: 'S' },
    { AttributeName: 'SK', AttributeType: 'S' },
  ],
}))))

// index.js exports nothing (see startup.test.js), so catch the server it starts.
const { default: express } = await import('express')
const { listen } = express.application
let server
express.application.listen = function (...args) {
  return (server = listen.apply(this, args))
}
export const entryPoint = await import('../index.js')
express.application.listen = listen
if (!server.listening) await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}`

const { default: jwt } = await import('jsonwebtoken')

export { dynamo, TABLES }

export const tokenFor = (userId, extra = {}) =>
  jwt.sign({ userId, role: 'citizen', name: 'Test User', ...extra }, process.env.JWT_SECRET, { expiresIn: '1h' })

export async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, text, body: text ? JSON.parse(text) : null }
}

export const put = (TableName, Item) => dynamo.send(new PutCommand({ TableName, Item }))
export const get = async (TableName, PK, SK = 'METADATA') =>
  (await dynamo.send(new GetCommand({ TableName, Key: { PK, SK } }))).Item

export async function shutdown() {
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  dynamo.destroy()
  await new Promise((r) => db.close(r))
}
