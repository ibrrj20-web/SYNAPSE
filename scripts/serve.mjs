import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'}
// Keep one complete build in memory. A rebuild on disk cannot mix releases in a response.
const files = new Map()
for (const file of await readdir('dist',{recursive:true})) {
  if (Object.hasOwn(types,extname(file))) files.set('/'+file.replaceAll('\\','/'),await readFile('dist/'+file))
}
if (!files.has('/sw.js') || !files.has('/index.html')) throw Error('Run npm run build first')
const origin = files.get('/index.html').toString().match(/name="auth-origin" content="(https:\/\/[a-z0-9-]+\.supabase\.co)"/)?.[1]
const connect = "connect-src 'self'" + (origin ? ' '+origin+'/auth/v1/ '+origin+'/rest/v1/rpc/asb_sync' : '') + '; '
const host = '127.0.0.1'
const port = 4180
createServer((req,res)=>{
  const url = req.url.split('?')[0]
  const path = url==='/' ? '/index.html' : url
  if (req.headers.host!==host+':'+port || !['GET','HEAD'].includes(req.method) || !files.has(path)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':connect+"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"})
  res.end(files.get(path))
}).listen(port,host,()=>console.log('عصب http://'+host+':'+port+'/'))
