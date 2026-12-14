import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname,resolve,sep} from 'node:path'
import {expect,test,type BrowserContext,type Page} from '@playwright/test'
import {challengeURL,readChallengeURL,type RescueChallenge} from '../src/challenge'
import {evaluate,getScenario} from '../src/engine'

// Captured from the original release. Regenerating with today's encoder could hide a migration break.
const v1='1.WyJvcmNoYXJkIixudWxsLFtbImFwcGxlcyIsNSwwLDBdLFsiZWdncyIsNSwxLDBdLFsibWlsayIsNywxLDBdLFsidG9vbGJveCIsMiwwLDBdLFsiY3JvY2siLDgsMCwwXSxbImZsb3dlcnMiLDUsMiwwXV1d.ab5e9888'
const v2='1.WyJvcmNoYXJkLXYyIixudWxsLFtbImFwcGxlcyIsNSwwLDBdLFsiZWdncyIsNSwxLDBdLFsibWlsayIsNywxLDBdLFsidG9vbGJveCIsMiwwLDBdLFsiY3JvY2siLDgsMCwwXSxbImZsb3dlcnMiLDUsMiwwXV1d.e0910d0b'
const failed:RescueChallenge={scenarioId:'orchard-v3',placements:[
  {id:'apples',x:5,y:0,turn:0}, {id:'eggs',x:5,y:1,turn:0}, {id:'milk',x:7,y:1,turn:0},
  {id:'toolbox',x:2,y:0,turn:0}, {id:'crock',x:8,y:0,turn:0}, {id:'flowers',x:5,y:2,turn:0},
]}
const done={id:'flowers',x:0,y:0,turn:0} as const
const state=(page:Page)=>page.evaluate(()=>Reflect.get(window,'__lastBump') as {
  route:string;placements:RescueChallenge['placements'];renderer:string
})
const button=(page:Page,id:string)=>page.locator('#'+id)
const cargo=(page:Page,id:string)=>page.locator(`#cargo-tray button[data-cargo="${id}"]`)
const column=(page:Page,x:number)=>page.locator(`#deck-columns button[data-column="${x}"]`)

function withoutWebGL(){
  HTMLCanvasElement.prototype.getContext=new Proxy(HTMLCanvasElement.prototype.getContext,{
    apply:(target,canvas,args)=>String(args[0]).includes('webgl')?null:Reflect.apply(target,canvas,args),
  })
}

async function captureShare(context:BrowserContext,blockClipboard=false){
  await context.addInitScript(block=>{
    const writes:string[]=[],offers:ShareData[]=[]
    Object.defineProperty(window,'__relayCapture',{value:{writes,offers}})
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true})
    Object.defineProperty(navigator,'share',{configurable:true,value:async(data:ShareData)=>{
      offers.push(data)
      throw new DOMException('Canceled by the player','AbortError')
    }})
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{
      if(block)throw new DOMException('Clipboard permission denied','NotAllowedError')
      writes.push(value)
    }}})
  },blockClipboard)
}
const relay=(page:Page)=>page.evaluate(()=>Reflect.get(window,'__relayCapture') as {writes:string[];offers:ShareData[]})

async function enterRescue(page:Page,url:string){
  await page.goto(url)
  const ready=page.getByRole('button',{name:'Try rescue',exact:true})
  await expect(page.locator('#load-panel:visible').or(ready).first()).toBeVisible({timeout:30000})
  if(await ready.isVisible())await ready.click()
  await expect(button(page,'load-panel')).toBeVisible({timeout:30000})
  await expect(button(page,'ride')).toBeDisabled()
}

