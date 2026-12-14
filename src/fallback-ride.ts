import {roadDistance,terrainHeight,wheelOffset,type RunFrame,type Scenario} from './engine'

// Alpha bounds of the existing 128×106 tray artwork. Removing its transparent
// margins here keeps upright cargo in contact with the cargo beneath it.
const bounds:Record<string,readonly [number,number,number,number]>={
  rope:[5,17,118,71],lantern:[40,5,47,96],clock:[5,5,118,96],linens:[5,14,118,77],
  jars:[9,5,109,96],eggs:[13,5,102,96],flowers:[5,11,118,83],apples:[5,10,118,86],
  milk:[35,5,57,96],toolbox:[5,10,118,86],chest:[16,5,96,96],crock:[5,5,117,96]
}
let coast:HTMLImageElement|undefined
// A side-on emergency renderer: use the same sampled poses and road surface as
// Three.js. Nothing here advances the run or awards damage on its own.
export function drawFallbackRide(c:CanvasRenderingContext2D,s:Scenario,f:RunFrame,reduced:boolean){
  const W=c.canvas.width,H=c.canvas.height,n=s.board.columns,t=f.t
  const m=Math.min(W*.70/(n*.25+.11),H*.55/(s.board.rows*.25+.49))
  const cx=W*.445,ground=H*(H<430?.69:.72),axle=wheelOffset(n),cell=.25*m
  const xAt=(x:number)=>cx+(x-f.cart.distance)*m
  c.save()
  const sky=c.createLinearGradient(0,0,0,ground)
  sky.addColorStop(0,'#87abc1');sky.addColorStop(1,'#f2ddad')
  c.fillStyle=sky;c.fillRect(0,0,W,H)
  const hills=s.description.includes('Harbor')||s.id.startsWith('harbor')?'#607f87':'#738163'
  c.fillStyle=hills;c.beginPath();c.moveTo(0,ground)
  for(let x=0;x<=W+18;x+=18){
    const k=x/m+(reduced?0:f.cart.distance*.074)
    c.lineTo(x,ground-H*(.16+.06*Math.sin(k*2.3)+.03*Math.cos(k*5.2)))
  }
  c.lineTo(W,ground);c.fill()
  if(!coast){
    coast=new Image();coast.decoding='async'
    coast.src=new URL(import.meta.env.BASE_URL+'art/coast.webp',location.href).href
  }
  if(coast.complete&&coast.naturalWidth){
    const row=s.cargo.some(g=>g.id==='jars')?2:s.cargo.some(g=>g.id==='chest')?1:0
    const height=coast.naturalHeight/3-2,width=Math.min(coast.naturalWidth,height*W/ground)
    const start=(coast.naturalWidth-width)*(.38+(reduced?0:.24*t/s.duration))
    c.drawImage(coast,start,row*coast.naturalHeight/3+1,width,height,0,0,W,ground)
  }
  c.fillStyle='#494c48';c.fillRect(0,ground-1,W,H-ground+1)
  c.fillStyle='#b5ae92';c.fillRect(0,ground-2,W,3)
  const dash=m*2.35
  c.fillStyle='#b9b292'
  for(let x=(cx-f.cart.distance*m)%dash-dash;x<W;x+=dash)c.fillRect(x,ground+.16*m,.85*m,Math.max(2,m*.025))
  for(const e of s.road){
    const center=xAt(roadDistance(e,n))
    if(center<-1.5*m||center>W+1.5*m)continue
    if(e.kind==='brake'){
      c.fillStyle='#dfded2'
      for(let x=-.2;x<=.2;x+=.12)c.fillRect(center+x*m,ground,.054*m,.35*m)
      continue
    }
    const trench=e.kind==='pothole'
    const surface=(local:number)=>ground-terrainHeight(e.kind,local)*m
    const left=e.kind==='hill'?-1.35:-.48,right=e.kind==='hill'?.85:.48
    c.beginPath();c.moveTo(center+left*m,ground)
    for(let x=left;x<right;x+=.025)c.lineTo(center+x*m,surface(x))
    c.lineTo(center+right*m,ground)
    c.fillStyle=trench?'#a79d83':'#3e3832';c.fill()
    c.lineWidth=Math.max(2,m*.031);c.strokeStyle=trench?'#282a28':'#ffbf43';c.stroke()
    c.fillStyle=trench?'#2b2a29':'#453c2f'
    for(let x=-.6;x<=.6;x+=.22){
      const y=surface(x)
      if(Math.abs(y-ground)>2)c.fillRect(center+x*m,Math.min(ground,y),.065*m,Math.abs(ground-y))
    }
  }
  // Fixed perspective is intentional. The tyre follows each axle even when
  // its suspension moves independently of the deck.
  const center=cx+f.cart.shove*m*.035, deck=.49*m
  const bodyY=ground-f.cart.y*m
  const wheelR=m*.166
  for(const i of [-1,1]){
    const x=center+i*axle*m,y=ground-(i>0?f.cart.frontY??0:f.cart.rearY??0)*m-wheelR
    c.fillStyle='#2b2b26';c.beginPath();c.arc(x,y,wheelR,0,Math.PI*2);c.fill()
    c.fillStyle='#a3a79f';c.beginPath();c.arc(x,y,wheelR*.6,0,Math.PI*2);c.fill()
    c.strokeStyle='#565a52';c.lineWidth=.073*m;c.beginPath();c.moveTo(x,y);c.lineTo(x,bodyY-deck-i*axle*m*f.cart.tilt);c.stroke()
    c.fillStyle='#272d2e';c.beginPath();c.arc(x,y,wheelR*.18,0,Math.PI*2);c.fill()
  }
  c.translate(center,bodyY);c.rotate(-f.cart.tilt);c.translate(0,-deck)
  const extent=n*cell*.5+.055*m
  c.fillStyle='#a0522c';c.fillRect(-extent,0,extent*2,.138*m)
  c.fillStyle='#e97b31';c.fillRect(-extent,.01*m,extent*2,.087*m)
  c.strokeStyle='#ad511f';c.lineWidth=.05*m;c.beginPath();c.moveTo(-extent,0);c.lineTo(-extent-.12*m,-.72*m);c.lineTo(-extent+.15*m,-.72*m);c.stroke()
  for(const p of f.cargo){
    const spec=s.cargo.find(item=>item.id===p.id)
    if(!spec)continue
    const w=1+Math.max(...spec.cells.map(pt=>pt.x)),h=1+Math.max(...spec.cells.map(pt=>pt.y))
    const turn=p.turn%2===1,sw=turn?h:w,sh=turn?w:h
    const x=(p.x+sw/2-n/2)*cell,y=-(p.y+sh/2)*cell
    const groundAge=p.groundAt===undefined?-1:t-p.groundAt
    if(groundAge>1.8)continue
    c.save()
    if(p.fallen&&groundAge>=0){
      c.setTransform(1,0,0,1,0,0)
      c.translate(center+x,ground-deck+y)
    }else c.translate(x,y)
    c.rotate(p.turn*Math.PI/2-p.tilt)
    const a=w*cell,b=h*cell
    const image=document.querySelector<HTMLImageElement>('#cargo-tray [data-cargo="'+p.id+'"] img')
    const cracked=p.broken&&(!p.fallen||groundAge>=0)
    const glass=/lantern|crock|jars|clock/.test(p.id)
    const soft=/linens|flowers|rope/.test(p.id)
    if(cracked){
      const compress=glass?.56:soft?.63:.78
      c.translate(0,b*(1-compress)/2);c.scale(1,compress)
    }
    const trim=bounds[p.id]
    if(image?.complete&&image.naturalWidth&&trim)c.drawImage(image,...trim,-a*.5,-b*.5,a,b)
    else for(const pt of spec.cells){
      c.fillStyle=spec.color;c.fillRect((pt.x-w/2)*cell,(h/2-pt.y-1)*cell,cell-1,cell-1)
    }
    if(cracked){
      const age=Math.max(0,t-((p.fallen?p.groundAt:p.brokenAt)??0))
      const active=reduced?0:Math.max(0,1-age/.48)
      c.strokeStyle=glass?'#fef5cb':'#422f20';c.lineWidth=Math.max(1.4,.042*m)
      c.beginPath();c.moveTo(-a*.22,-b*.42);c.lineTo(.07*a,-b*.12);c.lineTo(-.05*a,b*.07);c.lineTo(.19*a,b*.4);c.stroke()
      const tone=p.id==='eggs'?'#ffc43e':p.id==='milk'?'#fff7d8':p.id==='apples'?'#be4933':glass?'#e8faf2':spec.color
      c.fillStyle=tone
      for(let i=0;i<5;i++){
        const u=(i-2)*a*.205, v=b*.36-(1+Math.sin(i*17)*.5)*Math.sin(active*Math.PI)*cell
        c.beginPath()
        if(glass){c.moveTo(u-.16*cell,v+.12*cell);c.lineTo(u-.02*cell,v-.18*cell);c.lineTo(u+.14*cell,v+.04*cell)}
        else c.ellipse(u,v,.15*cell,.09*cell,i,0,Math.PI*2)
        c.fill()
      }
    }
    c.restore()
  }
  c.restore()
}
