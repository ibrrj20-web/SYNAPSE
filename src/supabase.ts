import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Replace with generated types only after approval and creation of the remote schema.
type Database = {
  public: {
    Tables: Record<never, never>
    Views: Record<never, never>
    Functions: Record<never, never>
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
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
  } catch {
    // An unsupported browser or failed SDK initialization must not block local work.
    return null
  }
}

let client: SynapseClient | null | undefined

// Deliberately unused by the local app. Construction never tests connectivity.
export function getSupabaseClient(): SynapseClient | null {
  if (client === undefined) client = createSupabaseClient({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  })
  return client
}
