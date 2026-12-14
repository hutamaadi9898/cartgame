import * as T from 'three'
import {expect,it} from 'vitest'
import {createDepotDamage} from '../src/depot-damage'

type Pose=Parameters<ReturnType<typeof createDepotDamage>['cargo']>[0]
function fixture(){
  const scene=new T.Scene(),cart=new T.Group()
  scene.add(cart)
  const fx=createDepotDamage(scene)
  const batches=scene.children.filter((b):b is T.InstancedMesh=>b instanceof T.InstancedMesh)
  function prop(id:string){
    // Match the renderer's non-indexed position format. A segmented test
    // surface exercises cuts on individual faces without needing a GPU.
    const geometry=new T.BoxGeometry(.47,.47,.64,6,6,6).toNonIndexed()
    const group=new T.Group()
    group.add(new T.Mesh(geometry))
    cart.add(group)
    const positions=()=>new Float32Array(geometry.getAttribute('position').array)
    const pose:Pose={id,turn:0,broken:true,fallen:false,x:4,y:0,brokenAt:1,homeX:4,homeY:0}
    return {pose,group,positions}
  }
  function draw(t:number,items:ReturnType<typeof prop>[],low=false,still=false){
    fx.begin(t,cart,.25,10,low,still)
    for(const {pose,group} of items)fx.cargo(pose,group,2,2)
    fx.end()
  }
  const snapshot=()=>batches.map(b=>({
    transforms:Array.from(b.instanceMatrix.array.slice(0,b.count*16)),
    colors:Array.from(b.instanceColor!.array.slice(0,b.count*3)),
  }))
  return {cart,scene,batches,fx,prop,draw,snapshot}
}

it('fractures different surfaces, restores intact vertices on replay, and releases instance pools',()=>{
  const f=fixture(),eggs=f.prop('eggs'),pot=f.prop('crock')
  const original=eggs.positions()
  f.draw(1.16,[eggs,pot])
  expect(eggs.positions()).not.toEqual(original)
  expect(pot.positions()).not.toEqual(original)
  expect(eggs.positions()).not.toEqual(pot.positions())
  const hit=f.snapshot()
  for(const item of [eggs,pot])item.pose.broken=false
  f.draw(0,[eggs,pot])
  expect(eggs.positions()).toEqual(original)
  expect(pot.positions()).toEqual(original)
  expect(f.batches.every(b=>!b.visible&&b.count===0)).toBe(true)
  for(const item of [eggs,pot])item.pose.broken=true
  f.draw(1.16,[eggs,pot])
  expect(f.snapshot()).toEqual(hit)
  f.fx.dispose()
  expect(eggs.positions()).toEqual(original)
  expect(f.scene.children).toEqual([f.cart])
})

it('uses bounded, reusable pools for simultaneous damage and stable reduced-motion debris',()=>{
  const f=fixture()
  const items=['eggs','milk','lantern','clock','jars','crock'].map(f.prop)
  expect(f.batches.length).toBeGreaterThan(0)
  expect(f.batches.length).toBeLessThanOrEqual(3)
  const buffers=f.batches.map(b=>b.instanceMatrix)
  for(let i=0;i<60;i++){
    f.draw(1+i/30,items,true)
    expect(f.batches.some(b=>b.count>0)).toBe(true)
    f.batches.forEach((b,n)=>{
      expect(b.instanceMatrix).toBe(buffers[n])
      expect(b.count).toBeLessThanOrEqual(b.instanceMatrix.count)
    })
  }
  expect(f.scene.children.length).toBe(f.batches.length+1)
  f.draw(1.01,items,true,true)
  const still=f.snapshot()
  f.draw(1.4,items,true,true)
  expect(f.snapshot()).toEqual(still)
  expect(still.flatMap(b=>b.transforms).every(Number.isFinite)).toBe(true)
  f.fx.dispose()
})

it('waits for asphalt contact and leaves settled spill in world space as the cart moves on',()=>{
  const f=fixture(),jug=f.prop('milk')
  // Isolate the world-space spill from any surviving jug-local decals.
  jug.group.visible=false
  Object.assign(jug.pose,{fallen:true,fallAt:1,groundAt:1.5,groundX:6.5})
  const intact=jug.positions()
  f.cart.position.x=5
  f.draw(1.25,[jug])
  expect(jug.positions()).toEqual(intact)
  expect(f.batches.every(b=>b.count===0)).toBe(true)
  f.cart.position.x=9
  f.draw(2.5,[jug])
  const settled=f.snapshot()
  const centers=settled.flatMap(b=>b.transforms.filter((_,i)=>i%16===12))
  expect(centers.length).toBeGreaterThan(0)
  expect(centers.every(x=>Math.abs(x-6.5)<.8)).toBe(true)
  f.cart.position.x=11
  f.draw(2.75,[jug])
  const translations=(data:typeof settled)=>data.flatMap(b=>b.transforms.filter((_,i)=>i%16>=12&&i%16<=14))
  expect(translations(f.snapshot())).toEqual(translations(settled))
  f.fx.dispose()
})
