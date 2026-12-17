import { expect, test, type Page } from '@playwright/test'

const key = 'synapse.canvas.v2'
const original = {
  viewport: {x: 0, y: 0, zoom: 1},
  neurons: [
    {id:'a', name:'اللغة', type:'root', parentId:null, position:{x:275,y:400}, collapsed:false},
    {id:'b', name:'Phonetics', type:'subdiscipline', parentId:'a', position:{x:570,y:210}, collapsed:false},
    {id:'c', name:'صوت الكلمات', type:'book', author:'Samir Noor', parentId:'b', position:{x:905,y:265}, collapsed:false},
    {id:'d', name:'Level 01', type:'level', parentId:'a', position:{x:560,y:584}, collapsed:false},
    {id:'e', name:'Reading aloud', type:'free', parentId:'d', position:{x:948,y:603}, collapsed:false}
  ],
  synapses: [{id:'s', source:'c',target:'d',explanation:'تجربة'}],
  entries: [{
    id:'entry',nodeId:'c',section:'ideas',title:'Invisible draft',body:{type:'doc',content:[{type:'paragraph'}]},
    pages:'',source:'',draft:true,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'
  }]
}
const states = ['unspecified','planned','learning','completed','deferred']
const marked = {
  ...original, neurons: original.neurons.map((n,i)=>({...n,learningState:states[i]}))
}
const collapsed = {
  ...original, viewport: {x:45,y:36,zoom:.85},
  neurons: marked.neurons.map(n=>({...n,collapsed:n.id === 'b',learningState:n.id==='d'?'learning':n.learningState}))
}
const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true})
const compass = (page:Page) => page.getByRole('button',{name:/Where am I/})
const node = (p:Page,id:string) => p.locator('.react-flow__node[data-id="'+id+'"]')
const saved = (p:Page) => p.evaluate(k=>localStorage.getItem(k),key)
const shot = async (page:Page,name:string) => {
  await page.mouse.move(0,0)
  await page.screenshot({path:'screenshots/'+name+'.png'})
}
async function setup(page:Page, value:unknown=original) {
  await page.addInitScript(([key,data])=>{
    if (localStorage.getItem(key)===null) localStorage.setItem(key,data)
  },[key,JSON.stringify(value)])
  await page.goto('/')
}
async function details(page:Page,id:string) {
  await node(page,id).click()
  await button(page,'Learning details').click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('Knowledge Compass',()=>{
  test.use({viewport:{width:1360,height:860}})
  test('manual states, colors, automatic backup, purpose, refresh, edit and removal',async({page})=>{
    test.setTimeout(60000)
    await setup(page)
    await expect(page.locator('.body[data-state=unspecified]')).toHaveCount(5)
    const before = await saved(page)
    for (const [i,n] of original.neurons.entries()) {
      await details(page,n.id)
      await expect(page.locator('[value=unspecified]')).toBeChecked()
      await page.locator('input[value='+states[i]+']').check()
      if (i===2) {
        await page.locator('textarea').fill('أريد أن أفهم الإيقاع.\nRead aloud.')
        await shot(page,'learning-details')
      }
      await button(page,'Done').click()
      await expect(node(page,n.id).locator('.body')).toHaveAttribute('data-state',states[i])
    }
    await page.mouse.click(106,120)
    const colors = ['rgb(172, 176, 169)','rgb(217, 196, 119)','rgb(168, 210, 181)','rgb(184, 192, 197)','rgb(188, 114, 114)']
    for (const [i,n] of original.neurons.entries()) {
      await expect(node(page,n.id).locator('.soma')).toHaveCSS('stroke',colors[i])
      await expect(node(page,n.id).locator('.state-mark')).toHaveCount(i?1:0)
    }
    await expect(page.locator('path.thread')).toHaveCSS('stroke','rgb(194, 140, 103)')
    await shot(page,'learning-states')
    const data = JSON.parse((await saved(page))!)
    expect(data.synapses).toEqual(original.synapses)
    expect(data.entries).toEqual(original.entries)
    expect(data.neurons.map((n:any)=>n.position)).toEqual(original.neurons.map(n=>n.position))
    const backup = await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('synapse.backup.')).map(k=>JSON.parse(localStorage.getItem(k)!).v2))
    expect(backup).toEqual([before])
    await page.reload()
    await details(page,'c')
    await expect(page.locator('input[value=learning]')).toBeChecked()
    await expect(page.locator('textarea')).toHaveValue('أريد أن أفهم الإيقاع.\nRead aloud.')
    await page.locator('textarea').fill('Revised الغاية')
    await page.locator('input[value=unspecified]').check()
    await button(page,'Done').click()
    await page.reload()
    await expect(node(page,'c').locator('.body')).toHaveAttribute('data-state','unspecified')
    await details(page,'c')
    await expect(page.locator('textarea')).toHaveValue('Revised الغاية')
  })

  test('multiple active nodes, hidden descendants, relevant ancestors and exact restoration',async({page})=>{
    await setup(page,collapsed)
    await expect(node(page,'c')).toBeHidden()
    const originalRaw = await saved(page)
    const viewport = page.locator('.react-flow__viewport')
    const transform = await viewport.getAttribute('style')
    await compass(page).click()
    await expect(page.locator('.destination')).toHaveCount(2)
    await expect(page.locator('.destination')).toHaveText(['صوت الكلماتSamir Noor','Level 01'])
    for (const id of ['a','b','c','d']) {
      await expect(node(page,id)).toBeInViewport()
      await expect(node(page,id)).not.toHaveClass(/unrelated/)
    }
    await expect(node(page,'e')).toHaveClass(/unrelated/)
    await expect(page.locator('.react-flow__edge.unrelated')).toHaveCount(1)
    await expect(page.locator('.thread-hit')).toHaveCount(1)
    await shot(page,'compass')
    await page.locator('.destination').first().click()
    await expect(node(page,'c')).toHaveClass(/located-node/)
    await page.mouse.move(400,325)
    await page.mouse.wheel(0,250)
    await page.keyboard.press('Delete')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await button(page,'Close panel').click()
    await expect(viewport).toHaveAttribute('style',transform!)
    await expect(node(page,'c')).toBeHidden()
    expect(await saved(page)).toBe(originalRaw)
  })

  test('empty compass, keyboard assignment and no inheritance',async({page})=>{
    await setup(page)
    await compass(page).click()
    await expect(page.locator('aside')).toContainText('Learning details')
    await page.keyboard.press('Escape')
    await node(page,'a').focus()
    await page.keyboard.press('l')
    await expect(page.locator('input[value=unspecified]')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('input[value=learning]')).toBeChecked()
    await page.keyboard.press('Escape')
    await node(page,'a').click()
    await button(page,'Add child').click()
    await page.getByRole('textbox').fill('New item')
    await button(page,'Create').click()
    await expect(page.locator('.body[data-state=learning]')).toHaveCount(1)
    await expect(page.locator('.body[data-state=unspecified]')).toHaveCount(5)
  })

  test('global search by names or author, reveal, notebook and temporary highlight',async({page})=>{
    await setup(page,collapsed)
    await expect(node(page,'c')).toBeHidden()
    const raw = await saved(page)
    await button(page,'Search nodes').click()
    const input = page.getByRole('searchbox')
    await expect(input).toBeFocused()
    for (const term of ['اللغة','PHONETICS','صوت','level','reading','NOOR']) {
      await input.fill(term)
      await expect(page.locator('.destination')).toHaveCount(1)
    }
    await input.fill('Invisible draft')
    await expect(page.locator('.destination')).toHaveCount(0)
    await input.fill('Noor')
    await page.locator('.destination').click()
    await expect(node(page,'c')).toBeInViewport()
    await expect(node(page,'c')).toHaveClass(/located-node/)
    await shot(page,'global-search')
    await expect(node(page,'c')).not.toHaveClass(/located-node/)
    await page.getByRole('button',{name:/Open notebook for/}).click()
    await expect(page.locator('.notebook h1')).toHaveText('صوت الكلمات')
    await page.locator('.notebook nav button').last().click()
    await expect(page.getByText('Invisible draft')).toBeVisible()
    await button(page,'Back to canvas').click()
    await page.keyboard.press('Escape')
    await expect(node(page,'c')).toBeHidden()
    expect(await saved(page)).toBe(raw)
  })

  test('backup failure and stale changes protect the original learning records',async({page})=>{
    await setup(page)
    await details(page,'b')
    const before = await saved(page)
    await page.evaluate(()=>{
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function(k,v) {
        if (k.startsWith('synapse.backup.')) throw new DOMException('full','QuotaExceededError')
        write.call(this,k,v)
      }
    })
    await page.locator('input[value=planned]').check()
    await expect(page.locator('.save-error')).toContainText('QuotaExceededError')
    expect(await saved(page)).toBe(before)
    const newer = JSON.stringify(marked)
    await page.evaluate(([key,value])=>localStorage.setItem(key,value),[key,newer])
    await page.locator('textarea').fill('Unsaved')
    await expect(page.locator('.save-error')).toContainText('another tab')
    expect(await saved(page)).toBe(newer)
    await button(page,'Done').click()
    await expect(page.getByRole('alert')).toContainText('unsaved')
    await expect(button(page,'Download unsaved copy')).toBeVisible()
  })

  test('unknown state and incompatible purpose cannot overwrite original data',async({page})=>{
    await setup(page)
    await expect(node(page,'b')).toBeVisible()
    for (const invalid of [{learningState:'automatic'},{purpose:123},{learningState:null}]) {
      const raw = JSON.stringify({...original,neurons:original.neurons.map(n=>({...n,...invalid}))})
      await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,raw])
      await page.reload()
      await expect(page.getByRole('alert')).toContainText('Saving is disabled')
      expect(await saved(page)).toEqual(raw)
    }
  })
})

test.describe('mobile compass',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}})
  test('tap assignment, compass list and search',async({page})=>{
    await setup(page)
    await button(page,'Fit view').tap()
    await node(page,'a').tap()
    await button(page,'Learning details').tap()
    await page.locator('input[value=learning]').tap()
    await button(page,'Done').tap()
    await compass(page).tap()
    await page.locator('.destination').tap()
    await expect(node(page,'a')).toBeInViewport()
    await button(page,'Close panel').tap()
    await button(page,'Search nodes').tap()
    await page.getByRole('searchbox').fill('Noor')
    await page.locator('.destination').tap()
    await expect(node(page,'c')).toBeInViewport()
    await expect(page.locator('.dock')).toBeInViewport({ratio:1})
  })
})
