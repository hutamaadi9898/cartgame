import './style.css'

export type Quality='low'|'balanced'
export type Preferences={sound:boolean;reducedMotion:boolean;quality:Quality}
export type Cell={x:number;y:number}
export type Piece={id:string;name:string;color:string;cells:readonly Cell[];note?:string;icon?:string}
export type PackedPiece={id:string;x:number;y:number;cells:readonly Cell[]}
export type Route={id:string;title:string;note?:string;selected?:boolean}
export type Stat={label:string;value:string|number}
export type Choice={id:string;label:string;disabled?:boolean}
export type LoadView={
  mode?:'load'|'rescue';route?:string;columns:number;rows:number;
  cargo:readonly Piece[];placements:readonly PackedPiece[];
  selectedId?:string|null;selectedCells?:readonly Cell[];column?:number;preview?:PackedPiece|null;
  canRide:boolean;canRotate?:boolean;canUndo?:boolean;
  allowedIds?:readonly string[];movedId?:string|null;
  title?:string;help?:string;notice?:string;rideLabel?:string
}
export type RideView={route?:string;stats:readonly Stat[];meter?:{label:string;value:number;max?:number};notice?:string;choices?:readonly Choice[]}
export type ResultView={title:string;route?:string;note?:string;stats:readonly Stat[];detail?:readonly string[];againLabel?:string;primaryAgain?:boolean;canEdit?:boolean;canShare?:boolean;shareLabel?:string}
export type ShellActions={
  start:(routeId:string)=>void;selectCargo:(id:string)=>void;pointColumn:(x:number)=>void;
  pickColumn?:(clientX:number,clientY:number)=>number|null;
  place:()=>void;rotate:()=>void;remove?:(id:string)=>void;undo?:()=>void;
  ride:()=>void;rescue?:(id:string)=>void;restart:()=>void;edit?:()=>void;menu:()=>void;watch?:()=>void;
  pause?:()=>void;resume?:()=>void;settings?:(prefs:Preferences)=>void;
  share?:(kind:'share'|'copy')=>ShareOutcome|string|void|Promise<ShareOutcome|string|void>;
}
export type ShareOutcome={message?:string;url?:string}
export type ShellOptions={sound?:boolean;quality?:boolean}
export type ArtAssets={title?:string;titleMobile?:string;primary?:string;secondary?:string;light?:string;fascia?:string;card?:string;chip?:string}

