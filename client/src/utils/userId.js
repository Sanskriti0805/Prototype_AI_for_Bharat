import { readSession } from '@/lib/session'

/** The signed-in user's ID (guests included). The server checks it against the token. */
export function getUserId() {
  return readSession()?.userId || ''
}
