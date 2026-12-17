import { expect, test, type Page } from '@playwright/test'
import type { Synapse } from '../src/storage'

const key = 'synapse.canvas.v2'
const initial = {
  neurons: [
    { id: 'a', name: 'اللغة', type: 'root', position: { x: 330, y: 248 }, parentId: null, collapsed: false },
    { id: 'b', name: 'Sound', type: 'root', position: { x: 927, y: 222 }, parentId: null, collapsed: false },
    { id: 'c', name: 'الإيقاع', type: 'free', position: { x: 443, y: 494 }, parentId: 'a', collapsed: false },
    { id: 'd', name: 'Patterns', type: 'level', position: { x: 865, y: 474 }, parentId: 'b', collapsed: false }
  ],
  viewport: { x: 0, y: 0, zoom: 1 }
}
const ab = { id: 'one', source: 'a', target: 'b' }
const cd = { id: 'two', source: 'c', target: 'd' }
const ac = { id: 'three', source: 'a', target: 'c' }

async function setup(page: Page, data: unknown = initial) {
  await page.addInitScript(([k, v]) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, v)
  }, [key, JSON.stringify(data)])
  await page.goto('/')
}
const read = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key)
const node = (page: Page, id: string) => page.locator('.react-flow__node[data-id="' + id + '"]')
const tool = (page: Page) => page.getByRole('button', { name: 'Connect neurons' })
const threads = (page: Page) => page.locator('path.thread-hit')
async function pair(page: Page, a: string, b: string) {
  await tool(page).click()
  await node(page, a).click()
  await node(page, b).click()
}
async function onThread(page: Page, index = 0, touch = false) {
  const point = await threads(page).nth(index).evaluate(el => {
    const path = el as SVGPathElement
    const p = path.getPointAtLength(path.getTotalLength() * .5).matrixTransform(path.getScreenCTM()!)
    return [p.x, p.y]
  })
  if (touch) await page.touchscreen.tap(point[0], point[1])
  else await page.mouse.click(point[0], point[1] + 6)
  await expect(page.getByRole('dialog')).toBeVisible()
}

test('drag and tap connections allow cycles without changing branches, backup and reload', async ({ page }) => {
  await setup(page)
  await expect(node(page,'a')).toBeVisible()
  const old = await page.evaluate(k => localStorage.getItem(k), key)
  await tool(page).click()
  await page.mouse.move(330,248)
  await page.mouse.down()
  await page.mouse.move(650,195,{ steps: 8 })
  await expect(page.locator('.thread-preview path')).toBeVisible()
  await page.mouse.move(927,222)
  await page.mouse.up()
  await expect(threads(page)).toHaveCount(1)
  const backups = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('synapse.backup.'))
    .map(k => JSON.parse(localStorage.getItem(k)!)))
  expect(backups).toEqual([{v1:null, v2:old}])
  await pair(page,'b','c')
  await pair(page,'c','a')
  await pair(page,'c','d')
  await expect(threads(page)).toHaveCount(4)
  await expect(page.locator('path.branch')).toHaveCount(2)
  const snapshot = await read(page)
  expect(snapshot.neurons).toEqual(initial.neurons)
  expect(snapshot.viewport).toEqual(initial.viewport)
  expect(snapshot.synapses.map((s: Synapse) => s.source+s.target)).toEqual(['ab','bc','ca','cd'])
  expect(new Set(snapshot.synapses.map((s: Synapse) => s.id)).size).toBe(4)
  await page.reload()
  await expect(threads(page)).toHaveCount(4)
  expect(await read(page)).toEqual(snapshot)
  await page.mouse.move(5,5)
  await page.screenshot({ path: 'screenshots/synapses.png' })
})

test('self, reverse duplicates and Escape never change storage', async ({ page }) => {
  await setup(page, { ...initial, synapses:[ab] })
  await pair(page,'a','a')
  await expect(page.getByRole('status')).toContainText('different')
  await page.keyboard.press('Escape')
  await pair(page,'b','a')
  await expect(page.getByRole('status')).toContainText('Already connected')
  await page.keyboard.press('Escape')
  await tool(page).click()
  await page.mouse.move(443,494)
  await page.mouse.down()
  await page.mouse.move(700,480)
  await page.keyboard.press('Escape')
  await page.mouse.move(865,474)
  await page.mouse.up()
  await expect(page.locator('.thread-preview')).toHaveCount(0)
  expect((await read(page)).synapses).toEqual([ab])
})

