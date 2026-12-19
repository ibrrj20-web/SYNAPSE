import { counts, schemaVersion } from './backup'
import { decode, describe, migrate, originals, type Snapshot } from './storage'

const marker = 'synapse.indexeddb.active'
const database = 'SYNAPSE'
const stores = ['memory','points']
type Store = IDBObjectStore
// Device-private pairing. Never include this in a portable snapshot or restore point.
export type Binding = { account:string; base?:{ revision:string; digest:string } }
export type Head = { revision: string; raw: string; savedAt: string; daily?: string; sequence: number; sync?:Binding }
export type Point = { id: string; createdAt: string; reason: string; sequence: number; raw: string; counts: ReturnType<typeof counts> }
export type Receipt = { revision: string; date: string; checksum: string }
export type Restore = {revision:string} & (
  {reason:'Before external restore'|'Before local restore'} |
  {reason:'Before cloud restore'; binding:Binding}
)

// Each future schema step runs inside the versionchange transaction, after a verified point.
const upgrades = new Map<number,(tx:IDBTransaction)=>Promise<void>>()
async function upgrade(tx:IDBTransaction, from:number) {
  const memory = tx.objectStore('memory')
  const head = checkHead(await request(memory.get('current')))
  await guard(memory,head)
  await addPoint(tx.objectStore('points'),head.raw,++head.sequence,'Before database upgrade')
  await verified(memory,'current',head)
  for (let version=from+1; version<=schemaVersion; version++) {
    const step = upgrades.get(version)
    if (!step) throw Error('Unsupported upgrade')
    await step(tx)
  }
}

