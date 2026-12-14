import {expect, it} from 'vitest'
import {dropPlacement, sampleRun, SCENARIOS, simulate, type Placement} from '../src/engine'

it.each([0, .011])('damage follows authored impact time, not the replay grid (offset %f)', offset=>{
  const base=SCENARIOS[0]
  const s={...base, road:base.road.map(e=>({...e,time:e.time+offset}))}
  const p:Placement[]=[]
  for(const [id,x] of [['eggs',0],['apples',0],['toolbox',0],['crock',6],['milk',8],['flowers',8]] as const)
    p.push(dropPlacement(s,p,id,x,0)!)
  const run=simulate(s,p)
  const at=run.breaks.find(b=>b.id==='eggs')!.time
  expect(at).toBe(8+offset)
  const egg=(t:number)=>sampleRun(run,t).cargo.find(c=>c.id==='eggs')!
  expect(egg(at-.0001).broken).toBe(false)
  expect(egg(at)).toMatchObject({broken:true,brokenAt:at})
  expect(egg(at+.001).broken).toBe(true)
  expect(egg(at-.0001).brokenAt).toBeUndefined()
})
