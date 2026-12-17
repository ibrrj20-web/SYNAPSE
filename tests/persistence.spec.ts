import { test, expect, type Page } from '@playwright/test'
import { createServer } from 'vite'

const v1 = 'synapse.canvas.v1'
const v2 = 'synapse.canvas.v2'
const root = { id: 'one', name: 'تجربة', position: { x: 340.25, y: 315 } }
const complete = { ...root, type: 'root', parentId: null, collapsed: false }
const viewport = { x: 15, y: -12, zoom: 1.1 }
const legacy = JSON.stringify({ neurons: [root] })
const affected = JSON.stringify({ neurons: [root], viewport })
const child = { id: 'two', type: 'book', author: 'Author', name: 'Title', parentId: 'one',
  position: { x: 690, y: 305.5 }, collapsed: false }

async function seed(page: Page, raw: string, old: string | null = legacy) {
  await page.addInitScript(({ v1, v2, old, raw }) => {
    if (localStorage.getItem(v2) !== null) return
    if (old !== null) localStorage.setItem(v1, old)
    localStorage.setItem(v2, raw)
  }, { v1, v2, old, raw })
  await page.goto('/')
}
const saved = (page: Page) => page.evaluate(k => localStorage.getItem(k), v2)
const copies = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter(k => k.startsWith('synapse.backup.pre-repair.')).map(k => JSON.parse(localStorage.getItem(k)!)))

test('repair actual legacy shape in v2, back up first and save a new branch', async ({ page }) => {
  await seed(page, affected)
  await expect(page.locator('.body')).toHaveText(root.name)
  await expect.poll(() => copies(page)).toEqual([{ v1: legacy, v2: affected }])
  await expect.poll(async () => JSON.parse((await saved(page))!)).toEqual({ neurons: [complete], viewport })
  await page.locator('.body').click()
  await page.getByLabel('Add child').click()
  await page.getByRole('textbox').fill('Child')
  await page.getByText('Create').click()
  await expect(page.locator('.body')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('path.branch')).toHaveCount(1)
  expect(JSON.parse((await saved(page))!).neurons[1].parentId).toBe(root.id)
  expect(await copies(page)).toEqual([{ v1: legacy, v2: affected }])
})

test('mixed snapshot retains typed children and edits to the root', async ({ page }) => {
  const edited = { ...root, name: 'Edited', position: { x: 215, y: 268 } }
  await seed(page, JSON.stringify({ neurons: [child, edited], viewport }))
  await expect(page.locator('path.branch')).toHaveCount(1)
  expect(JSON.parse((await saved(page))!)).toEqual({ neurons: [child, { ...complete, ...edited }], viewport })
})

test('valid v2 loads even if v1 is unreadable', async ({ page }) => {
  const original = { neurons: [complete, child], viewport }
  await seed(page, JSON.stringify(original), '{')
  await expect(page.locator('path.branch')).toHaveCount(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(JSON.parse((await saved(page))!)).toEqual(original)
})

test('interruption after backup resumes safely on refresh', async ({ page }) => {
  await page.addInitScript(({ v1, v2, legacy, affected }) => {
    if (localStorage.getItem(v2) !== null) return
    localStorage.setItem(v1, legacy)
    localStorage.setItem(v2, affected)
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === v2) throw new DOMException('interrupted', 'QuotaExceededError')
      write.call(this, key, value)
    }
  }, { v1, v2, legacy, affected })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('QuotaExceededError')
  expect(await saved(page)).toBe(affected)
  expect(await copies(page)).toEqual([{ v1: legacy, v2: affected }])
  await page.reload()
  await expect.poll(async () => JSON.parse((await saved(page))!)).toEqual({ neurons: [complete], viewport })
  expect(await copies(page)).toHaveLength(1)
})

