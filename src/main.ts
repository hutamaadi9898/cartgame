import { mountLastBumpUi, type LoadView, type Preferences, type RideView } from './ui'
import {
  SCENARIOS, axleDelay, canRemove, completeLayout, dailyScenario, dropPlacement, evaluate, findRescue,
  getScenario, packingWarning, sampleRun, shapeCells, simulate,
  type Placement, type RunFrame, type RunResult, type RunSummary, type Scenario, type Turn,
} from './engine'
import {
  applyRescueEdit, challengeURL, changedCargo, isSingleCargoEdit, readChallengeURL,
  rescueResponse, rescueResultText, shareChallenge, validateChallengeLayout, type RescueChallenge,
} from './challenge'
import { createDispatchAudio } from './audio'
import { drawFallbackRide } from './fallback-ride'
import { createLocalDispatch } from './storage'
import { damageLabel } from './damage-label'
import { nextRideSample } from './impact-clock'

const audio=createDispatchAudio(),records=createLocalDispatch()
const art=(file:string)=>new URL(import.meta.env.BASE_URL+'art/'+file,location.href).href
const notes:Record<string,string>={apples:'Low, wide',eggs:'Fragile',milk:'Tippy upright',toolbox:'Heavy',crock:'Heavy, brittle',flowers:'Uneven base',lantern:'Glass, fragile',rope:'Dense',chest:'Very heavy',clock:'Fragile',jars:'Fragile glass',linens:'Soft, light'}
const thumbnail=(id:string)=>art('thumb-'+id+'.webp')
let route:Scenario=SCENARIOS[0], placements:Placement[]=[]
let historyDeck:Placement[][]=[]
let choice:string|null=null, column=4, turn:Turn=0
let invitation:RescueChallenge|null=null,baseline:RunSummary|null=null
let result:RunResult|null=null,shareable:RescueChallenge|null=null,shareSavesAll=false,elapsed=0
let screen:'menu'|'load'|'ride'|'result'='menu'
let raf=0,paintTicket=0,previous=0,lastHud=-1,lastFront=0,lastRear=0,lastBreak=0,latestRun=0
let paused=false,replayingRun=false
let prefs:Preferences={sound:true,reducedMotion:false,quality:'balanced'}
let visual:ReturnType<typeof import('./visual').createLastBumpView>|null=null
let visualPromise:Promise<void>|null=null
let canvasFallback:HTMLCanvasElement|null=null,visualUnavailable=false
let launchedAt=0,panelMessage='',timeOwed=0,impactBeats:number[]=[]
let groundCues:{id:string;time:number;reason:string}[]=[]

const ui=mountLastBumpUi({
  start:beginRoute,selectCargo,pointColumn,place,rotate,remove,undo,ride,
  pickColumn:pickColumnOnCart,
  rescue(id){if(id==='skip'&&screen==='ride')finish()},
  restart(){if(invitation){resetLoad(invitation.placements);return}if(result?.delivered===route.cargo.length){const i=SCENARIOS.findIndex(s=>s.id===route.id);void beginRoute(SCENARIOS[(i+1)%SCENARIOS.length].id);return}resetLoad([])},
  edit(){if(screen==='result')resetLoad(placements)},
  menu:backToMenu,watch:watchRun,
  pause(){paused=true;previous=0;timeOwed=0;stop()},
  resume(){paused=false;previous=0;if(screen==='ride')schedule();else queueLoadPaint()},
  settings:applyPreferences,
  share:publishShare,
},{sound:true,quality:true})

ui.setAssets({titleMobile:'art/title-phone.webp',primary:'art/hud2-primary.webp',secondary:'art/hud2-secondary.webp',light:'art/hud2-light.webp',fascia:'art/hud2-fascia.webp',card:'art/hud2-card.webp',chip:'art/hud2-chip.webp'})
applyPreferences(ui.preferences)