function open() {
  return new Promise<IDBDatabase>((resolve,reject) => {
    const req = indexedDB.open(database,schemaVersion)
    let blocked = false
    req.onblocked = () => { blocked = true; reject(Error('Close other عصب tabs and retry the upgrade.')) }
    req.onerror = () => reject(req.error)
    req.onupgradeneeded = event => {
      if (event.oldVersion !== 0) {
        const tx = req.transaction!
        void upgrade(tx,event.oldVersion).catch(()=>{ if (!tx.error) tx.abort() })
        return
      }
      const db = req.result
      db.createObjectStore('memory').add('pending','status')
      db.createObjectStore('points',{keyPath:'id'})
    }
    req.onsuccess = () => {
      const db = req.result
      if (blocked) { db.close(); return }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve,reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// Only await IDB requests in a transaction. Report success after commit, never on put.
async function transaction<T>(db: IDBDatabase, mode: IDBTransactionMode,
  work: (memory:Store, points:Store) => Promise<T>) {
  const tx = db.transaction(stores,mode,{durability:'strict'})
  const done = new Promise<void>((resolve,reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error('Database transaction interrupted'))
  })
  // A synchronous exception in work can abort the transaction before its first request.
  try {
    const result = await work(tx.objectStore('memory'),tx.objectStore('points'))
    await done
    return result
  } catch (error) {
    try { tx.abort() } catch { /* already aborted */ }
    await done.catch(()=>{})
    throw error
  }
}

async function verified(store: Store, key: string, value: unknown) {
  await request(store.put(value,key))
  const copy = await request(store.get(key))
  if (JSON.stringify(copy) !== JSON.stringify(value)) throw Error('Database verification failed')
  return copy
}

function checkHead(head: Head) {
  if (!head || typeof head.raw !== 'string' || typeof head.revision !== 'string' || !head.revision ||
      !Number.isSafeInteger(head.sequence) || head.sequence < 0 || !Number.isFinite(Date.parse(head.savedAt))) {
    throw Error('Incomplete IndexedDB memory. Recovery required.')
  }
  if (head.sync !== undefined && (!head.sync || typeof head.sync.account!=='string' || !head.sync.account ||
    (head.sync.base !== undefined && (!head.sync.base || typeof head.sync.base.revision!=='string' ||
      typeof head.sync.base.digest!=='string')))) throw Error('Invalid device pairing. Recovery required.')
  decode(head.raw)
  return head
}

export async function startDatabase() {
  const db = await open()
  try {
    const current = await transaction(db,'readwrite',async (memory,points) => {
      const status = await request(memory.get('status'))
      const existing = await request(memory.get('current'))
      if (status === 'active') return checkHead(existing)
      // A missing active record is never permission to import an older canvas.
      if (status !== 'pending' || existing !== undefined || localStorage.getItem(marker) !== null ||
          await request(memory.count()) !== 1 || await request(points.count()) !== 0) {
        throw Error('Incomplete database. Automatic import stopped to protect your memory.')
      }
      const legacy = originals()
      const snapshot = migrate(legacy)
      const raw = JSON.stringify(snapshot)
      if (legacy.v1 !== null || legacy.v2 !== null) {
        const backup = await verified(memory,'migration',{ legacy, raw, createdAt:new Date().toISOString() })
        if (JSON.stringify(migrate(backup.legacy)) !== raw) throw Error('Migration backup mismatch')
      }
      const head: Head = { revision:crypto.randomUUID(), raw, savedAt:new Date().toISOString(), sequence:0 }
      const copy = checkHead(await verified(memory,'current',head))
      // Full serialized equality also checks ordering, IDs, rich documents and relationships.
      if (JSON.stringify(decode(copy.raw)) !== raw || JSON.stringify(legacy) !== JSON.stringify(originals())) {
        throw Error('Source changed during migration. Retry with other tabs closed.')
      }
      await verified(memory,'status','active')
      return head
    })
    if (localStorage.getItem(marker) === null) localStorage.setItem(marker,'1')
    return { db, current }
  } catch (error) {
    db.close()
    throw error
  }
}

export async function recoveryData() {
  const db = await open()
  try {
    return await transaction(db,'readonly',async (memory,points) => ({
      current:await request(memory.get('current')), migration:await request(memory.get('migration')),
      points:await request(points.getAll())
    }))
  } finally { db.close() }
}

async function guard(memory: Store, expected: Head) {
  const actual = await request(memory.get('current'))
  if (actual?.revision !== expected.revision || actual?.raw !== expected.raw ||
      JSON.stringify(actual.sync)!==JSON.stringify(expected.sync)) {
    throw Error('Saved canvas changed in another tab. Export your edits before reloading.')
  }
  if (await request(memory.get('status')) !== 'active') throw Error('Memory is not active')
}

function checkPoint(point: Point) {
  if (!point?.id || !Number.isFinite(Date.parse(point.createdAt)) || typeof point.reason !== 'string' ||
      !Number.isSafeInteger(point.sequence) || JSON.stringify(counts(decode(point.raw))) !== JSON.stringify(point.counts)) {
    throw Error('Restore point verification failed')
  }
  return point
}

async function addPoint(store: Store, raw: string, sequence: number, reason: string, preserveExisting=false) {
  const point: Point = { id:crypto.randomUUID(), createdAt:new Date().toISOString(), sequence,
    counts:counts(decode(raw)), reason, raw }
  try {
    await request(store.add(point))
  } catch (error) { throw Error('Could not create recovery point: '+describe(error)) }
  try {
    const copy = checkPoint(await request(store.get(point.id)))
    if (copy.raw !== raw || JSON.stringify(copy) !== JSON.stringify(point)) {
      throw Error('The saved copy differs from the current memory.')
    }
  } catch (error) { throw Error('Could not verify recovery point: '+describe(error)) }
  const ordered: Point[] = await request(store.getAll())
  ordered.sort((a,b)=>b.sequence-a.sequence)
  if (ordered[0]?.id !== point.id) throw Error('Recovery point sequence mismatch. Replacement stopped.')
  // Pairing or resolving a sync conflict must not evict a pre-existing backup.
  if (preserveExisting) return
  for (const old of ordered.slice(7)) await request(store.delete(old.id))
}

export function inspect(db:IDBDatabase, head:Head) {
  return transaction(db,'readonly',async(memory,points)=>{
    await guard(memory,head)
    const all: Point[] = await request(points.getAll())
    const receipt: Receipt | undefined = await request(memory.get('export'))
    return { points:all.map(checkPoint).sort((a,b)=>b.sequence-a.sequence), receipt }
  })
}

export function recordExport(db:IDBDatabase, head:Head, receipt:Receipt) {
  return transaction(db,'readwrite',async memory=>{
    await guard(memory,head)
    await verified(memory,'export',receipt)
  })
}

function pairing(head:Head, next:Binding) {
  if (head.sync && head.sync.account!==next.account) throw Error('This browser is paired with another account.')
  return next
}

// Reserve the local revision before publication. Never hold an IDB transaction across HTTP.
export function saveBinding(db:IDBDatabase, head:Head, binding:Binding, protect?:Snapshot) {
  return transaction(db,'readwrite',async(memory,points)=>{
    await guard(memory,head)
    const next = {...head,revision:crypto.randomUUID(),sync:pairing(head,binding)}
    if (protect) await addPoint(points,JSON.stringify(protect),++next.sequence,'Cloud copy before upload',true)
    else if (!head.sync) await addPoint(points,head.raw,++next.sequence,'Before linking account',true)
    return checkHead(await verified(memory,'current',next))
  })
}

export function commit(db:IDBDatabase, head:Head, raw:string, revision:string,
  restore?: Restore) {
  const next = decode(raw)
  const before = decode(head.raw)
  const remaining = new Set(next.neurons.map(n=>n.id))
  const removed = before.neurons.filter(n=>!remaining.has(n.id))
  const reason = removed.some(n=>!n.parentId) ? 'Before deleting a root' :
    removed.length ? 'Before deleting a branch' : undefined
  const content = ({neurons,entries,synapses,rhythm}: Snapshot) => JSON.stringify({neurons,entries,synapses,activities:rhythm?.activities ?? []})
  const now = new Date()
  const day = now.toLocaleDateString('sv-SE')
  const daily = day !== head.daily && content(before) !== content(next)
  return transaction(db,'readwrite',async(memory,points)=>{
    await guard(memory,head)
    let sequence = head.sequence
    if (restore && restore.revision !== head.revision) throw Error('Memory changed since preview. Open the backup again.')
    // The old head must round-trip through the points store before any replacement write.
    if (restore) await addPoint(points,head.raw,++sequence,restore.reason,restore.reason==='Before cloud restore')
    else if (reason) await addPoint(points,head.raw,++sequence,reason)
    else if (daily) await addPoint(points,raw,++sequence,'Daily snapshot')
    const value: Head = { raw, revision, sequence, daily:daily && !restore && !reason ? day : head.daily, savedAt:now.toISOString() }
    if (restore?.reason==='Before cloud restore') value.sync=pairing(head,restore.binding)
    else if (head.sync) value.sync=restore ? {account:head.sync.account} : head.sync
    return checkHead(await verified(memory,'current',value))
  })
}
