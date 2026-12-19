import { test, expect, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { readFile } from 'node:fs/promises'
import { saved, points, read } from './db'

const origin='http://127.0.0.1:5217'
const project='https://exampleproject.supabase.co'
let server:ViteDevServer
test.use({serviceWorkers:'block'})
test.beforeAll(async()=>{
  server=await createServer({
    configFile:false,envDir:false,cacheDir:'node_modules/.vite-auth-test',
    server:{host:'127.0.0.1',port:5217,strictPort:true,hmr:false},
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(project),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('sb_publishable_test-only_123')
    }
  })
  await server.listen()
})
test.afterAll(async()=>{await server?.close()})

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const email='one@example.invalid'
const password='only-a-test-pass'
async function mock(page:Page,exchange?:(body:any)=>any){
  const paths:string[]=[]
  const unexpected:string[]=[]
  // Serve the original HTML to exclude host antivirus script injection.
  const html=await readFile('index.html')
  let id=email
  await page.route('**/*',async route=>{
    const request=route.request()
    const url=new URL(request.url())
    if(url.origin===origin && url.pathname==='/') return route.fulfill({body:html,contentType:'text/html; charset=utf-8'})
    if(url.origin===origin) return route.continue()
    if(exchange && url.origin===project && url.pathname==='/rest/v1/rpc/asb_sync'){
      expect(request.headers().authorization).toBe('Bearer mock-access')
      return route.fulfill(await exchange(request.postDataJSON()))
    }
    if(url.origin!==project || !url.pathname.startsWith('/auth/v1/') || request.postData()?.includes('LOCAL_ONLY')){
      unexpected.push(url.pathname)
      return route.abort()
    }
    const path=url.pathname.slice('/auth/v1/'.length)
    paths.push(path)
    const data=request.postDataJSON() ?? {}
    if(data.email) id=data.email
    const user={id,email:id,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}
    if(path==='logout') return route.fulfill({status:204})
    if(path==='signup'||path==='recover'){
      expect(data.code_challenge_method).toBe('s256')
      expect(url.searchParams.get('redirect_to')).toBe(origin+'/')
      return route.fulfill({json:path==='signup'?user:{}})
    }
    if(path==='token'){
      if(data.password==='incorrect')return route.fulfill({status:400,json:{error_code:'invalid_credentials',message:'invalid'}})
      if(url.searchParams.get('grant_type')==='pkce') expect(data.code_verifier).toBeTruthy()
      return route.fulfill({json:{user,access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,token_type:'bearer'}})
    }
    if(path==='user' && request.method()==='PUT')expect(data.password).toBe(password)
    return route.fulfill({json:user})
  })
  await page.goto(origin)
  return {paths,unexpected}
}

