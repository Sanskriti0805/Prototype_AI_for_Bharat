/** The signed-in session (user + token) kept in this browser. */
const KEY = 'intgov_user'

export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export function readSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null
  } catch {
    return null
  }
}

export const saveSession = (session) => localStorage.setItem(KEY, JSON.stringify(session))
export const clearSession = () => localStorage.removeItem(KEY)

/** Axios request interceptor: sends the token to our API server and nowhere else. */
export function attachToken(config) {
  const token = readSession()?.token
  const url = `${config.baseURL || ''}${config.url || ''}`
  if (token && url.startsWith(`${API_BASE}/`) && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}
