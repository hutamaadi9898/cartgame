import {expect,test,type Locator,type Page} from '@playwright/test'

const by=(page:Page,id:string)=>page.locator('#'+id)
const readCount=(page:Page)=>by(page,'load-count').innerText()
const cargo=(page:Page)=>page.locator('#cargo-tray button').first()
const columns=(page:Page)=>page.locator('#deck-columns button:not(:disabled)')
const tapTarget=(locator:Locator)=>locator.evaluate(e=>{
  const r=e.getBoundingClientRect()
  return {width:r.width,height:r.height,inside:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}
})

async function enter(page:Page,touch=false){
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Last Bump',exact:true}).first()).toBeVisible()
  if(touch)await by(page,'play').tap()
  else await by(page,'play').click()
  await expect(by(page,'load-panel')).toBeVisible({timeout:25000})
}

test('desktop keyboard gets from title help to an actual cargo placement, then undoes it',async({page})=>{
  await page.goto('/')
  const opener=by(page,'menu-help')
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(by(page,'help-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(by(page,'help-dialog')).toBeHidden()
  await expect(opener).toBeFocused()
  await by(page,'play').focus()
  await page.keyboard.press('Enter')
  await expect(by(page,'load-panel')).toBeVisible({timeout:25000})
  const before=await readCount(page)
  await cargo(page).focus()
  await page.keyboard.press('Enter')
  await by(page,'deck-grid').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(()=>readCount(page)).not.toBe(before)
  await expect(by(page,'undo')).toBeEnabled()
  await by(page,'undo').focus()
  await page.keyboard.press('Enter')
  await expect.poll(()=>readCount(page)).toBe(before)
  await expect(by(page,'deck-grid')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect.poll(()=>readCount(page)).not.toBe(before)
})

for(const [width,height] of [[390,844],[320,568],[667,375]] as const){
  test(`touch packing and pause controls work at ${width}×${height}`,async({browser,baseURL})=>{
    const context=await browser.newContext({baseURL,viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'})
    try{
      const page=await context.newPage()
      await enter(page,true)
      const before=await readCount(page)
      await expect(cargo(page)).toBeInViewport()
      const tile=await tapTarget(cargo(page))
      expect(tile.height).toBeGreaterThanOrEqual(44)
      expect(tile.inside).toBe(true)
      await cargo(page).tap()
      await expect.poll(()=>columns(page).count()).toBeGreaterThan(0)
      const center=columns(page).nth(Math.floor(await columns(page).count()/2))
      await expect(center).toBeInViewport()
      await center.tap()
      await expect.poll(()=>readCount(page)).not.toBe(before)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(by(page,'pause')).toBeInViewport()
      const pause=await tapTarget(by(page,'pause'))
      expect(pause.height).toBeGreaterThanOrEqual(44)
      expect(pause.inside).toBe(true)
      await by(page,'pause').tap()
      await expect(by(page,'pause-dialog')).toBeVisible()
      await by(page,'resume').tap()
      await expect(by(page,'pause-dialog')).toBeHidden()
      await expect.poll(()=>readCount(page)).not.toBe(before)
    }finally{await context.close()}
  })
}

for(const invalid of ['2.invalid.00000000','1.'+'a'.repeat(2050)]){
  test(`bad rescue link does not lock the game (${invalid.length} characters)`,async({page})=>{
    await page.goto('/?rescue='+invalid)
    await expect(by(page,'menu-screen')).toBeVisible()
    await expect(by(page,'menu-status')).toHaveText(/(?:link|rescue|challenge)/i)
    await expect(by(page,'play')).toBeEnabled()
    await by(page,'play').click()
    await expect(by(page,'load-panel')).toBeVisible({timeout:25000})
  })
}
