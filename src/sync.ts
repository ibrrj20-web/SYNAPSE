import { hash } from './backup'
import { decode, type Snapshot } from './storage'
import type { MemorySession } from './session'

const changed = 'The cloud copy changed. Review both copies again.'
const switched = 'Your account changed. Reopen Account before syncing.'
const invalid = 'Incompatible cloud memory. Neither copy was replaced.'
const offline = 'Sync unavailable. Your work stays on this device. Try again when connected.'

// The cloud uses complete revisions. Missing items in a newer revision represent deletions.
function pack(data:Snapshot) {
  return {version:1,neurons:data.neurons,synapses:data.synapses ?? [],entries:data.entries ?? [],
    activities:data.rhythm?.activities ?? []}
}

function unpack(value:unknown,local:Snapshot) {
  const v=value as ReturnType<typeof pack>
  if (!v || v.version!==1 || Object.keys(v).length!==5 ||
      ![v.neurons,v.synapses,v.entries,v.activities].every(Array.isArray)) throw Error(invalid)
  try {
    return decode(JSON.stringify({neurons:v.neurons,synapses:v.synapses,entries:v.entries,
      viewport:local.viewport,rhythm:{version:1,collapsed:local.rhythm?.collapsed ?? false,activities:v.activities}}))
  } catch { throw Error(invalid) }
}

// JSONB may reorder object keys. Array order and all text remain significant.
function fingerprint(data:Snapshot) {
  const stable=JSON.stringify(pack(data),(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v)
  return hash(stable)
}

async function identity(owner:string) {
  if (!navigator.onLine) throw Error(offline)
  const {getSupabaseClient,projectOrigin}=await import('./supabase')
  const project=projectOrigin()
  const client=getSupabaseClient()
  if (!client || !project) throw Error(offline)
  const {data:{session}}=await client.auth.getSession()
  if (!session || session.user.id!==owner || session.user.is_anonymous) throw Error(switched)
  return {client,token:session.access_token,account:project+'/'+owner}
}

async function exchange(owner:string,expected:string|null=null,upload?:Snapshot) {
  const {client,token}=await identity(owner)
  // Pin the bearer to the reviewed identity even if another tab signs in mid-request.
  const {data,error}=await client.rpc('asb_sync',{expected_owner:owner,
    expected_revision:expected,proposed:upload ? pack(upload) : null})
    .setHeader('Authorization','Bearer '+token).abortSignal(AbortSignal.timeout(20000))
  if (error) {
    if (error.code==='40001') throw Error(changed)
    if (error.code==='PGRST202') throw Error('Sync is not installed on this server yet.')
    if (error.code==='42501') throw Error(switched)
    if (error.code==='23514') throw Error('The server rejected this memory. Keep a local export.')
    throw Error(offline)
  }
  if (!data || data.owner!==owner || (data.revision===null)!==(data.payload===null) ||
      (data.revision!==null && (typeof data.revision!=='string' || !data.revision))) throw Error(invalid)
  await identity(owner)
  return data
}

export async function review(memory:MemorySession,owner:string) {
  const {account}=await identity(owner)
  const {head}=await memory.info()
  if (head.sync && head.sync.account!==account) throw Error('This memory is paired with another account. Use a separate browser profile.')
  const local=decode(head.raw)
  const remote=await exchange(owner)
  const cloud=remote.payload===null ? undefined : unpack(remote.payload,local)
  const digest=await fingerprint(local)
  const remoteDigest=cloud && await fingerprint(cloud)
  const base=head.sync?.base
  const empty=!local.neurons.length && !local.rhythm?.activities.length
  const status=!cloud ? (base ? 'missing' : empty ? 'empty' : 'upload') :
    digest===remoteDigest ? 'equal' :
    base ? (base.revision===remote.revision ? 'upload' : base.digest===digest ? 'download' : 'conflict') :
    empty ? 'download' : 'conflict'
  return {owner,account,head,local,cloud,digest,remoteDigest,status,revision:remote.revision,changedAt:remote.changedAt}
}

export type Review = Awaited<ReturnType<typeof review>>
export type Choice = 'upload'|'download'|'link'

export async function apply(memory:MemorySession,plan:Review,choice:Choice,active:()=>boolean) {
  const {owner,account,head,local,cloud,digest,remoteDigest,revision,status}=plan
  async function check() {
    if ((await identity(owner)).account!==account || !active()) throw Error(switched)
  }
  await check()
  if (choice==='upload' && (status==='upload' || status==='conflict')) {
    // Preserve the losing version before publishing. A lost response is resolved by re-reading.
    const reserved=await memory.bind(head.revision,head.sync ?? {account},status==='conflict' ? cloud : undefined)
    await check()
    const result=await exchange(owner,revision,local)
    if (!result.revision || await fingerprint(unpack(result.payload,local))!==digest) throw Error(invalid)
    await check()
    await memory.bind(reserved.revision,{account,base:{revision:result.revision,digest}})
    return
  }
  if (!cloud || !revision || !remoteDigest) throw Error(changed)
  const latest=await exchange(owner)
  if (latest.revision!==revision) throw Error(changed)
  await check()
  const binding={account,base:{revision,digest:remoteDigest}}
  if (choice==='link' && status==='equal') {
    await memory.bind(head.revision,binding)
  } else if (choice==='download' && (status==='download' || status==='conflict')) {
    await memory.replace(cloud,{reason:'Before cloud restore',revision:head.revision,binding})
    location.reload()
  } else throw Error(changed)
}