for (const [label, raw] of Object.entries({
  malformed: '{"neurons":[',
  incompatible: JSON.stringify({ neurons: [complete], version: 3 }),
  orphan: JSON.stringify({ neurons: [child] }),
  ambiguous: JSON.stringify({ neurons: [{ ...root, id: 'other' }] }),
  duplicate: JSON.stringify({ neurons: [complete, complete] })
})) {
  test(label + ' is protected during preview and export', async ({ page }) => {
    await seed(page, raw)
    await expect(page.getByRole('alert')).toContainText('Saving is disabled')
    await page.getByText('Preview Phase 1 read-only').click()
    await expect(page.locator('.body')).toHaveText(root.name)
    const download = page.waitForEvent('download')
    await page.getByText('Download originals').click()
    const stream = await (await download).createReadStream()
    let data = ''
    for await (const part of stream) data += part.toString()
    expect(JSON.parse(data)).toEqual({ v1: legacy, v2: raw })
    expect(await saved(page)).toBe(raw)
  })
}

test('stale tab cannot replace a newer snapshot', async ({ page }) => {
  await seed(page, JSON.stringify({ neurons: [complete], viewport }))
  await expect(page.locator('.body')).toHaveText(root.name)
  const newer = JSON.stringify({ neurons: [complete, child], viewport })
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [v2, newer])
  await page.locator('.body').click()
  await page.getByRole('button',{name:'Rename'}).click()
  await page.getByRole('textbox').fill('Stale')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('another tab')
  expect(await saved(page)).toBe(newer)
})

test('failed backup blocks migration and protects both records', async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('synapse.backup.')) throw new DOMException('full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await seed(page, affected)
  await expect(page.getByRole('alert')).toContainText('Saving is disabled')
  expect(await page.evaluate(k => localStorage.getItem(k), v1)).toBe(legacy)
  expect(await saved(page)).toBe(affected)
  expect(await copies(page)).toEqual([])
})

test('development server restart keeps the same browser data', async ({ page }) => {
  test.setTimeout(90000)
  const port = 5197
  const start = async () => {
    const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
      cacheDir: 'node_modules/.vite-restart-test', logLevel: 'error' })
    return server.listen()
  }
  let server = await start()
  try {
    const url = 'http://127.0.0.1:' + port
    await page.goto(url)
    await page.locator('.seed button').click()
    await page.getByRole('textbox').fill('Restart')
    await page.getByText('Create').click()
    await page.getByLabel('Add child').click()
    await page.getByRole('textbox').fill('Branch')
    await page.getByText('Create').click()
    await expect(page.locator('path.branch')).toHaveCount(1)
    await page.getByLabel('Connect neurons').click()
    await page.locator('.body').first().click()
    await page.locator('.body').last().click()
    await expect(page.locator('path.thread-hit')).toHaveCount(1)
    await page.locator('.body').first().dblclick()
    await page.getByRole('button',{name:'+ New entry'}).click()
    await page.getByRole('textbox',{name:'Entry text'}).fill('Restart notebook')
    await page.getByRole('button',{name:'Back to canvas'}).click()
    await page.getByRole('button',{name:'Learning details'}).click()
    await page.getByRole('radio',{name:/Currently Learning/}).check()
    await page.getByRole('textbox',{name:/Why am I learning/}).fill('Restart purpose')
    await page.getByRole('button',{name:'Done'}).click()
    await expect(page.locator('.body[data-state=learning]')).toHaveCount(1)
    const before = await saved(page)
    await page.goto('about:blank')
    await server.close()
    server = await start()
    await page.goto(url)
    await expect(page.locator('path.branch')).toHaveCount(1)
    await expect(page.locator('path.thread-hit')).toHaveCount(1)
    expect(await saved(page)).toEqual(before)
    await expect(page.locator('.body[data-state=learning]')).toHaveCount(1)
    await page.locator('.body').first().dblclick()
    await expect(page.getByText('Restart notebook')).toBeVisible()
  } finally {
    await server.close()
  }
})