test('wide thread target, multiline editor, cancellation and confirmed deletion', async ({ page }) => {
  await setup(page, { ...initial, synapses:[ab,cd] })
  await onThread(page)
  const text = 'كيف يغيّر الإيقاع معنى الكلام؟\nListen for changes in emphasis.'
  const field = page.getByRole('textbox')
  await field.fill(text)
  await page.screenshot({ path: 'screenshots/synapse-editor.png' })
  await page.getByText('Save',{exact:true}).click()
  await expect(page.getByText('Listen for',{exact:false})).toHaveCount(0)
  await page.reload()
  await onThread(page)
  await expect(field).toHaveValue(text)
  await field.fill('discard')
  await page.getByRole('button',{name:'Cancel'}).click()
  await onThread(page)
  await expect(field).toHaveValue(text)
  await field.fill('Edited تغيير')
  await page.getByText('Save',{exact:true}).click()
  expect((await read(page)).synapses[0].explanation).toBe('Edited تغيير')
  await onThread(page)
  await page.getByText('Delete',{exact:true}).click()
  await page.getByRole('button',{name:'Cancel'}).click()
  await expect(field).toHaveValue('Edited تغيير')
  await page.getByText('Delete',{exact:true}).click()
  await page.getByRole('button',{name:'Delete synapse'}).click()
  await page.reload()
  await expect(threads(page)).toHaveCount(1)
  expect(await read(page)).toEqual({...initial, synapses:[cd]})
})

test('movement, folding, hidden subtree cleanup and unrelated edges', async ({ page }) => {
  const bd = { id:'four', source:'b', target:'d' }
  await setup(page,{...initial,synapses:[ab,cd,ac,bd]})
  await expect(threads(page)).toHaveCount(4)
  const path = await threads(page).nth(1).getAttribute('d')
  await page.mouse.move(443,494)
  await page.mouse.down()
  await page.mouse.move(380,534,{steps:12})
  await page.mouse.up()
  await expect.poll(() => threads(page).nth(1).getAttribute('d')).not.toBe(path)
  await node(page,'a').click()
  await page.getByLabel('Collapse branch').click()
  await expect(threads(page)).toHaveCount(2)
  await page.reload()
  await expect(threads(page)).toHaveCount(2)
  await node(page,'a').click()
  await page.getByLabel('Expand branch').click()
  await expect(threads(page)).toHaveCount(4)
  await page.getByLabel('Collapse branch').click()
  await page.getByLabel('Delete',{exact:true}).click()
  await expect(page.getByRole('dialog')).toContainText('3 linked synapses')
  await page.getByRole('dialog').getByText('Delete',{exact:true}).click()
  await page.reload()
  await expect(threads(page)).toHaveCount(1)
  expect((await read(page)).synapses).toEqual([bd])
  expect((await read(page)).neurons).toEqual([initial.neurons[1],initial.neurons[3]])
})

test.describe('touch connection', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test('tap, cancel, connect and open editor', async ({ page }) => {
    await setup(page,{...initial,viewport:{x:10,y:250,zoom:.29}})
    await tool(page).tap()
    await node(page,'a').tap()
    await page.getByLabel('Cancel connection').tap()
    await expect(threads(page)).toHaveCount(0)
    await tool(page).tap()
    await node(page,'a').tap()
    await node(page,'b').tap()
    await expect(threads(page)).toHaveCount(1)
    await onThread(page,0,true)
    await page.getByRole('textbox').fill('اختبار')
    await page.getByText('Save',{exact:true}).tap()
    expect((await read(page)).synapses[0].explanation).toBe('اختبار')
  })
})

test('invalid endpoints, duplicates and invalid explanations remain protected', async ({ page }) => {
  await setup(page)
  await expect(node(page,'a')).toBeVisible()
  for (const synapses of [[{...ab,target:'gone'}],[{...ab,target:'a'}],[ab,{...cd,id:ab.id}],
    [ab,{...ab,id:'next',source:'b',target:'a'}],[{...ab,explanation:2}],null]) {
    const raw = JSON.stringify({...initial,synapses})
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,raw])
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('Saving is disabled')
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(raw)
  }
})
