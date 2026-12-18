import {readFile,writeFile,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'

// Hash the complete immutable build, including lazy chunks and the worker itself.
const worker = await readFile('scripts/worker.js','utf8')
const files = (await readdir('dist',{recursive:true,withFileTypes:true}))
  .filter(f=>f.isFile() && f.name!=='sw.js')
  .map(f=>(f.parentPath+'/'+f.name).replaceAll('\\','/').split('dist/').pop()).sort()
const hash = createHash('sha256').update(worker)
for (const file of files) hash.update(file).update(await readFile('dist/'+file))
await writeFile('dist/sw.js','const shell = '+JSON.stringify(files.map(f=>'/'+f))+
  ', version = "'+hash.digest('hex')+'"\n'+worker)
