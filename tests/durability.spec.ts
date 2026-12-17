import { test, expect } from '@playwright/test'
import { record, read, failWrites, points } from './db'

const original={neurons:[{id:'entry',name:'صوت',position:{x:360,y:250},type:'root',parentId:null,collapsed:false}]}
const key='synapse.canvas.v2'
test('database denial and newer versions never start a blank canvas',async({page})=>{
  await page.addInitScript(()=>{
    if (sessionStorage.getItem('once')) return
    sessionStorage.setItem('once','true')
    indexedDB.open=()=>{throw new DOMException('denied','SecurityError')}
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('SecurityError')
  await expect(page.locator('.seed')).toHaveCount(0)
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=IDBFactory.prototype.open.call(indexedDB,'SYNAPSE',99)
    req.onsuccess=()=>{req.result.close();resolve()}
    req.onerror=()=>reject(req.error)
  }))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('VersionError')
  await expect(page.locator('.seed')).toHaveCount(0)
})

test('missing active record and deletion of a migrated database never reactivate legacy memory',async({page})=>{
  await page.addInitScript(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(original)])
  await page.goto('/')
  await expect(page.locator('.body')).toBeVisible()
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open('SYNAPSE')
    req.onsuccess=()=>{
      const db=req.result
      const tx=db.transaction('memory','readwrite')
      tx.objectStore('memory').delete('current')
      tx.oncomplete=()=>{db.close();resolve()}
      tx.onabort=()=>reject(tx.error)
    }
  }))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Recovery required')
  await expect(page.locator('.body')).toHaveCount(0)
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.deleteDatabase('SYNAPSE')
    req.onsuccess=()=>resolve()
    req.onerror=()=>reject(req.error)
  }))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Automatic import stopped')
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(JSON.stringify(original))
})

test('pending notebook changes recover on reload against matching revision',async({page})=>{
  await page.addInitScript(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(original)])
  await page.goto('/')
  await page.locator('.body').dblclick()
  await page.getByRole('button',{name:'+ New entry'}).click()
  await failWrites(page)
  await page.getByLabel('Entry title').fill('ملاحظة')
  await expect(page.getByRole('alert')).toContainText('QuotaExceededError')
  expect((await read(page)).entries).toBeUndefined()
  await page.reload()
  await expect(page.locator('.body')).toBeVisible()
  expect((await read(page)).entries[0]).toMatchObject({title:'ملاحظة',draft:true})
  expect(await page.evaluate(()=>sessionStorage.getItem('synapse.pending.v1'))).toBeNull()
})

test('daily snapshots require changed content and respect a new day',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-03-10T12:00:00Z'))
  await page.goto('/')
  await page.locator('.seed button').click()
  await page.getByRole('textbox').fill('First')
  await page.getByText('Create').click()
  await expect.poll(async()=> (await points(page)).length).toBe(1)
  await page.clock.setFixedTime(new Date('2026-03-11T12:00:00Z'))
  await page.getByLabel('Fit view').click()
  expect(await points(page)).toHaveLength(1)
  await page.getByLabel('Rename').click()
  await page.getByRole('textbox').fill('Second')
  await page.getByRole('button',{name:'Save',exact:true}).click()
  expect(await points(page)).toHaveLength(2)
  expect((await record(page)).sequence).toBe(2)
})

