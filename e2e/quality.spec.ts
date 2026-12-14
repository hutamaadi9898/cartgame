import { createRequire } from 'node:module'
import { expect, test, type Page } from '@playwright/test'
import { challengeURL } from '../src/challenge'
const require=createRequire(import.meta.url)
const axe=require.resolve('axe-core/axe.min.js')
async function audit(page:Page,context:string){
  const issues=await page.evaluate(async()=>{
    const root=window as unknown as {axe:{run:(options:unknown)=>Promise<{violations:{id:string;nodes:{target:unknown;failureSummary:string}[]}[]}>}}
    return (await root.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations
      .map(i=>({id:i.id,nodes:i.nodes.map(n=>[n.target,n.failureSummary])}))
  })
  expect(issues,context).toEqual([])
}
for(const [w,h] of [[320,568],[568,320],[1280,720]]){
  test('first action is visible without scrolling at '+w+'×'+h,async({browser,baseURL})=>{
    const ctx=await browser.newContext({baseURL,viewport:{width:w,height:h},hasTouch:w<700,isMobile:w<700})
    try{
      const page=await ctx.newPage()
      await page.goto('/')
      const play=page.locator('#play')
      await expect(play).toBeEnabled()
      await expect(play).toBeInViewport({ratio:1})
      expect(await play.evaluate(el=>{const r=el.getBoundingClientRect();return r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width*.5,r.y+r.height*.5))})).toBeTruthy()
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(w)
      await page.locator('#route-summary').click()
      await page.getByRole('radio',{name:/^Harbor Run/}).check()
      await expect(page.locator('#route-summary')).toContainText('Harbor Run')
      await play.click()
      await expect(page.locator('#game-route')).toHaveText('Harbor Run')
      if(w===568){
        for(const item of await page.locator('#cargo-tray button').all())await expect(item).toBeInViewport({ratio:1})
        const cargo=page.locator('#cargo-tray button').first()
        expect(await cargo.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>=44&&r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})).toBe(true)
      }
    }finally{await ctx.close()}
  })
}
test('accessibility scan of title, help, packing and report',async({page,baseURL})=>{
  const setup={
    scenarioId:'orchard',
    placements:[
      {id:'apples',x:5,y:0,turn:0},{id:'eggs',x:5,y:1,turn:0},{id:'milk',x:7,y:1,turn:0},
      {id:'toolbox',x:2,y:0,turn:0},{id:'crock',x:8,y:0,turn:0},{id:'flowers',x:5,y:2,turn:0},
    ] as const,
    attempt:{id:'flowers',x:0,y:0,turn:0} as const,
  }
  await page.goto('/')
  await page.addScriptTag({path:axe})
  await audit(page,'Title')
  await page.locator('#menu-help').click()
  await audit(page,'Help')
  await page.keyboard.press('Escape')
  await page.goto(challengeURL(baseURL!,setup))
  await page.locator('#load-panel').waitFor()
  await page.addScriptTag({path:axe})
  await audit(page,'Pack')
  await page.locator('#ride').click()
  await page.getByRole('button',{name:'Skip to results'}).click()
  await page.locator('#result-title').waitFor()
  await audit(page,'Report')
  const firstResult=await page.locator('#result-stats').innerText()
  await page.getByRole('button',{name:'Watch run'}).click()
  await expect(page.locator('#game-route')).toHaveText('Replay · Orchard Lane')
  await page.getByRole('button',{name:'Skip to results'}).click()
  expect(await page.locator('#result-stats').innerText()).toBe(firstResult)
})

test('game settings reflect device motion preference and keep it after adjusting graphics',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  await page.locator('#menu-settings').click()
  const reduce=page.locator('#setting-motion')
  await expect(reduce).toBeChecked()
  await page.locator('#setting-quality').selectOption('low')
  await page.reload()
  await page.locator('#menu-settings').click()
  await expect(reduce).toBeChecked()
  await expect(page.locator('#setting-quality')).toHaveValue('low')
  await expect(page.locator('#last-bump')).toHaveClass(/reduced/)
})
