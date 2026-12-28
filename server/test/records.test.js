import { test, after, before, mock } from 'node:test'
import assert from 'node:assert/strict'
import nodemailer from 'nodemailer'
import { call, put, get, tokenFor, TABLES, shutdown } from './helpers.js'

const alice = tokenFor('alice@example.test')
const bob = tokenFor('bob@example.test')
const sent = []

before(async () => {
  mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (m) => { sent.push(m); return { messageId: 'fake' } },
  }))
  await put(TABLES.CASES, { PK: 'CASE#A1', SK: 'METADATA', caseId: 'A1', userId: 'alice@example.test', status: 'Filed', description: 'alice-private' })
  await put(TABLES.CASES, { PK: 'DOC#D1', SK: 'METADATA', docId: 'D1', userId: 'alice@example.test', fileName: 'a.pdf', documentText: 'alice-private' })
  await put(TABLES.GRIEVANCES, { PK: 'GRIEVANCE#G1', SK: 'METADATA', id: 'G1', panchayatId: 'alice@example.test', subject: 'alice-private', status: 'New' })
  await put(TABLES.BUDGET, { PK: 'BUDGET#alice@example.test', SK: 'YEAR#2026', panchayatId: 'alice@example.test', year: 2026, allocations: ['alice-private'] })
  await put(TABLES.MEETINGS, { PK: 'PANCHAYAT#alice@example.test', SK: 'MEETING#2026-01-01#M1', meetingId: 'M1', panchayatId: 'alice@example.test', minutes: 'alice-private' })
  await put(TABLES.MEETINGS, { PK: 'PANCHAYAT#default', SK: 'MEETING#2026-01-01#OLD', meetingId: 'OLD', panchayatId: 'default', minutes: 'old-shared' })
  await put(TABLES.ALERTS, { PK: 'ALERT#1', SK: 'ALERT', panchayatId: 'alice@example.test', message: 'alice-private', resolved: false })
})
after(shutdown)

const A = encodeURIComponent('alice@example.test')
const M1 = encodeURIComponent('MEETING#2026-01-01#M1')

// [method, path, body] — every route that reads or writes user records.
const aliceRecords = [
  ['GET', '/api/cases/A1'],
  ['PATCH', '/api/cases/A1/status', { status: 'Resolved' }],
  ['POST', '/api/cases/A1/timeline', { description: 'x' }],
  ['POST', '/api/cases/A1/dispatch-email', { respondentEmail: 'x@example.test', noticeText: 'x' }],
  ['GET', '/api/documents/D1'],
  ['PUT', '/api/documents/D1', { chatMessages: [] }],
  ['DELETE', '/api/documents/D1'],
  ['GET', `/api/grievances/${A}`],
  ['PATCH', '/api/grievances/G1', { status: 'Closed' }],
  ['GET', `/api/budget/${A}?year=2026`],
  ['GET', `/api/budget/${A}/history`],
  ['GET', `/api/meetings/${A}/${M1}`],
  ['DELETE', `/api/meetings/${A}/${M1}`],
  ['POST', '/api/ecourts/file', { caseId: 'A1' }],
  ['GET', `/api/integration/alerts/${A}`],
]
const ownCollections = [
  ['GET', '/api/cases'],
  ['POST', '/api/cases', { type: 'x' }],
  ['GET', '/api/documents'],
  ['POST', '/api/documents', { fileName: 'x' }],
  ['POST', '/api/grievances', { subject: 'x' }],
  ['POST', '/api/budget', { year: 2026, allocations: [] }],
  ['GET', '/api/meetings'],
  ['POST', '/api/meetings', { minutes: {} }],
  ['POST', '/api/voice/transcribe'],
  ['POST', '/api/integration/analyze', { panchayatId: 'generic' }],
]

for (const [method, path, body] of [...aliceRecords, ...ownCollections]) {
  test(`no token → 401: ${method} ${path}`, async () => {
    assert.equal((await call(method, path, { body })).status, 401)
  })
}

test('a made-up token gets 401', async () => {
  assert.equal((await call('GET', '/api/cases', { token: 'a.b.c' })).status, 401)
})