function applyPreferences(next:Preferences){
  prefs=next
  audio.setEnabled(prefs.sound)
  visual?.setQuality(prefs.quality==='low'?'low':'balanced')
  visual?.setReducedMotion(prefs.reducedMotion)
  if(screen==='load')queueLoadPaint()
}
function setupFallback(){
  if(visualUnavailable)return
  visualUnavailable=true
  canvasFallback=document.createElement('canvas')
  canvasFallback.className=ui.canvas.className
  canvasFallback.setAttribute('aria-hidden','true')
  canvasFallback.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  ui.canvas.insertAdjacentElement('afterend',canvasFallback)
  ui.canvas.style.opacity='0'
}
function ensureVisual(){
  return visualPromise??=import('./visual').then(mod=>{
    try{
      visual=mod.createLastBumpView(ui.canvas,{quality:prefs.quality==='low'?'low':'balanced',reducedMotion:prefs.reducedMotion,roadTextureUrl:art('road.webp'),warehouseTextureUrl:art('warehouse-wall.webp'),cardboardTextureUrl:art('cardboard.webp'),foliageTextureUrl:art('foliage.webp'),panoramaTextureUrl:art('coast.webp'),deckTextureUrl:art('deck-oak.webp'),onVisualDirty:queueLoadPaint})
      ui.canvas.addEventListener('webglcontextlost',e=>{
        e.preventDefault()
        setupFallback();visual=null
        if(screen==='load')queueLoadPaint()
      },{once:true})
    }catch{setupFallback()}
  }).catch(()=>setupFallback())
}
function routes(selected=route.id){
  const currentDaily=dailyScenario()
  return [...SCENARIOS.map(s=>({id:s.id,title:s.title,note:s.description,selected:s.id===selected})),
    {id:currentDaily.id,title:currentDaily.title,note:currentDaily.description,selected:currentDaily.id===selected}]
}
function showMenu(message=''){
  screen='menu';paused=false;result=null;shareable=null
  stop()
  ui.showMenu(routes(),message)
}
function backToMenu(){
  invitation=null;baseline=null
  const url=new URL(location.href)
  if(url.searchParams.has('rescue')){
    url.searchParams.delete('rescue')
    try{history.replaceState(history.state,'',url)}catch{}
  }
  showMenu()
}
async function beginRoute(id:string){
  const next=getScenario(id)
  if(!next)return showMenu('That route is not available. Choose another.')
  audio.unlock()
  const seq=++latestRun
  stop();ui.showLoading('Opening '+next.title+'…')
  await ensureVisual()
  if(seq!==latestRun)return
  route=next;invitation=null;baseline=null
  resetLoad([])
}
async function beginChallenge(invite:RescueChallenge){
  const next=getScenario(invite.scenarioId,invite.date)
  if(!next||!validateChallengeLayout(invite,next,completeLayout)){
    showMenu('That rescue link is invalid or uses an older route. You can still play any route.')
    return
  }
  const seq=++latestRun
  ui.showLoading('Opening a rescue challenge…')
  await ensureVisual()
  if(seq!==latestRun)return
  route=next;invitation=invite
  baseline=evaluate(route,invite.placements)
  const start=invite.attempt?applyRescueEdit(invite.placements,invite.placements,invite.attempt):null
  resetLoad(start??invite.placements)
}
function stop(){
  cancelAnimationFrame(raf);raf=0
}
function unsent(){
  return route.cargo.filter(c=>!placements.some(p=>p.id===c.id))
}
function settingPreview():Placement|null{
  if(!choice)return null
  if(invitation){
    const change=changedCargo(invitation.placements,placements)
    if(!change||change.length>1||change.length===1&&change[0]!==choice)return null
  }
  return dropPlacement(route,placements,choice,column,turn)
}
function canRide(){
  return completeLayout(route,placements)&&(!invitation||isSingleCargoEdit(invitation.placements,placements))
}
function resetLoad(next:readonly Placement[]){
  stop()
  screen='load';paused=false;result=null;shareable=null
  historyDeck=[];placements=next.map(p=>({...p}));choice=null
  column=Math.floor(route.board.columns/2)-1;turn=0;panelMessage=''
  if(invitation&&baseline){
    const loss=baseline.breaks[0]
    panelMessage=loss?loss.name+' '+damageLabel(loss.id,loss.reason)+' at '+loss.event.toLowerCase()+'. Original: '+baseline.delivered+'/'+route.cargo.length+'.':('Original delivery: '+baseline.delivered+'/'+route.cargo.length+'.')
  }
  visual?.setScenario(route)
  visual?.setMode('load')
  updateLoad()
}
function choose(id:string,quiet=false){
  const spec=route.cargo.find(c=>c.id===id)
  if(!spec)return
  const current=placements.find(p=>p.id===id)
  const moved=invitation?changedCargo(invitation.placements,placements)?.[0]:null
  if(moved&&moved!==id){panelMessage='One item only. Undo first to choose a different one.';return updateLoad()}
  choice=id
  turn=current?.turn??0
  column=fitColumn(spec.id,current?.x??column,turn)
  if(!quiet){audio.unlock();audio.cue('rotate')}
  panelMessage=quiet?'':spec.name+' selected.'
  updateLoad()
}
function selectCargo(id:string){
  if(screen!=='load'||paused)return
  choose(id)
}
function fitColumn(id:string,x:number,orientation:Turn){
  const item=route.cargo.find(c=>c.id===id)
  const width=item?1+Math.max(...shapeCells(item,orientation).map(c=>c.x)):1
  return Math.max(0,Math.min(route.board.columns-width,x))
}
function pointColumn(x:number){
  if(screen!=='load'||paused||!Number.isInteger(x))return
  column=fitColumn(choice??'',x,turn)
  panelMessage=''
  updateLoad()
}
function rotate(){
  if(screen!=='load'||paused||!choice)return
  audio.unlock();audio.cue('rotate')
  turn=((turn+1)%4) as Turn
  column=fitColumn(choice,column,turn)
  panelMessage='Turned 90°.'
  updateLoad()
}
function saveHistory(){
  historyDeck.push(placements)
  if(historyDeck.length>48)historyDeck.shift()
}
function place(){
  if(screen!=='load'||paused||!choice)return
  const next=settingPreview()
  if(!next){audio.unlock();audio.cue('invalid');panelMessage='It won’t fit there. Try another spot or turn it.';return updateLoad()}
  const previousPlacement=placements.find(p=>p.id===next.id)
  if(previousPlacement&&previousPlacement.x===next.x&&previousPlacement.y===next.y&&previousPlacement.turn===next.turn){
    panelMessage='That piece has not moved. Pick a different spot or turn it.'
    return updateLoad()
  }
  const nextLayout=invitation?applyRescueEdit(invitation.placements,placements,next):[...placements.filter(p=>p.id!==next.id),next]
  if(!nextLayout)return
  saveHistory();placements=nextLayout
  audio.unlock();audio.cue('place')
  if(invitation){
    const ready=canRide()
    if(ready)choice=null
    panelMessage=ready?'':'Choose one different position or turn.'
    updateLoad()
  }else{
    choice=null
    panelMessage=''
    updateLoad()
  }
}
function undo(){
  if(screen!=='load'||paused)return
  audio.unlock()
  if(historyDeck.length){
    const removed=placements.find(c=>!historyDeck.at(-1)?.some(p=>p.id===c.id&&p.x===c.x&&p.y===c.y&&p.turn===c.turn))
    placements=historyDeck.pop()??[]
    const pending=unsent()
    const next=invitation&&!canRide()?removed?.id:pending.find(c=>c.id===removed?.id||c.id===choice)?.id
    choice=null
    if(next)choose(next,true)
  }else if(invitation&&changedCargo(invitation.placements,placements)?.length){
    placements=invitation.placements.map(p=>({...p}))
    choice=null
  }else return
  audio.cue('rotate');panelMessage='Last move undone.';updateLoad()
}
function remove(id:string){
  if(screen!=='load'||paused||invitation)return
  if(!canRemove(route,placements,id)){panelMessage='Remove the piece above it first.';return updateLoad()}
  saveHistory();placements=placements.filter(p=>p.id!==id);choose(id,true)
  panelMessage='That piece is back in the tray.';updateLoad()
}
function shipPiece(p:Placement){
  const item=route.cargo.find(c=>c.id===p.id)!
  return {...p,cells:shapeCells(item,p.turn)}
}
function contactNote(ghost:Placement|null){
  const next=ghost?[...placements.filter(p=>p.id!==ghost.id),ghost]:placements
  return packingWarning(route,next)
}
function updateLoad(){
  const ghost=settingPreview()
  const move=invitation?changedCargo(invitation.placements,placements)?.[0]:undefined
  const selectedName=route.cargo.find(c=>c.id===choice)?.name
  const view:LoadView={
    mode:invitation?'rescue':'load',route:route.title,columns:route.board.columns,rows:route.board.rows,
    cargo:route.cargo.map(c=>({...c,note:notes[c.id],icon:thumbnail(c.id)})),
    placements:placements.map(shipPiece),selectedId:choice,selectedCells:choice?shapeCells(route.cargo.find(c=>c.id===choice)!,turn):undefined,column,preview:ghost?shipPiece(ghost):null,
    canRide:canRide(),canRotate:!!choice,canUndo:historyDeck.length>0||!!move,movedId:move,
    help:invitation?(selectedName?'Choose a new spot for '+selectedName.toLowerCase()+'.':'Move or turn one item. Then send the cart.'):(selectedName?'Drop '+selectedName.toLowerCase()+' where you want it.':placements.length===route.cargo.length?'All packed. Send the cart.':'Pick or drag an item to start packing.'),
    notice:panelMessage||contactNote(ghost),
    rideLabel:invitation?.attempt?'Replay their move':invitation?'Send rescue cart':'Send the cart',
  }
  ui.showLoad(view)
  queueLoadPaint()
}
function queueLoadPaint(){
  if(paintTicket||screen!=='load')return
  paintTicket=requestAnimationFrame(()=>{
    paintTicket=0
    if(screen!=='load')return
    visual?.setGhost(settingPreview())
    paint({t:0,cart:{distance:0,y:0,tilt:0,shove:0},cargo:placements.map(p=>({...p,tilt:0,broken:false,fallen:false,stress:0}))},1/30)
  })
}
function ride(){
  if(screen!=='load'||paused||!canRide())return
  audio.unlock();audio.cue('dispatch')
  result=simulate(route,placements)
  enterRide(false)
}
function watchRun(){
  if(screen!=='result'||!result)return
  enterRide(true)
}
function enterRide(replay:boolean){
  screen='ride';replayingRun=replay
  visual?.setMode('ride');visual?.setGhost(null)
  elapsed=0;previous=0;lastFront=0;lastRear=0;lastBreak=0;lastHud=-1;timeOwed=0;launchedAt=performance.now()
  groundCues=[]
  const wheelLag=axleDelay(route.board.columns)
  impactBeats=route.road.flatMap(e=>e.kind==='brake'?[e.time,e.time+.14]:[e.time,e.time+.12,e.time+wheelLag])
  drawRide(sampling(),0)
  schedule()
}
function sampling(){
  if(!result)throw Error('No run yet.')
  return sampleRun(result,elapsed)
}
function drawRide(frame:RunFrame,dt:number){
  if(!result)return
  paint(frame,dt)
  // Trigger sound from the exact simulation clock, never from the throttled HUD.
  const oldFront=lastFront,oldBreak=lastBreak,threshold=elapsed+1e-8
  while(lastFront<route.road.length&&route.road[lastFront].time<=threshold){
    const hazard=route.road[lastFront++]
    audio.cue('bump',{kind:hazard.kind,strength:hazard.strength})
  }
  const rearDelay=axleDelay(route.board.columns)
  while(lastRear<route.road.length&&route.road[lastRear].time+rearDelay<=threshold){
    const hazard=route.road[lastRear++]
    if(hazard.kind!=='brake')audio.cue('bump',{kind:hazard.kind,strength:hazard.strength,rear:true})
  }
  while(lastBreak<result.breaks.length&&result.breaks[lastBreak].time<=threshold){
    const loss=result.breaks[lastBreak++]
    const ground=loss.reason==='slid off'?frame.cargo.find(piece=>piece.id===loss.id)?.groundAt:undefined
    if(ground!==undefined&&ground>threshold)groundCues.push({id:loss.id,time:ground,reason:loss.reason})
    else audio.cue('break',{cargo:loss.id,reason:loss.reason})
  }
  for(let i=groundCues.length-1;i>=0;i--){
    const loss=groundCues[i]
    if(loss.time>threshold)continue
    audio.cue('break',{cargo:loss.id,reason:loss.reason})
    groundCues.splice(i,1)
  }
  if(oldFront===lastFront&&oldBreak===lastBreak&&elapsed-lastHud<.09)return
  lastHud=elapsed
  const next=route.road[lastFront]
  const hazard=route.road[lastFront-1]
  const loss=result.breaks[lastBreak-1]
  const newLoss=loss&&elapsed-loss.time<2.8
  const cleared=lastBreak<route.cargo.length&&hazard&&elapsed-hazard.time>=rearDelay+.08&&elapsed-hazard.time<1.55
  const clearName=lastBreak?'remaining cargo held':'all cargo held'
  const coincident=newLoss?result.breaks.filter(b=>b.time===loss.time).length-1:0
  const status=newLoss?loss.name+' '+damageLabel(loss.id,loss.reason)+' at '+loss.event.toLowerCase()+'.'+(coincident?' +'+coincident+' more.':''):
    cleared?hazard.label+' • '+clearName+'.':''
  const alive=route.cargo.length-lastBreak
  const view:RideView={
    route:replayingRun?'Replay · '+route.title:route.title,stats:[{label:'Intact',value:alive+'/'+route.cargo.length},{label:'Road checks',value:lastFront+'/'+route.road.length}],
    meter:{label:hazard&&elapsed-hazard.time<rearDelay+.08?hazard.label+' • Contact':
      next?next.label+' · '+Math.max(1,Math.ceil(next.time-elapsed))+'s':'Finish ahead',value:elapsed,max:result.duration},
    notice:status,choices:[{id:'skip',label:'Skip to results'}],
  }
  ui.showRide(view)
}
function schedule(){
  if(!raf&&!paused&&!document.hidden&&screen==='ride')raf=requestAnimationFrame(frame)
}
function frame(now:number){
  raf=0
  if(!result||paused||document.hidden||screen!=='ride')return
  const dt=previous?Math.max(0,Math.min(.25,(now-previous)/1000)):0
  previous=now
  const next=nextRideSample(elapsed,dt,timeOwed,result.duration,impactBeats)
  elapsed=next.time;timeOwed=next.owed
  drawRide(sampling(),dt)
  if(elapsed>=result.duration)finish()
  else schedule()
}
function improvedFrom(current:RunSummary,original:RunSummary){
  return current.delivered>original.delivered||current.delivered===original.delivered&&current.score>original.score
}
function finish(){
  if(!result||screen!=='ride')return
  stop();screen='result'
  const count=route.cargo.length
  const complete=result.delivered===count
  const better=baseline?improvedFrom(result,baseline):false
  if(!invitation&&!replayingRun)records.record(route.id,result.score)
  audio.cue(complete?'success':'result')
  const issues=result.breaks.map(b=>b.name+' '+damageLabel(b.id,b.reason)+' at '+b.event.toLowerCase()+'. '+b.hint)
  const repair=!invitation&&!complete?findRescue(route,placements,result):null
  shareSavesAll=repair?.delivered===count
  if(invitation)shareable=rescueResponse(invitation,placements)
  else if(repair)shareable={scenarioId:route.id,placements:result.placements}
  else shareable=null
  const stats=[{label:'Delivered',value:result.delivered+'/'+count},{label:'Score',value:result.score}]
  if(baseline)stats.push({label:'Original delivery',value:baseline.delivered+'/'+count})
  else {const best=records.best(route.id);if(best!==null)stats.push({label:'Best on this device',value:best})}
  ui.showResults({
    route:route.title,
    title:invitation?(better?'Rescue improved':'Same trouble, new attempt'):complete?'All '+count+' delivered':result.delivered+' of '+count+' delivered',
    note:complete?'Nothing broke. Try another route or see if you can repeat the delivery.':
      invitation?'Compare this delivery with the original load.':'Adjust the load and run the same road again.',
    stats,detail:issues,againLabel:invitation?'Reset rescue':complete?'Next route':'New load',primaryAgain:complete,canEdit:!invitation,canShare:!!shareable,shareLabel:invitation?'Share result':shareSavesAll?'Share one-move rescue':'Share one-move challenge',
  })
}
async function publishShare(kind:'share'|'copy'='share'){
  if(!shareable||!result)return {message:'There is no rescue link for this load.'}
  const encoded=challengeURL(location.href,shareable)
  const headline=invitation&&baseline?rescueResultText({delivered:result.delivered,total:route.cargo.length,baselineDelivered:baseline.delivered,improved:improvedFrom(result,baseline)}):shareSavesAll?'Can you save my Last Bump delivery in one move?':'Can you improve my Last Bump delivery in one move?'
  if(kind==='share'&&typeof navigator.share!=='function')return {message:'Copy this rescue link.',url:encoded}
  const outcome=await shareChallenge(encoded,{kind,text:headline})
  if(outcome==='manual')return {message:'Copy this rescue link.',url:encoded}
  if(outcome==='copied')return {message:'Rescue link copied.',url:encoded}
  return {message:outcome==='canceled'?'Share canceled. You can still copy the link.':'Rescue link shared.',url:encoded}
}
function fallbackFrame(frame:RunFrame){
  const c=canvasFallback,ctx=c?.getContext('2d')
  if(!c||!ctx)return
  const w=Math.round(c.clientWidth),h=Math.round(c.clientHeight)
  if(!w||!h)return
  if(c.width!==w||c.height!==h){c.width=w;c.height=h}
  ctx.fillStyle='#233b40';ctx.fillRect(0,0,w,h)
  const portrait=h>w
  const packing=screen==='load'
  if(!packing){drawFallbackRide(ctx,route,frame,prefs.reducedMotion);return}
  const grid=Math.min(w*(packing&&!portrait?.46:.76)/route.board.columns,h*(packing&&portrait?.35:.54)/route.board.rows)
  const ox=w*(packing&&!portrait?.73:.5)-grid*route.board.columns*.5
  const oy=h*(packing&&portrait?.33:.68)
  ctx.fillStyle='#7b8076';ctx.fillRect(0,oy+grid*.4,w,h)
  ctx.fillStyle='#e77a43';ctx.fillRect(ox-5,oy,grid*route.board.columns+10,Math.max(10,grid*.2))
  ctx.fillStyle='#101e21'
  for(const x of [ox+grid,ox+grid*(route.board.columns-1)]){
    ctx.beginPath();ctx.arc(x,oy+grid*.45,grid*.32,0,Math.PI*2);ctx.fill()
  }
  const paintCargo=(p:{id:string;x:number;y:number;turn:Turn;broken?:boolean;fallen?:boolean},ghost=false)=>{
    const item=route.cargo.find(v=>v.id===p.id)
    if(!item||p.fallen)return
    ctx.globalAlpha=ghost?.34:p.broken?.42:1
    ctx.fillStyle=item.color
    for(const off of shapeCells(item,p.turn)){ctx.fillRect(ox+(p.x+off.x)*grid,oy-(p.y+off.y+1)*grid,grid-1,grid-1)}
    ctx.globalAlpha=1
  }
  for(const p of frame.cargo)paintCargo(p)
  const ghost=screen==='load'?settingPreview():null
  if(ghost)paintCargo(ghost,true)
}
function paint(p:RunFrame,dt:number){
  if(visual){visual.render(p,dt);return}
  fallbackFrame(p)
}

