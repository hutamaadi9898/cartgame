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
  selectedId?:string|null;column?:number;preview?:PackedPiece|null;
  canRide:boolean;canRotate?:boolean;canUndo?:boolean;
  allowedIds?:readonly string[];movedId?:string|null;
  title?:string;help?:string;notice?:string;rideLabel?:string
}
export type RideView={route?:string;stats:readonly Stat[];meter?:{label:string;value:number;max?:number};notice?:string;choices?:readonly Choice[]}
export type ResultView={title:string;route?:string;note?:string;stats:readonly Stat[];detail?:readonly string[];againLabel?:string;primaryAgain?:boolean;canEdit?:boolean;canShare?:boolean;shareLabel?:string}
export type ShellActions={
  start:(routeId:string)=>void;selectCargo:(id:string)=>void;pointColumn:(x:number)=>void;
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

  function point(x:number){
    const state=load
    if(!state)return
    const at=clamp(x,0,state.columns-1)
    if(at===state.column)return
    actions.pointColumn(at)
  }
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
      target.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')point(x)})
      target.addEventListener('click',()=>{
        if(!load?.selectedId)return
        point(x)
        actions.place()
        focus(deck)
      })
      columns.push(target);deckColumns.append(target)
    }
  }
  function renderCells(view:LoadView){
    const palette=new Map(view.cargo.map(item=>[item.id,item.color]))
    for(const cell of cells){cell.className='deck-cell';cell.removeAttribute('style')}
    function paint(p:PackedPiece,ghost:boolean){
      for(const delta of p.cells){
        const x=p.x+delta.x,y=p.y+delta.y
        if(x<0||x>=view.columns||y<0||y>=view.rows)continue
        const cell=cells[y*view.columns+x]
        cell.style.setProperty('--cargo-ink',palette.get(p.id)??'#ac653e')
        cell.classList.add(ghost?'ghost':'occupied')
        if(p.id===view.movedId)cell.classList.add('moved')
        else if(p.id===view.selectedId)cell.classList.add('selected')
      }
    }
    for(const p of view.placements)paint(p,false)
    if(view.preview)paint(view.preview,true)
    const col=clamp(view.column??0,0,Math.max(0,view.columns-1))
    columns.forEach((b,i)=>{b.classList.toggle('pointed',i===col&&!!view.selectedId);b.disabled=!view.selectedId})
    deck.setAttribute('aria-label',view.selectedId?'Packing deck. Column '+(col+1)+' of '+view.columns:'Packing deck')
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
        b.addEventListener('click',()=>{
          const current=load
          if(!current)return
          const placed=current.placements.some(p=>p.id===item.id)
          if(placed&&current.mode!=='rescue'&&actions.remove)actions.remove(item.id)
          else actions.selectCargo(item.id)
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
        if(!image){image=make('img');image.alt='';image.decoding='async';visual.replaceChildren(image)}
        const src=skinUrl(item.icon);if(image.src!==src)image.src=src
      }else{
        let shape=visual.querySelector<HTMLElement>('.mini-shape')
        if(!shape){shape=make('span','mini-shape');visual.replaceChildren(shape)}
        miniShape(shape,item)
      }
      const copy=b.children[1]!
      setText(copy.children[0] as HTMLElement,item.name)
      setText(copy.children[1] as HTMLElement,moved?'Moved':onDeck?'On deck':selected?'Selected':item.note??'Ready to load')
    })
  }
  function showLoad(view:LoadView){
    load=view
    const rescue=view.mode==='rescue',changed=showPhase(rescue?'rescue':'load')
    const route=el('game-route');setText(route,view.route??'');route.hidden=!view.route
    setText(el('load-title'),view.title??(rescue?'Save the load':'Load the cart'))
    setText(el('load-count'),view.placements.length+' / '+view.cargo.length+' loaded')
    setText(el('load-hint'),view.help??(rescue?'Move one piece, then continue.':'Pick cargo, then tap a column to drop it.'))
    if(view.notice!==undefined){loadMessage=view.notice;setText(el('load-status'),loadMessage)}
    else if(changed){loadMessage='';setText(el('load-status'),'')}
    board(view);renderCells(view);renderCargo(view)
    button('rotate').disabled=!(view.canRotate??Boolean(view.selectedId))
    button('undo').disabled=!(actions.undo&&view.canUndo)
    button('ride').disabled=!view.canRide
    setText(button('ride'),view.rideLabel??(rescue?'Continue ride':'Ride route'))
    if(changed)focus(deck)
  }
  onClick('rotate',actions.rotate)
  onClick('undo',()=>actions.undo?.())
  onClick('ride',actions.ride)
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey)return
    if(document.querySelector('dialog[open]'))return
    if(e.key==='Escape'&&['load','rescue','ride'].includes(phase)){
      e.preventDefault();togglePause();return
    }
    if(!load||!['load','rescue'].includes(phase))return
    const target=e.target
    if(target instanceof HTMLInputElement||target instanceof HTMLSelectElement||target instanceof HTMLTextAreaElement)return
    if(!e.repeat&&e.key.toLowerCase()==='r'&&!button('rotate').disabled){e.preventDefault();actions.rotate();return}
    if(target!==deck)return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      point((load.column??0)+(e.key==='ArrowLeft'?-1:1))
    }else if(!e.repeat&&(e.key==='Enter'||e.key===' ')&&load.selectedId){
      e.preventDefault();actions.place()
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
  return {canvas,showMenu,showLoading,showLoad,showRide,showResults,showShare,setNotice,setAssets,
    get preferences():Preferences{return {sound:prefs.sound,quality:prefs.quality,reducedMotion:prefs.reducedMotion}},
    get screen(){return phase}}
}
