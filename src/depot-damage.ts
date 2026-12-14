import * as T from 'three'

// A run can be sampled at any time, including directly after a break. Damage is
// a function of the pose and simulation clock, never dt or wall-clock time.
type Pose = {
  id:string; turn:number; broken:boolean; fallen:boolean; x:number; y:number
  brokenAt?:number; fallAt?:number; groundAt?:number; breakReason?:string
  homeX?:number; homeY?:number; groundX?:number
}
type Fracture = { attribute:T.BufferAttribute; intact:Float32Array; hit:Float32Array }
type State = {
  item:T.Group; fracture?:Fracture[]; hit:boolean; brokenAt:number; fallAt:number
  homeX:number; homeY:number; roadX:number
}
type Style = { colors:number[]; n:number; size:number; drop?:number; band?:number }
const PI=Math.PI, {clamp}=T.MathUtils
const goods:Record<string,Style>={
  eggs:{colors:[0xffefd2,0xffbd19,0xf4dab2,0xfffaf0],n:9,size:.083,drop:0xffb20b,band:.13},
  milk:{colors:[0x2368af,0xfffdfa,0xf7ffff,0xe9f3f5],n:10,size:.083,drop:0xf4faf4,band:.41},
  jars:{colors:[0xab2940,0xf8fcff,0x8f112e,0xb8d8e0],n:9,size:.081,drop:0x9d1330},
  apples:{colors:[0xb32714,0xd74c1c,0xae2815,0xe8b83b],n:5,size:.145,band:.18},
  crock:{colors:[0xb4633f,0xffc995,0xeee3ce,0x773325],n:10,size:.113,band:.23},
  lantern:{colors:[0xe0ffff,0xa2c6c5,0xffebbb,0xe7f2fa],n:9,size:.091},
  clock:{colors:[0xffeeac,0x794025,0xb4d1d3,0xfff8f0],n:7,size:.077,band:.05},
  flowers:{colors:[0xfff4e4,0xd3532b,0x476427,0xfad333],n:7,size:.076,band:.18},
  rope:{colors:[0x7f9559,0xd8c699,0x637b45],n:3,size:.12},
  chest:{colors:[0xe8b466,0x516168,0xc2cbcb],n:4,size:.071,band:.21},
  toolbox:{colors:[0xbdc6cc,0x42464a,0xe5c785],n:5,size:.076,band:.16},
  linens:{colors:[0xfaf1ce,0xd2c19e,0xe7d4b3],n:4,size:.082},
}