for (const [method, path, body] of aliceRecords) {
  test(`someone else's record → 403: ${method} ${path}`, async () => {
    const res = await call(method, path, { token: bob, body })
    assert.equal(res.status, 403)
    assert.ok(!res.text.includes('alice-private'))
  })
}

test('refused requests changed nothing and sent no email', async () => {
  assert.equal((await get(TABLES.CASES, 'CASE#A1')).status, 'Filed')
  assert.equal(await get(TABLES.CASES, 'CASE#A1', 'ECOURT'), undefined)
  assert.ok(await get(TABLES.CASES, 'DOC#D1'))
  assert.equal((await get(TABLES.GRIEVANCES, 'GRIEVANCE#G1')).status, 'New')
  assert.ok(await get(TABLES.MEETINGS, 'PANCHAYAT#alice@example.test', 'MEETING#2026-01-01#M1'))
  assert.equal(sent.length, 0)
})

test('asking for another user by id in the query never returns their records', async () => {
  for (const path of [`/api/cases?userId=${A}`, `/api/cases/${A}?userId=${A}`, `/api/documents?userId=${A}`, `/api/meetings?panchayatId=${A}`]) {
    const res = await call('GET', path, { token: bob })
    assert.ok(!res.text.includes('A1') && !res.text.includes('D1') && !res.text.includes('M1'), path)
  }
})

test('records are saved under the signed-in user, whatever the request claims', async () => {
  const c = await call('POST', '/api/cases', { token: bob, body: { userId: 'alice@example.test', type: 'x' } })
  assert.equal((await get(TABLES.CASES, `CASE#${c.body.caseId}`)).userId, 'bob@example.test')
  const d = await call('POST', '/api/documents', { token: bob, body: { userId: 'alice@example.test', fileName: 'x' } })
  assert.equal((await get(TABLES.CASES, `DOC#${d.body.docId}`)).userId, 'bob@example.test')
  const g = await call('POST', '/api/grievances', { token: bob, body: { panchayatId: 'alice@example.test', subject: 'x' } })
  assert.equal((await get(TABLES.GRIEVANCES, `GRIEVANCE#${g.body.id}`)).panchayatId, 'bob@example.test')
  await call('POST', '/api/budget', { token: bob, body: { panchayatId: 'alice@example.test', year: 2026, allocations: ['bob'] } })
  assert.deepEqual((await get(TABLES.BUDGET, 'BUDGET#alice@example.test', 'YEAR#2026')).allocations, ['alice-private'])
  await call('POST', '/api/meetings', { token: bob, body: { panchayatId: 'alice@example.test', minutes: { by: 'bob' } } })
  const aliceMeetings = await call('GET', '/api/meetings', { token: alice })
  assert.deepEqual(aliceMeetings.body.meetings.map((m) => m.meetingId), ['M1'])
})

test('meetings saved in the old shared space are not open to every user', async () => {
  const sk = encodeURIComponent('MEETING#2026-01-01#OLD')
  assert.equal((await call('GET', `/api/meetings/default/${sk}`, { token: bob })).status, 403)
  assert.equal((await call('DELETE', `/api/meetings/default/${sk}`, { token: bob })).status, 403)
})

test('a citizen cannot trigger platform-wide analysis', async () => {
  const res = await call('POST', '/api/integration/analyze', { token: bob, body: { panchayatId: 'generic' } })
  assert.equal(res.status, 403)
})

test('a missing record is 404, not created by an update', async () => {
  assert.equal((await call('PATCH', '/api/cases/NOPE/status', { token: bob, body: { status: 'x' } })).status, 404)
  assert.equal(await get(TABLES.CASES, 'CASE#NOPE'), undefined)
  assert.equal((await call('PUT', '/api/documents/NOPE', { token: bob, body: { chatMessages: [] } })).status, 404)
})

