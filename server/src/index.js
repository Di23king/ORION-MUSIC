const corsOrigin = (request, env) => { const origin = request.headers.get('origin') || ''; return origin === 'null' || origin === 'file://' || origin === 'file:///' || origin === env.APP_ORIGIN ? origin : '' }
const json = (data, status = 200, origin = '') => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(origin ? { 'access-control-allow-origin': origin, 'vary': 'Origin' } : {}) } })
const bytes = value => new TextEncoder().encode(value)
const token = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '')
const digest = async value => {
  const hash = await crypto.subtle.digest('SHA-256', bytes(value))
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')
}
const passwordHash = async (password, salt) => {
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytes(salt), iterations: 210000, hash: 'SHA-256' }, key, 256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}
const body = async request => { try { return await request.json() } catch { return {} } }
const session = async (request, env) => {
  const header = request.headers.get('authorization') || ''
  if (!header.startsWith('Bearer ')) return null
  return env.DB.prepare('SELECT s.*, u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?')
    .bind(await digest(header.slice(7)), Date.now()).first()
}
const createSession = async (env, user, device) => {
  const raw = token()
  const time = Date.now()
  await env.DB.prepare('INSERT INTO sessions(id,user_id,device_name,token_hash,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?,?,?)')
    .bind(token(), user.id, String(device || 'Unknown device').slice(0, 100), await digest(raw), time, time + 2592000000, time).run()
  return json({ token: raw, user: { id: user.id, username: user.username } })
}
const register = async (request, env) => {
  const input = await body(request)
  if (typeof input.username !== 'string' || !/^[a-zA-Z0-9_]{3,32}$/.test(input.username) || typeof input.password !== 'string' || input.password.length < 8)
    return json({ error: 'Имя пользователя или пароль не подходят.' }, 400)
  const username = input.username.toLowerCase()
  if (await env.DB.prepare('SELECT id FROM users WHERE username=?').bind(username).first()) return json({ error: 'Имя пользователя уже занято.' }, 409)
  const user = { id: token(), username }
  const salt = token()
  await env.DB.prepare('INSERT INTO users(id,username,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .bind(user.id, username, await passwordHash(input.password, salt), salt, Date.now(), Date.now()).run()
  return createSession(env, user, input.deviceName)
}
const login = async (request, env) => {
  const input = await body(request)
  const user = await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(String(input.username || '').toLowerCase()).first()
  if (!user || typeof input.password !== 'string' || await passwordHash(input.password, user.password_salt) !== user.password_hash)
    return json({ error: 'Неверное имя пользователя или пароль.' }, 401)
  return createSession(env, user, input.deviceName)
}
export default { async fetch(request, env) {
  const origin = corsOrigin(request, env)
  try {
    const url = new URL(request.url)
  if (request.method === 'OPTIONS') { const origin = corsOrigin(request, env); return new Response(null, { headers: { ...(origin ? { 'access-control-allow-origin': origin, 'vary': 'Origin' } : {}), 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } }) }
  const origin = corsOrigin(request, env)
  if (url.pathname === '/api/auth/register' && request.method === 'POST') { const result = await register(request, env); return new Response(result.body, { status: result.status, headers: { ...Object.fromEntries(result.headers), ...(origin ? { 'access-control-allow-origin': origin, 'vary': 'Origin' } : {}) } }) }
  if (url.pathname === '/api/auth/login' && request.method === 'POST') { const result = await login(request, env); return new Response(result.body, { status: result.status, headers: { ...Object.fromEntries(result.headers), ...(origin ? { 'access-control-allow-origin': origin, 'vary': 'Origin' } : {}) } }) }
  if (url.pathname === '/api/auth/me' && request.method === 'GET') {
    const current = await session(request, env)
    return current ? json({ user: { id: current.user_id, username: current.username } }, 200, origin) : json({ error: 'Не авторизован.' }, 401, origin)
  }
    return json({ error: 'Not found' }, 404, origin)
  } catch (error) {
    return json({ error: 'Ошибка сервера: ' + String(error?.message || 'unknown').slice(0, 200) }, 500, origin)
  }
} }
