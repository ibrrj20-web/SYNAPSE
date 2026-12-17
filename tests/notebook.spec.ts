import { test, expect, type Page } from '@playwright/test'

const key = 'synapse.canvas.v2'
const initial = {
  neurons: ['root','book','level','subdiscipline','free'].map((type,i) => ({
    type, id: type, name: ['Root','The Shape of Sound','Level','Subdiscipline','Free item'][i],
    author: i === 1 ? 'Sample Author' : undefined, collapsed:false, parentId:i ? 'root' : null,
    position: {x:230+(i%3)*355,y:200+Math.floor(i/3)*260}
  })),
  synapses:[{id:'s1',source:'level',target:'book',explanation:'مرتبط'}],
  viewport:{x:31,y:13,zoom:1.02}
}
async function setup(page: Page) {
  await page.addInitScript(([k,raw]) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k,raw)
    Object.defineProperty(navigator,'clipboard',{value:{
      writeText: async (value: string) => { sessionStorage.setItem('copied',value) }
    }})
  }, [key,JSON.stringify(initial)])
  await page.goto('/')
  await expect(page.locator('.body')).toHaveCount(5)
}
const read = (page: Page) => page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key)
const node = (p: Page, id: string) => p.locator('.react-flow__node[data-id="' + id + '"]')
const button = (p: Page, name: string) => p.getByRole('button',{name,exact:true})
const section = (p: Page, name: string) => p.locator('.notebook nav button').filter({hasText:name}).click()
const text = (p: Page) => p.getByRole('textbox',{name:'Entry text'})
const back = (p: Page) => button(p,'Back to canvas').click()
const start = (p: Page) => button(p,'+ New entry').click()
const open = async (p: Page, id='book') => {
  await node(p,id).dblclick()
  await expect(p.getByRole('dialog',{name:'Notebook'})).toBeVisible()
}
async function write(p: Page, body: string, title='') {
  await start(p)
  if (title) await p.getByLabel('Entry title').fill(title)
  await text(p).fill(body)
  await button(p,'Done').click()
}

test('all five types, keyboard, isolation, selection, viewport and safe migration',async ({page})=>{
  test.setTimeout(60000)
  await setup(page)
  const previous = await page.evaluate(k=>localStorage.getItem(k),key)
  const transform = await page.locator('.react-flow__viewport').getAttribute('style')
  for (const n of initial.neurons) {
    await node(page,n.id).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.notebook h1')).toHaveText(n.name)
    await expect(page.getByText('No entries yet')).toBeVisible()
    await write(page,'Only '+n.name)
    await back(page)
    await expect(node(page,n.id)).toHaveClass(/selected/)
    expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(transform)
  }
  const saved = await read(page)
  expect(saved.entries).toHaveLength(5)
  expect(saved.neurons).toEqual(JSON.parse(JSON.stringify(initial.neurons)))
  expect(saved.synapses).toEqual(initial.synapses)
  expect(saved.viewport).toEqual(initial.viewport)
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('synapse.backup.'))
    .map(k=>JSON.parse(localStorage.getItem(k)!).v2))).toEqual([previous])
  await page.reload()
  await open(page)
  await expect(page.locator('article')).toHaveCount(1)
  await expect(page.getByText('Only The Shape of Sound')).toBeVisible()
  await page.getByRole('searchbox').fill('Only Root')
  await expect(page.locator('.matches button')).toHaveCount(0)
})

