import {test,expect} from '@playwright/test'
import {read} from './db'

test('synthetic large collection migration, save and export',async({page})=>{
  test.setTimeout(120000)
  await page.addInitScript(()=>{
    const neurons=Array.from({length:1000},(_,i)=>({
      id:String(i),name:'Test '+i,type:i?'free':'root',parentId:i?String(Math.floor((i-1)/5)):null,
      position:{x:300+(i%30)*330,y:280+Math.floor(i/30)*240},collapsed:!i
    }))
    const synapses=Array.from({length:1500},(_,i)=>({
      id:'s'+i,source:String(i%1000),target:String((i+10+Math.floor(i/1000))%1000),explanation:'اختبار'
    }))
    const entries=Array.from({length:3000},(_,i)=>({
      id:'e'+i,nodeId:String(i%1000),section:['ideas','summaries','explanations','quotations'][i%4],
      title:'Sample '+i,source:'Test',pages:'10–12',draft:i%20===0,
      createdAt:'2026-12-01T10:00:00Z',updatedAt:'2026-12-12T10:00:00Z',
      body:{type:'doc',content:[i%20===0?{type:'paragraph'}:{type:'paragraph',content:[
        {type:'text',text:'تعلم Sample text. '.repeat(10),marks:[{type:'strong'}]}]}]}
    }))
    localStorage.setItem('synapse.canvas.v2',JSON.stringify({neurons,synapses,entries,viewport:{x:0,y:0,zoom:1}}))
    performance.mark('seeded')
  })
  await page.goto('/')
  await expect(page.locator('.body')).toHaveCount(1,{timeout:60000})
  const loadMs=await page.evaluate(()=>performance.measure('load','seeded').duration)
  await page.locator('.body').click()
  await page.getByLabel('Rename').click()
  await page.getByRole('textbox').fill('Updated')
  const saveMs=await page.evaluate(async()=>{
    const start=performance.now()
    document.querySelector<HTMLButtonElement>('dialog .primary')!.click()
    do {
      await new Promise(requestAnimationFrame)
      if (performance.now()-start>30000 || document.querySelector('[role=alert]')) throw Error(document.body.innerText.slice(0,500))
    } while(!document.querySelector('main[data-save="Saved locally"]'))
    return performance.now()-start
  })
  const data=await read(page)
  expect(data.neurons[0].name).toBe('Updated')
  expect(data.neurons).toHaveLength(1000)
  expect(data.synapses).toHaveLength(1500)
  expect(data.entries).toHaveLength(3000)
  expect(data.entries.filter((e:any)=>e.draft)).toHaveLength(150)
  await page.getByLabel('Knowledge Memory').click()
  const button=page.getByRole('button',{name:/Export Memory/})
  await expect(button).toBeEnabled()
  const start=Date.now()
  const [download]=await Promise.all([page.waitForEvent('download'),button.click()])
  const stream=await download.createReadStream()
  const bytes:Buffer[]=[]
  for await (const chunk of stream) bytes.push(chunk)
  const exportMs=Date.now()-start
  const file=Buffer.concat(bytes)
  expect(JSON.parse(file.toString()).data).toEqual(data)
  console.log('SYNAPSE scale',JSON.stringify({loadMs,saveMs,exportMs,backupBytes:file.length}))
})
