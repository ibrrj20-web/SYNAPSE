import { test, expect, type Page } from '@playwright/test'
import type { NeuronRecord } from '../src/storage'

const key = 'synapse.canvas.v2'
const read = (page: Page): Promise<NeuronRecord[]> =>
  page.evaluate(k => JSON.parse(localStorage.getItem(k)!).neurons, key)

test('migrates a Phase 1 canvas without modifying the original', async ({ page }) => {
  const legacy = {
    neurons: [{ id: 'existing', name: 'اختبار', position: { x: 450.25, y: 270.5 } },
      { id: 'second', name: 'Test', position: { x: 882, y: 418 } }],
    viewport: { x: -18, y: 22, zoom: 1.1 }
  }
  await page.addInitScript(value => localStorage.setItem('synapse.canvas.v1', value), JSON.stringify(legacy))
  await page.goto('/')
  await expect(page.locator('.body')).toHaveCount(2)
  await expect.poll(() => read(page)).toEqual(legacy.neurons.map(n =>
    ({ ...n, type: 'root', parentId: null, collapsed: false })))
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).viewport, key)).toEqual(legacy.viewport)
  await page.locator('.body').first().click()
  await page.getByLabel('Add child').click()
  await page.getByRole('textbox').fill('Child')
  await page.getByText('Create').click()
  await page.reload()
  await expect(page.locator('.body')).toHaveCount(3)
  expect(await page.evaluate(() => localStorage.getItem('synapse.canvas.v1'))).toBe(JSON.stringify(legacy))
  expect((await read(page))[2].parentId).toBe('existing')
})

test('invalid circular data is never overwritten', async ({ page }) => {
  const raw = JSON.stringify({ neurons: ['a','b'].map((id,i) => ({
    id, parentId: i ? 'a' : 'b', name: id, position: { x: 0, y: 0 }, type: 'free', collapsed: false
  })) })
  await page.addInitScript(([k,v]) => localStorage.setItem(k,v), [key,raw])
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Saving is disabled')
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(raw)
})

