import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {preview} from 'vite'
import {read} from './db'

const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const ready=async(p:Page)=>{
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
  await expect(p.locator('main[data-save="Saved locally"]')).toBeVisible()
}

test('controlled update while writing, multi-window deferral and offline reopening',async({page,context})=>{
  test.setTimeout(90000)
  let next=false
  const worker=await readFile('dist/sw.js','utf8')
  const server=await preview({configFile:false,preview:{host:'127.0.0.1',port:5198,strictPort:true},
    plugins:[{name:'second-build',configurePreviewServer(s){
      s.middlewares.use((req,res,done)=>{
        if(req.url!='/sw.js') return done()
        res.setHeader('Content-Type','application/javascript')
        res.end(next ? worker.replace('version = "','version = "new-') : worker)
      })
    }}]})
  try {
    const url='http://127.0.0.1:5198/'
    await page.goto(url)
    await ready(page)
    await page.locator('.seed button').click()
    await page.getByRole('textbox').fill('Private')
    await button(page,'Create').click()
    await button(page,'Open notebook').click()
    await button(page,'+ New entry').click()
    const field=page.getByLabel('Entry text')
    await field.fill('كتابة')
    next=true
    await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
    await page.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting)
    await expect(page.locator('.update')).toHaveCount(0)
    await field.fill('كتابة offline')
    await button(page,'Back to canvas').click()
    const before=await read(page)
    const other=await context.newPage()
    await other.goto(url)
    await ready(other)
    await button(page,'Update & reopen').click()
    await expect(page.locator('.update')).toContainText('Close other')
    await other.close()
    await Promise.all([page.waitForEvent('load'),button(page,'Update & reopen').click()])
    await ready(page)
    expect(await read(page)).toEqual(before)
    expect(await page.evaluate(()=>caches.keys())).toEqual([expect.stringMatching(/^synapse-shell-new-/)])
    await context.setOffline(true)
    await page.reload()
    await page.locator('.body').dblclick()
    await expect(page.getByText('كتابة offline')).toBeVisible()
  } finally {await server.close()}
})

for(const width of [375,390,768,1024,1440,1920]) test('responsive controls '+width,async({browser})=>{
  test.setTimeout(70000)
  const height=width<=390?812:900
  const touch=width<=1024
  const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  try {
    await page.addInitScript(({width,height})=>{
      localStorage.setItem('synapse.canvas.v2',JSON.stringify({neurons:[
        {id:'a',type:'root',position:{x:56,y:height-165},parentId:null,collapsed:false,name:'عربي English',learningState:'learning'},
        {id:'b',type:'level',position:{x:width-72,y:160},parentId:'a',collapsed:false,name:'Text عربي'}
      ]}))
    },{width,height})
    await page.goto('/')
    await ready(page)
    const box=async(selector:string)=>{
      const rect=await page.locator(selector).boundingBox()
      expect(rect!.x).toBeGreaterThanOrEqual(-1)
      expect(rect!.x+rect!.width).toBeLessThanOrEqual(width+1)
      expect(rect!.y).toBeGreaterThanOrEqual(0)
      expect(rect!.y+rect!.height).toBeLessThanOrEqual(height+1)
    }
    const press=async(selector:string)=>touch?page.locator(selector).tap():page.locator(selector).click()
    const a='[data-id="a"] .body', b='[data-id="b"] .body'
    await box('.dock')
    await press(a)
    await box('.context')
    await press('[aria-label="Connect neurons"]')
    await press(a);await press(b)
    await expect(page.locator('.thread-hit')).toHaveCount(1)
    await press('[aria-label="Fit view"]')
    await press(b)
    await box('.context')
    const shot=async(name:string)=>{
      if(width===390 || width===1440) await page.screenshot({path:'screenshots/'+(touch?'mobile':'desktop')+'-'+name+'.png'})
    }
    await shot('canvas')
    await press('[aria-label="Open notebook"]')
    await button(page,'+ New entry').click()
    if(touch) await page.setViewportSize({width,height:420})
    await page.getByLabel('Entry text').fill('Test كتابة')
    await button(page,'Done').click()
    if(touch) await page.setViewportSize({width,height})
    await expect(page.locator('article')).toContainText('Test كتابة')
    await shot('notebook')
    await button(page,'Back to canvas').click()
    await press('[aria-label^="Where"]')
    await page.locator('.destination').click()
    await box('.locator')
    await press('[aria-label="Search nodes"]')
    await page.getByRole('searchbox').fill('Text')
    await page.locator('.destination').click()
    await page.keyboard.press('Escape')
    await press('[aria-label="Knowledge Memory"]')
    await expect(page.locator('.memory dl').first()).toBeVisible()
    await box('.memory')
    await shot('memory')
    const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/Export Memory/}).click()])
    await page.locator('input[aria-label="Restore Memory"]').setInputFiles(await file.path())
    await expect(page.getByText('Backup preview')).toBeVisible()
    await box('.memory')
    await page.keyboard.press('Escape')
    await expect(page.locator('.memory')).toHaveCount(0)
    await page.mouse.move(20,300)
    await page.mouse.down();await page.mouse.move(60,330,{steps:5});await page.mouse.up()
    await page.mouse.wheel(0,-100)
    await page.waitForTimeout(350)
    const pos=await page.locator(a).boundingBox()
    const x=pos!.x+pos!.width/2,y=pos!.y+pos!.height/2
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-25,y-20,{steps:4});await page.mouse.up()
    expect((await read(page)).neurons[0].position.x).not.toBe(56)
    expect(await page.evaluate(()=>scrollY)).toBe(0)
  } finally {await page.close()}
})
