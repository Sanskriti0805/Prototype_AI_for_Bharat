import axios from 'axios'
import { API_BASE, attachToken, clearSession } from '@/lib/session'

// API Server (Node.js backend)
export const apiClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
})

// AI Service (Python backend)
export const aiClient = axios.create({
  baseURL: import.meta.env.VITE_AI_URL || 'http://localhost:8000',
  withCredentials: false,
})

apiClient.interceptors.request.use(attachToken)

// Interceptor for API client to handle auth errors
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Clear the session and redirect to login
      clearSession()
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export default apiClient