test('branches, books, movement, collapse, refresh and subtree deletion', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const node = (name: string) => page.getByText(name, { exact: true })
  const edges = page.locator('path.branch')
  const dialog = page.getByRole('dialog')
  const root = 'المعرفة'
  const level = 'Level 01'
  const book = 'كتاب تجريبي'
  const add = async (parent: string, type: string, name: string, author?: string) => {
    await node(parent).click()
    await button('Add child').click()
    await page.getByRole('combobox').selectOption(type)
    await dialog.locator('[name=name]').fill(name)
    if (author) {
      await button('Create').click()
      await expect(dialog).toBeVisible()
      await page.getByLabel('Author name').fill(author)
    }
    await button('Create').click()
    await expect(node(name)).toBeVisible()
  }
  const screenshot = async (name: string) => {
    await page.mouse.click(75,200)
    await page.mouse.move(0,0)
    await expect(page.locator('.context')).toHaveCount(0)
    await page.screenshot({ path: 'screenshots/' + name + '.png' })
  }
  await page.locator('.seed button').click()
  await page.getByRole('textbox').fill(root)
  await button('Create').click()
  await screenshot('root')
  await add(root, 'level', level)
  await add(root, 'book', book, 'Test Author')
  await add(root, 'subdiscipline', 'فرع تجريبي')
  await expect(edges).toHaveCount(3)
  await expect(node(book)).toHaveCSS('direction','rtl')
  await expect(node('Test Author')).toHaveCSS('direction','ltr')
  await screenshot('branches')
  await node(book).click()
  await button('Rename').click()
  await page.getByLabel('Book title').fill('كتاب الاختبار')
  await page.getByLabel('Author name').fill('اسم المؤلف')
  await button('Save').click()
  await expect(node('اسم المؤلف')).toBeVisible()
  await add(level, 'free', 'Item A')
  await button('Fit view').click()
  await add('Item A','book','Test Book','Test Author')
  await button('Fit view').click()
  await expect(edges).toHaveCount(5)
  const firstPath = await edges.first().getAttribute('d')
  const box = (await node(level).boundingBox())!
  const before = await read(page)
  for (const [i,n] of before.entries()) {
    for (const m of before.slice(i+1)) {
      expect(Math.abs(n.position.x-m.position.x) >= 190 || Math.abs(n.position.y-m.position.y) >= 136).toBeTruthy()
    }
  }
  await page.mouse.move(box.x+10,box.y+10)
  await page.mouse.down()
  await page.mouse.move(box.x-30,box.y-85,{ steps: 10 })
  await page.mouse.up()
  await expect.poll(() => edges.first().getAttribute('d')).not.toBe(firstPath)
  const moved = await read(page)
  expect(moved[1].position).not.toEqual(before[1].position)
  expect(moved.filter((_,i) => i !== 1)).toEqual(before.filter((_,i) => i !== 1))
  expect(moved.map(n => n.parentId)).toEqual([null,moved[0].id,moved[0].id,moved[0].id,moved[1].id,moved[4].id])
  await button('Fit view').click()
  for (const body of await page.locator('.body').all()) {
    const rect = (await body.boundingBox())!
    expect(rect.x).toBeGreaterThan(55)
    expect(rect.x + rect.width).toBeLessThan(1385)
  }
  await screenshot('nested')
  await node(level).click()
  await button('Collapse branch').click()
  await expect(edges).toHaveCount(3)
  await expect(node('Item A')).toBeHidden()
  await button('Fit view').click()
  await screenshot('collapsed')
  await page.reload()
  await expect(edges).toHaveCount(3)
  await expect(node('Test Book')).toBeHidden()
  expect(await read(page)).toEqual(moved.map((n,i) => ({ ...n, collapsed: i === 1 })))
  await node(root).click()
  await button('Collapse branch').click()
  await expect(edges).toHaveCount(0)
  await button('Expand branch').click()
  await expect(edges).toHaveCount(3)
  await node(level).click()
  await button('Expand branch').click()
  await expect(edges).toHaveCount(5)
  expect(await read(page)).toEqual(moved)
  await button('Collapse branch').click()
  await button('Delete').click()
  await expect(dialog).toContainText('2 descendants')
  await button('Cancel').click()
  expect(await read(page)).toHaveLength(6)
  await button('Delete').click()
  await dialog.getByText('Delete', { exact: true }).click()
  await expect(edges).toHaveCount(2)
  await page.reload()
  await expect(edges).toHaveCount(2)
  expect((await read(page)).map(n => n.name)).toEqual([root,'كتاب الاختبار','فرع تجريبي'])
})

test.describe('touch branches', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('create, edit, collapse and add while folded', async ({ page }) => {
    await page.goto('/')
    await page.locator('.seed button').tap()
    await page.getByRole('textbox').fill('جذر')
    await page.getByText('Create').tap()
    await page.getByLabel('Add child').tap()
    await page.getByRole('textbox').fill('فرع')
    await page.getByText('Create').tap()
    await page.getByLabel('Rename').tap()
    await page.getByRole('textbox').fill('فرع ١')
    await page.getByText('Save').tap()
    await page.getByLabel('Fit view').tap()
    await page.getByText('جذر').tap()
    await page.getByLabel('Collapse branch').tap()
    await expect(page.getByText('فرع ١')).toBeHidden()
    await page.getByLabel('Add child').tap()
    await page.getByRole('textbox').fill('فرع ٢')
    await page.getByText('Create').tap()
    await page.getByLabel('Fit view').tap()
    await expect(page.locator('path.branch')).toHaveCount(2)
    await expect(page.getByText('فرع ١')).toBeInViewport()
    await expect(page.getByText('فرع ٢')).toBeInViewport()
    const saved = await read(page)
    expect(saved[1].position).not.toEqual(saved[2].position)
  })
})
