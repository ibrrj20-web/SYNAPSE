import { useEffect, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import App from './App'
import { pendingKey, startSession, type MemorySession } from './session'
import { decode, describe, downloadJSON, downloadOriginals, originals, previewLegacy, type Originals } from './storage'
import { recoveryData } from './database'
import { exportFile, parseBackup } from './backup'

function Recovery({error}:{error:string}) {
  const [preview,setPreview] = useState(false)
  const [problem,setProblem] = useState('')
  const [issued,setIssued] = useState('')
  const [verified,setVerified] = useState(false)
  let legacy:Originals|undefined, pending:string|null = null
  try { legacy = originals() } catch { /* browser access denied */ }
  try { pending = sessionStorage.getItem(pendingKey) } catch { /* browser access denied */ }
  const old = legacy?.v1 && previewLegacy(legacy.v1)
  async function recover() {
    try {
      if (pending) {
        const data=decode(JSON.parse(pending).raw)
        setIssued((await exportFile(data,'SYNAPSE-pending')).checksum)
      } else downloadJSON(await recoveryData(),'SYNAPSE-recovery.json')
    } catch(e) {
      setProblem(describe(e))
      if (pending) downloadJSON({pending},'SYNAPSE-pending-raw.json')
    }
  }
  return <>
    {preview && old && <ReactFlowProvider><App initial={old}/></ReactFlowProvider>}
    <div role="alert" className="recovery startup">
      <strong>Recovery required</strong>
      <p>{error}. Saving is disabled to protect the original data.</p>
      <p>Recovery downloads contain readable, unencrypted personal data.</p>
      <p>You can restore a verified Memory export in a fresh browser profile. Keep this profile intact for recovery.</p>
      <div>
        {legacy && (legacy.v1 !== null || legacy.v2 !== null) &&
          <button onClick={()=>downloadOriginals(legacy!)}>Download originals</button>}
        {old && <button onClick={()=>setPreview(true)}>Preview Phase 1 read-only</button>}
        <button onClick={recover}>{pending?'Export pending edits':'Download database recovery copy'}</button>
        <button onClick={()=>location.reload()}>Retry</button>
      </div>
      {issued && <label>Verify the pending export before using the saved database
        <input type="file" accept=".json" onChange={async e=>{
          const file=e.target.files?.[0]
          if (!file) return
          try {
            if ((await parseBackup(await file.text())).checksum!==issued) throw Error('File does not match pending edits')
            setVerified(true)
          } catch(e) {setProblem(describe(e))}
        }}/>
      </label>}
      {verified && <button onClick={()=>{
        sessionStorage.removeItem(pendingKey)
        location.reload()
      }}>Use saved database and discard the exported pending edits from this tab</button>}
      {problem && <p>{problem}</p>}
    </div>
  </>
}

export function Startup() {
  const [session,setSession] = useState<MemorySession>()
  const [error,setError] = useState('')
  useEffect(()=>{
    void startSession().then(setSession,e=>setError(describe(e)))
  },[])
  if (error) return <Recovery error={error}/>
  if (!session) return <div className="loading">Opening local memory…</div>
  return <ReactFlowProvider><App session={session} initial={session.initial}/></ReactFlowProvider>
}
