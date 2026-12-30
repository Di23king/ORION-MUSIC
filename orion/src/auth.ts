const API = 'https://orion-music-api.orion-music-di23king.workers.dev'
const TOKEN_KEY = 'orion.auth.token'

export type AuthUser = { id: string; username: string }
export type AuthResult = { token: string; user: AuthUser }

function token() {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

async function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json')
  const current = path === '/api/auth/me' ? token() : ''
  if (current) headers.set('authorization', 'Bearer ' + current)
  const response = window.orion?.authRequest
    ? await window.orion.authRequest(path, {
        method: init.method || 'GET',
        body: init.body as string | undefined,
        authorization: current,
      })
    : await fetch(API + path, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
  const data = 'data' in response ? response.data : await response.json().catch(() => ({}))
  if (response.status === 401 && current && current === token()) logout()
  if (response.status < 200 || response.status >= 300)
    throw Error(data?.error || 'Сервер авторизации недоступен.')
  if (!data?.user?.id || !data.user.username || (!current && !data.token))
    throw Error('Неполный ответ сервера авторизации.')
  return data
}

export async function register(username: string, password: string, deviceName = 'Windows') {
  const result = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, deviceName }),
  }) as AuthResult
  localStorage.setItem(TOKEN_KEY, result.token)
  return result.user
}

export async function login(username: string, password: string, deviceName = 'Windows') {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, deviceName }),
  }) as AuthResult
  localStorage.setItem(TOKEN_KEY, result.token)
  return result.user
}

export async function me(): Promise<AuthUser | null> {
  if (!token()) return null
  try {
    const result = await request('/api/auth/me')
    return result.user as AuthUser
  } catch {
    return null
  }
}

export function logout() {
  localStorage.removeItem(TOKEN_KEY)
}

export function hasSession() {
  return !!token()
}