test('four sections, Arabic and English search, autosave and screenshots', async ({page})=>{
  test.setTimeout(65000)
  await page.setViewportSize({width:1360,height:930})
  await setup(page)
  await open(page)
  const shot = async (name:string) => {
    await page.mouse.move(5,5)
    await page.screenshot({path:'screenshots/notebook-'+name+'.png'})
  }
  await expect(page.locator('.notebook header p')).toHaveText('Sample Author')
  await shot('empty')
  const samples = [
    ['Quotations','The space between sounds','A pause changes the weight of the word that follows it.','18'],
    ['Explanations','الإيقاع في الكلام','يتغيّر وقع الجملة حين نضع الوقفة في موضع مختلف.','24–26'],
    ['Summaries','Rhythm and attention','A repeated rhythm creates an expectation. A small change in timing brings our attention back to the next sound.','31–35'],
    ['Personal Ideas','تجربة في القراءة','سأقرأ المقطع نفسه مرتين وأغيّر موضع الوقفة في المرة الثانية.','']
  ]
  for (const [name,title,body,pages] of samples) {
    await section(page,name)
    await expect(page.getByText('No entries yet')).toBeVisible()
    await start(page)
    await page.getByLabel('Entry title').fill(title)
    await text(page).fill(body)
    if (pages) {
      await page.getByLabel('Page or range').fill(pages)
      await page.getByLabel('Source').fill('Reading copy')
    }
    await button(page,'Done').click()
    if (name==='Quotations') await write(page,'للصمت مكان في الإيقاع، تمامًا كما للصوت.','الوقفة')
    if (name==='Personal Ideas') await write(page,'Record both readings and compare which word stands out.','Listening test')
    await shot(name.split(' ')[0].toLowerCase())
  }
  await page.getByRole('searchbox').fill('الإيقاع في')
  await page.locator('.matches button').click()
  await expect(text(page)).toHaveText(samples[1][2])
  await expect(page.locator('nav [aria-current]')).toContainText('Explanations')
  await text(page).fill('تعديل mixed text')
  await section(page,'Summaries')
  await page.getByRole('searchbox').fill('PAUSE CHANGES')
  await page.locator('.matches button').click()
  await expect(page.getByLabel('Page or range')).toHaveValue('18')
  await text(page).fill('Last change before reload')
  await page.reload()
  await open(page)
  await expect(page.getByText('Last change before reload')).toBeVisible()
  await section(page,'Explanations')
  await expect(page.getByText('تعديل mixed text')).toBeVisible()
})

test('edit, copy, reorder, draft, confirm entry deletion and retain node', async ({page})=>{
  await setup(page)
  await open(page)
  await write(page,'First')
  await write(page,'Second')
  await button(page,'Move up').click()
  await expect(page.locator('article .prose')).toHaveText(['Second','First'])
  await button(page,'Copy entry').first().click()
  expect(await page.evaluate(()=>sessionStorage.getItem('copied'))).toBe('Second')
  const original = (await read(page)).entries[0]
  await button(page,'Edit entry').first().click()
  await text(page).fill('Revised')
  await back(page)
  await page.reload()
  await open(page)
  await expect(page.locator('article .prose')).toHaveText(['Revised','First'])
  const updated = (await read(page)).entries[0]
  expect(updated.id).toBe(original.id)
  expect(updated.createdAt).toBe(original.createdAt)
  expect(updated.updatedAt > original.updatedAt).toBe(true)
  await button(page,'Delete entry').first().click()
  await button(page,'Cancel').click()
  await expect(page.locator('article')).toHaveCount(2)
  await button(page,'Delete entry').first().click()
  await page.getByRole('dialog',{name:'Delete entry'}).getByRole('button',{name:'Delete',exact:true}).click()
  await expect(page.locator('article')).toHaveCount(1)
  await start(page)
  await page.getByLabel('Entry title').fill('Unfinished')
  await expect(button(page,'Done')).toBeDisabled()
  await page.reload()
  await open(page)
  await expect(page.getByText('Unfinished')).toBeVisible()
  expect((await read(page)).neurons).toHaveLength(5)
})

test('rich writing, safe plain paste, mixed directions and readback', async ({page})=>{
  await setup(page)
  await open(page)
  await start(page)
  await button(page,'Heading').click()
  await page.keyboard.insertText('Heading')
  await page.keyboard.press('Enter')
  await button(page,'Bold').click()
  await page.keyboard.insertText('اللغة')
  await button(page,'Bold').click()
  await page.keyboard.press('Enter')
  await button(page,'Italic').click()
  await page.keyboard.insertText('English')
  await button(page,'Italic').click()
  await page.keyboard.press('Enter')
  await button(page,'Bullet list').click()
  await page.keyboard.insertText('List one')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await button(page,'Numbered list').click()
  await page.keyboard.insertText('List two')
  await text(page).evaluate(el=>{
    const data = new DataTransfer()
    data.setData('text/html','<img src="bad" onerror="alert(1)">')
    data.setData('text/plain',' pasted safely')
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  })
  await button(page,'Done').click()
  await page.reload()
  await open(page)
  const prose = page.locator('article .prose')
  await expect(prose.locator('h3')).toHaveText('Heading')
  await expect(prose.locator('strong')).toHaveText('اللغة')
  await expect(prose.locator('strong')).toHaveCSS('direction','rtl')
  await expect(prose.locator('em')).toHaveText('English')
  await expect(prose.locator('ul')).toContainText('List one')
  await expect(prose.locator('ol')).toContainText('List two pasted safely')
  await expect(prose.locator('img')).toHaveCount(0)
})

