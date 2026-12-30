import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { call, put, tokenFor, TABLES, shutdown } from './helpers.js'

after(shutdown)

const seedUser = async (userId, password, role) => put(TABLES.USERS, {
  PK: `USER#${userId}`, SK: 'PROFILE', userId, email: userId, name: 'Seeded',
  role, passwordHash: await bcrypt.hash(password, 4),
})

test('guest entry needs only a name and returns a working token', async () => {
  const res = await call('POST', '/api/auth/guest', { body: { name: 'Ramesh', language: 'hi' } })
  assert.equal(res.status, 201)
  assert.equal(res.body.user.name, 'Ramesh')
  assert.equal(res.body.user.role, 'citizen')
  assert.equal(res.body.user.isGuest, true)

  const me = await call('GET', '/api/auth/me', { token: res.body.token })
  assert.equal(me.status, 200)
  assert.equal(me.body.user.userId, res.body.user.userId)
  assert.equal(me.body.user.isGuest, true)
})

test('guest entry works with no name at all', async () => {
  const res = await call('POST', '/api/auth/guest', { body: {} })
  assert.equal(res.status, 201)
  assert.equal(res.body.user.name, 'Guest User')
})

test('a guest cannot choose their own id or role', async () => {
  const res = await call('POST', '/api/auth/guest', {
    body: { name: 'X', userId: 'guest_1700000000000', role: 'admin' },
  })
  assert.notEqual(res.body.user.userId, 'guest_1700000000000')
  assert.equal(res.body.user.role, 'citizen')
})

test('every guest gets a different id', async () => {
  const a = await call('POST', '/api/auth/guest', { body: { name: 'Same' } })
  const b = await call('POST', '/api/auth/guest', { body: { name: 'Same' } })
  assert.notEqual(a.body.user.userId, b.body.user.userId)
})

test('signup, login and /me still work for a normal user', async () => {
  const creds = { name: 'Asha', email: 'asha@example.test', password: 'made-up-pw' }
  assert.equal((await call('POST', '/api/auth/signup', { body: creds })).status, 200)
  const login = await call('POST', '/api/auth/login', { body: { userId: creds.email, password: creds.password } })
  assert.equal(login.status, 200)
  assert.equal(login.body.user.userId, creds.email)
  const me = await call('GET', '/api/auth/me', { token: login.body.token })
  assert.equal(me.body.user.userId, creds.email)
})

test('signup only accepts an email address, so nobody can register as a guest id', async () => {
  const res = await call('POST', '/api/auth/signup', {
    body: { name: 'X', email: 'guest_1700000000000', password: 'made-up-pw' },
  })
  assert.equal(res.status, 400)
})

test('each login to a public demo account gets its own separate identity', async () => {
  await seedUser('admin@gmail.com', 'admin', 'admin')
  const login = () => call('POST', '/api/auth/login', { body: { userId: 'admin@gmail.com', password: 'admin' } })
  const [a, b] = [await login(), await login()]
  assert.equal(a.status, 200)
  assert.equal(a.body.user.role, 'admin')
  assert.equal(a.body.user.demo, true)
  assert.notEqual(a.body.user.userId, 'admin@gmail.com')
  assert.notEqual(a.body.user.userId, b.body.user.userId)
})

for (const [label, stored] of [['missing', undefined], ['different', 'admin']]) {
  test(`a demo login stays a demo when the id saved in its record is ${label}`, async () => {
    await put(TABLES.USERS, {
      PK: 'USER#sarpanch@demo.com', SK: 'PROFILE', userId: stored, name: 'Seeded',
      role: 'admin', passwordHash: await bcrypt.hash('made-up-pw', 4),
    })
    const res = await call('POST', '/api/auth/login', { body: { userId: 'sarpanch@demo.com', password: 'made-up-pw' } })
    assert.equal(res.status, 200)
    assert.equal(res.body.user.demo, true)
  })
}

test('demo-account tokens issued before this change stop working', async () => {
  const token = tokenFor('admin@gmail.com', { role: 'admin' })
  assert.equal((await call('GET', '/api/auth/me', { token })).status, 401)
  assert.equal((await call('GET', '/api/admin/cases', { token })).status, 401)
})

test('a real admin login is not treated as a demo', async () => {
  await seedUser('owner@example.test', 'made-up-pw', 'admin')
  const res = await call('POST', '/api/auth/login', { body: { userId: 'owner@example.test', password: 'made-up-pw' } })
  assert.equal(res.body.user.userId, 'owner@example.test')
  assert.equal(res.body.user.role, 'admin')
  assert.ok(!res.body.user.demo)
})