// The merged prop meshes are nonindexed triangle soup. Keep their exact
// material groups and vertex order; torn faces collapse instead of requiring
// an alternate intact model behind them. The original position array is
// restored on a rewind, load or replay, without allocating another GPU mesh.
function fracture(item:T.Group,id:string,w:number,h:number,d:number):Fracture[]{
  const parts:Fracture[]=[]
  for(const mesh of item.children){
    if(!(mesh instanceof T.Mesh)||mesh.geometry.index)continue
    const attribute:T.BufferAttribute=mesh.geometry.getAttribute('position')
    const intact=new Float32Array(attribute.array),hit=intact.slice()
    for(let i=0;i+8<intact.length;i+=9){
      const x=(intact[i]+intact[i+3]+intact[i+6])/(3*w)
      const y=(intact[i+1]+intact[i+4]+intact[i+7])/(3*h)
      const z=(intact[i+2]+intact[i+5]+intact[i+8])/(3*d)
      const jag=.048*Math.sin(y*24)+.025*Math.sin(y*47+1)
      let cut=false
      switch(id){
        case 'eggs':cut=z>.065&&y>-.14&&x>-.19;break
        case 'milk':cut=y>.375;break
        case 'jars':cut=Math.abs(x)<.15&&y>-.25&&z>-.1;break
        case 'apples':cut=y>.067&&z>.111;break
        case 'crock':cut=z>.05&&y>-.29&&Math.abs(x-.033-jag)<.16+.24*Math.max(0,y);break
        case 'lantern':cut=Math.abs(x)<.155&&y>-.22&&y<.167;break
        case 'clock':cut=z>.318&&y>.01&&Math.abs(x-jag)<.067;break
        case 'flowers':cut=y>.038&&x>.12;break
        case 'toolbox':cut=z>.45&&x>.23&&x<.39;break
        case 'chest':cut=z>.446&&x<-.14&&y>.12;break
      }
      if(cut){hit.copyWithin(i+3,i,i+3);hit.copyWithin(i+6,i,i+3);continue}
      for(let j=i;j<i+9;j+=3){
        const a=intact[j]/w,b=intact[j+1]/h,c=intact[j+2]/d
        let u=a,v=b,f=c
        const load=Math.max(0,b+.49)
        switch(id){
          case 'eggs':v-=load*(a<-.2?.09:.48);f+=Math.max(0,b)*.1;break
          case 'apples':if(c>.34&&b>-.23){v-=.19*(.5+a);f+=.11*(a+.5)}break
          case 'lantern':if(b>.06){v-=.18;u-=.056}break
          case 'jars':if(Math.abs(a)<.15)v-=.48*load;break
          case 'crock':u+=Math.sign(a)*.057*load;v-=load*(.16+.32*Math.max(0,.44-a));break
          case 'milk':u+=.15*load;v-=.17*load;f-=Math.max(0,c)*.65*Math.max(0,1-4*Math.abs(b));break
          case 'flowers':if(b>-.05){v-=.48*load;u-=.12*load}break
          case 'rope':u+=load*.08;v-=.27*load;f*=1+.2*load;break
          case 'linens':u-=.055*load;v-=.34*load;f*=1+.3*load;break
          case 'clock':u+=load*.051;v-=.055*load;break
          case 'toolbox':
          case 'chest':if(b>.1){v+=.14*(c+.5)*(a+.5);u+=.042*(c+.5)}break
        }
        hit[j]=u*w;hit[j+1]=v*h;hit[j+2]=f*d
      }
    }
    parts.push({attribute,intact,hit})
  }
  return parts
}
function applyDamage(state:State,hit:boolean){
  if(state.hit===hit)return
  for(const part of state.fracture??[]){
    part.attribute.copyArray(hit?part.hit:part.intact)
    part.attribute.needsUpdate=true
  }
  state.hit=hit
}

