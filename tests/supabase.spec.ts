import { test, expect } from '@playwright/test'
import { createServer } from 'vite'
import { readFile, readdir } from 'node:fs/promises'
import { createSupabaseClient } from '../src/supabase'
import { read } from './db'

const url = 'https://exampleproject.supabase.co'
const key = 'sb_publishable_test-only_123'

test('missing, malformed and privileged configuration is disabled', () => {
  expect(createSupabaseClient({})).toBeNull()
  for (const invalid of [undefined, '', 'http://exampleproject.supabase.co', url+'/rest/v1',
    url+'@example.org', url+'.example.org', 'https://example.org']) {
    expect(createSupabaseClient({VITE_SUPABASE_URL:invalid,VITE_SUPABASE_PUBLISHABLE_KEY:key})).toBeNull()
  }
  for (const invalid of [undefined, '', 'sb_secret_invalid', 'eyJ.test.invalid', 'sb_publishable_', 'example password']) {
    expect(createSupabaseClient({VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:invalid})).toBeNull()
  }
})

test('Vite client constructs once with synthetic credentials and no auth or network side effects', async ({page})=>{
  test.setTimeout(60000)
  const server=await createServer({
    configFile:false, envDir:false, cacheDir:'node_modules/.vite-client-test',
    server:{host:'127.0.0.1',port:5199,strictPort:true,hmr:false},
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify(key)
    }
  })
  try {
    await server.listen()
    const origin='http://127.0.0.1:5199'
    const external:string[]=[]
    await page.route('**/*',route=>{
      const request=new URL(route.request().url())
      if(request.origin===origin) return route.continue()
      external.push(request.origin)
      return route.abort()
    })
    await page.goto(origin+'/icon.svg')
    const state=await page.evaluate(async()=>{
      const path='/src/supabase.ts'
      const {getSupabaseClient}=await import(path)
      const client=getSupabaseClient()
      const session=await client.auth.getSession()
      return {same:client===getSupabaseClient(),session:session.data.session,keys:Object.keys(localStorage)}
    })
    expect(state).toEqual({same:true,session:null,keys:[]})
    expect(external).toEqual([])
  } finally {await server.close()}
})

test('production shell isolates public Auth config and persists offline without remote requests', async ({page,context})=>{
  for(const file of await readdir('dist/assets')) {
    if(file.endsWith('.js')) {
      const source=await readFile('dist/assets/'+file,'utf8')
      // The SDK itself contains the literal key prefixes.
      expect(/sb_secret_[a-zA-Z0-9_-]+|service_role_key/i.test(source)).toBe(false)
      if(!file.startsWith('supabase-')) expect(/sb_publishable_|\.supabase\.co|VITE_SUPABASE_/.test(source)).toBe(false)
    }
  }
  const external:string[]=[]
  // Serve the compiled HTML verbatim for both navigation and worker installation.
  // Local antivirus can inject its own script into HTTP responses on this host.
  const html=await readFile('dist/index.html')
  const origin='http://127.0.0.1:4173'
  let offline=false
  context.on('request',request=>{
    const url=new URL(request.url())
    if(url.protocol.startsWith('http') && url.origin!==origin) external.push(url.origin)
  })
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin || offline) return route.abort()
    if(url.pathname==='/' || url.pathname==='/index.html') {
      return route.fulfill({body:html,contentType:'text/html; charset=utf-8'})
    }
    return route.continue()
  })
  await page.goto('/')
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
  offline=true
  await context.setOffline(true)
  await page.reload()
  await page.locator('.seed button').click()
  await page.getByRole('textbox').fill('محلي Offline')
  await page.getByRole('button',{name:'Create'}).click()
  await expect(page.locator('.body')).toHaveText('محلي Offline')
  const snapshot=await read(page)
  expect(snapshot.neurons).toHaveLength(1)
  await page.reload()
  expect(await read(page)).toEqual(snapshot)
  expect(external).toEqual([])
})
