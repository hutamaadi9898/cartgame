import {expect,test,type Page} from '@playwright/test'
const opening=async(page:Page)=>{
  await page.goto('/')
  await page.locator('#play').click()
  await expect(page.locator('#load-count')).toHaveText(/0\s*(?:\/|of)\s*6/)
}
const toolbox=(page:Page)=>page.locator('#cargo-tray [data-cargo=toolbox]')
const column=(page:Page,x:number)=>page.locator('#deck-columns [data-column="'+x+'"]')
const placement=(page:Page)=>page.evaluate(()=>(Reflect.get(window,'__lastBump') as {placements:{id:string;x:number}[]}).placements[0])
test('a wide piece lands where the centered preview suggests, including the right edge',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  try{
    const page=await context.newPage()
    await opening(page)
    expect(await page.locator('#cargo-tray [aria-pressed=true]').count()).toBe(0)
    await toolbox(page).tap()
    await column(page,5).tap()
    expect(await placement(page)).toMatchObject({id:'toolbox',x:4})
    await page.locator('#undo').tap()
    if(await toolbox(page).getAttribute('aria-pressed')!=='true')await toolbox(page).tap()
    await column(page,9).tap()
    expect(await placement(page)).toMatchObject({id:'toolbox',x:7})
  }finally{await context.close()}
})
test('desktop drag from tray to board commits the same placement as a centered click',async({page})=>{
  await opening(page)
  const from=await toolbox(page).boundingBox()
  const deck=await column(page,5).boundingBox()
  expect(from).not.toBeNull();expect(deck).not.toBeNull()
  if(!from||!deck)return
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2)
  await page.mouse.down()
  await page.mouse.move(deck.x+deck.width/2,deck.y+deck.height*.6,{steps:14})
  await page.mouse.up()
  await expect(page.locator('#load-count')).toHaveText(/1\s*(?:\/|of)\s*6/)
  expect(await placement(page)).toMatchObject({id:'toolbox',x:4})
})

test('a native touch drag packs the same position without a second action',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  try{
    const page=await context.newPage()
    await opening(page)
    const a=await toolbox(page).boundingBox(),b=await column(page,5).boundingBox()
    expect(a&&b).toBeTruthy()
    if(!a||!b)return
    const start=[a.x+a.width/2,a.y+a.height/2],end=[b.x+b.width/2,b.y+b.height*.58]
    const cdp=await context.newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start[0],y:start[1]}]})
    for(let i=1;i<=8;i++){
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start[0]+(end[0]-start[0])*i/8,y:start[1]+(end[1]-start[1])*i/8}]})
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await expect(page.locator('#load-count')).toHaveText(/1\s*(?:\/|of)\s*6/)
    expect(await placement(page)).toMatchObject({id:'toolbox',x:4})
  }finally{await context.close()}
})
