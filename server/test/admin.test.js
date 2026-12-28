import { test, after, before, mock } from 'node:test'
import assert from 'node:assert/strict'
import nodemailer from 'nodemailer'
import { call, put, get, tokenFor, TABLES, shutdown } from './helpers.js'

const citizen = tokenFor('bob@example.test')
const guest = tokenFor('guest_x', { isGuest: true })
const admin = tokenFor('owner@example.test', { role: 'admin' })
const demo = tokenFor('demo_x', { role: 'admin', demo: true })
const sent = []

before(async () => {
  mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (m) => { sent.push(m); return { messageId: 'fake' } },
  }))
  const now = new Date().toISOString()
  await put(TABLES.USERS, { PK: 'USER#real@example.test', SK: 'PROFILE', userId: 'real@example.test', name: 'REALDATA', email: 'real@example.test', phone: 'REALDATA', passwordHash: 'HASH' })
  await put(TABLES.CASES, { PK: 'CASE#R1', SK: 'METADATA', caseId: 'R1', userId: 'real@example.test', description: 'REALDATA', type: 'REALDATA', createdAt: now })
  await put(TABLES.GRIEVANCES, { PK: 'GRIEVANCE#R1', SK: 'METADATA', id: 'R1', panchayatId: 'p', subject: 'REALDATA', createdAt: now })
  await put(TABLES.MEETINGS, { PK: 'PANCHAYAT#default', SK: 'MEETING#2026-01-01#R1', meetingId: 'R1', panchayatId: 'default', location: 'REALDATA', minutes: 'REALDATA', createdAt: now })
  await put(TABLES.BUDGET, { PK: 'BUDGET#p', SK: 'YEAR#2026', panchayatId: 'REALDATA', year: 2026, allocations: [] })
  await put(TABLES.ALERTS, { PK: 'ALERT#1', SK: 'ALERT', panchayatId: 'p', message: 'REALDATA', resolved: false, createdAt: now })
})
after(shutdown)

const SK = encodeURIComponent('MEETING#2026-01-01#R1')
const reads = [
  '/api/admin/stats', '/api/admin/cases', '/api/admin/cases/R1', '/api/admin/grievances',
  '/api/admin/meetings', `/api/admin/meetings/default/${SK}`, '/api/admin/budget',
]
const routes = [
  ...reads.map((p) => ['GET', p]),
  ['POST', '/api/admin/cases/R1/followup', { toEmail: 'x@example.test', message: 'x' }],
]

for (const [method, path, body] of routes) {
  test(`admin route refuses outsiders: ${method} ${path}`, async () => {
    assert.equal((await call(method, path, { body })).status, 401)
    assert.equal((await call(method, path, { token: citizen, body })).status, 403)
    assert.equal((await call(method, path, { token: guest, body })).status, 403)
  })
}

for (const path of reads) {
  test(`a real admin still sees real data: ${path}`, async () => {
    const res = await call('GET', path, { token: admin })
    assert.equal(res.status, 200)
    assert.ok(res.text.includes('REALDATA'))
    assert.ok(!res.text.includes('HASH'))
  })
  test(`the public demo admin never sees real data: ${path}`, async () => {
    const res = await call('GET', path, { token: demo })
    assert.ok(!res.text.includes('REALDATA') && !res.text.includes('real@example.test'))
  })
}

test('the demo dashboard is filled with sample data and every detail opens', async () => {
  const read = async (p) => (await call('GET', p, { token: demo })).body
  const { stats, monthly, caseTypes, alerts } = await read('/api/admin/stats')
  const { cases } = await read('/api/admin/cases')
  assert.ok(cases.length >= 5)
  assert.equal(stats.totalCases, cases.length)
  assert.equal(monthly.length, 6)
  assert.ok(caseTypes.length && alerts.length)
  for (const c of cases) {
    const d = await read(`/api/admin/cases/${c.caseId}`)
    assert.equal(d.caseId, c.caseId)
    assert.match(d.user.email, /@example\.com$/)
  }
  const { meetings } = await read('/api/admin/meetings')
  assert.ok(meetings.length)
  for (const m of meetings) {
    const d = await read(`/api/admin/meetings/${m.panchayatId}/${encodeURIComponent(m.SK)}`)
    assert.ok(d.minutes)
  }
  assert.ok((await read('/api/admin/grievances')).grievances.length)
  assert.ok((await read('/api/admin/budget')).budgets.length)
})

test('the demo admin cannot send email or write to a case', async () => {
  const res = await call('POST', '/api/admin/cases/R1/followup', { token: demo, body: { toEmail: 'x@example.test', message: 'x' } })
  assert.equal(res.status, 403)
  assert.equal(sent.length, 0)
})

test('the demo admin has no admin rights anywhere else', async () => {
  const res = await call('POST', '/api/integration/analyze', { token: demo, body: { panchayatId: 'p' } })
  assert.equal(res.status, 403)
})

test('a real admin can still send a follow-up', async () => {
  const res = await call('POST', '/api/admin/cases/R1/followup', { token: admin, body: { toEmail: 'x@example.test', message: 'hi' } })
  assert.equal(res.status, 200)
  assert.equal(sent.length, 1)
})
