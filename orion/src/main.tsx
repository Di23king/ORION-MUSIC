import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { login, me, register, type AuthUser } from './auth'
import './auth.css'

function AuthGate() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  useEffect(() => { void me().then(setUser).finally(() => setLoading(false)) }, [])
  if (loading) return <div className="auth-page"><div className="auth-card">Проверяем сессию…</div></div>
  if (user) return <App />
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    try {
      const current = mode === 'login'
        ? await login(username, password)
        : await register(username, password)
      setUser(current)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось выполнить вход.')
    }
  }
  return <div className="auth-page">
    <form className="auth-card" onSubmit={submit}>
      <div className="auth-logo">ORION MUSIC</div>
      <h1>{mode === 'login' ? 'Вход в аккаунт' : 'Создание аккаунта'}</h1>
      <p>{mode === 'login' ? 'Синхронизируй плейлисты и настройки.' : 'Имя пользователя и пароль для твоего профиля.'}</p>
      <label>Имя пользователя<input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required minLength={3} maxLength={32} /></label>
      <label>Пароль<input value={password} onChange={event => setPassword(event.target.value)} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} /></label>
      {error && <div className="auth-error">{error}</div>}
      <button className="auth-primary" type="submit">{mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
      <button className="auth-link" type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
        {mode === 'login' ? 'Создать новый аккаунт' : 'У меня уже есть аккаунт'}
      </button>
      <button className="auth-guest" type="button" onClick={() => setUser({ id: 'guest', username: 'guest' })}>Продолжить без входа</button>
    </form>
  </div>
}

createRoot(document.getElementById('root')!).render(<AuthGate />)
