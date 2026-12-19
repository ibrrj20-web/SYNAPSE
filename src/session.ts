import { commit, inspect, recordExport, saveBinding, startDatabase, type Binding, type Head, type Receipt, type Restore } from './database'
import { decode, describe, type Snapshot } from './storage'
import { exportFile, parseBackup } from './backup'

export const pendingKey = 'synapse.pending.v1'
type Pending = { base:string; inflight?:string; raw:string }
type State = { phase:'Saving'|'Saved locally'|'Save failed'|'Recovery required'; error?:string; unprotected?:boolean }

// Stable field order avoids writing when React Flow only remeasures the canvas.
export function serialize(data: Snapshot) {
  return JSON.stringify({
    neurons:data.neurons.map(({id,position,...fields})=>({id,position,...fields})),
    viewport:data.viewport ?? {x:0,y:0,zoom:1}, synapses:data.synapses, entries:data.entries, rhythm:data.rhythm
  })
}

export class MemorySession {
  private listeners = new Set<()=>void>()
  private status: State = { phase:'Saved locally' }
  private desired: string
  private running?: Promise<void>
  private inflight?: string
  private last: string
  private exclusive = false
  private unavailable?: string
  readonly initial: Snapshot

  constructor(private db: IDBDatabase, private head: Head, recovered?: string) {
    this.initial = decode(recovered ?? head.raw)
    this.last = serialize(decode(head.raw))
    this.desired = serialize(this.initial)
    const disconnect = (reason:string) => {
      this.unavailable = reason + ' Export edits and reload.'
      this.publish({phase:'Recovery required'})
    }
    db.onversionchange = () => {
      db.close()
      disconnect('Database version changed.')
    }
    db.onclose = () => disconnect('Database closed unexpectedly.')
    if (recovered) this.retry()
  }

  subscribe = (listener:()=>void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  state = () => this.status
  private publish(status:State) {
    this.status = this.unavailable ? {phase:'Recovery required',error:this.unavailable} : status
    this.listeners.forEach(fn=>fn())
  }
  private journal() {
    const record: Pending = {base:this.head.revision,inflight:this.inflight,raw:this.desired}
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify(record))
      return true
    } catch { return false }
  }
  private clear() {
    try { sessionStorage.removeItem(pendingKey) } catch { /* verified head wins on next load */ }
  }
  update(data:Snapshot) {
    const raw = serialize(data)
    if (raw === this.desired || this.exclusive) return
    this.desired = raw
    this.retry()
  }
  retry = () => {
    if (this.exclusive) return
    if (this.running) {
      this.publish({phase:'Saving',unprotected:!this.journal()})
      return
    }
    this.running = this.drain().finally(()=>{ this.running = undefined })
  }
  private async drain() {
    try {
      while (this.desired !== this.last) {
        const raw = this.desired
        this.inflight = crypto.randomUUID()
        this.publish({phase:'Saving',unprotected:!this.journal()})
        this.head = await commit(this.db,this.head,raw,this.inflight)
        this.last = raw
        this.inflight = undefined
      }
      this.clear()
      this.publish({phase:'Saved locally'})
    } catch (e) {
      this.inflight = undefined
      const warning = this.journal() ? '' : ' Pending edits are only in this tab. Download a copy before leaving.'
      this.publish({phase:'Save failed',error:describe(e)+warning})
    }
  }
  async flush() {
    while (this.running) await this.running
    if (this.status.error || this.last !== this.desired) throw Error(this.status.error ?? 'Save pending')
    return this.head
  }
  async info() {
    const head = await this.flush()
    return { head, ...await inspect(this.db,head) }
  }
  async exportCurrent() {
    const { head } = await this.info()
    const file = await exportFile(decode(head.raw))
    return { revision:head.revision, checksum:file.checksum, date:file.date }
  }
  async verifyExport(file: File, issued: Receipt) {
    const parsed = await parseBackup(await file.text())
    const head = await this.flush()
    if (issued.revision !== head.revision || parsed.checksum !== issued.checksum ||
        JSON.stringify(parsed.data) !== head.raw) throw Error('Select the exact file just exported from this memory.')
    await recordExport(this.db,head,issued)
    return issued
  }

  async bind(revision:string, binding:Binding, protect?:Snapshot) {
    const head=await this.flush()
    if (this.exclusive || this.running || revision!==head.revision) throw Error('Local memory changed. Review again.')
    this.exclusive=true
    try {
      this.head=await saveBinding(this.db,head,binding,protect)
      return this.head
    } finally {this.exclusive=false}
  }

  // Destructive changes become visible only after their safety point and head commit.
  async replace(data:Snapshot, restore?: Restore) {
    if (this.exclusive) throw Error('Operation already in progress')
    const head = await this.flush()
    if (this.exclusive || this.running) throw Error('Memory changed. Try again.')
    this.exclusive = true
    this.publish({phase:'Saving'})
    try {
      const raw = restore ? JSON.stringify(data) : serialize(data)
      this.head = await commit(this.db,head,raw,crypto.randomUUID(),restore)
      this.last = this.desired = serialize(data)
    } finally {
      this.exclusive = false
      // Failed replacements leave the original saved memory in place. The caller reports the error.
      this.publish({phase:'Saved locally'})
    }
  }
}

export async function startSession() {
  const { db,current } = await startDatabase()
  try {
    const journal = sessionStorage.getItem(pendingKey)
    let recovered: string | undefined
    if (journal) {
      const record:Pending = JSON.parse(journal)
      decode(record.raw)
      if (record.raw === current.raw) sessionStorage.removeItem(pendingKey)
      else if (record.base === current.revision || record.inflight === current.revision) recovered = record.raw
      else throw Error('Pending edits conflict with another tab. Save a recovery copy before continuing.')
    }
    return new MemorySession(db,current,recovered)
  } catch (error) {
    db.close()
    throw error
  }
}
