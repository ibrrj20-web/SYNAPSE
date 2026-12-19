import {useEffect,useRef,useState} from 'react'
import type { MemorySession } from './session'
import { describe, type Snapshot } from './storage'
import { apply, review, type Choice, type Review } from './sync'

function summary(data:Snapshot) {
  return [data.neurons.length,data.synapses?.length ?? 0,data.entries?.length ?? 0,
    data.rhythm?.activities.length ?? 0].join(' / ')
}

export function SyncPanel({memory,owner,busy,working}:{memory:MemorySession;owner:string;busy:boolean;working:(v:boolean)=>void}) {
  const [plan,setPlan]=useState<Review>()
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const active=useRef(true)
  useEffect(()=>()=>{active.current=false},[])
  async function run(choice?:Choice) {
    if (busy) return
    working(true)
    setMessage(choice ? 'Saving…' : 'Checking cloud copy…')
    setError('')
    try {
      if (!choice) {
        const next=await review(memory,owner)
        setMessage('')
        if(next.status==='equal' && next.head.sync?.base?.revision===next.revision) setMessage('Up to date.')
        else setPlan(next)
      } else if (plan) {
        await apply(memory,plan,choice,()=>active.current)
        setPlan(undefined)
        setMessage('Synced. Run Sync now on your other device.')
      }
    } catch(e) {
      setPlan(undefined)
      setMessage('')
      setError(describe(e))
    } finally {working(false)}
  }
  return <section className="sync" aria-label="Device sync">
    {!plan && <button type="button" disabled={busy} onClick={()=>run()}>Sync now</button>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {plan && !busy && <>
      <p>Neurons / Synapses / Entries / Weekly activities</p>
      <div>Device · {summary(plan.local)}</div>
      <div>Cloud · {plan.cloud ? summary(plan.cloud) : 'No copy'}</div>
      {plan.changedAt && <p>Cloud saved {new Date(plan.changedAt).toLocaleString()}</p>}
      {!plan.head.sync && plan.status!=='empty' && <p>Continuing pairs this browser’s memory with the account above.</p>}
      {plan.status==='empty' && <p>Nothing to sync yet.</p>}
      {plan.status==='missing' && <p role="alert">The paired cloud copy is missing. Sync paused to protect your memory.</p>}
      {plan.status==='conflict' && <p role="alert">The two copies differ. Choose one complete version. The other will be saved in local Restore Points. No automatic merge.</p>}
      {plan.status==='equal' && <button onClick={()=>run('link')}>Confirm matching copies</button>}
      {(plan.status==='upload' || plan.status==='conflict') &&
        <button onClick={()=>run('upload')}>{plan.cloud?'Replace cloud with device':'Upload this memory'}</button>}
      {(plan.status==='download' || plan.status==='conflict') &&
        <button onClick={()=>run('download')}>Replace device with cloud</button>}
      <button onClick={()=>setPlan(undefined)}>Cancel sync</button>
    </>}
  </section>
}
