import { chromium } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
const browser=await chromium.launch({channel:'msedge'})
const report={browser:browser.version(),cpu:os.cpus()[0].model,ramGiB:os.totalmem()/2**30,results:[]}
try {
for(const count of [50,200,500,1000]) for(const collapsed of [true,false]){
  const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  p.setDefaultTimeout(60000)
  const cdp=await p.context().newCDPSession(p)
  await cdp.send('Performance.enable')
  await p.addInitScript(({count,collapsed})=>{
    const neurons=Array.from({length:count},(_,i)=>({
      id:String(i),name:'Node '+i,type:i?'free':'root',parentId:i?String(Math.floor((i-1)/5)):null,
      position:{x:280+(i%30)*330,y:260+Math.floor(i/30)*240},collapsed:!i && collapsed,
      learningState:i%25===0?'learning':'planned'
    }))
    const synapses=neurons.map(({id},i)=>({id:'s'+id,source:id,target:String((i+7)%count),explanation:'اختبار'}))
    const entries=neurons.map(({id})=>({id:'e'+id,nodeId:id,section:'ideas',title:'Test',source:'',pages:'',draft:false,
      createdAt:'2026-10-01T10:00:00Z',updatedAt:'2026-10-01T10:00:00Z',
      body:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'تعلم Sample. '.repeat(10)}]}]}}))
    localStorage.setItem('synapse.canvas.v2',JSON.stringify({neurons,synapses,entries}))
    performance.mark('start')
    const observer=new MutationObserver(()=>{
      if(document.querySelector('main')){performance.mark('mount');observer.disconnect()}
    })
    observer.observe(document,{subtree:true,childList:true})
  },{count,collapsed})
  const row={count,collapsed}
  const paint=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
  const measure=async(key,action)=>{
    const start=performance.now()
    await action()
    await paint()
    row[key]=Math.round(performance.now()-start)
  }
  await p.goto('http://127.0.0.1:4180/')
  await p.waitForFunction(n=>document.querySelectorAll('.body').length===n && document.querySelectorAll('path.branch').length===n-1,collapsed?1:count)
  await paint()
  Object.assign(row,await p.evaluate(()=>({load:Math.round(performance.measure('load','start','mount').duration),render:Math.round(performance.measure('render','mount').duration)})))
  row.heapMiB=Math.round((await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='JSHeapUsedSize').value/2**20)
  const mouse=p.mouse
  const drag=async(x,y)=>{
    await mouse.move(x,y); await mouse.down(); await mouse.move(x+48,y+20,{steps:6});await mouse.up()
  }
  const settled=()=>p.locator('main[data-save="Saved locally"]').waitFor()
  const root=p.locator('[data-id="0"] .body')
  await measure('pan',()=>drag(65,80))
  await settled()
  await measure('zoom',async()=>{await mouse.wheel(0,-100);await p.waitForFunction(()=>!document.querySelector('.react-flow__viewport').style.transform.includes('scale(1)'))})
  await p.waitForTimeout(300)
  await settled()
  const box=await root.boundingBox()
  await measure('drag',()=>drag(box.x+box.width/2,box.y+box.height/2))
  await settled()
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  await click('Search nodes')
  await measure('search',async()=>{await p.getByRole('searchbox').fill('Node '+(count-1));await p.locator('.destination').waitFor()})
  await click('Close panel')
  await measure('compass',async()=>{await p.locator('.dock [aria-label^="Where"]').click();await p.locator('.destination').first().waitFor()})
  await click('Close panel')
  await measure('notebook',async()=>{await root.dblclick();await p.locator('.notebook').waitFor()})
  await click('Back to canvas')
  await click('Rename')
  await p.getByRole('textbox').fill('Updated')
  await measure('save',async()=>{await click('Save');await settled()})
  await click('Knowledge Memory')
  const button=p.getByRole('button',{name:/Export Memory/})
  await button.waitFor()
  await measure('export',async()=>{
    const [file]=await Promise.all([p.waitForEvent('download'),button.click()])
    await file.path()
  })
  console.log(row)
  report.results.push(row)
  await writeFile('benchmark.json',JSON.stringify(report,null,2))
  await p.close()
}
} finally {await browser.close()}