test('played failure relays to a clean touch browser; only one cargo moves and a response link round-trips',async({browser,baseURL,page})=>{
  test.setTimeout(170000)
  await captureShare(page.context())
  await page.goto('/')
  await expect(page.locator('input[name=route]:checked')).toHaveValue(failed.scenarioId)
  await button(page,'play').click()
  await expect(button(page,'load-panel')).toBeVisible({timeout:30000})
  expect(await state(page)).toMatchObject({route:failed.scenarioId,renderer:'three'})
  for(const [i,p] of failed.placements.entries()){
    await cargo(page,p.id).click()
    // Pointers aim at the center, links store the left edge. Aim above the preview itself.
    const center=p.x+(p.id==='apples'||p.id==='toolbox'?1:0)
    await column(page,center).click({position:{x:6,y:6}})
    expect((await state(page)).placements).toEqual(failed.placements.slice(0,i+1))
  }
  await expect(button(page,'ride')).toBeEnabled()
  const standingStart=Date.now()
  await button(page,'ride').click()
  await expect(button(page,'results-screen')).toBeVisible({timeout:65000})
  expect(Date.now()-standingStart).toBeGreaterThanOrEqual(20000)
  await expect(button(page,'result-stats')).toContainText(/5\s*(?:\/|of)\s*6/i)
  await expect(button(page,'result-stats')).toContainText('687')
  const share=button(page,'share-rescue'),copy=button(page,'copy-rescue')
  await share.click()
  await expect.poll(async()=>(await relay(page)).offers.length).toBe(1)
  expect((await relay(page)).writes).toEqual([])
  await copy.click()
  await expect.poll(async()=>(await relay(page)).writes.length).toBe(1)
  const link=(await relay(page)).writes[0]!
  expect((await relay(page)).offers[0]?.url).toBe(link)
  const parsed=readChallengeURL(link)
  expect(parsed).toEqual({status:'valid',challenge:failed})

  const recipient=await browser.newContext({baseURL,viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  try{
    await captureShare(recipient,true)
    const phone=await recipient.newPage()
    await enterRescue(phone,link)
    await cargo(phone,done.id).tap()
    await column(phone,done.x).tap()
    await expect(button(phone,'ride')).toBeEnabled()
    const other=cargo(phone,'eggs')
    if(await other.isEnabled()&&await other.getAttribute('aria-disabled')!=='true'){
      await other.tap()
      const competingMove=column(phone,0)
      if(await competingMove.isEnabled())await competingMove.tap()
    }
    await button(phone,'ride').tap()
    await phone.getByRole('button',{name:'Skip to results',exact:true}).tap()
    await expect(button(phone,'results-screen')).toBeVisible({timeout:25000})
    await expect(button(phone,'result-stats')).toContainText(/6\s*(?:\/|of)\s*6/i)
    await expect(button(phone,'result-stats')).toContainText('848')
    await button(phone,'copy-rescue').tap()
    const field=button(phone,'rescue-url')
    await expect(field).toBeVisible()
    expect(await field.getAttribute('readonly')).not.toBeNull()
    const response=readChallengeURL(await field.inputValue())
    expect(response).toEqual({status:'valid',challenge:{...failed,attempt:done}})

    await phone.reload()
    const retryIntro=phone.getByRole('button',{name:'Try rescue',exact:true})
    await expect(phone.locator('#load-panel:visible').or(retryIntro).first()).toBeVisible({timeout:30000})
    if(await retryIntro.isVisible())await retryIntro.tap()
    await expect(button(phone,'ride')).toBeDisabled()
  }finally{await recipient.close()}
})

test('a v1 rescue still scores 853 without WebGL, storage or native sharing, then exits to v3',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(withoutWebGL)
  await page.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage is blocked','SecurityError')}})
    Object.defineProperty(navigator,'share',{value:undefined})
  })
  await enterRescue(page,'/?rescue='+v1)
  expect(await state(page)).toMatchObject({route:'orchard',renderer:'compatibility',placements:failed.placements})
  await expect(page.locator('#arena + canvas')).toBeVisible()
  await cargo(page,done.id).click()
  await column(page,done.x).click()
  await button(page,'ride').click()
  await page.getByRole('button',{name:'Skip to results'}).click()
  const stats=button(page,'result-stats')
  for(const value of ['6/6','853','5/6'])await expect(stats).toContainText(value)
  await button(page,'share-rescue').click()
  const link=button(page,'rescue-url')
  await expect(link).toBeVisible()
  expect(readChallengeURL(await link.inputValue())).toEqual({status:'valid',
    challenge:{...failed,scenarioId:'orchard',attempt:done}})
  await button(page,'result-menu').click()
  expect(new URL(page.url()).searchParams.has('rescue')).toBe(false)
  await expect(page.locator('input[name=route]:checked')).toHaveValue(failed.scenarioId)
  expect(errors).toEqual([])
})

test('a frozen v2 invitation preserves its 694 original score and 848 one-step repair',async({page})=>{
  await page.addInitScript(withoutWebGL)
  await enterRescue(page,'/?rescue='+v2)
  const original=await state(page)
  expect(original).toMatchObject({route:'orchard-v2',placements:failed.placements})
  // The report shows the original delivery count, but not its score; evaluate the exact board read from the browser.
  expect(evaluate(getScenario(original.route)!,original.placements)).toMatchObject({delivered:5,score:694})
  await cargo(page,done.id).click()
  await column(page,done.x).click()
  await button(page,'ride').click()
  await page.getByRole('button',{name:'Skip to results'}).click()
  for(const value of ['6/6','848','5/6'])await expect(button(page,'result-stats')).toContainText(value)
  await button(page,'result-menu').click()
  await expect(page.locator('input[name=route]:checked')).toHaveValue(failed.scenarioId)
})

test('valid checksums cannot smuggle a nonexistent or conflicting daily3 date into the picker',async({page})=>{
  // Generated with the permissive 0.2 encoder; deliberately valid CRCs, malformed dates.
  for(const code of [
    '1.WyJkYWlseTMtMjAyNi0wMi0yOSIsbnVsbCxbWyJhcHBsZXMiLDUsMCwwXSxbImVnZ3MiLDUsMSwwXSxbIm1pbGsiLDcsMSwwXSxbInRvb2xib3giLDIsMCwwXSxbImNyb2NrIiw4LDAsMF0sWyJmbG93ZXJzIiw1LDIsMF1dXQ.24ac4b35',
    '1.WyJkYWlseTMtMjAyNi0xMi0xMiIsIjIwMjYtMTItMTMiLFtbImFwcGxlcyIsNSwwLDBdLFsiZWdncyIsNSwxLDBdLFsibWlsayIsNywxLDBdLFsidG9vbGJveCIsMiwwLDBdLFsiY3JvY2siLDgsMCwwXSxbImZsb3dlcnMiLDUsMiwwXV1d.a7b20efc',
  ]){
    await page.goto('/?rescue='+code)
    expect(readChallengeURL(page.url())).toEqual({status:'invalid'})
    await expect(button(page,'menu-status')).toHaveText(/rescue link/i)
    await expect(button(page,'play')).toBeEnabled()
  }
})

