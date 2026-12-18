import { expect, test, type Page, type Locator } from '@playwright/test'
import { createHash } from 'node:crypto'
import { failWrites, points, read, record, saved } from './db'

const legacyKey='synapse.canvas.v2'
const sample = {
  neurons:[
    {id:'root',name:'اللغة',type:'root',parentId:null,position:{x:320,y:306},collapsed:false,learningState:'learning',purpose:'قراءة\nRead'},
    {id:'book',name:'Sound',type:'book',author:'Test Author',parentId:'root',position:{x:620,y:220},collapsed:true,learningState:'planned'},
    {id:'child',name:'تجربة',type:'free',parentId:'book',position:{x:865,y:110},collapsed:false},
    {id:'level',name:'Level',type:'level',parentId:'root',position:{x:652,y:462},collapsed:false},
    {id:'second',name:'Voice',type:'root',parentId:null,position:{x:974,y:330},collapsed:false}
  ],
  viewport:{x:20,y:30,zoom:.95},
  synapses:[{id:'s',source:'book',target:'second',explanation:'العربية\nEnglish'},{id:'t',source:'child',target:'level'}],
  entries:['quotations','explanations','ideas','summaries','ideas'].map((section,i)=>({
    id:'entry'+i,nodeId:'book',title:'تجربة '+i,section,source:'Text',pages:'8–12',
    createdAt:'2026-10-01T10:00:00Z',updatedAt:'2026-11-10T11:10:00Z',draft:i===4,
    body:{type:'doc',content:[i===4?{type:'paragraph'}:{type:'paragraph',content:[{type:'text',text:'صوت Sound',marks:[{type:'strong'}]}]}]}
  }))
}
const btn=(p:Page,name:string|RegExp)=>p.getByRole('button',{name,exact:typeof name==='string'})
const dialog=(p:Page)=>p.getByRole('dialog',{name:'Knowledge Memory'})
const file=(raw:string)=>({name:'SYNAPSE-test.json',mimeType:'application/json',buffer:Buffer.from(raw)})
const select=(p:Page,raw:string)=>dialog(p).locator('input[aria-label^="Restore Memory"]').setInputFiles(file(raw))
const verify=(p:Page,raw:string)=>dialog(p).locator('input[aria-label="Verify exported file"]').setInputFiles(file(raw))
async function setup(page:Page) {
  await page.addInitScript(([k,v])=>{if(!localStorage.getItem(k))localStorage.setItem(k,v)},[legacyKey,JSON.stringify(sample)])
  await page.goto('/')
  await expect(page.locator('.body')).toHaveCount(4)
}
async function panel(page:Page) {
  await btn(page,'Knowledge Memory').click()
  await expect(btn(page,/Export Memory/)).toBeEnabled()
}
async function download(page:Page,button:Locator) {
  const event=page.waitForEvent('download')
  await button.click()
  const d=await event
  expect(d.suggestedFilename()).toMatch(/^SYNAPSE(-point)?-\d{4}-\d{2}-\d{2}-\d{6}\.json$/)
  const stream=await d.createReadStream()
  const chunks:Buffer[]=[]
  for await (const chunk of stream) chunks.push(chunk)
  const raw=Buffer.concat(chunks).toString('utf8')
  const {checksum,...payload}=JSON.parse(raw)
  expect(checksum).toBe('sha256:'+createHash('sha256').update(JSON.stringify(payload)).digest('hex'))
  return raw
}
async function authorize(page:Page) {
  const replace=btn(page,'Replace memory')
  await expect(replace).toBeDisabled()
  const backup=await download(page,btn(page,'Export current memory'))
  await expect(replace).toBeDisabled()
  await verify(page,backup)
  await expect(replace).toBeDisabled()
  await page.getByRole('checkbox').check()
  await expect(replace).toBeEnabled()
}
async function restore(page:Page) {
  await authorize(page)
  await Promise.all([page.waitForEvent('load'),btn(page,'Replace memory').click()])
  await expect(page.locator('main')).toBeVisible()
}
async function remove(page:Page,id:string) {
  await page.locator('.react-flow__node[data-id="'+id+'"]').click()
  await btn(page,'Delete').click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete'}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
async function create(page:Page,name:string) {
  await page.locator('.dock [aria-label="Add neuron"]').click()
  await page.getByRole('textbox').fill(name)
  await btn(page,'Create').click()
  await expect(page.getByText(name,{exact:true})).toBeVisible()
}

test('release journey across fresh profiles, offline restore, edit and relaunch',async({page,browser})=>{
  test.setTimeout(100000)
  await page.setViewportSize({width:1440,height:900})
  await page.goto('/')
  await create(page,'Discipline')
  const add=async(type:string,name:string)=>{
    await btn(page,'Add child').click()
    await page.getByRole('combobox').selectOption(type)
    await page.locator('input[name=name]').fill(name)
    if(type==='book') await page.getByLabel('Author name').fill('Test author')
    await btn(page,'Create').click()
  }
  await add('level','Level A')
  await add('book','كتاب')
  await btn(page,'Fit view').click()
  await btn(page,'Connect neurons').click()
  await page.getByText('Discipline',{exact:true}).click()
  await page.getByText('كتاب',{exact:true}).click()
  await page.locator('.react-flow__edge-synapse').press('Enter')
  await page.getByRole('textbox').fill('Explanation شرح')
  await btn(page,'Save').click()
  await page.getByText('كتاب',{exact:true}).dblclick()
  for(const title of ['Quotations','Explanations','Summaries','Personal Ideas']){
    await page.locator('nav button').filter({hasText:title}).click()
    await btn(page,'+ New entry').click()
    await btn(page,'Bold').click()
    await page.keyboard.insertText('نص English '+title)
    await btn(page,'Done').click()
  }
  await btn(page,'Back to canvas').click()
  await btn(page,'Learning details').click()
  await page.locator('input[value=learning]').check()
  await page.locator('textarea').fill('Purpose هدف')
  await btn(page,'Done').click()
  await page.getByText('Discipline',{exact:true}).click()
  await btn(page,'Collapse branch').click()
  await page.locator('.dock [aria-label^=Where]').click()
  await page.locator('.destination').click()
  await btn(page,'Search nodes').click()
  await page.getByRole('searchbox').fill('كتاب')
  await page.locator('.destination').click()
  await expect(page.locator('.located-node')).toBeVisible()
  await btn(page,'Close panel').click()
  const source=await read(page)
  expect(source.entries).toHaveLength(4)
  expect(source.synapses[0].explanation).toBe('Explanation شرح')
  expect(source.neurons[2].purpose).toBe('Purpose هدف')
  await page.reload()
  await panel(page)
  const raw=await download(page,btn(page,/Export Memory/))
  expect(JSON.parse(raw).data).toEqual(source)
  const profile=await browser.newContext()
  try {
    const clean=await profile.newPage()
    await clean.goto('/')
    await clean.waitForFunction(()=>!!navigator.serviceWorker.controller)
    await profile.setOffline(true)
    await clean.reload()
    await panel(clean)
    await select(clean,raw)
    await restore(clean)
    expect(await read(clean)).toEqual(source)
    await clean.locator('.body').click()
    await btn(clean,'Expand branch').click()
    await clean.getByText('كتاب',{exact:true}).dblclick()
    await btn(clean,'+ New entry').click()
    await clean.getByLabel('Entry text').fill('offline تعديل')
    await btn(clean,'Done').click()
    await btn(clean,'Back to canvas').click()
    const changed=await read(clean)
    expect(changed.entries).toHaveLength(5)
    await panel(clean)
    expect(JSON.parse(await download(clean,btn(clean,/Export Memory/))).data).toEqual(changed)
    await clean.close()
    const reopen=await profile.newPage()
    await reopen.goto('/')
    expect(await read(reopen)).toEqual(changed)
  } finally {await profile.close()}
})

test('migration, portable export, clean profile restoration, local point export and undo',async({page,browser})=>{
  test.setTimeout(65000)
  await setup(page)
  expect(await read(page)).toEqual(sample)
  expect((await record(page,'migration')).legacy.v2).toBe(JSON.stringify(sample))
  await panel(page)
  const raw=await download(page,btn(page,/Export Memory/))
  expect(JSON.parse(raw).data).toEqual(sample)
  await verify(page,raw)
  await expect(page.getByText('Export verified')).toBeVisible()
  await page.mouse.move(0,0)
  await page.screenshot({path:'screenshots/knowledge-memory.png'})
  await btn(page,'Close memory').click()
  await remove(page,'book')
  expect((await read(page)).entries).toEqual([])
  expect(await points(page)).toHaveLength(1)
  await panel(page)
  await select(page,raw)
  await expect(page.getByText('Backup preview')).toBeVisible()
  await page.screenshot({path:'screenshots/restoration-preview.png'})
  await restore(page)
  expect(await read(page)).toEqual(sample)
  await panel(page)
  await btn(page,/Restore Points/).click()
  await expect(dialog(page).locator('section')).toHaveCount(2)
  await page.screenshot({path:'screenshots/restore-points.png'})
  const point=await download(page,btn(page,'Export point').first())
  expect(JSON.parse(point).data.neurons).toHaveLength(3)
  await btn(page,'Preview restore').first().click()
  await restore(page)
  expect(await read(page)).toEqual(JSON.parse(point).data)
  expect(await points(page)).toHaveLength(3)
  expect(await page.evaluate(k=>localStorage.getItem(k),legacyKey)).toBe(JSON.stringify(sample))
  const other=await browser.newContext()
  try {
    const clean=await other.newPage()
    await clean.goto(page.url())
    await panel(clean)
    await select(clean,raw)
    await restore(clean)
    expect(await read(clean)).toEqual(sample)
    await clean.reload()
    expect(await read(clean)).toEqual(sample)
  } finally {await other.close()}
})

test('reject malformed, incompatible, tampered and invalid signed structures, block mismatched export and roll back failed restore',async({page})=>{
  await setup(page)
  await panel(page)
  const raw=await download(page,btn(page,/Export Memory/))
  const valid=JSON.parse(raw)
  function modified(changes:object) {
    const {checksum,...payload}={...valid,...changes}
    return JSON.stringify({...payload,checksum:'sha256:'+createHash('sha256').update(JSON.stringify(payload)).digest('hex')})
  }
  for (const bad of ['{',modified({application:'Wrong'}),modified({formatVersion:2}),modified({schemaVersion:4}),
    raw.replace('Sound','Broken'),modified({data:{...sample,neurons:[]}}),
    modified({data:{...sample,synapses:[{id:'s',source:'book',target:'wrong'}]}})]) {
    await select(page,bad)
    await expect(page.locator('.memory-error')).toBeVisible()
    await expect(btn(page,'Replace memory')).toHaveCount(0)
    expect(await read(page)).toEqual(sample)
  }
  await select(page,modified({data:{neurons:[]}}))
  await download(page,btn(page,'Export current memory'))
  await verify(page,modified({data:{neurons:[]}}))
  await expect(page.locator('.memory-error')).toContainText('exact file')
  await expect(btn(page,'Replace memory')).toBeDisabled()
  await authorize(page)
  const before=await record(page)
  await failWrites(page)
  await btn(page,'Replace memory').click()
  await expect(page.locator('.memory-error')).toContainText('QuotaExceededError')
  expect(await record(page)).toEqual(before)
  expect(await points(page)).toHaveLength(0)
})

test('two live tabs, stale write protection, pending recovery, old LocalStorage ignored',async({page,context})=>{
  await setup(page)
  const second=await context.newPage()
  await second.goto(page.url())
  await expect(second.locator('.body')).toHaveCount(4)
  await create(page,'First tab')
  const first=await saved(page)
  await create(second,'Second tab')
  await expect(second.getByRole('alert')).toContainText('another tab')
  expect(await saved(second)).toBe(first)
  await second.reload()
  await expect(second.getByRole('alert')).toContainText('Pending edits conflict')
  await page.evaluate(k=>localStorage.setItem(k,'{"neurons":[]}'),legacyKey)
  await page.reload()
  expect(await saved(page)).toBe(first)
})

test('daily meaningful writes, sensitive deletion and retention of latest seven',async({page})=>{
  test.setTimeout(60000)
  await page.goto('/')
  await create(page,'First')
  await create(page,'Second')
  await expect.poll(async()=> (await points(page)).length).toBe(1)
  expect((await points(page))[0].reason).toContain('Daily')
  for(let i=0;i<8;i++) {
    const id=(await read(page)).neurons.at(-1).id
    await remove(page,id)
    await create(page,'Next '+i)
  }
  const list=await points(page)
  expect(list.map((p:any)=>p.sequence).sort((a:number,b:number)=>a-b)).toEqual([3,4,5,6,7,8,9])
  expect(list.every((p:any)=>p.reason.includes('root') && JSON.parse(p.raw).neurons.length===2)).toBe(true)
  const before=await record(page)
  await failWrites(page)
  await page.getByText('Next 7',{exact:true}).click()
  await btn(page,'Delete').click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete'}).click()
  await expect(page.getByRole('alert')).toContainText('Operation cancelled')
  expect(await record(page)).toEqual(before)
  expect(await points(page)).toEqual(list)
})

