import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({mode}) => {
  // Validate before substitution so even a misconfigured secret stays out of client assets.
  const env = loadEnv(mode, '.', 'VITE_SUPABASE_')
  const url = env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '') ?? ''
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  const enabled = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
  return {
    envPrefix: [],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(enabled ? url : ''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(enabled ? key : '')
    },
    plugins: [react(), {
      name: 'auth-origin',
      transformIndexHtml: () => enabled ? [{tag:'meta',attrs:{name:'auth-origin',content:url}}] : []
    }],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{name:'renderer', test:/node_modules[\\/]react-dom[\\/]/}]
          }
        }
      }
    }
  }
})
