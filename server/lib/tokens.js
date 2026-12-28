import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'

/**
 * Accounts whose password is published (login page, README). Anyone can use
 * them, so a login never gets the account's own identity — see issueSession.
 */
const DEMO_ACCOUNTS = new Set(
  (process.env.DEMO_ACCOUNTS || 'admin@gmail.com,citizen@demo.com,sarpanch@demo.com')
    .split(',').map((s) => s.trim()).filter(Boolean)
)

export const isDemoAccount = (userId) => DEMO_ACCOUNTS.has(userId)

const sign = (claims, expiresIn) => jwt.sign(claims, process.env.JWT_SECRET, { expiresIn })

/**
 * Signed session for a user who has just proved who they are.
 * Public demo accounts get a fresh identity per login, marked `demo`, so that
 * visitors sharing the password never see what another visitor typed in.
 */
export function issueSession({ userId, name, role, panchayatId }) {
  const user = isDemoAccount(userId)
    ? { userId: `demo_${uuidv4()}`, name, role, demo: true }
    : { userId, name, role }
  return { token: sign({ ...user, panchayatId }, '7d'), user }
}

/**
 * Signed session for a no-password guest. The id is random and chosen here.
 * It lasts a year because the token is a guest's only key to their records.
 */
export function issueGuestSession({ name, language }) {
  const user = {
    userId: `guest_${uuidv4()}`,
    name: String(name || '').trim().slice(0, 80) || 'Guest User',
    role: 'citizen',
    language: String(language || 'hi').slice(0, 10),
    isGuest: true,
  }
  return { token: sign(user, '365d'), user }
}
