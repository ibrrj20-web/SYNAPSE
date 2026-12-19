import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// The client has no table access. Only the owner-scoped snapshot RPC is exposed.
type Database = {
  public: {
    Tables: Record<never, never>
    Views: Record<never, never>
    Functions: {
      asb_sync: {
        Args:{expected_owner:string; expected_revision:string|null; proposed:Record<string,unknown>|null}
        Returns:{owner:string; revision:string|null; changedAt:string|null; payload:unknown}
      }
    }
  }
}

type Environment = {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

export type SynapseClient = SupabaseClient<Database>

export function createSupabaseClient(env: Environment): SynapseClient | null {
  const url = env.VITE_SUPABASE_URL?.trim()
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  // Only hosted Supabase project origins and modern publishable keys are supported.
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) ||
      !key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return null

  try {
    return createClient<Database>(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, flowType: 'pkce', detectSessionInUrl: false }
    })
  } catch {
    // An unsupported browser or failed SDK initialization must not block local work.
    return null
  }
}

let client: SynapseClient | null | undefined
export function projectOrigin() {
  return import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/,'')
}

// Loaded only when Account opens or a verification link returns.
export function getSupabaseClient(): SynapseClient | null {
  if (client === undefined) client = createSupabaseClient({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  })
  return client
}