// A thin chipped face with a pale bevel catches sunlight even on low GPU
// settings. Geometry, materials and per-instance buffers are fixed-size.
function shard(){
  const shape=new T.Shape()
  shape.moveTo(-.52,-.14);shape.lineTo(.10,-.48);shape.lineTo(.49,-.41)
  shape.lineTo(.27,.12);shape.lineTo(-.32,.50);shape.closePath()
  const g=new T.ExtrudeGeometry(shape,{depth:.22,bevelEnabled:true,bevelSize:.025,bevelThickness:.03,bevelSegments:1})
  g.translate(0,0,-.11);g.rotateX(-PI/2);return g
}
const hash=(k:number)=>{
  k=Math.imul(k^(k>>>16),0x45d9f3b);k=Math.imul(k^(k>>>16),0x45d9f3b)
  return ((k^(k>>>16))>>>0)/4294967296
}
export function createDepotDamage(scene:T.Scene){
  const states=new Map<string,State>()
  const tint=new T.Color(),position=new T.Vector3(),size=new T.Vector3()
  const orientation=new T.Quaternion(),angle=new T.Euler(),matrix=new T.Matrix4()
  const basis=new T.Matrix4(),cartBasis=new T.Matrix4(),identity=new T.Matrix4()
  const material=new T.MeshStandardMaterial({roughness:.46,metalness:.075,side:T.DoubleSide})
  const pool=(geometry:T.BufferGeometry,limit:number)=>{
    const batch=new T.InstancedMesh(geometry,material,limit)
    batch.frustumCulled=false;batch.count=0;batch.visible=false
    batch.setColorAt(0,tint);batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    batch.instanceColor!.setUsage(T.DynamicDrawUsage)
    scene.add(batch);return batch
  }
  const chip=pool(shard(),76),round=pool(new T.SphereGeometry(.5,8,5),92)
  const strip=pool(new T.BoxGeometry(1,1,1),96),batches=[chip,round,strip]
  let t=0,cell=.25,half=1.25,small=false,still=false
  function draw(batch:typeof chip,base:T.Matrix4,color:number,
    x:number,y:number,z:number,w:number,h:number,d:number,rx=0,ry=0,rz=0){
    if(batch.count>=batch.instanceMatrix.count)return
    position.set(x,y,z);size.set(w,h,d);orientation.setFromEuler(angle.set(rx,ry,rz))
    matrix.compose(position,orientation,size).premultiply(base)
    batch.setMatrixAt(batch.count,matrix);batch.setColorAt(batch.count++,tint.setHex(color))
  }
  function begin(time:number,cart:T.Group,unit:number,columns:number,low:boolean,reduced:boolean){
    t=time;cell=unit;half=columns*unit/2;small=low;still=reduced
    cart.updateMatrix();cartBasis.copy(cart.matrix)
    for(const batch of batches)batch.count=0
  }
  function cargo(p:Pose,item:T.Group,columns:number,rows:number){
    const id=p.id,style=goods[id]
    if(!style)return
    const w=columns*cell*.94,h=rows*cell*.94,d=clamp(.60+columns*.02,.61,.79)
    const odd=p.turn%2,span=odd?rows:columns,height=odd?columns:rows
    let state=states.get(id)
    if(!state||state.item!==item){
      state={item,hit:false,brokenAt:NaN,fallAt:NaN,homeX:Math.round(p.x),homeY:Math.round(p.y),roadX:NaN}
      states.set(id,state)
    }
    if(!p.broken){
      applyDamage(state,false)
      state.brokenAt=state.fallAt=state.roadX=NaN
      if(t===0){state.homeX=Math.round(p.x);state.homeY=Math.round(p.y)}
      return
    }
    if(!Number.isFinite(state.brokenAt))state.brokenAt=p.brokenAt??t
    if(p.fallen&&!Number.isFinite(state.fallAt))state.fallAt=p.fallAt??t
    const fallFirst=p.fallen&&state.fallAt<=state.brokenAt+1e-5
    const land=p.groundAt??(state.fallAt+.15+Math.sqrt(2*(.49+.25*state.homeY)/9.81))
    // Dropping a carton over the rail is not the same as breaking it in air.
    const age=t-(fallFirst?land:state.brokenAt)
    if(age<0){applyDamage(state,false);return}
    if(!state.fracture)state.fracture=fracture(item,id,w,h,d)
    applyDamage(state,true)
    if(item.visible){
      item.updateMatrix();basis.multiplyMatrices(cartBasis,item.matrix)
      // Surface details travel with the damaged item, not with the road.
      const crack=(x:number,y:number,dx:number,dy:number,z:number,color=0x282021)=>{
        draw(strip,basis,color,(x+dx/2)*w,(y+dy/2)*h,z*d,Math.hypot(dx*w,dy*h),.012,.009,0,0,Math.atan2(dy*h,dx*w))
      }
      switch(id){
        case 'eggs':
          draw(round,basis,0xf6d691,.08*w,-.18*h,.218*d,.28,.037,.19)
          draw(round,basis,0xff9e00,.08*w,-.1*h,.234*d,.151,.065,.145)
          draw(chip,basis,0xf3e5cb,.29*w,-.2*h,.178*d,.105,.161,.074,.95,.5,.43)
          break
        case 'milk':
          crack(-.17,.04,.19,-.13,.21);crack(.02,-.09,.06,-.17,.21)
          draw(round,basis,0xfffef4,.075*w,-.34*h,.222*d,.052,.16,.033);break
        case 'jars':draw(round,basis,0x8a1832,0,-.29*h,.122*d,.242,.087,.25);break
        case 'clock':
          for(let k=0;k<6;k++){
            const r=k*PI/3+.32,ax=.15*Math.cos(r),ay=.15*Math.sin(r)
            crack(.025,.026,ax,ay,.38)
            crack(.025+ax,.026+ay,.115*Math.cos(r+.46),.115*Math.sin(r+.46),.38)
          }
          break
        case 'toolbox':
        case 'chest':
          crack(-.42,.12,.81,-.052,.445);crack(-.08,.10,.27,.13,.446,0xd5d3c5);break
        case 'rope':
          crack(.26,.18,.22,-.19,.42,0x6b7449);crack(.48,-.01,.14,-.34,.42,0x6b7449);break
        case 'linens':
          crack(-.39,-.19,.29,.17,.24,0x705238);crack(-.1,-.02,.13,-.08,.24,0x705238);break
      }
    }

    // Launch from the rest pose, not the already oscillating source. This
    // prevents a puddle from following its bottle when the next axle arrives.
    const x=((p.homeX??state.homeX)+span*.5)*cell-half
    const floor=fallFirst?.015:.493
    const originHeight=(p.homeY??state.homeY)*cell+height*cell*.5
    const start=fallFirst?.18:Math.max(.11,originHeight+(style.band??0)*h)
    if(fallFirst&&!Number.isFinite(state.roadX)){
      state.roadX=p.groundX??(cartBasis.elements[12]+item.position.x)
    }
    const source=fallFirst?state.roadX:x
    const parent=fallFirst?identity:cartBasis
    if(fallFirst&&source<cartBasis.elements[12]-6)return
    const key=id.charCodeAt(0)*79+id.length*33
    const count=small?Math.min(style.n,6):style.n
    if(style.drop!==undefined){
      const fill=still?1:clamp((age-.09)/.55,0,1)
      if(fill>0){
        const center=fallFirst?source:clamp(source,-half+.18,half-.18)
        const size=id==='milk'?.49:.34
        for(let i=0;i<3;i++){
          draw(round,parent,style.drop,center+(i-1)*size*.21*fill,floor+.002+i*.001,(fallFirst?1.11:.459)+.029*Math.cos(i*3),
            size*fill*(i===1?.86:.57),.021,.17*fill*(i===1?1:.68),0,i*.12)
        }
      }
    }
    for(let i=0;i<count;i++){
      const seed=key+i*73,r=hash(seed),s=hash(seed+1),a=hash(seed+2),b=hash(seed+3)
      const width=style.size*(.71+.45*s)
      const apple=id==='apples',soft=id==='flowers'||id==='rope'||id==='linens'
      const cap=id==='milk'&&i===0
      const liquid=style.drop!==undefined&&!cap&&i%2===1
      const ball=apple||soft||cap||liquid
      const diameter=liquid?width*.71:width
      const pad=apple?.45*width:cap?.14*width:soft?.11*width:liquid?.073*width:.12*width
      const launch=.70+1.09*a
      const flight=(launch+Math.sqrt(launch*launch+19.62*start))/9.81
      const restitution=apple?.34:liquid?.02:soft?.12:.25
      const rebound=restitution*(9.81*flight-launch)
      const bounce=2*rebound/9.81
      const ageLocal=still?flight+bounce+.25:Math.max(0,age-.008*i)
      const inAir=Math.min(ageLocal,flight),after=clamp(ageLocal-flight,0,bounce)
      const lift=Math.max(0,start+inAir*(launch-4.905*inAir))+Math.max(0,after*(rebound-4.905*after))
      const spread=clamp((inAir+after*.38+clamp(ageLocal-flight-bounce,0,.24)*.16)/(flight+bounce*.38+.0384),0,1)
      const extra=(r-.5)*(apple?1.13:.94)
      const target=fallFirst?source+extra:clamp(source+extra,-half+.095,half-.095)
      const sx=source+(a-.5)*Math.min(w*.6,.28)
      const px=sx+(target-sx)*spread
      const py=floor+pad+lift
      const pz=(fallFirst?.74:0)+.164+.116*r+(.445+b*.10-.164-.116*r)*Math.sqrt(spread)
      const moving=still?0:clamp(lift*14,0,1)
      const color=style.colors[i%style.colors.length]
      draw(ball?round:chip,parent,color,px,py,pz,diameter,
        liquid?width*(.14+moving*.57):apple?width*.90:soft?width*.22:cap?width*.28:width*.72,
        diameter*(soft?.41:.87),moving*(3+9*a)*ageLocal,b*PI*2+moving*ageLocal*3,moving*(s-.55)*6*ageLocal)
    }
  }
  function end(){
    for(const batch of batches){
      batch.visible=batch.count!==0
      if(!batch.visible)continue
      batch.instanceMatrix.needsUpdate=true;batch.instanceColor!.needsUpdate=true
    }
  }
  function reset(){
    for(const state of states.values())applyDamage(state,false)
    states.clear()
    for(const batch of batches){batch.count=0;batch.visible=false}
  }
  function dispose(){
    reset()
    for(const batch of batches){batch.removeFromParent();batch.dispose();batch.geometry.dispose()}
    material.dispose()
  }
  return {begin,cargo,end,reset,dispose}
}