test('rename, move, collapse and delete a branch with hidden notebook entries',async ({page})=>{
  await setup(page)
  await open(page)
  await write(page,'Keep this text')
  await back(page)
  await button(page,'Rename').click()
  await page.getByLabel('Book title').fill('New name')
  await button(page,'Save').click()
  const box = (await node(page,'book').boundingBox())!
  await page.mouse.move(box.x+75,box.y+50)
  await page.mouse.down()
  await page.mouse.move(box.x+150,box.y+135,{steps:10})
  await page.mouse.up()
  await expect.poll(async ()=>(await read(page)).neurons[1].position).not.toEqual(initial.neurons[1].position)
  await page.reload()
  await open(page)
  await expect(page.locator('.notebook h1')).toHaveText('New name')
  await expect(page.getByText('Keep this text')).toBeVisible()
  await back(page)
  await open(page,'root')
  await write(page,'Another entry')
  await back(page)
  await button(page,'Collapse branch').click()
  await button(page,'Delete').click()
  await expect(page.getByRole('dialog')).toContainText('including drafts): 2')
  await button(page,'Cancel').click()
  expect((await read(page)).entries).toHaveLength(2)
  await button(page,'Delete').click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete'}).click()
  await page.reload()
  await expect(page.locator('.seed')).toBeVisible()
  expect((await read(page)).entries).toEqual([])
})

test('quota failure retains edits, offers download, guards unload and retries safely',async ({page})=>{
  await setup(page)
  await open(page)
  await start(page)
  await text(page).fill('Original')
  const before = await read(page)
  await page.evaluate(()=>{
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function(k,v) {
      if (k === 'synapse.canvas.v2' && !sessionStorage.getItem('retry')) throw new DOMException('full','QuotaExceededError')
      write.call(this,k,v)
    }
  })
  await text(page).fill('Pending content')
  await expect(page.locator('.notebook [role=alert]')).toContainText('QuotaExceededError')
  expect(await read(page)).toEqual(before)
  expect(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})))).toBe(true)
  const download = page.waitForEvent('download')
  await page.locator('.notebook').getByText('Download unsaved copy').click()
  const stream = await (await download).createReadStream()
  let data = ''
  for await (const part of stream) data += part.toString()
  expect(data).toContain('Pending content')
  await section(page,'Summaries')
  await back(page)
  await expect(page.getByRole('alert')).toContainText('unsaved')
  await open(page)
  await expect(page.getByText('Pending content')).toBeVisible()
  await page.evaluate(()=>sessionStorage.setItem('retry','yes'))
  await button(page,'Retry saving').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await open(page)
  await expect(page.getByText('Pending content')).toBeVisible()
})

test('stale notebook never overwrites other tab and invalid documents are protected',async ({page})=>{
  await setup(page)
  await open(page)
  await start(page)
  await text(page).fill('Original')
  const newer = await read(page)
  newer.neurons[0].name = 'Changed elsewhere'
  await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(newer)])
  await text(page).fill('Other changes')
  await expect(page.locator('.notebook [role=alert]')).toContainText('another tab')
  expect(await read(page)).toEqual(newer)
  const entry = newer.entries[0]
  for (const entries of [[{...entry,nodeId:'missing'}],[entry,entry],
    [{...entry,body:{type:'doc',content:[{type:'script'}]}}],[{...entry,section:'unknown'}]]) {
    const raw = JSON.stringify({...newer,entries})
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,raw])
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('Saving is disabled')
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toEqual(raw)
  }
})

test.describe('notebook touch',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}})
  test('toolbar opens the notebook and text survives tab close',async ({page,context})=>{
    await setup(page)
    await button(page,'Fit view').tap()
    await node(page,'book').tap()
    await button(page,'Open notebook').tap()
    await button(page,'+ New entry').tap()
    await text(page).fill('كتابة على الهاتف')
    expect(await page.locator('.notebook').evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true)
    const url = page.url()
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto(url)
    await open(reopened)
    await expect(reopened.getByText('كتابة على الهاتف')).toBeVisible()
  })
})
