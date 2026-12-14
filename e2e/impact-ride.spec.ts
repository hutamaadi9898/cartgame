import {expect,test} from '@playwright/test'

type Snapshot={
  screen:string;renderer:string;elapsed:number
  impact:null|{
    front:number;rear:number;losses:number
    cart:{frontY:number;rearY:number;tilt:number}
    damaged:{id:string;time:number;reason:string}[]
  }
}

// Capture the actual frames between input and the HUD. Polling from Node can
// miss the single-frame axle peak, especially in software-rendered Chromium.
for(const mode of ['three','compatibility'] as const){
  test('touch ride: two axles, one safe bump, two simultaneous losses and a clean replay / '+mode,async({browser,baseURL})=>{
    test.setTimeout(120000)
    const ctx=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true})
    try{
      if(mode==='compatibility')await ctx.addInitScript(()=>{
        HTMLCanvasElement.prototype.getContext=new Proxy(HTMLCanvasElement.prototype.getContext,{
          apply:(target,canvas,args)=>String(args[0]).includes('webgl')?null:Reflect.apply(target,canvas,args)
        })
      })
      const page=await ctx.newPage(),errors:string[]=[]
      page.on('pageerror',e=>errors.push(e.message))
      await page.goto('/')
      await page.locator('#play').tap()
      await expect(page.locator('#load-panel')).toBeVisible({timeout:30000})
      // Heavy toolbox over apples over eggs. Target center columns, not left edges.
      for(const [id,x] of [['eggs',0],['apples',1],['toolbox',1],['crock',6],['milk',8],['flowers',8]] as const){
        await page.locator('#cargo-tray [data-cargo="'+id+'"]').tap()
        await page.locator('#deck-columns [data-column="'+x+'"]').tap({position:{x:6,y:6}})
      }
      await expect(page.locator('#ride')).toBeEnabled()
      await page.locator('#ride').tap()
      const samples=await page.evaluate(()=>new Promise<{
        front:Snapshot|null;rear:Snapshot|null;held:string;heldStats:string;
        damage:string;damagedStats:string;after:Snapshot
      }>(resolve=>{
        let front:Snapshot|null=null,rear:Snapshot|null=null,held='',heldStats='',damage='',damagedStats=''
        const frame=()=>{
          const s=Reflect.get(window,'__lastBump') as Snapshot
          const i=s.impact
          const notice=()=>document.querySelector('#game-status')?.textContent??''
          const stats=()=>document.querySelector('#hud-stats')?.textContent??''
          if(i){
            if(i.front===1&&!front)front=s
            if(i.rear===1&&!rear)rear=s
            if(s.elapsed>=4.7&&s.elapsed<5.4){held=notice();heldStats=stats()}
            if(s.elapsed>=8.2&&s.elapsed<8.7){damage=notice();damagedStats=stats()}
          }
          if(s.elapsed>=8.8||!i)resolve({front,rear,held,heldStats,damage,damagedStats,after:s})
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }))
      expect(samples.front).toMatchObject({renderer:mode,impact:{front:1,rear:0,losses:0}})
      expect(samples.front?.impact?.cart.frontY).toBeGreaterThan(.1)
      expect(samples.front?.impact?.cart.tilt).toBeGreaterThan(0)
      expect(samples.rear).toMatchObject({impact:{front:1,rear:1,losses:0}})
      expect(samples.rear?.impact?.cart.rearY).toBeGreaterThan(.1)
      expect(samples.rear?.impact?.cart.tilt).toBeLessThan(0)
      expect(samples.held).toMatch(/all cargo held/i)
      expect(samples.heldStats).toContain('6/6')
      expect(samples.heldStats).toContain('1/4')
      expect(samples.after.impact).toMatchObject({front:2,rear:2,losses:2})
      expect(samples.after.impact?.damaged.map(d=>d.id).sort()).toEqual(['apples','eggs'])
      expect(samples.damagedStats).toContain('4/6')
      expect(samples.damagedStats).toContain('2/4')
      expect(samples.damage).toMatch(/Egg Carton|Apple Crate/i)
      await page.getByRole('button',{name:'Skip to results'}).tap()
      await expect(page.locator('#result-detail')).toContainText('Egg Carton')
      await page.locator('#watch-run').tap()
      const replay=await page.evaluate(()=>Reflect.get(window,'__lastBump') as Snapshot)
      expect(replay).toMatchObject({screen:'ride',impact:{front:0,rear:0,losses:0,damaged:[]}})
      await expect(page.locator('#hud-stats')).toContainText('6/6')
      await expect(page.locator('#game-status')).toHaveText('')
      expect(errors).toEqual([])
    }finally{await ctx.close()}
  })
}