const preferenceKey='last-bump:preferences'
const reducedOS=matchMedia('(prefers-reduced-motion: reduce)')
const el=<T extends HTMLElement=HTMLElement>(id:string)=>{
  const node=document.getElementById(id) as T|null
  if(!node)throw Error('Missing shell element #'+id)
  return node
}
const button=(id:string)=>el<HTMLButtonElement>(id)
const setText=(node:HTMLElement,value:string|number)=>{const next=String(value);if(node.textContent!==next)node.textContent=next}
const clamp=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n))
const visible=(node:HTMLElement,show:boolean)=>{node.hidden=!show;node.inert=!show}
const onClick=(id:string,fn:()=>void)=>el(id).addEventListener('click',fn)
const focus=(node:HTMLElement)=>node.focus({preventScroll:true})
function readPrefs():Preferences&{followDeviceMotion:boolean}{
  try{
    const saved=JSON.parse(localStorage.getItem(preferenceKey)||'null') as Partial<Preferences>|null
    const followDeviceMotion=typeof saved?.reducedMotion!=='boolean'
    return {sound:saved?.sound!==false,reducedMotion:followDeviceMotion?reducedOS.matches:!!saved?.reducedMotion,quality:saved?.quality==='low'?'low':'balanced',followDeviceMotion}
  }catch{return {sound:true,reducedMotion:reducedOS.matches,quality:'balanced',followDeviceMotion:true}}
}
function make<T extends keyof HTMLElementTagNameMap>(tag:T,className=''){
  const node=document.createElement(tag)
  if(className)node.className=className
  return node
}
function setStats(container:HTMLElement,stats:readonly Stat[]){
  while(container.children.length>stats.length)container.lastElementChild?.remove()
  stats.forEach((stat,i)=>{
    let row=container.children[i] as HTMLElement|undefined
    if(!row){
      const isList=container.tagName==='DL'
      row=make('div','stat')
      row.append(make(isList?'dt':'span','stat-label'),make(isList?'dd':'strong','stat-value'))
      container.append(row)
    }
    setText(row.children[0] as HTMLElement,stat.label)
    setText(row.children[1] as HTMLElement,stat.value)
  })
}
function skinUrl(path:string){
  if(path.startsWith('data:')||/^https?:\/\//.test(path))return path
  return new URL(import.meta.env.BASE_URL+path.replace(/^\.?\//,''),location.href).href
}

export function mountLastBumpUi(actions:ShellActions,options:ShellOptions={}){
  const app=el('last-bump'),menu=el('menu-screen'),game=el('game-screen'),loading=el('loading-screen'),result=el('results-screen')
  const canvas=el<HTMLCanvasElement>('arena'),deck=el('deck-grid'),deckCells=el('deck-cells'),deckColumns=el('deck-columns')
  const deckArt=el('deck-art'),dragItem=el<HTMLImageElement>('drag-item')
  const loadPanel=el('load-panel'),tray=el('cargo-tray'),pause=el<HTMLDialogElement>('pause-dialog')
  const help=el<HTMLDialogElement>('help-dialog'),settings=el<HTMLDialogElement>('settings-dialog')
  const routePicker=el<HTMLDetailsElement>('route-picker'),routeOptions=el('route-options'),hud=el('hud')
  const prefs=readPrefs()
  let phase:'menu'|'loading'|'load'|'rescue'|'ride'|'result'='menu'
  let routeId='',load:LoadView|undefined,closeQuietly=false
  let lastBoard='',paused=false,loadMessage='',rideMessage=''
  let shareRequest=0
  const cells:HTMLElement[]=[]
  const columns:HTMLButtonElement[]=[]
  const routeNodes=new Map<string,HTMLInputElement>()
  const cargoNodes=new Map<string,HTMLButtonElement>()
  const choiceNodes=new Map<string,HTMLButtonElement>()
  const activeFocus=()=>document.activeElement instanceof HTMLElement?document.activeElement:null
  let pausedFrom:HTMLElement|null=null

  function syncPrefs(emit=true){
    if(prefs.followDeviceMotion)prefs.reducedMotion=reducedOS.matches
    el<HTMLInputElement>('setting-sound').checked=prefs.sound
    el<HTMLInputElement>('setting-motion').checked=prefs.reducedMotion
    el<HTMLSelectElement>('setting-quality').value=prefs.quality
    const reducedMotion=prefs.reducedMotion
    app.classList.toggle('reduced',reducedMotion)
    if(emit)actions.settings?.({...prefs,reducedMotion})
  }
  function savePrefs(){
    try{localStorage.setItem(preferenceKey,JSON.stringify({sound:prefs.sound,quality:prefs.quality,reducedMotion:prefs.followDeviceMotion?undefined:prefs.reducedMotion}))}catch{}
    syncPrefs()
  }
  function closeLayers(){
    closeQuietly=true
    paused=false
    for(const dialog of [help,settings,pause])if(dialog.open)dialog.close()
    queueMicrotask(()=>{closeQuietly=false})
  }
  function showPhase(next:typeof phase){
    if(next===phase)return false
    cancelDrag()
    closeLayers()
    phase=next
    shareRequest++
    app.dataset.screen=next
    visible(menu,next==='menu')
    visible(loading,next==='loading')
    visible(result,next==='result')
    visible(game,next==='load'||next==='rescue'||next==='ride')
    visible(loadPanel,next==='load'||next==='rescue')
    visible(hud,next==='ride')
    canvas.tabIndex=next==='ride'?0:-1
    return true
  }
  function showDialog(dialog:HTMLDialogElement){
    if(!dialog.open)dialog.showModal()
  }
  function togglePause(){
    if(!['load','rescue','ride'].includes(phase)||paused||pause.open)return
    cancelDrag()
    pausedFrom=activeFocus()
    paused=true
    actions.pause?.()
    showDialog(pause)
  }
  pause.addEventListener('close',()=>{
    if(closeQuietly||!paused)return
    paused=false
    actions.resume?.()
    const target=pausedFrom?.isConnected&&!pausedFrom.closest('[hidden]')?pausedFrom:
      phase==='ride'?canvas:deck
    focus(target)
  })
  onClick('pause',togglePause)
  onClick('menu-help',()=>showDialog(help))
  onClick('menu-settings',()=>showDialog(settings))
  onClick('pause-help',()=>showDialog(help))
  onClick('pause-settings',()=>showDialog(settings))
  onClick('pause-menu',()=>{closeLayers();actions.menu()})
  for(const dialog of [pause,settings,help])for(const close of dialog.querySelectorAll('[data-close]'))close.addEventListener('click',()=>dialog.close())

  el('sound-option').hidden=!options.sound
  el('quality-option').hidden=!options.quality
  el<HTMLInputElement>('setting-sound').addEventListener('change',e=>{prefs.sound=(e.target as HTMLInputElement).checked;savePrefs()})
  el<HTMLInputElement>('setting-motion').addEventListener('change',e=>{prefs.followDeviceMotion=false;prefs.reducedMotion=(e.target as HTMLInputElement).checked;savePrefs()})
  el<HTMLSelectElement>('setting-quality').addEventListener('change',e=>{
    const q=(e.target as HTMLSelectElement).value
    prefs.quality=q==='low'?'low':'balanced'
    savePrefs()
  })
  reducedOS.addEventListener('change',()=>syncPrefs())

  function setAssets(art:ArtAssets={}){
    const names=['primary','secondary','light','fascia','card','chip'] as const
    for(const key of names){
      const name=art[key]??'art/hud-'+key+'.webp'
      document.documentElement.style.setProperty('--skin-'+key,'url('+JSON.stringify(skinUrl(name))+')')
    }
    el<HTMLImageElement>('title-art').src=skinUrl(art.title??'art/title.webp')
    const mobile=el<HTMLSourceElement>('title-art-mobile')
    mobile.srcset=skinUrl(art.titleMobile??'art/title-phone.webp')
  }
  function refreshRouteSummary(){
    const label=routeNodes.get(routeId)?.parentElement?.querySelector('strong')?.textContent
    setText(el('route-summary'),label?'Route: '+label:'Choose a route')
  }
  function showMenu(routes?:readonly Route[],notice=''){
    const changed=showPhase('menu')
    setText(el('menu-status'),notice)
    if(routes){
      const picked=routes.find(r=>r.selected)?.id
      if(picked||!routes.some(r=>r.id===routeId))routeId=picked??routes[0]?.id??''
      const keep=new Set(routes.map(r=>r.id))
      for(const [id,input] of routeNodes)if(!keep.has(id)){input.parentElement?.remove();routeNodes.delete(id)}
      routes.forEach((route,i)=>{
        let input=routeNodes.get(route.id)
        let row:HTMLElement
        if(!input){
          row=make('label','route-choice')
          input=make('input')
          input.type='radio';input.name='route';input.value=route.id
          const copy=make('span','route-copy');copy.append(make('strong'),make('small'))
          row.append(input,copy)
          input.addEventListener('change',()=>{routeId=route.id;refreshRouteSummary()})
          routeNodes.set(route.id,input)
        }else row=input.parentElement!
        input.checked=route.id===routeId
        const copy=row.children[1]!
        setText(copy.children[0] as HTMLElement,route.title)
        const note=copy.children[1] as HTMLElement;setText(note,route.note??'');note.hidden=!route.note
        if(routeOptions.children[i]!==row)routeOptions.insertBefore(row,routeOptions.children[i]??null)
      })
      routePicker.hidden=routes.length<2
      button('play').disabled=!routeId
      refreshRouteSummary()
    }
    if(changed){routePicker.open=false;focus(button('play'))}
  }
  function showLoading(message='Opening the route…'){
    const changed=showPhase('loading')
    setText(el('loading-status'),message)
    if(changed)focus(el('loading-status'))
  }
  onClick('play',()=>{if(routeId)actions.start(routeId)})

  let footprint=1
  function point(x:number){
    if(!load?.selectedId)return
    const at=clamp(x,0,load.columns-footprint)
    if(at!==load.column)actions.pointColumn(at)
  }
  // A tap anywhere on a visible ghost confirms it, rather than shifting its left edge.
  function hitPreview(col:number,clientY:number){
    const p=load?.preview
    if(!p||!load)return false
    const r=deckColumns.getBoundingClientRect()
    const y=load.rows-1-Math.floor((clientY-r.top)*load.rows/r.height)
    return p.cells.some(d=>d.x+p.x===col&&d.y+p.y===y)
  }
  function anchorAt(col:number){
    return col-Math.floor((footprint-1)/2)
  }
  function placeAtColumn(col:number){
    if(!Number.isInteger(col)||!load?.selectedId)return
    point(anchorAt(col))
    placeHere()
  }
  function placeHere(){
    if(!load?.selectedId)return
    actions.place()
    const next=Array.from(cargoNodes.values()).find(b=>!b.disabled&&b.dataset.packed==='false')
    focus(load?.canRide?button('ride'):load?.selectedId?deck:next??deck)
  }

  type Gesture={
    pointer:number;button:HTMLButtonElement;id:string;x:number;y:number;
    sliding:boolean;active:boolean;offset:number
  }
  let gesture:Gesture|undefined
  let suppressClick=-1
  function cancelDrag(){
    const g=gesture
    if(!g)return
    gesture=undefined
    dragItem.hidden=true
    delete loadPanel.dataset.drag
    if(g.active)suppressClick=g.pointer
    if(g.button.hasPointerCapture(g.pointer))g.button.releasePointerCapture(g.pointer)
  }
  function startDrag(e:PointerEvent,b:HTMLButtonElement){
    if(gesture||paused||!load||e.button!==0||!e.isPrimary||b.disabled)return
    const id=b.dataset.cargo??load.selectedId
    if(!id)return
    const col=Number(b.dataset.column)
    const sliding=Number.isInteger(col)
    const offset=sliding&&hitPreview(col,e.clientY)?col-(load.column??0):Math.floor((footprint-1)/2)
    gesture={pointer:e.pointerId,button:b,id,x:e.clientX,y:e.clientY,sliding,active:false,offset}
    b.setPointerCapture(e.pointerId)
  }
  function dragColumn(e:PointerEvent){
    if(!load)return null
    const hit=document.elementFromPoint(e.clientX,e.clientY)
    if(hit&&deck.contains(hit)){
      const rect=deckColumns.getBoundingClientRect()
      return clamp(Math.floor((e.clientX-rect.left)*load.columns/rect.width),0,load.columns-1)
    }
    return hit===canvas?actions.pickColumn?.(e.clientX,e.clientY)??null:null
  }
  function trackDrag(e:PointerEvent){
    const g=gesture
    if(!g||!load||e.pointerId!==g.pointer||paused)return false
    if(!g.active){
      if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<7)return false
      g.active=true
      if(load.selectedId!==g.id)actions.selectCargo(g.id)
      if(load?.selectedId!==g.id){cancelDrag();return false}
      if(!g.sliding)g.offset=Math.floor((footprint-1)/2)
      const src=cargoNodes.get(g.id)?.querySelector('img')?.src
      if(src)dragItem.src=src
      dragItem.hidden=!src||g.sliding
    }
    const col=dragColumn(e)
    if(col!==null)point(col-g.offset)
    const valid=col!==null&&!!load.preview
    loadPanel.dataset.drag=col===null?'carry':valid?'ready':'blocked'
    dragItem.style.transform='translate3d('+e.clientX+'px,'+e.clientY+'px,0)'
    return col!==null
  }
  // Captured pointers stay on the starting button; use the actual release location,
  // and consume the synthetic click generated by a completed drag, never the next tap.
  window.addEventListener('pointerdown',()=>{suppressClick=-1},true)
  window.addEventListener('click',e=>{
    if(suppressClick!==-1&&e.detail!==0&&(!('pointerId'in e)||e.pointerId===suppressClick)){
      suppressClick=-1
      e.preventDefault();e.stopImmediatePropagation()
    }
  },true)
  window.addEventListener('pointermove',trackDrag)
  window.addEventListener('pointerup',e=>{
    if(!gesture||e.pointerId!==gesture.pointer)return
    const overTarget=trackDrag(e)
    const g=gesture
    const drop=g?.active&&overTarget
    cancelDrag()
    if(drop){placeHere();return}
    // Some touch browsers skip the compatibility click on a tap that follows a
    // fast drag. Resolve that tap on pointerup, not on a possibly missing click.
    if(!g||g.active||e.pointerType!=='touch')return
    suppressClick=e.pointerId
    if(!g.sliding){g.button.click();return}
    const col=Number(g.button.dataset.column)
    if(hitPreview(col,e.clientY))placeHere()
    else placeAtColumn(col)
  })
  for(const evt of ['pointercancel','lostpointercapture'] as const)window.addEventListener(evt,e=>{
    if(gesture?.pointer===e.pointerId)cancelDrag()
  })
  window.addEventListener('blur',cancelDrag)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelDrag()})
  function board(view:LoadView){
    const key=view.columns+'x'+view.rows
    if(lastBoard===key)return
    lastBoard=key
    cells.length=0;columns.length=0
    deck.style.setProperty('--columns',String(view.columns))
    deck.style.setProperty('--rows',String(view.rows))
    deckCells.replaceChildren();deckColumns.replaceChildren()
    for(let y=view.rows-1;y>=0;y--)for(let x=0;x<view.columns;x++){
      const cell=make('span','deck-cell')
      cells[y*view.columns+x]=cell
      deckCells.append(cell)
    }
    for(let x=0;x<view.columns;x++){
      const target=make('button','column-target')
      target.type='button';target.tabIndex=-1;target.dataset.column=String(x);target.setAttribute('aria-label','Place at deck column '+(x+1))
      target.addEventListener('pointerdown',e=>startDrag(e,target))
      target.addEventListener('pointerenter',e=>{
        if(e.pointerType==='mouse'&&!gesture&&!hitPreview(x,e.clientY))point(anchorAt(x))
      })
      target.addEventListener('click',e=>{
        if(!load?.selectedId)return
        if(hitPreview(x,e.clientY))placeHere()
        else placeAtColumn(x)
      })
      columns.push(target);deckColumns.append(target)
    }
  }
  // One icon and a single continuous outline per item make irregular footprints
  // readable at phone size; reuse the image nodes while a pointer crosses the grid.
  const boardIcons=new Map<string,HTMLImageElement>()
  function renderCells(view:LoadView){
    const palette=new Map(view.cargo.map(item=>[item.id,item]))
    const used=new Set<string>()
    for(const cell of cells)if(cell.classList.length>1){cell.className='deck-cell';cell.removeAttribute('style')}
    function paint(p:PackedPiece,ghost:boolean){
      const piece=palette.get(p.id)
      const width=1+Math.max(...p.cells.map(c=>c.x))
      const height=1+Math.max(...p.cells.map(c=>c.y))
      if(ghost)footprint=width
      for(const delta of p.cells){
        const x=p.x+delta.x,y=p.y+delta.y
        if(x<0||x>=view.columns||y<0||y>=view.rows)continue
        const cell=cells[y*view.columns+x]
        cell.style.setProperty('--cargo-ink',piece?.color??'#ac653e')
        cell.className=ghost?'deck-cell ghost':'deck-cell occupied'
        if(p.id===view.movedId)cell.classList.add('moved')
        const has=(dx:number,dy:number)=>p.cells.some(c=>c.x===delta.x+dx&&c.y===delta.y+dy)
        cell.style.borderWidth=[has(0,1),has(1,0),has(0,-1),has(-1,0)].map(hit=>hit?'0':'2px').join(' ')
      }
      if(!piece?.icon)return
      const key=ghost?'preview':p.id
      used.add(key)
      let icon=boardIcons.get(key)
      if(!icon){
        icon=make('img','deck-icon');icon.alt='';icon.draggable=false;icon.decoding='async'
        boardIcons.set(key,icon);deckArt.append(icon)
      }
      const url=skinUrl(piece.icon)
      if(icon.src!==url)icon.src=url
      icon.classList.toggle('preview',ghost)
      // For L and T shapes keep the portrait inside the densest row.
      const rows=Array.from({length:height},(_,i)=>p.cells.filter(c=>c.y===i))
      const full=height*width===p.cells.length
      const dense=rows.reduce((a,b)=>b.length>a.length?b:a)
      const x=full?p.x:p.x+Math.min(...dense.map(c=>c.x))
      const y=full?p.y:p.y+dense[0].y
      icon.style.left=x*100/view.columns+'%'
      icon.style.bottom=y*100/view.rows+'%'
      icon.style.width=(full?width:dense.length)*100/view.columns+'%'
      icon.style.height=(full?height:1)*100/view.rows+'%'
    }
    for(const p of view.placements)if(!view.preview||p.id!==view.selectedId)paint(p,false)
    if(view.preview)paint(view.preview,true)
    for(const [key,icon] of boardIcons)if(!used.has(key)){icon.remove();boardIcons.delete(key)}
    const col=clamp(view.column??0,0,Math.max(0,view.columns-1))
    columns.forEach((b,i)=>{
      b.classList.toggle('pointed',!!view.selectedId&&i>=col&&i<col+footprint)
      b.disabled=!view.selectedId
    })
    deck.classList.toggle('blocked',!!view.selectedId&&!view.preview)
    el('deck-drop').hidden=!!view.placements.length||!!view.selectedId
    deck.setAttribute('aria-label',view.selectedId?'Packing grid. Column '+(col+1)+' of '+view.columns:'Packing grid')
  }
  function miniShape(node:HTMLElement,item:Piece){
    const key=item.cells.map(c=>c.x+':'+c.y).join(',')
    if(node.dataset.shape===key)return
    node.dataset.shape=key;node.replaceChildren()
    const width=1+Math.max(0,...item.cells.map(c=>c.x)),height=1+Math.max(0,...item.cells.map(c=>c.y))
    node.style.setProperty('--mini-cols',String(width));node.style.setProperty('--mini-rows',String(height))
    for(const c of item.cells){
      const block=make('i');block.style.gridColumn=String(c.x+1);block.style.gridRow=String(height-c.y);node.append(block)
    }
  }
  function renderCargo(view:LoadView){
    const keep=new Set(view.cargo.map(v=>v.id)),packed=new Set(view.placements.map(v=>v.id))
    for(const [id,b] of cargoNodes)if(!keep.has(id)){b.remove();cargoNodes.delete(id)}
    view.cargo.forEach((item,i)=>{
      let b=cargoNodes.get(item.id)
      if(!b){
        b=make('button','cargo-item');b.type='button';b.dataset.cargo=item.id
        const icon=make('span','cargo-visual');icon.setAttribute('aria-hidden','true')
        const copy=make('span','cargo-copy');copy.append(make('strong'),make('small'))
        b.append(icon,copy)
        const tick=document.createElementNS('http://www.w3.org/2000/svg','svg')
        tick.setAttribute('viewBox','0 0 20 20');tick.setAttribute('aria-hidden','true')
        const path=document.createElementNS(tick.namespaceURI,'path')
        path.setAttribute('d','M3 10l5 5 9-10');tick.append(path);b.append(tick)
        b.addEventListener('pointerdown',e=>startDrag(e,b!))
        b.addEventListener('contextmenu',e=>e.preventDefault())
        b.addEventListener('click',()=>{
          const current=load
          if(!current)return
          const placed=current.placements.some(p=>p.id===item.id)
          if(placed&&current.mode!=='rescue'&&actions.remove)actions.remove(item.id)
          else if(current.selectedId!==item.id)actions.selectCargo(item.id)
          if(load?.selectedId)focus(deck)
        })
        cargoNodes.set(item.id,b)
      }
      if(tray.children[i]!==b)tray.insertBefore(b,tray.children[i]??null)
      const selected=item.id===view.selectedId,moved=item.id===view.movedId,onDeck=packed.has(item.id)
      b.style.setProperty('--cargo-ink',item.color)
      b.setAttribute('aria-pressed',String(selected));b.dataset.packed=String(onDeck);b.dataset.moved=String(moved)
      b.disabled=Boolean(view.allowedIds&&!view.allowedIds.includes(item.id))||
        Boolean(view.mode==='rescue'&&view.movedId&&!moved)
      const visual=b.children[0] as HTMLElement
      if(item.icon){
        let image=visual.querySelector('img')
        if(!image){image=make('img');image.alt='';image.draggable=false;image.decoding='async';visual.replaceChildren(image)}
        const src=skinUrl(item.icon);if(image.src!==src)image.src=src
      }else{
        let shape=visual.querySelector<HTMLElement>('.mini-shape')
        if(!shape){shape=make('span','mini-shape');visual.replaceChildren(shape)}
        miniShape(shape,item)
      }
      const copy=b.children[1]!
      setText(copy.children[0] as HTMLElement,item.name)
      const meaning=onDeck&&view.mode!=='rescue'?'Tap to remove':moved?'Moved':onDeck?'Pick to move':item.note??'Ready to load'
      setText(copy.children[1] as HTMLElement,meaning)
      b.title=item.name+' · '+meaning
      b.setAttribute('aria-label',item.name+', '+meaning)
    })
  }
  const handling:Record<string,string>={
    toolbox:'Heavy. Pack it low.',chest:'Heavy. Pack it low.',eggs:'Fragile. Keep weight off it.',
    lantern:'Glass. Support its base.',milk:'Tall. Give it a wide base.',apples:'Wide. Support both ends.',
    flowers:'Keep it upright.',clock:'Fragile. Support its base.',crock:'Heavy and brittle. Pack it low.',
    jars:'Glass. Keep weight off it.',rope:'Dense. Pack it low.',linens:'Light. Pack it on top.'
  }
  function showLoad(view:LoadView){
    load=view
    const rescue=view.mode==='rescue',changed=showPhase(rescue?'rescue':'load')
    const route=el('game-route');setText(route,view.route??'');route.hidden=!view.route
    const selected=view.cargo.find(c=>c.id===view.selectedId)
    const shape=view.selectedCells??view.preview?.cells??selected?.cells
    footprint=shape?1+Math.max(0,...shape.map(c=>c.x)):1
    const ready=view.canRide
    const click=matchMedia('(pointer:coarse)').matches?'Tap':'Click'
    const title=ready?'The cart drives itself':selected?selected.name:rescue?'Move one item':'Pick or drag an item'
    const tip=selected?handling[selected.id]??selected.note??'':''
    setText(el('load-title'),view.title??title)
    setText(el('load-count'),rescue?(ready?'Move made':'One move'):view.placements.length+' of '+view.cargo.length+' packed')
    const hint=ready?(rescue?'Send it or undo your move.':click+' a checked item to unload.'):
      selected?(!view.preview?'No room here. Try another spot or rotate.':click+' the grid to place it. '+tip):
      rescue?'Choose one item and give it a new spot.':click+' an item below, then '+click.toLowerCase()+' the grid.'
    setText(el('load-hint'),hint)
    // Placement confirmations are already shown by the title, count and tray.
    const msg=view.notice??(changed?'':loadMessage)
    loadMessage=msg.endsWith(' selected.')||msg==='Turned 90°.'||msg.startsWith('All six are in.')||msg==='Cart loaded. Send it over the bumps.'||msg==='Move locked in. Send the cart.'?'':msg
    setText(el('load-status'),loadMessage)
    board(view);renderCells(view);renderCargo(view)
    button('rotate').disabled=ready||!(view.canRotate??Boolean(view.selectedId))
    button('undo').disabled=!(actions.undo&&view.canUndo)
    button('ride').disabled=!ready
    button('ride').hidden=!ready
    button('rotate').hidden=!selected||ready
    button('undo').hidden=!view.canUndo
    button('place').hidden=!selected||ready
    button('place').disabled=!view.preview
    setText(button('place'),view.preview?'Place '+(selected?.name??'here'):'Choose a spot')
    setText(button('ride'),view.rideLabel??(rescue?'Send rescue cart':'Send the cart'))
    el('load-tip').hidden=!!selected||ready
    setText(el('load-tip'),rescue?'One item can change the result.':'Heavy items low. Fragile items on top.')
    if(changed)focus(deck)
  }
  onClick('place',placeHere)
  onClick('rotate',()=>{actions.rotate();focus(deck)})
  onClick('undo',()=>{actions.undo?.();focus(load?.canRide?button('ride'):deck)})
  onClick('ride',actions.ride)
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey)return
    if(document.querySelector('dialog[open]'))return
    if(e.key==='Escape'&&['load','rescue','ride'].includes(phase)){
      e.preventDefault();if(gesture)cancelDrag();else togglePause();return
    }
    if(!load||gesture||!['load','rescue'].includes(phase))return
    const target=e.target
    if(target instanceof HTMLInputElement||target instanceof HTMLSelectElement||target instanceof HTMLTextAreaElement)return
    if(!e.repeat&&e.key.toLowerCase()==='r'&&!button('rotate').disabled){e.preventDefault();actions.rotate();return}
    if(target!==deck)return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      point((load.column??0)+(e.key==='ArrowLeft'?-1:1))
    }else if(!e.repeat&&(e.key==='Enter'||e.key===' ')&&load.selectedId){
      e.preventDefault();placeHere()
    }
  })

  function showRide(view:RideView){
    const changed=showPhase('ride')
    load=undefined
    const route=el('game-route');setText(route,view.route??'');route.hidden=!view.route
    setStats(el('hud-stats'),view.stats)
    const meter=el('hud-meter');meter.hidden=!view.meter
    if(view.meter){
      const {label,value,max=1}=view.meter
      const progress=el<HTMLProgressElement>('hud-progress')
      setText(el('hud-meter-label'),label);progress.max=max>0?max:1;progress.value=clamp(value,0,progress.max)
    }
    if(view.notice!==undefined){rideMessage=view.notice;setText(el('game-status'),rideMessage)}
    else if(changed){rideMessage='';setText(el('game-status'),'')}
    const choices=view.choices??[],list=el('rescue-controls')
    const keep=new Set(choices.map(c=>c.id))
    for(const [id,b] of choiceNodes)if(!keep.has(id)){b.remove();choiceNodes.delete(id)}
    choices.forEach((c,i)=>{
      let b=choiceNodes.get(c.id)
      if(!b){
        b=make('button','action secondary');b.type='button'
        b.addEventListener('click',()=>actions.rescue?.(c.id));choiceNodes.set(c.id,b)
      }
      if(list.children[i]!==b)list.insertBefore(b,list.children[i]??null)
      setText(b,c.label);b.disabled=!!c.disabled
    })
    list.hidden=!choices.length
    if(changed)focus(canvas)
  }
  function setNotice(value:string){
    if(phase==='menu')setText(el('menu-status'),value)
    else if(phase==='load'||phase==='rescue'){loadMessage=value;setText(el('load-status'),value)}
    else if(phase==='ride'){rideMessage=value;setText(el('game-status'),value)}
    else if(phase==='result')setText(el('result-status'),value)
    else setText(el('loading-status'),value)
  }
  function showResults(view:ResultView){
    const changed=showPhase('result')
    load=undefined
    setText(el('result-title'),view.title)
    setText(el('result-route'),view.route??'')
    el('result-route').hidden=!view.route
    setText(el('result-note'),view.note??'')
    setStats(el('result-stats'),view.stats)
    const detail=el('result-detail')
    detail.replaceChildren(...(view.detail??[]).map(s=>{const li=make('li');li.textContent=s;return li}))
    detail.hidden=!(view.detail?.length)
    button('edit-load').hidden=!(actions.edit&&view.canEdit)
    const advancePrimary=view.primaryAgain||!view.canEdit
    button('again').classList.toggle('primary',advancePrimary)
    button('again').classList.toggle('secondary',!advancePrimary)
    button('edit-load').classList.toggle('primary',!advancePrimary)
    button('edit-load').classList.toggle('secondary',advancePrimary)
    setText(button('edit-load'),advancePrimary?'Edit load':'Fix the load')
    button('again').parentElement?.prepend(button(advancePrimary?'again':'edit-load'))
    el('rescue-actions').hidden=!(actions.share&&view.canShare)
    setText(button('share-rescue'),view.shareLabel??'Share rescue challenge')
    setText(button('again'),view.againLabel??'Try again')
    if(changed){setText(el('result-status'),'');el('rescue-share').hidden=true;focus(el('result-title'))}
  }
  onClick('again',actions.restart)
  onClick('edit-load',()=>actions.edit?.())
  onClick('result-menu',actions.menu)
  button('watch-run').hidden=!actions.watch
  onClick('watch-run',()=>actions.watch?.())
  function showShare(url:string,manual=true){
    if(phase!=='result')return
    const link=el<HTMLInputElement>('rescue-url')
    link.value=url
    el('rescue-share').hidden=false
    if(manual){focus(link);link.select()}
  }
  async function share(kind:'share'|'copy'){
    if(!actions.share)return
    const generation=++shareRequest
    try{
      const outcome=await actions.share(kind)
      if(generation!==shareRequest||phase!=='result')return
      if(typeof outcome==='string'){showShare(outcome);setNotice('Challenge ready to copy.')}
      else if(outcome){
        if(outcome.url)showShare(outcome.url,/^Copy/i.test(outcome.message??''))
        if(outcome.message)setNotice(outcome.message)
      }
    }catch(e){
      if(generation!==shareRequest)return
      const link=el<HTMLInputElement>('rescue-url')
      if(kind==='copy'&&link.value){showShare(link.value);setNotice('Copy the selected link.')}
      else setNotice('Could not create the link. Try again.')
    }
  }
  onClick('share-rescue',()=>void share('share'))
  onClick('copy-rescue',()=>void share('copy'))
  setAssets()
  syncPrefs(false)
  button('play').disabled=true
  return {canvas,placeAtColumn,showMenu,showLoading,showLoad,showRide,showResults,showShare,setNotice,setAssets,
    get preferences():Preferences{return {sound:prefs.sound,quality:prefs.quality,reducedMotion:prefs.reducedMotion}},
    get screen(){return phase}}
}