test('optional sign-in, persistence and account changes leave local knowledge and backups untouched',async({page})=>{
  const {paths,unexpected}=await mock(page)
  await page.locator('.seed button').click()
  await page.getByRole('textbox').fill('LOCAL_ONLY')
  await button(page,'Create').click()
  await expect(page.locator('.body')).toHaveText('LOCAL_ONLY')
  const raw=await saved(page), backups=await points(page)
  expect(paths).toEqual([])
  await button(page,'Account').click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password',{exact:true}).fill('incorrect')
  await button(page,'Sign in').click()
  await expect(page.getByRole('alert')).toContainText('Check your email')
  await page.getByLabel('Password',{exact:true}).fill(password)
  await button(page,'Sign in').click()
  await expect(page.getByText(email)).toBeVisible()
  await page.reload()
  await button(page,'Account').click()
  await expect(page.getByText(email)).toBeVisible()
  await button(page,'Sign out').click()
  await page.getByLabel('Email').fill('two@example.invalid')
  await page.getByLabel('Password',{exact:true}).fill(password)
  await button(page,'Sign in').click()
  await expect(page.getByText('two@example.invalid')).toBeVisible()
  await button(page,'Sign out').click()
  await expect(button(page,'Sign in')).toBeVisible()
  await page.reload()
  await button(page,'Account').click()
  await expect(button(page,'Sign in')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(await saved(page)).toEqual(raw)
  expect(await points(page)).toEqual(backups)
  expect(unexpected).toEqual([])
  expect(paths.filter(p=>p==='logout')).toHaveLength(2)
})

test('signup and recovery email links use PKCE and clear the callback URL',async({page})=>{
  const {paths,unexpected}=await mock(page)
  await button(page,'Account').click()
  await button(page,'Create account').click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await button(page,'Create account').click()
  await expect(page.getByText(/Check your email and open/)).toBeVisible()
  await page.goto(origin+'/?code=confirmation')
  await expect(page.getByText(email)).toBeVisible()
  await button(page,'Sign out').click()
  await button(page,'Forgot password?').click()
  await page.getByLabel('Email').fill(email)
  await button(page,'Send reset link').click()
  await expect(page.getByText(/If an account exists/)).toBeVisible()
  await page.goto(origin+'/?code=recovery')
  await expect(button(page,'Save password')).toBeVisible()
  expect(page.url()).toBe(origin+'/')
  await page.locator('input[type=password]').fill(password)
  await button(page,'Save password').click()
  await expect(page.getByText('Password updated.')).toBeVisible()
  expect(paths).toContain('user')
  expect(unexpected).toEqual([])
})

test('invalid recovery links and offline accounts leave the mobile canvas accessible',async({page})=>{
  await page.setViewportSize({width:320,height:600})
  const {paths}=await mock(page)
  await page.goto(origin+'/?code=expired')
  await expect(page.getByRole('alert')).toContainText('could not be verified')
  await button(page,'Close account').click()
  await expect(page.locator('.dock')).toBeInViewport({ratio:1})
  await page.context().setOffline(true)
  await button(page,'Account').click()
  await button(page,'Close account').click()
  await page.locator('.seed button').click()
  await expect(button(page,'Create')).toBeVisible()
  expect(paths).toEqual([])
})

test('opt-in device sync preserves offline edits, detects conflicts and blocks account switching',async({page,browser})=>{
  test.setTimeout(70000)
  const other=await browser.newContext({serviceWorkers:'block'})
  const second=await other.newPage()
  let serverCopy:any={owner:email,revision:null,payload:null,changedAt:null}
  let writes=0
  function exchange({expected_owner,expected_revision,proposed}:any){
    expect(expected_owner).toBe(email)
    if (proposed){
      if(expected_revision!==serverCopy.revision)return {status:409,json:{code:'40001',message:'changed'}}
      writes++
      expect(Object.keys(proposed).sort()).toEqual(['activities','entries','neurons','synapses','version'])
      serverCopy={owner:email,revision:crypto.randomUUID(),payload:proposed,changedAt:new Date().toISOString()}
    }
    return {json:serverCopy}
  }
  const open=async(p:Page)=>button(p,'Account').click()
  const close=async(p:Page)=>button(p,'Close account').click()
  const sync=async(p:Page)=>button(p,'Sync now').click()
  const login=async(p:Page,name=email)=>{
    await p.getByLabel('Email').fill(name)
    await p.getByLabel('Password',{exact:true}).fill(password)
    await button(p,'Sign in').click()
    await expect(p.getByText(name)).toBeVisible()
  }
  const create=async(p:Page,name:string)=>{
    await p.locator('.dock [aria-label="Add neuron"]').click()
    await p.getByRole('textbox').fill(name)
    await button(p,'Create').click()
    await expect(p.getByText(name,{exact:true})).toBeVisible()
  }
  try {
    await mock(page,exchange)
    await mock(second,exchange)
    await create(page,'اللغة')
    await button(page,'Edit weekly schedule').click()
    await button(page,'+ Add activity').click()
    await page.getByLabel('Title').fill('Practice')
    await page.getByLabel('Link to neuron').selectOption({index:1})
    await button(page,'Save activity').click()
    await button(page,'Close schedule').click()
    await open(page)
    await login(page)
    await sync(page)
    await expect(button(page,'Upload this memory')).toBeEnabled()
    expect(writes).toBe(0)
    await button(page,'Upload this memory').click()
    await expect(page.getByText(/Synced\./)).toBeVisible()
    expect(writes).toBe(1)
    await open(second)
    await login(second)
    await sync(second)
    await Promise.all([second.waitForEvent('load'),button(second,'Replace device with cloud').click()])
    await expect(second.locator('.today-list')).toContainText('Practice')
    expect((await read(second)).rhythm.activities).toEqual(serverCopy.payload.activities)
    // Warm Vite's lazy Auth module before disconnecting the dev server.
    await open(second)
    await expect(button(second,'Sync now')).toBeEnabled()
    await close(second)
    await second.context().setOffline(true)
    await create(second,'Offline note')
    await open(second)
    await sync(second)
    await expect(second.getByRole('alert')).toContainText('Sync unavailable')
    await second.context().setOffline(false)
    await sync(second)
    await expect(button(second,'Replace cloud with device')).toBeEnabled()
    await close(page)
    await create(page,'Other edit')
    await open(page)
    await sync(page)
    await button(page,'Replace cloud with device').click()
    await expect(page.getByText(/Synced\./)).toBeVisible()
    await button(second,'Replace cloud with device').click()
    await expect(second.getByRole('alert')).toContainText('cloud copy changed')
    await sync(second)
    await expect(second.getByRole('alert')).toContainText('copies differ')
    await button(second,'Replace cloud with device').click()
    await expect(second.getByText(/Synced\./)).toBeVisible()
    expect((await points(second)).some((p:any)=>p.raw.includes('Other edit'))).toBe(true)
    expect(serverCopy.payload.neurons[1].name).toBe('Offline note')
    await sync(page)
    await Promise.all([page.waitForEvent('load'),button(page,'Replace device with cloud').click()])
    await expect(page.getByText('Offline note')).toBeVisible()
    expect((await points(page)).some((p:any)=>p.raw.includes('Other edit'))).toBe(true)
    await open(page)
    await sync(page)
    await expect(page.getByText('Up to date.')).toBeVisible()
    await button(page,'Sign out').click()
    await login(page,'two@example.invalid')
    await sync(page)
    await expect(page.getByRole('alert')).toContainText('another account')
    expect(writes).toBe(3)
  } finally {await other.close()}
})
