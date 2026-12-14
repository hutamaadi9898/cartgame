// Hold at contact once if a slow frame would leap entirely over it. Repay the
// unused time on later frames rather than slowing every ride on a weak GPU.
export function nextRideSample(elapsed:number,seconds:number,owed:number,duration:number,beats:readonly number[]){
  const target=Math.min(duration,elapsed+seconds+owed)
  const contact=beats.find(t=>t>elapsed&&t<=target+1e-9&&t<=duration)
  const time=contact??target
  return {time,owed:Math.max(0,target-time)}
}
