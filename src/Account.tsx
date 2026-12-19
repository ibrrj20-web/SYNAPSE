import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SynapseClient } from './supabase'
import type { MemorySession } from './session'
import { SyncPanel } from './SyncPanel'
import './account.css'

// Remove one-time codes before loading the SDK. Never accept bearer tokens from a URL.
function readCallback() {
  const params = new URLSearchParams(location.search)
  const fragment = new URLSearchParams(location.hash.slice(1))
  if (!params.has('code') && !params.has('error') && !fragment.has('error') && !fragment.has('access_token')) return null
  history.replaceState(history.state, '', location.pathname)
  return params.get('code') || 'invalid'
}
export const initialCallback = readCallback()

const labels = { login:'Sign in', signup:'Create account', forgot:'Send reset link', reset:'Save password' }
type Mode = keyof typeof labels
const invalidLink = 'This link could not be verified. Request a new link and open it in the same browser.'
const unavailable = 'Account access is unavailable. You can continue working locally.'

function failure(code?: string) {
  switch (code) {
    case 'invalid_credentials': return 'Check your email and password.'
    case 'email_not_confirmed': return 'Confirm your email before signing in.'
    case 'weak_password': return 'Choose a stronger password.'
    case 'same_password': return 'Choose a different password.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'Please wait before trying again.'
    default: return 'Could not complete this request. Check your connection and try again.'
  }
}

export function Account({callback,close,memory}:{callback:string;close:()=>void;memory:MemorySession}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [auth,setAuth] = useState<SynapseClient['auth']>()
  const [user,setUser] = useState<User | null>(null)
  const [mode,setMode] = useState<Mode>('login')
  const [email,setEmail] = useState('')
  const [busy,setBusy] = useState(true)
  const [syncing,setSyncing] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')

  useEffect(()=>{
    const el = dialog.current!
    el.showModal()
    let active = true
    let unsubscribe: (()=>void) | undefined
    async function start() {
      const client = (await import('./supabase')).getSupabaseClient()
      if (!active) return
      if (!client) { setError(unavailable); return }
      const api = client.auth
      setAuth(api)
      const {data} = api.onAuthStateChange((event,session)=>{
        if (!active) return
        setUser(session?.user ?? null)
        if (event==='PASSWORD_RECOVERY') setMode('reset')
        if (event==='SIGNED_OUT' || event==='SIGNED_IN') {
          setMode('login')
          setEmail('')
        }
      })
      unsubscribe = ()=>data.subscription.unsubscribe()
      if (callback) {
        if (callback==='invalid' || (await api.exchangeCodeForSession(callback)).error) setError(invalidLink)
      } else {
        const {data,error} = await api.getSession()
        if (error) setError(failure(error.code))
        else setUser(data.session?.user ?? null)
      }
    }
    void start().catch(()=>setError(callback ? invalidLink : unavailable)).finally(()=>setBusy(false))
    return ()=>{ active=false; unsubscribe?.(); el.close() }
  },[callback])

  function switchMode(next: Mode) {
    setMode(next)
    setMessage('')
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!auth || busy) return
    const password = new FormData(event.currentTarget).get('password')?.toString() ?? ''
    const address = email.trim()
    const redirectTo = location.origin + location.pathname
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (user && mode!=='reset') {
        const {error} = await auth.signOut({scope:'local'})
        if (error) setError('Sign-out failed. Reconnect and try again.')
      } else if (mode==='reset' && user) {
        const {error} = await auth.updateUser({password})
        if (error) setError(failure(error.code))
        else { setMode('login'); setMessage('Password updated.') }
      } else if (mode==='forgot') {
        const {error} = await auth.resetPasswordForEmail(address,{redirectTo})
        if (error) setError(failure(error.code))
        else {
          setMode('login')
          setMessage('If an account exists, open the reset link in this browser.')
        }
      } else if (mode==='signup') {
        const {data,error} = await auth.signUp({email:address,password,options:{emailRedirectTo:redirectTo}})
        if (error) setError(failure(error.code))
        else if (!data.session) {
          setMode('login')
          setMessage('Check your email and open the confirmation link in this browser.')
        }
      } else if (mode==='login') {
        const {error} = await auth.signInWithPassword({email:address,password})
        if (error) setError(failure(error.code))
      }
    } catch { setError(failure()) }
    finally { setBusy(false) }
  }

  const profile = !!user && mode!=='reset'
  const title = profile ? 'Account' : mode==='forgot' ? 'Reset password' : mode==='reset' ? 'New password' : labels[mode]
  return <dialog className="account" ref={dialog} aria-labelledby="account-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!syncing) close()}}>
    <header><h2 id="account-title">{auth ? title : 'Account'}</h2>
      <button type="button" aria-label="Close account" disabled={syncing} onClick={close}>×</button>
    </header>
    <p>Signing in doesn’t upload your memory. Your local copy stays accessible to anyone using this browser profile.</p>
    {user && <p className="identity" dir="auto">{user.email}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {profile && <SyncPanel key={user.id} owner={user.id} memory={memory} busy={busy || syncing} working={setSyncing}/>}
    {auth && <form key={mode+(user?.id ?? '')} onSubmit={submit}>
      <fieldset disabled={busy || syncing}>
        {!user && <label>Email<input autoComplete="username" type="email" name="email" required
          value={email} onChange={e=>setEmail(e.target.value)}/></label>}
        {!profile && mode!=='forgot' && <label>{mode==='reset'?'New password':'Password'}
          <input type="password" required name="password" minLength={mode==='login'?1:8}
            autoComplete={mode==='login'?'current-password':'new-password'}/>
        </label>}
        <button className="primary">{profile?'Sign out':labels[mode]}</button>
        <div className="account-links">
          {profile ? <button type="button" onClick={()=>switchMode('reset')}>Change password</button>
            : mode==='login' ? <>
              <button type="button" onClick={()=>switchMode('signup')}>Create account</button>
              <button type="button" onClick={()=>switchMode('forgot')}>Forgot password?</button>
            </> : <button type="button" onClick={()=>switchMode('login')}>{user?'Cancel':'Back to sign in'}</button>}
        </div>
      </fieldset>
    </form>}
    {busy && <p role="status">Please wait…</p>}
  </dialog>
}