test.describe('UTC daily routes',()=>{
  test.use({timezoneId:'Asia/Jakarta'})
  test('the menu uses UTC, and all three generations of dated links replay their own road after midnight',async({page,baseURL})=>{
    // This case tests routing, not rendering. Avoid allocating multiple software GL contexts.
    await page.addInitScript(withoutWebGL)
    const day='2026-12-12',modern='daily3-'+day,previous='daily2-'+day,legacy='daily-'+day
    // Locally it is already the 13th. The route picker must still offer the 12th.
    await page.clock.setFixedTime(new Date(day+'T23:59:00Z'))
    await page.goto('/')
    await button(page,'route-summary').click()
    const daily=page.getByRole('radio',{name:/^Daily Delivery/})
    await expect(daily).toHaveValue(modern)
    await daily.check()
    await button(page,'play').click()
    await expect(button(page,'game-route')).toHaveText('Daily Delivery',{timeout:30000})
    expect((await state(page)).route).toBe(modern)

    await page.clock.setFixedTime(new Date('2026-12-13T00:01:00Z'))
    await button(page,'pause').click()
    expect((await state(page)).route).toBe(modern)
    await button(page,'pause-menu').click()
    await button(page,'route-summary').click()
    await expect(daily).toHaveValue('daily3-2026-12-13')

    // Same six pieces fit each road on this date; the stacked board distinguishes all three physics revisions.
    for(const [scenarioId,expectedRoute,baseline,score] of [
      [modern,modern,684,'846'],[previous,previous,692,'846'],[legacy,legacy,699,'853'],['daily',legacy,699,'853'],
    ] as const){
      const date=scenarioId==='daily'?day:undefined
      await page.goto(challengeURL(baseURL!,{...failed,scenarioId,date,attempt:done}))
      await expect(button(page,'ride')).toBeEnabled({timeout:30000})
      const played=await state(page)
      expect(played.route).toBe(expectedRoute)
      expect(evaluate(getScenario(played.route)!,failed.placements).score).toBe(baseline)
      await button(page,'ride').click()
      await page.getByRole('button',{name:'Skip to results'}).click()
      await expect(button(page,'result-stats')).toContainText(score)
    }
  })
})

test('geometry-invalid but checksummed rescue stays on menu',async({page,baseURL})=>{
  const overlaps={...failed,placements:failed.placements.map(p=>p.id==='eggs'?{...p,x:5,y:0}:p)}
  await page.goto(challengeURL(baseURL!,overlaps))
  await expect(button(page,'menu-screen')).toBeVisible()
  await expect(button(page,'menu-status')).toHaveText(/(?:link|rescue|challenge)/i)
  await expect(button(page,'play')).toBeEnabled()
})

const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp',
  '.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'}

test('static nested deployment serves art and a playable direct rescue without root paths',async({browser})=>{
  const root=resolve('dist'),mount='/preview/games/last-bump/'
  const outside:string[]=[],missing:string[]=[]
  const server=createServer(async(req,res)=>{
    let path:string
    try{path=decodeURIComponent(new URL(req.url??'/', 'http://localhost').pathname)}catch{res.writeHead(400).end();return}
    if(!path.startsWith(mount)){
      if(path!=='/favicon.ico')outside.push(path)
      res.writeHead(404).end();return
    }
    const file=resolve(root,path.slice(mount.length)||'index.html')
    if(!file.startsWith(root+sep)){res.writeHead(403).end();return}
    try{
      if(!(await stat(file)).isFile())throw new Error('Not a file')
      res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream')
      createReadStream(file).pipe(res)
    }catch{missing.push(path);res.writeHead(404).end()}
  })
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done))
  const address=server.address()
  if(!address||typeof address==='string')throw new Error('No static preview address')
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  try{
    const page=await context.newPage()
    const url=challengeURL(`http://127.0.0.1:${address.port}${mount}`,failed)
    await enterRescue(page,url)
    await cargo(page,done.id).tap()
    await column(page,done.x).tap()
    await expect(button(page,'ride')).toBeEnabled()
    await button(page,'ride').tap()
    await page.getByRole('button',{name:'Skip to results',exact:true}).tap()
    await expect(button(page,'result-stats')).toContainText(/6\s*(?:\/|of)\s*6/i)
    expect(outside).toEqual([])
    expect(missing).toEqual([])
  }finally{
    await context.close()
    await new Promise<void>((done,reject)=>server.close(error=>error?reject(error):done()))
  }
})
