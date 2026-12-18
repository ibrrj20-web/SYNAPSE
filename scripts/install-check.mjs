import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
const context = await chromium.launchPersistentContext('',{channel:'msedge',headless:false})
const page=context.pages()[0]
const manifestId='http://127.0.0.1:4180/'
const browser=context.browser()
const cdp=await browser.newBrowserCDPSession()
const target=await context.newCDPSession(page)
try {
  await page.goto(manifestId)
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
  console.log(browser.version(),await target.send('Page.getInstallabilityErrors'))
  await page.locator('.seed button').click()
  await page.getByRole('textbox').fill('اختبار offline')
  await page.getByRole('button',{name:'Create'}).click()
  await page.locator('main[data-save="Saved locally"] .body').waitFor()
  await cdp.send('PWA.install',{manifestId,installUrlOrBundleUrl:manifestId})
  try {
    console.log('installed',await cdp.send('PWA.getOsAppState',{manifestId}))
    await cdp.send('PWA.changeAppUserSettings',{manifestId,displayMode:'standalone'})
    await context.newPage()
    const launch=async()=>{
      const [app]=await Promise.all([
        context.waitForEvent('page',{timeout:18000}),
        cdp.send('PWA.launch',{manifestId,url:manifestId})
      ])
      await app.waitForFunction(()=>matchMedia('(display-mode: standalone)').matches,null,{timeout:8000})
      console.log('standalone window confirmed')
      await context.setOffline(true)
      await app.reload()
      await app.locator('.body').waitFor({timeout:10000})
      assert.equal(await app.evaluate(()=>navigator.onLine),false)
      return app
    }
    const app=await launch()
    await app.locator('.body').dblclick()
    await app.getByText('+ New entry').click()
    await app.getByLabel('Entry text').fill('offline notebook نص')
    await app.getByText('Done',{exact:true}).click()
    await app.locator('main[data-save="Saved locally"] article').waitFor()
    const second=await context.newPage()
    await app.close()
    await second.goto(manifestId)
    const reopened=await launch()
    await reopened.locator('.body').dblclick()
    await reopened.getByText('offline notebook نص').waitFor()
    console.log('offline persistence passed')

  } finally { await cdp.send('PWA.uninstall',{manifestId}).catch(console.error) }
} finally {await context.close()}