document.addEventListener('visibilitychange',()=>{
  previous=0;timeOwed=0
  if(document.hidden)stop()
  else if(screen==='ride')schedule()
  else if(screen==='load')queueLoadPaint()
})
new ResizeObserver(()=>{if(screen==='load')queueLoadPaint();else if(screen==='ride'&&paused&&result)paint(sampling(),0)}).observe(ui.canvas)
function pickColumnOnCart(clientX:number,clientY:number){
  if(screen!=='load'||paused||!visual)return null
  const hit=visual.pickLoad(clientX,clientY)
  return hit&&hit.y<route.board.rows+1?hit.x:null
}
ui.canvas.addEventListener('click',event=>{
  if(!choice)return
  const column=pickColumnOnCart(event.clientX,event.clientY)
  if(column!==null)ui.placeAtColumn(column)
})
window.addEventListener('pointerdown',()=>audio.unlock(),{capture:true,passive:true})
window.addEventListener('keydown',()=>audio.unlock(),{capture:true,passive:true})
Object.defineProperty(window,'__lastBump',{get:()=>({
  screen,route:route.id,elapsed,paused,placements:placements.map(p=>({...p})),
  render:visual?.stats()??null,renderer:visual?'three':visualUnavailable?'compatibility':'not loaded',
  impact:result&&screen==='ride'?{front:lastFront,rear:lastRear,losses:lastBreak,
    cart:sampleRun(result,elapsed).cart,
    damaged:result.breaks.filter(b=>b.time<=elapsed+1e-8).map(({id,time,reason})=>({id,time,reason}))
  }:null,
  result:result&&screen==='result'?{score:result.score,delivered:result.delivered,breaks:result.breaks.length}:null,
  rideFor:screen==='ride'?(performance.now()-launchedAt)/1000:undefined,
})})
const linked=readChallengeURL(location.href)
if(linked.status==='valid')void beginChallenge(linked.challenge)
else showMenu(linked.status==='invalid'?'That rescue link could not be opened. Pick a route to play.':'')
