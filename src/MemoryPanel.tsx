import { useLayoutEffect, useRef, useState } from 'react'
import { counts, exportFile, parseBackup, size } from './backup'
import type { Receipt } from './database'
import type { MemorySession } from './session'
import { decode, describe, type Snapshot } from './storage'

type Preview = { data: Snapshot; date:string; reason:string; local:boolean }
type Info = Awaited<ReturnType<MemorySession['info']>>
const date = (iso?:string) => iso ? new Date(iso).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}) : 'Not verified yet'

function Totals({data}: {data:Snapshot}) {
  const c = counts(data)
  return <dl>
    <dt>Neurons</dt><dd>{c.neurons}</dd>
    <dt>Synapses</dt><dd>{c.synapses}</dd>
    <dt>Notebook entries</dt><dd>{c.entries}</dd>
    <dt>Weekly activities</dt><dd>{data.rhythm?.activities.length ?? 0}</dd>
    <dt>Approximate size</dt><dd>{size(data)}</dd>
  </dl>
}

function FileButton({label,arabic,choose}:{label:string;arabic?:string;choose:(file:File)=>void}) {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <input type="file" hidden accept=".json,application/json" aria-label={label} ref={input} onChange={e=>{
      const file=e.currentTarget.files?.[0]
      e.currentTarget.value=''
      if (file) choose(file)
    }}/>
    <button onClick={()=>input.current?.click()}>{label}{arabic && <span lang="ar">{arabic}</span>}</button>
  </>
}

export function MemoryPanel({session,close,emergency}: {session:MemorySession;close:()=>void;emergency:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [info,setInfo] = useState<Info>()
  const [points,setPoints] = useState(false)
  const [preview,setPreview] = useState<Preview>()
  const [issued,setIssued] = useState<Receipt>()
  const [verified,setVerified] = useState<Receipt>()
  // Optional export verification is independent of the restore transaction.
  const proof = verified && verified.revision === info?.head.revision &&
    verified.revision === info.receipt?.revision && verified.checksum === info.receipt.checksum
    ? verified : undefined
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const [restoreFailed,setRestoreFailed] = useState(false)
  async function run(task:()=>Promise<void>) {
    setBusy(true)
    setMessage('')
    try { await task() } catch(e) {
      setMessage(describe(e))
      ref.current?.scrollTo(0,0)
    }
    finally { setBusy(false) }
  }
  const refresh = async () => setInfo(await session.info())
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    void run(refresh)
    return ()=>el.close()
  },[])
  function select(value?:Preview) {
    setRestoreFailed(false)
    setPreview(value)
    setMessage('')
    ref.current?.scrollTo(0,0)
  }
  async function previewBackup(value:Preview) {
    await refresh()
    select(value)
  }
  const exportCurrent = () => run(async()=>{
    setVerified(undefined)
    setIssued(undefined)
    setIssued(await session.exportCurrent())
  })
  const verify = issued && !proof && <div className="verify">
    <p>Open the file you just downloaded to verify it was saved.</p>
    <FileButton label="Verify exported file" choose={file=>run(async()=>{
      const receipt=await session.verifyExport(file,issued)
      await refresh()
      setVerified(receipt)
    })}/>
  </div>
  const privacy = <p>JSON files contain your personal knowledge in readable, unencrypted form. Keep an independent copy somewhere safe.</p>
  return <dialog className="memory" ref={ref} aria-label="Knowledge Memory"
    onCancel={e=>{e.preventDefault(); if(!busy) close()}}>
    <header>
      <h2>Knowledge Memory <small lang="ar" dir="rtl">الذاكرة المعرفية</small></h2>
      <button aria-label="Close memory" disabled={busy} onClick={close}>×</button>
    </header>
    {message && <div className="memory-error" role="alert">{message}</div>}
    {busy && <p role="status">Checking local memory…</p>}
    <fieldset disabled={busy}>
    {!info ? !busy && <>
      <button onClick={()=>run(refresh)}>Retry</button>
      <button onClick={emergency}>Download recovery copy</button>
    </> : preview ? <>
      <h3>{preview.local ? 'Restore point preview' : 'Backup preview'}</h3>
      <p>{preview.reason} · {date(preview.date)}</p>
      <Totals data={preview.data}/>
      <p className="warning">Restoring replaces your current memory, including notebooks, drafts and weekly activities. Nothing will be merged.</p>
      <p id="restore-step">Replace memory will first save and verify your current memory in Restore Points.
        If that fails, your current memory stays in place.</p>
      {!restoreFailed && <>
        <button onClick={exportCurrent}>Export current memory</button>
        <p>Optional · This downloads a readable, unencrypted copy.</p>
      </>}
      <footer>
        <button onClick={()=>select()}>Cancel</button>
        <button className="primary" aria-describedby="restore-step" disabled={restoreFailed} onClick={()=>run(async()=>{
          try {
            await session.replace(preview.data,{revision:info.head.revision,reason:preview.local?'Before local restore':'Before external restore'})
          } catch (error) {
            setRestoreFailed(true)
            throw Error('Restore stopped. '+describe(error)+' Cancel and reopen the preview to retry.')
          }
          location.reload()
        })}>Replace memory</button>
      </footer>
    </> : points ? <>
      <button onClick={()=>setPoints(false)}>← Knowledge Memory</button>
      <h3>Restore Points · <bdi lang="ar">نقاط الاستعادة</bdi></h3>
      <p>Up to seven local snapshots. These are not independent backups. Deleting browser site data can erase all of them.</p>
      {!info.points.length && <p>No restore points yet.</p>}
      {info.points.map(point=><section key={point.id}>
        <strong>{point.reason}</strong>
        <p>{date(point.createdAt)} · {size(decode(point.raw))}</p>
        <p>{point.counts.neurons} neurons · {point.counts.synapses} Synapses · {point.counts.entries} entries</p>
        <div className="point-actions">
          <button onClick={()=>run(async()=>{ await exportFile(decode(point.raw),'SYNAPSE-point') })}>Export point</button>
          <button onClick={()=>run(()=>previewBackup({data:decode(point.raw),date:point.createdAt,reason:point.reason,local:true}))}>Preview restore</button>
        </div>
      </section>)}
    </> : <>
      <Totals data={decode(info.head.raw)}/>
      <dl><dt>Last saved locally</dt><dd>{date(info.head.savedAt)}</dd>
        <dt>Last verified export</dt><dd>{date(info.receipt?.date)}</dd></dl>
      <p>Wait for “Saved locally” before closing. A forced exit can interrupt pending writes.</p>
      {privacy}
      <div className="memory-actions">
        <button onClick={exportCurrent}>Export Memory <span lang="ar">تصدير الذاكرة</span></button>
        {verify}
        {proof && <p role="status">Export verified</p>}
        <FileButton label="Restore Memory" arabic="استعادة الذاكرة" choose={file=>run(async()=>{
          const parsed=await parseBackup(await file.text())
          await previewBackup({data:parsed.data,date:parsed.date,reason:'External backup',local:false})
        })}/>
        <button onClick={()=>{select();setPoints(true)}}>Restore Points <span lang="ar">نقاط الاستعادة</span></button>
      </div>
    </>}
    </fieldset>
  </dialog>
}
