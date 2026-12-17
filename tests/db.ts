import type { Page } from '@playwright/test'

// Read the actual primary store, never a LocalStorage mirror.
export async function record(page:Page, key='current', store='memory') {
  await page.locator('main:not([data-save="Saving"]), .startup').first().waitFor({ state:'attached' })
  return page.evaluate(([name,id])=>new Promise<any>((resolve,reject)=>{
    const open=indexedDB.open('SYNAPSE')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      const tx=db.transaction(name)
      const req=name==='points'?tx.objectStore(name).getAll():tx.objectStore(name).get(id)
      tx.oncomplete=()=>{db.close();resolve(req.result)}
      tx.onabort=()=>reject(tx.error)
    }
  }),[store,key])
}
export async function saved(page:Page):Promise<string> { return (await record(page)).raw }
export async function read(page:Page) { return JSON.parse(await saved(page)) }
export async function points(page:Page) { return record(page,'','points') }

export async function inject(page:Page,raw:string) {
  await page.evaluate(raw=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('SYNAPSE')
    open.onsuccess=()=>{
      const db=open.result
      const tx=db.transaction('memory','readwrite')
      const store=tx.objectStore('memory')
      const get=store.get('current')
      get.onsuccess=()=>store.put({...get.result,raw,revision:crypto.randomUUID()},'current')
      tx.oncomplete=()=>{db.close();resolve()}
      tx.onabort=()=>reject(tx.error)
    }
  }),raw)
}

export async function failWrites(page:Page) {
  await page.evaluate(()=>{
    const write=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(value,key) {
      if (key==='current' && !sessionStorage.getItem('retry')) throw new DOMException('full','QuotaExceededError')
      return write.call(this,value,key!)
    }
  })
}
