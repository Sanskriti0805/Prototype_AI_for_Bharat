import { createContext, useContext, useState, useEffect, useMemo } from 'react'
import axios from 'axios'
import { API_BASE, attachToken, clearSession, readSession, saveSession } from '@/lib/session'

const AuthContext = createContext(null)

/** Ask the server for a signed guest session: each one gets its own private id. */
async function startGuestSession(name, language) {
  const res = await axios.post(`${API_BASE}/api/auth/guest`, { name, language })
  const guest = { ...res.data.user, token: res.data.token }
  saveSession(guest)
  return guest
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // ── Axios interceptor: attach token to every request ──
  useEffect(() => {
    const reqInterceptor = axios.interceptors.request.use(attachToken)

    const resInterceptor = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        // Auto-logout on 401 (expired / invalid token)
        if (error.response?.status === 401 && !error.config?.url?.includes('/auth/')) {
          setUser(null)
          clearSession()
        }
        return Promise.reject(error)
      }
    )

    return () => {
      axios.interceptors.request.eject(reqInterceptor)
      axios.interceptors.response.eject(resInterceptor)
    }
  }, [])

  // ── On mount: validate saved session ──
  useEffect(() => {
    const verify = async () => {
      const saved = readSession()
      try {
        if (saved?.isGuest && !saved.token) {
          // Guest from before guests had tokens — give them one, keep their name
          setUser(await startGuestSession(saved.name, saved.language))
        } else if (saved?.token) {
          // Verify JWT with backend
          const res = await axios.get(`${API_BASE}/api/auth/me`)
          const verified = { ...res.data.user, token: saved.token }
          setUser(verified)
          saveSession(verified)
        } else {
          clearSession()
        }
      } catch (err) {
        if (err.response?.status === 401) {
          // Token expired or invalid
          clearSession()
        } else if (saved.token) {
          // Server unreachable: keep the session. For a guest the token is the
          // only way back to their cases, so it must not be thrown away.
          setUser(saved)
        }
      } finally {
        setLoading(false)
      }
    }

    verify()
  }, [])

  const login = async (email, password) => {
    try {
      const res = await axios.post(`${API_BASE}/api/auth/login`, { userId: email, password })
      const userData = { ...res.data.user, token: res.data.token }
      setUser(userData)
      saveSession(userData)
      return { success: true }
    } catch (err) {
      return { success: false, error: err.response?.data?.error || 'Login failed' }
    }
  }

  const signup = async (name, email, password, phone) => {
    try {
      const res = await axios.post(`${API_BASE}/api/auth/signup`, { name, email, password, phone })
      const userData = { ...res.data.user, token: res.data.token }
      setUser(userData)
      saveSession(userData)
      return { success: true }
    } catch (err) {
      return { success: false, error: err.response?.data?.error || 'Signup failed' }
    }
  }

  // Quick login — starts a guest session without password (for non-tech users)
  const quickLogin = async (name, language = 'hi') => {
    try {
      setUser(await startGuestSession(name, language))
      return { success: true }
    } catch (err) {
      return { success: false, error: err.response?.data?.error || 'Could not start. Please try again.' }
    }
  }

  // Google OAuth — redirect to server's Google auth endpoint
  const googleLogin = () => {
    window.location.href = `${API_BASE}/auth/google`
  }

  // Handle Google OAuth callback — called from the callback route component
  const handleGoogleCallback = (data) => {
    try {
      const { token, user: userData } = data
      const fullUser = { ...userData, token }
      setUser(fullUser)
      saveSession(fullUser)
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to process Google login' }
    }
  }

  const logout = () => {
    setUser(null)
    clearSession()
  }

  const value = useMemo(() => ({
    user,
    loading,
    isAuthenticated: !!user,
    login,
    signup,
    quickLogin,
    googleLogin,
    handleGoogleCallback,
    logout,
  }), [user, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
