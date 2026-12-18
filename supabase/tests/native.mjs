// Windows-only disposable PostgreSQL. No external database connection parameters.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { runSuite } from './suite.mjs'

const dir = process.env.SYNAPSE_NATIVE_PG
if (!dir || process.platform !== 'win32') throw Error('Use the Windows test instructions.')
const require = createRequire(join(dir,'runner.cjs'))
const {Client} = require('pg')
const bin = join(dir,'node_modules','@embedded-postgres','windows-x64','native','bin')
const cluster = mkdtempSync(join(dir,'disposable-'))
const cli = (file,args)=>execFileSync(join(bin,file+'.exe'),args,{stdio:'ignore',windowsHide:true,timeout:45000})
const port = 55482
const password = randomUUID()
const pwFile=cluster+'.pw'
writeFileSync(pwFile,password+'\n',{flag:'wx',mode:0o600})
try {
  cli('initdb',['-D',cluster,'-U','postgres','-E','UTF8','--locale=C','--auth=scram-sha-256','--pwfile='+pwFile])
} finally { unlinkSync(pwFile) }
const control = (...args)=>cli('pg_ctl',['-D',cluster,'-w',...args])
const clients = []
async function connect(){
  const c = new Client({host:'127.0.0.1',port,user:'postgres',database:'postgres',password,ssl:false,
    connectionTimeoutMillis:5000,statement_timeout:15000})
  await c.connect()
  clients.push(c)
  return c
}

async function races(observer){
  const first=await connect(), second=await connect()
  const owner='11111111-1111-4111-8111-111111111111'
  async function compete(isolation,setup,one,two,expected) {
    const memory=randomUUID()
    const scope="owner_id='"+owner+"' and memory_id='"+memory+"'"
    const values="'"+owner+"','"+memory+"'"
    const expand=sql=>sql.replaceAll('@scope',scope).replaceAll('@ids',values)
    await observer.query(expand('insert into synapse.memories(owner_id,memory_id) values(@ids);'+setup))
    await first.query('begin')
    await first.query(expand(one))
    await second.query('begin isolation level '+isolation)
    const pending=second.query(expand(two)).then(()=>null,e=>e.code)
    let blocked=false
    for(let i=0;i<100 && !blocked;i++){
      const r=await observer.query('select $1::int = any(pg_blocking_pids($2)) as waiting',[first.processID,second.processID])
      blocked=r.rows[0].waiting
      if(!blocked) await sleep(20)
    }
    await first.query('commit')
    const code=await pending
    await second.query('rollback')
    assert.ok(blocked,'Expected a real conflicting lock')
    assert.equal(code,expected)
    console.log(isolation,code,'conflict handled')
  }
  const nodes=`insert into synapse.neurons(owner_id,memory_id,id,kind,name,x,y,collapsed,order_index)
    values(@ids,'a','root','A',0,0,false,0),(@ids,'b','root','B',0,0,false,1);`
  for(const level of ['read committed','repeatable read']){
    const expected=code=>level==='read committed'?code:'40001'
    await compete(level,nodes,
      "update synapse.neurons set kind='free',parent_id='b' where @scope and id='a'",
      "update synapse.neurons set kind='free',parent_id='a' where @scope and id='b'",expected('23514'))
    await compete(level,nodes,
      "update synapse.neurons set deleted_at=now() where @scope and id='b'",
      "insert into synapse.synapses(owner_id,memory_id,id,source_id,target_id,order_index) values(@ids,'ab','a','b',0)",expected('23503'))
    const device=randomUUID()
    await compete(level,nodes+`update synapse.memories set revision=1 where @scope;
      insert into synapse.device_cursors(owner_id,memory_id,device_id) values(@ids,'${device}')`,
      "update synapse.device_cursors set retired_at=now() where @scope",
      `insert into synapse.change_batches(owner_id,memory_id,revision,device_id,operation_id,request_digest,changes)
        values(@ids,1,'${device}',gen_random_uuid(),repeat('a',64),
        '[{"entity":"neurons","id":"a","version":1,"deleted":false}]')`,expected('23514'))
  }
}

control('-l',join(cluster,'postgres.log'),'-o','-h 127.0.0.1 -p '+port,'start')
try {
  const db=await connect()
  assert.equal((await db.query('show data_directory')).rows[0].data_directory.replaceAll('\\','/'),cluster.replaceAll('\\','/'))
  await runSuite({query:s=>db.query(s),exec:s=>db.query(s)})
  await races(db)
} catch(e) {
  console.error(e.message,e.code,e.detail,e.where)
  process.exitCode=1
} finally {
  await Promise.allSettled(clients.map(c=>c.end()))
  control('-m','fast','stop')
}
