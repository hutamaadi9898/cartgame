import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname,resolve,sep} from 'node:path'
import {expect,test,type BrowserContext,type Page} from '@playwright/test'
import {challengeURL,readChallengeURL,type RescueChallenge} from '../src/challenge'

const failed:RescueChallenge={scenarioId:'orchard',placements:[
  {id:'apples',x:5,y:0,turn:0}, {id:'eggs',x:5,y:1,turn:0}, {id:'milk',x:7,y:1,turn:0},
  {id:'toolbox',x:2,y:0,turn:0}, {id:'crock',x:8,y:0,turn:0}, {id:'flowers',x:5,y:2,turn:0},
]}
const done={id:'flowers',x:0,y:0,turn:0} as const
const button=(page:Page,id:string)=>page.locator('#'+id)
const cargo=(page:Page,id:string)=>page.locator(`#cargo-tray button[data-cargo="${id}"]`)
const column=(page:Page,x:number)=>page.locator(`#deck-columns button[data-column="${x}"]`)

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
  if(await ready.isVisible())await ready.tap()
  await expect(button(page,'load-panel')).toBeVisible({timeout:30000})
  await expect(button(page,'ride')).toBeDisabled()
}

test('played failure relays to a clean touch browser; only one cargo moves and a response link round-trips',async({browser,baseURL,page})=>{
  test.setTimeout(170000)
  await captureShare(page.context())
  await page.goto('/')
  await page.locator('input[name=route][value=orchard]').check()
  await button(page,'play').click()
  await expect(button(page,'load-panel')).toBeVisible({timeout:30000})
  for(const p of failed.placements){
    await cargo(page,p.id).click()
    await column(page,p.x).click()
  }
  await expect(button(page,'ride')).toBeEnabled()
  const standingStart=Date.now()
  await button(page,'ride').click()
  await expect(button(page,'results-screen')).toBeVisible({timeout:65000})
  expect(Date.now()-standingStart).toBeGreaterThanOrEqual(20000)
  await expect(button(page,'result-stats')).toContainText(/5\s*(?:\/|of)\s*6/i)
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
