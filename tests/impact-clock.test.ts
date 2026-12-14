import {expect,it} from 'vitest'
import {nextRideSample} from '../src/impact-clock'
it('samples front, cargo response and rear in order after a slow frame and repays time',()=>{
  const beats=[4,4.12,4.45675]
  let time=3.94,owed=0
  const frames:number[]=[]
  for(let i=0;i<4;i++){
    const next=nextRideSample(time,.25,owed,23,beats)
    time=next.time;owed=next.owed;frames.push(time)
  }
  expect(frames.slice(0,3)).toEqual(beats)
  expect(frames[3]).toBeCloseTo(4.94)
  expect(owed).toBe(0)
})
it('never rewinds, replays the same contact, or samples past finish',()=>{
  expect(nextRideSample(4,.03,0,5,[4])).toEqual({time:4.03,owed:0})
  expect(nextRideSample(4.9,.25,0,5,[4])).toEqual({time:5,owed:0})
})

it('does not miss a beat on a render infinitesimally before its timestamp',()=>{
  expect(nextRideSample(3.99999999999999,0,0,23,[4])).toEqual({time:4,owed:0})
})
