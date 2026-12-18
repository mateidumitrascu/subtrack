import { supabase } from '../supabase'

const base = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'ApiError'
  }
}

interface Options extends RequestInit {
  authenticated?: boolean
  expectedUserId?: string
}

/** Uses only the currently signed-in user's access token, never a service key. */
export async function apiRequest<T>(path: string, options: Options = {}): Promise<T> {
  const { authenticated = true, expectedUserId, ...init } = options
  const headers = new Headers(init.headers)
  if (init.body != null) headers.set('Content-Type', 'application/json')
  if (authenticated) {
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session || (expectedUserId && data.session.user.id !== expectedUserId)) {
      throw new ApiError(401, 'Your session has changed or expired. Sign in again.')
    }
    headers.set('Authorization', 'Bearer ' + data.session.access_token)
  }
  const response = await fetch(base + path, { ...init, headers })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body
      ? String(body.error)
      : 'Request failed (' + response.status + ')'
    throw new ApiError(response.status, message)
  }
  if (body === null) throw new ApiError(response.status, 'Unexpected API response.')
  return body as T
}
