import {useEffect, useRef, useState} from 'react'
import type {MemorySession} from './session'

export function Update({session,idle}:{session:MemorySession; idle:boolean}) {
  const [waiting,setWaiting] = useState<ServiceWorker>()
  const [notice,setNotice] = useState('')
  const lock = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    if (!navigator.serviceWorker) {
      setNotice('Offline storage unavailable. Use HTTPS or localhost.')
      return
    }
    const sw = navigator.serviceWorker
    let registration:ServiceWorkerRegistration|undefined
    function detect(){
      const installing = registration?.installing
      if (installing) installing.onstatechange = ()=>{
        if(installing.state==='installed' && sw.controller) setWaiting(installing)
        if(installing.state==='redundant') setNotice('Offline installation failed. Reopen online to retry.')
      }
      if (registration?.waiting && sw.controller) setWaiting(registration.waiting)
    }
    function applied(){
      if(lock.current?.open && session.state().phase==='Saved locally') location.reload()
    }
    function message(event:MessageEvent){
      if(event.data==='close-other-tabs'){
        lock.current?.close()
        setNotice('Close other SYNAPSE windows first.')
      }
    }
    sw.addEventListener('controllerchange',applied)
    sw.addEventListener('message',message)
    void sw.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
      registration=reg
      reg.addEventListener('updatefound',detect)
      detect()
    }).catch(()=>setNotice('Offline installation unavailable. Reopen online to retry.'))
    return ()=>{
      registration?.removeEventListener('updatefound',detect)
      sw.removeEventListener('controllerchange',applied)
      sw.removeEventListener('message',message)
    }
  },[session])
  async function apply(){
    if(!waiting || !idle) return
    lock.current!.showModal()
    try {
      await session.flush()
      if(waiting.state!=='installed') throw Error()
      waiting.postMessage('apply')
    } catch {
      lock.current?.close()
      setNotice('Update paused. Check saved changes and retry.')
    }
  }
  return <>
    {idle && (waiting || notice) && <div className="update" role="status">
      {notice || 'Update available'}
      {waiting && <button onClick={apply}>Update &amp; reopen</button>}
    </div>}
    {waiting && <dialog ref={lock} aria-label="Updating SYNAPSE" onCancel={e=>e.preventDefault()}>
      Updating SYNAPSE…
    </dialog>}
  </>
}
