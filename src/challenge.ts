export type ChallengePlacement = Readonly<{id:string;x:number;y:number;turn:0|1|2|3}>
export type RescueChallenge = Readonly<{
  scenarioId:string;
  date?:string;
  placements:readonly ChallengePlacement[];
  attempt?:ChallengePlacement;
}>

export type ChallengeURLResult =
  | {status:'none'}
  | {status:'invalid'}
  | {status:'valid';challenge:RescueChallenge}

const version='1.',query='rescue',maxCode=2048,maxCargo=12
const token=/^[A-Za-z][A-Za-z0-9_-]{0,39}$/
const cleanNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=4096
const cleanTurn=(v:unknown):v is ChallengePlacement['turn']=>v===0||v===1||v===2||v===3
const cleanToken=(v:unknown):v is string=>typeof v==='string'&&token.test(v)
const cleanDate=(v:unknown):v is string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false
  const d=new Date(v+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
const validScenarioDate=(id:string,date?:string)=>id==='daily'?cleanDate(date):
  !/^daily[23]?-/.test(id)||(cleanDate(id.slice(id.indexOf('-')+1))&&(date===undefined||date===id.slice(id.indexOf('-')+1)))
const equal=(a:ChallengePlacement,b:ChallengePlacement)=>a.id===b.id&&a.x===b.x&&a.y===b.y&&a.turn===b.turn
const validPlacement=(p:unknown):p is ChallengePlacement=>{
  if(!p||typeof p!=='object')return false
  const v=p as Partial<ChallengePlacement>
  return cleanToken(v.id)&&cleanNumber(v.x)&&cleanNumber(v.y)&&cleanTurn(v.turn)
}
const packNumber=(v:number):number|'-0'=>Object.is(v,-0)?'-0':v
const unpackNumber=(v:unknown):unknown=>v==='-0'?-0:v
const tuple=(p:ChallengePlacement)=>[p.id,packNumber(p.x),packNumber(p.y),p.turn]
const untuple=(v:unknown):ChallengePlacement|null=>{
  if(!Array.isArray(v)||v.length!==4)return null
  const p={id:v[0],x:unpackNumber(v[1]),y:unpackNumber(v[2]),turn:v[3]}
  return validPlacement(p)?Object.freeze(p):null
}

function validChallenge(challenge:RescueChallenge):boolean{
  if(!challenge||!cleanToken(challenge.scenarioId)||(challenge.date!==undefined&&!cleanDate(challenge.date))||
    !validScenarioDate(challenge.scenarioId,challenge.date)||!Array.isArray(challenge.placements)||challenge.placements.length<1||challenge.placements.length>maxCargo)return false
  const ids=new Set<string>()
  for(const p of challenge.placements){
    if(!validPlacement(p)||ids.has(p.id))return false
    ids.add(p.id)
  }
  if(challenge.attempt!==undefined){
    if(!validPlacement(challenge.attempt))return false
    const baseline=challenge.placements.find(p=>p.id===challenge.attempt!.id)
    if(!baseline||equal(baseline,challenge.attempt))return false
  }
  return true
}

function checksum(payload:string){
  let crc=0xffffffff
  for(let i=0;i<payload.length;i++){
    crc^=payload.charCodeAt(i)
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  return ((crc^0xffffffff)>>>0).toString(16).padStart(8,'0')
}

function base64url(s:string){return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function fromBase64url(s:string){
  const decoded=atob(s.replace(/-/g,'+').replace(/_/g,'/'))
  if(base64url(decoded)!==s)throw new TypeError('Noncanonical challenge code')
  return decoded
}

export function encodeChallenge(challenge:RescueChallenge):string{
  if(!validChallenge(challenge))throw new TypeError('Invalid rescue setup')
  const payload:unknown[]=[challenge.scenarioId,challenge.date??null,challenge.placements.map(tuple)]
  if(challenge.attempt)payload.push(tuple(challenge.attempt))
  const body=base64url(JSON.stringify(payload))
  const code=version+body+'.'+checksum(body)
  if(code.length>maxCode)throw new RangeError('Rescue setup exceeds the link size limit')
  return code
}

export function decodeChallenge(code:string):RescueChallenge|null{
  if(typeof code!=='string'||code.length>maxCode||!code.startsWith(version))return null
  const parts=/^1\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/.exec(code)
  if(!parts||checksum(parts[1]!)!==parts[2])return null
  try{
    const raw:unknown=JSON.parse(fromBase64url(parts[1]!))
    if(!Array.isArray(raw)||(raw.length!==3&&raw.length!==4)||!cleanToken(raw[0])||
      !(raw[1]===null||cleanDate(raw[1]))||!Array.isArray(raw[2])||raw[2].length<1||raw[2].length>maxCargo)return null
    const placements:ChallengePlacement[]=[]
    for(const v of raw[2]){
      const p=untuple(v)
      if(!p)return null
      placements.push(p)
    }
    const attempt=raw.length===4?untuple(raw[3]):undefined
    if(attempt===null)return null
    const challenge:RescueChallenge={scenarioId:raw[0],...(raw[1]===null?{}:{date:raw[1]}),placements:Object.freeze(placements),
      ...(attempt?{attempt}:{})}
    return validChallenge(challenge)?Object.freeze(challenge):null
  }catch{return null}
}

function webURL(value:string|URL){
  const url=new URL(value)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new TypeError('Expected a public game URL')
  return url
}

export function challengeURL(base:string|URL,challenge:RescueChallenge):string{
  const url=webURL(base)
  url.search=''
  url.hash=''
  url.searchParams.set(query,encodeChallenge(challenge))
  return url.href
}

export function readChallengeURL(value:string|URL):ChallengeURLResult{
  try{
    const url=webURL(value)
    const codes=url.searchParams.getAll(query)
    if(codes.length===0)return {status:'none'}
    const challenge=codes.length===1&&codes[0]?decodeChallenge(codes[0]):null
    return challenge?{status:'valid',challenge}:{status:'invalid'}
  }catch{return {status:'invalid'}}
}

export function changedCargo(before:readonly ChallengePlacement[],after:readonly ChallengePlacement[]):string[]|null{
  if(!Array.isArray(before)||!Array.isArray(after)||before.length!==after.length||before.length>maxCargo)return null
  const originals=new Map<string,ChallengePlacement>()
  for(const p of before){
    if(!validPlacement(p)||originals.has(p.id))return null
    originals.set(p.id,p)
  }
  const changed:string[]=[]
  for(const p of after){
    if(!validPlacement(p))return null
    const start=originals.get(p.id)
    if(!start)return null
    if(!equal(start,p))changed.push(p.id)
    originals.delete(p.id)
  }
  return changed
}

export const isSingleCargoEdit=(before:readonly ChallengePlacement[],after:readonly ChallengePlacement[])=>changedCargo(before,after)?.length===1

export function applyRescueEdit(original:readonly ChallengePlacement[],current:readonly ChallengePlacement[],next:ChallengePlacement):ChallengePlacement[]|null{
  const changed=changedCargo(original,current)
  if(!changed||changed.length>1||!validPlacement(next)||(changed.length===1&&changed[0]!==next.id))return null
  const exact=original.find(p=>p.id===next.id)
  if(!exact)return null
  return original.map(p=>p.id===next.id?{id:next.id,x:next.x,y:next.y,turn:next.turn}:{...p})
}

export function rescueResponse(challenge:RescueChallenge,after:readonly ChallengePlacement[]):RescueChallenge|null{
  const changed=changedCargo(challenge.placements,after)
  if(changed?.length!==1)return null
  const attempt=after.find(p=>p.id===changed[0])
  const response={...challenge,attempt}
  return validChallenge(response)?response:null
}

export function rescueResultText(result:{delivered:number;total:number;baselineDelivered:number;improved:boolean}):string{
  const headline=result.improved?'I improved your Last Bump rescue.':'I tried your Last Bump rescue.'
  return `${headline} ${result.delivered}/${result.total} cargo delivered (before: ${result.baselineDelivered}/${result.total}).`
}

export function validateChallengeLayout<S>(challenge:RescueChallenge,scenario:S,complete:(scenario:S,placements:readonly ChallengePlacement[])=>boolean):boolean{
  if(!validChallenge(challenge)||!complete(scenario,challenge.placements))return false
  if(!challenge.attempt)return true
  const response=applyRescueEdit(challenge.placements,challenge.placements,challenge.attempt)
  return response!==null&&complete(scenario,response)
}

export type ShareOutcome='shared'|'copied'|'manual'|'canceled'
type ShareDevice={share?:(data:ShareData)=>Promise<void>;canShare?:(data:ShareData)=>boolean;clipboard?:{writeText:(text:string)=>Promise<void>}}
export type ChallengeShareOptions={kind?:'share'|'copy';title?:string;text?:string;device?:ShareDevice}

export async function shareChallenge(value:string|URL,options:ChallengeShareOptions={}):Promise<ShareOutcome>{
  const url=webURL(value).href
  const device=options.device??(typeof navigator==='undefined'?undefined:navigator)
  if(options.kind!=='copy'&&typeof device?.share==='function'){
    try{
      const data={title:options.title??'Last Bump',text:options.text??'Can you save my run in one move?',url}
      if(!device.canShare||device.canShare(data)){await device.share(data);return 'shared'}
    }catch(error){
      if(error&&typeof error==='object'&&'name' in error&&error.name==='AbortError')return 'canceled'
    }
  }
  try{
    if(device?.clipboard?.writeText){await device.clipboard.writeText(url);return 'copied'}
  }catch{}
  return 'manual'
}