test('new records never overwrite an existing one with the same number', async () => {
  await put(TABLES.CASES, { PK: 'CASE#LC-2026-10000', SK: 'METADATA', caseId: 'LC-2026-10000', userId: 'alice@example.test' })
  await put(TABLES.GRIEVANCES, { PK: 'GRIEVANCE#AGR-2026-10000', SK: 'METADATA', id: 'AGR-2026-10000', panchayatId: 'alice@example.test' })
  const real = Math.random
  for (const [path, table, pk, owner] of [
    ['/api/cases', TABLES.CASES, 'CASE#LC-2026-10000', 'userId'],
    ['/api/grievances', TABLES.GRIEVANCES, 'GRIEVANCE#AGR-2026-10000', 'panchayatId'],
  ]) {
    let first = true
    const m = mock.method(Math, 'random', () => (first ? ((first = false), 0) : real()))
    const res = await call('POST', path, { token: bob, body: { type: 'x', subject: 'x' } })
    m.mock.restore()
    assert.equal(res.status, 201)
    assert.equal((await get(table, pk))[owner], 'alice@example.test')
  }
})

test('the full guest flow works, and two guests cannot see each other', async () => {
  const guest = async (name) => (await call('POST', '/api/auth/guest', { body: { name } })).body.token
  const [g1, g2] = [await guest('One'), await guest('Two')]

  const filed = await call('POST', '/api/cases', { token: g1, body: { type: 'wage', description: 'made up', panchayatId: 'generic' } })
  assert.equal(filed.status, 201)
  const id = filed.body.caseId
  assert.equal((await call('GET', `/api/cases/${id}`, { token: g1 })).body.description, 'made up')
  assert.deepEqual((await call('GET', '/api/cases', { token: g1 })).body.cases.map((c) => c.caseId), [id])

  assert.equal((await call('GET', `/api/cases/${id}`, { token: g2 })).status, 403)
  assert.deepEqual((await call('GET', '/api/cases', { token: g2 })).body.cases, [])

  const mailed = await call('POST', `/api/cases/${id}/dispatch-email`, { token: g1, body: { respondentEmails: ['x@example.test'], noticeText: 'hello' } })
  assert.equal(mailed.status, 200)
  assert.equal(sent.length, 1)
  assert.equal((await get(TABLES.CASES, `CASE#${id}`)).status, 'In Progress')
})

test('an owner can use every one of their own records', async () => {
  const ok = async (method, path, body) => {
    const res = await call(method, path, { token: alice, body })
    assert.ok(res.status < 300, `${method} ${path} → ${res.status} ${res.text}`)
    return res.body
  }
  await ok('PATCH', '/api/cases/A1/status', { status: 'Resolved' })
  await ok('POST', '/api/cases/A1/timeline', { description: 'x' })
  await ok('POST', '/api/ecourts/file', { caseId: 'A1' })
  assert.deepEqual((await ok('GET', '/api/documents')).documents.map((d) => d.docId), ['D1'])
  await ok('PUT', '/api/documents/D1', { chatMessages: ['hi'] })
  assert.deepEqual((await ok('GET', '/api/documents/D1')).chatMessages, ['hi'])
  await ok('DELETE', '/api/documents/D1')
  assert.ok((await ok('GET', `/api/grievances/${A}`)).grievances.some((g) => g.id === 'G1'))
  await ok('PATCH', '/api/grievances/G1', { status: 'Closed' })
  assert.equal((await get(TABLES.GRIEVANCES, 'GRIEVANCE#G1')).status, 'Closed')
  assert.deepEqual((await ok('GET', `/api/budget/${A}?year=2026`)).allocations, ['alice-private'])
  assert.equal((await ok('GET', `/api/budget/${A}/history`)).budgets.length, 1)
  assert.equal((await ok('GET', `/api/meetings/${A}/${M1}`)).minutes, 'alice-private')
  await ok('DELETE', `/api/meetings/${A}/${M1}`)
  assert.equal((await ok('GET', `/api/integration/alerts/${A}`)).alerts.length, 1)
})

test('schemes and health stay public', async () => {
  assert.equal((await call('GET', '/api/schemes')).status, 200)
  assert.equal((await call('GET', '/api/health')).status, 200)
})
