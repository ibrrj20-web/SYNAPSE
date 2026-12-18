import {chromium} from '@playwright/test'
import {readFile,writeFile} from 'node:fs/promises'
const svg = await readFile('public/icon.svg','utf8')
const browser = await chromium.launch({channel:'msedge'})
try {
  const page = await browser.newPage()
  for (const name of [192,512,'maskable']) {
    const width = name === 192 ? 192 : 512
    await page.setViewportSize({width,height:width})
    await page.setContent('<body style="background:#090b0b;margin:0;display:grid;place-items:center"><div style="width:'+(name==='maskable'?88:100)+'%">'+svg+'</div>')
    await writeFile('public/icon-'+name+'.png', await page.screenshot())
  }
} finally {await browser.close()}
