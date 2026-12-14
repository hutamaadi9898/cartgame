import {createDepotDamage} from './depot-damage'
import { coastBackdrop, laneWear } from './coast'
import { roadDistance, terrainHeight, wheelOffset } from './engine'
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

export interface DepotCargoSpec {
  id: string; name: string; color: string
  cells: readonly {x:number;y:number}[]; mass:number; durability:number
}
export interface DepotRoadEvent {
  id:string; label:string; time:number; kind:'bump'|'pothole'|'brake'|'hill'; strength:number
}
export interface DepotScenario {
  id?:string; board:{columns:number;rows:number}; cargo:readonly DepotCargoSpec[]
  road:readonly DepotRoadEvent[]; duration:number
}
export interface DepotCargoPose {
  id:string; x:number; y:number; turn:0|1|2|3; tilt:number
  broken:boolean; fallen:boolean; stress:number
  brokenAt?:number;fallAt?:number;groundAt?:number;groundX?:number;homeX?:number;homeY?:number;breakReason?:string
}
export interface DepotFrame {
  t:number; cart:{distance:number;y:number;tilt:number;shove:number;frontY?:number;rearY?:number}
  cargo:readonly DepotCargoPose[]
}
export interface DepotViewOptions { quality?:'low'|'balanced'; reducedMotion?:boolean; deckTextureUrl?:string; roadTextureUrl?:string; warehouseTextureUrl?:string; cardboardTextureUrl?:string; foliageTextureUrl?:string; panoramaTextureUrl?:string; onVisualDirty?:()=>void }
export interface DepotGhost { id:string;x:number;y:number;turn:0|1|2|3;valid?:boolean }
type V3=[number,number,number]
type Piece={g:T.BufferGeometry;m:T.Material;p:V3;s:V3;r:V3}
const ZERO:V3=[0,0,0], PI=Math.PI
const clamp=T.MathUtils.clamp
const finite=(value:number,fallback=0)=>Number.isFinite(value)?value:fallback
const DECK=.49
const CAM_TARGET=new T.Vector3(), COMPOSE_POINT=new T.Vector3()
const vertex=new T.Vector3(),rotation=new T.Euler(),quat=new T.Quaternion(),matrix=new T.Matrix4(),vectorScale=new T.Vector3()
function makeMatrix(p:V3,s:V3,r:V3){
  vertex.set(...p);vectorScale.set(...s);rotation.set(...r);quat.setFromEuler(rotation)
  return matrix.compose(vertex,quat,vectorScale)
}
function finish(o:T.Object3D) {
  o.traverse(node=>{
    if(node instanceof T.InstancedMesh)node.dispose()
    if(node instanceof T.Mesh)node.geometry.dispose()
  })
  o.removeFromParent()
}
function rand(seed:number) {
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
}

export function createLastBumpView(canvas:HTMLCanvasElement, options:DepotViewOptions={}) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
  renderer.outputColorSpace=T.SRGBColorSpace
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.10
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene()
  const damageFX=createDepotDamage(scene)
  scene.background=new T.Color(0xd6e2e6)
  scene.fog=new T.FogExp2(0xd9e1df,.025)
  const camera=new T.PerspectiveCamera(47,1,.06,100)
  const hemi=new T.HemisphereLight(0xcadcef,0x8a7557,1.37)
  const sun=new T.DirectionalLight(0xffebcc,3.05)
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  Object.assign(sun.shadow.camera,{left:-7.0,right:7.0,top:6.0,bottom:-6.0,near:.2,far:23})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.020
  sun.shadow.bias=-.00025
  const fill=new T.DirectionalLight(0xc7dfff,.21)
  fill.position.set(2,4,6)
  scene.add(hemi,sun,sun.target,fill)
  let route=new T.Group(),cart=new T.Group(),cargoRoot=new T.Group()
  scene.add(route,cart)
  // The tyres and fork sliders articulate separately from the loaded body.
  // Each pair shares a pin. Axle coordinates are sampled in world units.
  type Axle={x:number;pin:T.Group;forks:T.Group;tyres:T.Group}
  let axles:Axle[]=[]
  let pavement:{origin:number;kind:DepotRoadEvent['kind']}[]=[]
  let cargoNodes=new Map<string,{group:T.Group;w:number;h:number;spec:string}>()
  let columnCount=6,rowCount=6,cell=.37,routeEnd=32
  let quality=options.quality??'balanced',reduced=!!options.reducedMotion
  let mode:'load'|'ride'='ride', ghost:T.InstancedMesh|undefined
  let roadTexture:T.Texture|undefined,wallTexture:T.Texture|undefined,paperTexture:T.Texture|undefined
  let foliageCutouts:T.Mesh|undefined,foliageContact:T.InstancedMesh|undefined
  let routeLook:'orchard'|'harbor'|'switchback'='orchard'
  let specs=new Map<string,DepotCargoSpec>()
  const pointer=new T.Vector2(),ray=new T.Raycaster(),pickPlane=new T.Plane(new T.Vector3(0,0,1),-.62)
  const pickWorld=new T.Vector3()
  let cssWidth=0,cssHeight=0,pixelRatio=0,camX=0,camY=0,camZ=0,aimX=0,aimY=0,primed=false
  let atlasCount=0, dead=false
  const mats=new Set<T.Material>(),texs=new Set<T.Texture>(),bases=new Set<T.BufferGeometry>()
  const ownedCargoMats=new Set<T.Material>()
  const paperCargoMats=new Set<T.MeshStandardMaterial>()
  const box=own(new T.BoxGeometry(1,1,1))
  const sphere=own(new T.SphereGeometry(.5,13,9))
  const cylinder=own(new T.CylinderGeometry(.5,.5,1,14))
  const torus=own(new T.TorusGeometry(.38,.115,8,18))
  const round=own(new RoundedBoxGeometry(1,1,1,1,.068))
  const paperBox=own(new RoundedBoxGeometry(1,1,1,1,.032))
  const leaves=own(new T.SphereGeometry(.5,10,7))
  const flat=own(new T.CircleGeometry(.5,30))
  const standard=(color:number|string,roughness=.78,metalness=0,map?:T.Texture)=>{
    const m=new T.MeshStandardMaterial({color,roughness,metalness,map});mats.add(m);return m
  }
  function own<G extends T.BufferGeometry>(g:G){bases.add(g);return g}
  function painted(size:number,fn:(ctx:CanvasRenderingContext2D,s:number)=>void){
    const surface=document.createElement('canvas');surface.width=surface.height=size
    const ctx=surface.getContext('2d')!
    fn(ctx,size)
    const t=new T.CanvasTexture(surface)
    t.colorSpace=T.SRGBColorSpace;t.anisotropy=2;texs.add(t);atlasCount++
    return t
  }
  // Faint blue-to-warm horizon behind actual buildings; never replaces scene geometry.
  scene.background=painted(128,(c,w)=>{
    const sky=c.createLinearGradient(0,0,0,w);sky.addColorStop(0,'#b5cbd7')
    sky.addColorStop(.56,'#d3dbd9');sky.addColorStop(1,'#d9c7b0')
    c.fillStyle=sky;c.fillRect(0,0,w,w)
  })
  function grit(kind:'road'|'stone'){
    const t=painted(192,(ctx,w)=>{
      const next=rand(kind==='road'?8901:657)
      const img=ctx.createImageData(w,w),base=kind==='road'?94:177
      for(let i=0;i<img.data.length;i+=4){
        const a=base+(next()+next()-.99)*(kind==='road'?23:27)+(next()<.023?9:0)
        img.data[i]=a+2;img.data[i+1]=a+1;img.data[i+2]=a;img.data[i+3]=255
      }
      ctx.putImageData(img,0,0)
      for(let k=0;k<1080;k++){
        ctx.fillStyle=next()<.52?'#33292124':'#f6f0dd27'
        const r=next();ctx.fillRect(next()*w,next()*w,.35+r*2.6,.35+r*1.6)
      }
      for(let k=0;k<18;k++){
        const x=next()*w,y=next()*w,r=4+next()*26
        const shadow=ctx.createRadialGradient(x,y,0,x,y,r)
        shadow.addColorStop(0,kind==='road'?'#211e1918':'#5e534726')
        shadow.addColorStop(1,'#24201a00')
        ctx.fillStyle=shadow;ctx.fillRect(x-r,y-r,2*r,2*r)
      }
    })
    t.wrapS=t.wrapT=T.RepeatWrapping
    return t
  }
  const asphalt=grit('road'),concrete=grit('stone')
  const corrugation=painted(128,(ctx,n)=>{
    const b=ctx.createImageData(n,n),jitter=rand(7161)
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const k=4*(x+y*n),u=(x%16)/16
      const height=(.5-.5*Math.cos(2*PI*u))*.66+.18+jitter()*.04
      b.data[k]=b.data[k+1]=b.data[k+2]=height*255;b.data[k+3]=255
    }
    ctx.putImageData(b,0,0)
  })
  corrugation.colorSpace=T.NoColorSpace;corrugation.wrapS=corrugation.wrapT=T.RepeatWrapping
  corrugation.repeat.set(2.5,1)
  // One neutral oak fallback. Real planks sample different strips of the oak
  // photo, so repeated grain and knots never march down the side of the cart.
  const deckMap=painted(128,(c,n)=>{
    const next=rand(1218)
    c.fillStyle='#9b805f';c.fillRect(0,0,n,n)
    for(let i=0;i<640;i++){
      c.fillStyle=i%3?'#ffe5b623':'#35261626'
      c.fillRect(next()*n-36,next()*n,10+next()*72,.18+next()*.8)
    }
  })
  const paintScuff=painted(256,(c,n)=>{
    const next=rand(32134)
    const paint=c.createLinearGradient(0,0,0,n)
    paint.addColorStop(0,'#67351c');paint.addColorStop(.06,'#f48220')
    paint.addColorStop(.76,'#d75e12');paint.addColorStop(1,'#8f401c')
    c.fillStyle=paint;c.fillRect(0,0,n,n)
    // The exposed channel lips lose their paint before the centre.
    for(let i=0;i<1250;i++){
      const edge=next()**4
      const y=(next()>.5?edge:1-edge)*n
      c.fillStyle=next()<.65?'#3c312ba3':'#f7d7a272'
      c.fillRect(next()*n,y,.25+next()*1.2,.8+next()*11)
    }
    for(let i=0;i<92;i++){
      const x=next()*n,y=next()>.5?n-next()*22:next()*19
      c.fillStyle=i%3?'#523524d9':'#5b564fe0'
      c.fillRect(x,y,.85+next()*2.2,3+next()*30)
      c.fillStyle='#ebc7998f';c.fillRect(x+.37,y-1,.86+next(),4+next()*7)
    }
  })
  const wearMap=painted(128,(c,n)=>{
    c.fillStyle='#f9f9f9';c.fillRect(0,0,n,n)
    const next=rand(3455)
    for(let i=0;i<1300;i++){
      const x=next()*n,y=next()*n
      c.fillStyle=next()>.84?'#6556502d':'#89797124'
      c.fillRect(x,y,.3+next()*3.1,.4+next()*1.6)
    }
  })

  const velvet=standard(0x292e2e,.92),lane=standard(0xa5a59e,.95,0,asphalt),slab=standard(0xbcb8a8,.96,0,concrete)
  const curb=standard(0x918e80,.94),nearWall=standard(0xafaaa0,.96,0,concrete)
  const foundation=standard(0xa9a08e,.98)
  const mortar=standard(0x777570,.96),metal=standard(0x67747b,.51,.3)
  const darkSteel=standard(0x31434a,.78,.28),rim=standard(0x899597,.52,.42)
  const wall=standard(0x8b9ba1,.89,.06),frame=standard(0x435558,.76,.15)
  wall.bumpMap=corrugation;wall.bumpScale=.027
  const deckMat=standard(0xfff5e7,.83,0,deckMap)
  optionalTexture(options.deckTextureUrl,texture=>{
    deckMat.map=texture;deckMat.bumpMap=texture;deckMat.bumpScale=.009;deckMat.needsUpdate=true
  })
  const garage=standard(0x586a73,.72,.19),glass=standard(0x789098,.26,.22)
  const plum=standard(0x77473b,.74),white=standard(0xf2e8ca,.83)
  const zinc=standard(0xd2b78b,.47,.35),amber=standard(0xe6a52f,.71)
  const warnDark=standard(0x2c3231,.82),planter=standard(0x5d7364,.96)
  const paint=standard(0xda9e3f,.79),rubber=standard(0x1d211f,.94)
  const cartBody=standard(0xfff7ed,.55,.13,paintScuff),cartRail=standard(0x5b4435,.56,.29)
  cartBody.bumpMap=paintScuff;cartBody.bumpScale=.0028
  const carton=standard(0xa87848,.91),tape=standard(0xac8b69,.81)
  const pulp=standard(0x9c8561,.91),egg=standard(0xf3e5cb,.57)
  const blue=standard(0x6b91a0,.25,.12),blueRing=standard(0x82a0aa,.32,.12)
  const milk=standard(0xd3dcd4,.31,.07),milkEdge=standard(0xbdc9c6,.39,.10)
  const pack=standard(0x344047,.73,.09),packRib=standard(0x485756,.76)
  const blackPaint=standard(0x252b29,.88)
  const redWood=standard(0xa84b35,.86)
  const paleWood=standard(0x9e7650,.93)
  const plumSkin=standard(0x8e2922,.46)
  const redSkin=standard(0xb84b31,.39)
  const yellowSkin=standard(0xc49049,.42)
  const pot=standard(0xb0613d,.58)
  const glaze=standard(0xca805a,.47)
  const darkMud=standard(0x46312a,.99)
  const foliage=standard(0x4c6840,.93)
  const foliageSun=standard(0x657b47,.95)
  const flower=standard(0xd7b55d,.79)
  const flowerRed=standard(0xb75d51,.81)
  const tool=standard(0x667c76,.61,.23)
  const toolDark=standard(0x455457,.66,.17)
  const hemp=standard(0xa5855d,.97)
  const jam=standard(0x7f3335,.59)
  const brass=standard(0xa58455,.54,.36)
  const canvasEarth=standard(0x69674b,.91)
  const iron=standard(0x3a4345,.80,.27)
  const walnut=standard(0x694634,.72)
  const crateLabel=standard(0xe1d9bf,.89)
  // Group plain surfaces by finish and bake their material tint into vertices.
  // Image-mapped parts keep their own shader and still use the same batching path.
  const matteVertex=standard(0xffffff,.84,.015),satinVertex=standard(0xffffff,.46,.09),metalVertex=standard(0xffffff,.57,.34)
  for(const m of [matteVertex,satinVertex,metalVertex])m.vertexColors=true
  function finishBand(m:T.Material){
    if(!(m instanceof T.MeshStandardMaterial)||m.map||m.bumpMap||m.normalMap||m.transparent)return m
    return m.metalness>.20?metalVertex:m.roughness<.63?satinVertex:matteVertex
  }
  const ghostMaterial=new T.MeshBasicMaterial({color:0x7fe3b2,transparent:true,opacity:.38,depthWrite:false})
  mats.add(ghostMaterial)
  const foliageMat=new T.MeshBasicMaterial({color:0xcfcfb9,alphaTest:.25,transparent:true,depthWrite:false,toneMapped:false})
  mats.add(foliageMat)
  optionalTexture(options.foliageTextureUrl,texture=>{
    // One photographic atlas; static distant geometry has no actor or shadow update.
    texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping
    foliageMat.map=texture;foliageMat.needsUpdate=true
    if(foliageCutouts)foliageCutouts.visible=true
    if(foliageContact)foliageContact.visible=true
  })
  const panorama=coastBackdrop()
  scene.add(panorama.mesh)
  mats.add(panorama.mesh.material);bases.add(panorama.mesh.geometry)
  optionalTexture(options.panoramaTextureUrl,texture=>{
    panorama.load(texture);scene.background=null
  })
  const laneOverlay=laneWear()
  texs.add(laneOverlay);atlasCount++
  const worn=new T.MeshStandardMaterial({map:laneOverlay,roughness:.86,transparent:true,depthWrite:false})
  mats.add(worn)
  const timber=standard(0x7c664e,.90),sunwood=standard(0x8e7350,.88)
  // A single finish introduces edge darkening, stains and chips to the entire
  // instanced roadside without extra calls per rail, curb or hardware part.
  const patina=painted(128,(c,n)=>{
    const next=rand(6991),gradient=c.createLinearGradient(0,0,0,n)
    gradient.addColorStop(0,'#cbced1');gradient.addColorStop(.13,'#faf9f8')
    gradient.addColorStop(.67,'#edebe8');gradient.addColorStop(1,'#afa99e')
    c.fillStyle=gradient;c.fillRect(0,0,n,n)
    for(let i=0;i<1740;i++){
      const x=next()*n,y=next()*n
      c.fillStyle=i%3?'#5643363e':'#fffbec76'
      c.fillRect(x,y,.3+next()*2,.3+next()*3.6)
    }
    for(let i=0;i<65;i++){
      c.fillStyle=i%4?'#342d241e':'#fffbea77'
      c.fillRect(next()*n,next()*n,.28+next(),next()*26)
    }
  })
  const fieldMatte=standard(0xffffff,.85,.02,patina),fieldSteel=standard(0xffffff,.54,.31,patina)
  const kerbProfile=new T.Shape()
  kerbProfile.moveTo(-.5,-.5);kerbProfile.lineTo(.5,-.5)
  kerbProfile.lineTo(.5,.36);kerbProfile.lineTo(.42,.5)
  kerbProfile.lineTo(-.42,.5);kerbProfile.lineTo(-.5,.36);kerbProfile.closePath()
  const kerb=own(new T.ExtrudeGeometry(kerbProfile,{depth:1,bevelEnabled:false}))
  kerb.translate(0,0,-.5);kerb.rotateY(PI/2)
  const kerbUV=kerb.getAttribute('uv'),kerbPos=kerb.getAttribute('position')
  for(let i=0;i<kerbUV.count;i++){
    const y=kerbPos.getY(i),z=kerbPos.getZ(i)
    kerbUV.setXY(i,.5+kerbPos.getX(i),y<0?.05:.5+z*.75)
  }
  const dockRope=own(new T.TorusGeometry(.39,.095,5,13))
  const ridgeRubber=standard(0x41413e,.87,.02,patina)
  const rampSteel=standard(0x6b7778,.67,.29,patina)
  function repeatRoad(){
    const repeat=Math.max(1,(routeEnd+34)/3.7)
    asphalt.repeat.set(repeat,1.55);roadTexture?.repeat.set(repeat,1.55)
  }
  function optionalTexture(url:string|undefined,onload:(texture:T.Texture)=>void){
    if(!url)return
    new T.TextureLoader().load(url,texture=>{
      if(dead){texture.dispose();return}
      texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=2
      texs.add(texture);atlasCount++;onload(texture);options.onVisualDirty?.()
    },undefined,()=>{})
  }
  optionalTexture(options.roadTextureUrl,texture=>{
    roadTexture=texture;repeatRoad();lane.map=texture;lane.color.setHex(0xbfc5c8);lane.needsUpdate=true
  })
  optionalTexture(options.warehouseTextureUrl,texture=>{
    wallTexture=texture;texture.repeat.set(2.5,1)
    wall.map=texture;wall.color.setHex(routeLook==='harbor'?0xa6b6ba:0xdbddd5);wall.needsUpdate=true
  })
  optionalTexture(options.cardboardTextureUrl,texture=>{
    paperTexture=texture
    // This skin also appears on the real egg carton and inactive depot cartons,
    // even when every packed item has a custom authored silhouette.
    carton.map=texture;carton.color.setHex(0xdfc4a0);carton.needsUpdate=true
    for(const mat of paperCargoMats){mat.map=texture;mat.color.setHex(0xe4c6a1);mat.needsUpdate=true}
  })
  const signs=new Map<string,T.Material>()
  function sign(text:string,ink='#ede9d9',bg='#294451'){
    const key=text+ink+bg
    const existing=signs.get(key);if(existing)return existing
    const map=painted(256,(c,s)=>{
      if(['BRAKE','POTHOLE','HILL','BUMP'].includes(text)){
        const stop=text==='BRAKE',n=stop?8:4
        const polygon=(r:number)=>{
          c.beginPath()
          for(let i=0;i<n;i++){
            const a=(i+(stop?.5:0))*2*PI/n
            c.lineTo(s/2+r*Math.cos(a),s/2+r*Math.sin(a))
          }
          c.closePath()
        }
        polygon(125);c.fillStyle=stop?'#a93d31':'#eeaf40';c.fill()
        c.strokeStyle=stop?'#fff6e8':'#282c29';c.lineWidth=7;polygon(110);c.stroke()
        c.fillStyle=c.strokeStyle
        if(stop){
          c.textAlign='center';c.textBaseline='middle';c.font='900 72px Arial';c.fillText('STOP',128,131,173)
        }else if(text==='HILL'){
          c.beginPath();c.moveTo(65,160);c.lineTo(170,90);c.lineTo(170,160);c.fill()
        }else{
          c.beginPath();c.moveTo(61,132);c.lineTo(83,132)
          if(text==='BUMP')c.bezierCurveTo(107,82,149,82,173,132)
          else {c.lineTo(107,132);c.bezierCurveTo(109,173,147,173,149,132);c.lineTo(173,132)}
          c.lineTo(195,132);c.lineWidth=16;c.lineJoin='round';c.stroke()
        }
        return
      }
      c.fillStyle=bg;c.fillRect(0,0,s,s)
      c.strokeStyle=ink;c.lineWidth=2.2;c.strokeRect(12,12,s-24,s-24)
      c.textAlign='center';c.textBaseline='middle';c.fillStyle=ink
      c.font='900 135px system-ui';c.fillText(text,s/2,s/2-11,s-50)
      c.fillRect(40,197,s-80,5)
    })
    const mat=standard(0xffffff,.86,0,map);mat.alphaTest=.45;signs.set(key,mat);return mat
  }
  const shadowMap=painted(96,(c,s)=>{
    const a=c.createRadialGradient(s/2,s/2,0,s/2,s/2,s*.49)
    a.addColorStop(0,'#211c17ad');a.addColorStop(.48,'#211c1758');a.addColorStop(1,'#211c1700')
    c.fillStyle=a;c.fillRect(0,0,s,s)
  })
  const fakeShadowMat=new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false,opacity:.74})
  mats.add(fakeShadowMat)
  const foliageContactMat=new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false,opacity:.59})
  mats.add(foliageContactMat)
  const shadow=new T.Mesh(new T.PlaneGeometry(1,1),fakeShadowMat)
  shadow.rotation.x=-PI/2;shadow.position.y=.012;shadow.renderOrder=2
  const wheelContactMat=new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false,toneMapped:false})
  const wheelContacts=new T.InstancedMesh(new T.PlaneGeometry(1,1),wheelContactMat,4)
  wheelContacts.renderOrder=3;wheelContacts.frustumCulled=false
  mats.add(wheelContactMat);bases.add(wheelContacts.geometry)
  scene.add(shadow,wheelContacts)

  function p(list:Piece[],m:T.Material,xyz:V3,scale:V3,g:T.BufferGeometry=box,r:V3=ZERO){list.push({g,m,p:xyz,s:scale,r})}
  function merge(group:T.Group,list:Piece[],casts=false,receives=true,shadowLimit=2){
    const volumes=new Map<T.Material,number>()
    if(casts)for(const item of list){
      const material=finishBand(item.m)
      volumes.set(material,(volumes.get(material)??0)+item.s[0]*item.s[1]*item.s[2])
    }
    const casters=new Set([...volumes.entries()].sort((a,b)=>b[1]-a[1]).slice(0,shadowLimit).map(row=>row[0]))
    const batches=new Map<T.Material,T.BufferGeometry[]>()
    for(const v of list){
      const source=v.g.clone(),g=source.index?source.toNonIndexed():source
      if(g!==source)source.dispose()
      g.applyMatrix4(makeMatrix(v.p,v.s,v.r))
      const material=finishBand(v.m)
      if(material!==v.m&&v.m instanceof T.MeshStandardMaterial){
        const count=g.getAttribute('position').count
        const color=new Float32Array(count*3)
        for(let n=0;n<count;n++)v.m.color.toArray(color,n*3)
        g.setAttribute('color',new T.BufferAttribute(color,3))
      }
      const bin=batches.get(material);if(bin)bin.push(g);else batches.set(material,[g])
    }
    for(const [m,gs] of batches) {
      let geometry=gs[0]!
      if(gs.length>1){
        const merged=mergeGeometries(gs,false)
        if(!merged){for(const g of gs){const child=new T.Mesh(g,m);child.castShadow=casters.has(m);child.receiveShadow=receives;group.add(child)};continue}
        geometry=merged
        for(const g of gs)g.dispose()
      }
      const mesh=new T.Mesh(geometry,m);mesh.castShadow=casters.has(m);mesh.receiveShadow=receives;group.add(mesh)
    }
  }
  function instances(group:T.Group,list:Piece[],casts=false){
    const table=new Map<T.Material,Map<T.BufferGeometry,Piece[]>>()
    for(const piece of list){
      const m=piece.m
      const finish=m instanceof T.MeshStandardMaterial&&finishBand(m)!==m?(m.metalness>.2?fieldSteel:fieldMatte):m
      let byG=table.get(finish);if(!byG)table.set(finish,byG=new Map())
      let batch=byG.get(piece.g);if(!batch)byG.set(piece.g,batch=[])
      batch.push(piece)
    }
    for(const [m,geos] of table)for(const [geo,pieces] of geos){
      const mesh=new T.InstancedMesh(geo.clone(),m,pieces.length)
      for(let i=0;i<pieces.length;i++){
        const x=pieces[i]!;mesh.setMatrixAt(i,makeMatrix(x.p,x.s,x.r))
        if(m!==x.m&&x.m instanceof T.MeshStandardMaterial)mesh.setColorAt(i,x.m.color)
      }
      mesh.computeBoundingSphere();mesh.receiveShadow=true;mesh.castShadow=casts
      group.add(mesh)
    }
  }
  function plane(group:T.Group,x:number,z:number,len:number,wide:number,material:T.Material,y=0){
    const g=new T.PlaneGeometry(len,wide)
    g.rotateX(-PI/2)
    const m=new T.Mesh(g,material);m.position.set(x,y,z);m.receiveShadow=true;group.add(m)
  }
  function signboard(group:T.Group,text:string,x:number,y:number,z:number,w:number,h:number,ink?:string,bg?:string)
  {
    const m=new T.Mesh(new T.PlaneGeometry(w,h),sign(text,ink,bg))
    m.position.set(x,y,z);m.rotation.y=-.43;group.add(m)
  }
  function profile(x:number,z:number,m:T.Material,width:number,verts:readonly [number,number][]){
    const shape=new T.Shape()
    shape.moveTo(verts[0]![0],verts[0]![1])
    for(const a of verts.slice(1))shape.lineTo(...a)
    shape.closePath()
    const g=new T.ExtrudeGeometry(shape,{depth:width,bevelEnabled:false})
    const uv=g.getAttribute('uv'),verts3=g.getAttribute('position')
    for(let i=0;i<uv.count;i++)uv.setXY(i,verts3.getZ(i)/width,.5+verts3.getX(i)*.4)
    const mesh=new T.Mesh(g,m);mesh.position.set(x,0,z-width/2)
    mesh.receiveShadow=true;route.add(mesh)
  }
  type PhotographicTree={x:number;y:number;z:number;h:number;w:number;yaw:number;tile:0|1|2|3}
  function buildPhotographicTrees(trees:PhotographicTree[]){
    if(!trees.length)return undefined
    const position:number[]=[],uv:number[]=[],indices:number[]=[]
    for(const {x,y,z,h,w,yaw,tile} of trees){
      const dx=Math.cos(yaw)*w*.5,dz=-Math.sin(yaw)*w*.5,j=position.length/3
      const u=(tile%2)*.5,v=(tile<2?.5:0)
      // The pine has a stray branch from its adjacent cell. Its clean bounds are
      // x = 76..298, y = 300..600; keep the trunk on its physical contact point.
      const cut=tile===2?.125:0
      position.push(x-dx,y-h*.04,z-dz,x+dx,y-h*.04,z+dz,x+dx,y+h*.96,z+dz,x-dx,y+h*.96,z-dz)
      uv.push(u+cut,v,u+.5,v,u+.5,v+.5,u+cut,v+.5)
      indices.push(j,j+1,j+2,j,j+2,j+3)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(position,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setIndex(indices)
    const mesh=new T.Mesh(g,foliageMat)
    mesh.visible=!!foliageMat.map
    return mesh
  }
  // Make a continuous road and wear overlay, with real, matching depressions.
  // Rows through the two tyre tracks are exact copies of the physics profile.
  // Other rows fray only the outer edge so the rut does not read as a decal.
  function laneSurface(left:number,length:number) {
    const points:number[]=[],uv:number[]=[],colors:number[]=[],faces:number[]=[]
    const spans=[-2.86,-1.4,-1.19,-.93,-.72,-.548,-.34,-.13,.06,.27,.548,.70,.91,1.23,1.42,2.86]
    const width=spans.length
    const knots=[-.48,-.39,-.33,-.22,-.06,.06,.23,.33,.39,.48]
    function section(at:number,offset?:number){
      for(let i=0;i<width;i++){
        const z=spans[i]!,depth=clamp((1.22-Math.abs(z))/.48,0,1)
        const irregular=offset===undefined||Math.abs(z)===.548?0:.044*Math.sin(i*29.34+Math.sign(offset)*7.5)
        const x=at+(offset??0)+irregular
        const y=offset===undefined?0:terrainHeight('pothole',offset)*depth
        const n=points.length/3
        points.push(x,y,z);uv.push((x-left)/length,.5-z/5.72)
        const value=clamp(1+12*y,.18,1.22)
        colors.push(value,value,value)
        if(n>=width&&i)faces.push(n-width-1,n-width,n,n-width-1,n,n-1)
      }
    }
    section(left)
    for(const point of pavement)if(point.kind==='pothole')for(const u of knots)section(point.origin,u)
    section(left+length)
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.setIndex(faces);g.computeVertexNormals()
    lane.vertexColors=true
    const pavementMesh=new T.Mesh(g,lane),overlay=new T.Mesh(g.clone(),worn)
    pavementMesh.receiveShadow=true;overlay.receiveShadow=true;overlay.position.y=.003
    route.add(pavementMesh,overlay)
  }
  function structure(events:readonly DepotRoadEvent[],eventDistance?:(event:DepotRoadEvent)=>number){
    const length=routeEnd+34,left=-12,end=left+length,center=left+length/2
    const orchard=routeLook==='orchard',port=routeLook==='harbor'
    repeatRoad()
    laneOverlay.repeat.x=length/17.3
    concrete.repeat.set(Math.max(1,length/3.2),.90)
    pavement=events.map(ev=>({origin:finite(eventDistance?.(ev)??roadDistance(ev,columnCount)),kind:ev.kind}))
    laneSurface(left,length)
    plane(route,center,-3.57,length,1.57,slab,.074)
    plane(route,center,4.28,length,2.96,slab,.052)
    slab.color.setHex(orchard?0xa59978:port?0xc1bfb0:0xa29880)
    const pieces:Piece[]=[],shadowPieces:Piece[]=[],next=rand(port?26531:orchard?14312:35887)
    const trees:PhotographicTree[]=[]
    const contacts:V3[]=[]
    // Short concrete kerbs, expansion joints and dock drains are measured in
    // world units. The edge truncates in front of the photograph, not behind it.
    p(pieces,mortar,[center,.014,-2.80],[length,.135,.20])
    p(pieces,mortar,[center,.008,2.80],[length,.110,.20])
    p(pieces,curb,[center,.073,-4.31],[length,.13,.13])
    for(let x=left;x<end;x+=1.55){
      for(const side of [-1,1]){
        const h=(side===1?.098:.12)+next()*.016
        p(pieces,next()>.28?curb:foundation,[x+.77,h*.5,side*2.8],[1.53,h,.206],kerb)
      }
    }
    for(let x=left;x<end;x+=3.1){
      for(const side of [-1,1])p(pieces,mortar,[x,side===1?.053:.075,side*3.59],[.015,.005,1.57])
    }
    for(let x=left+4.3;x<end;x+=10.85){
      p(pieces,warnDark,[x,.009,-2.49],[.66,.015,.265])
      for(let j=-5;j<=5;j++)p(pieces,metal,[x+j*.056,.019,-2.49],[.023,.011,.233])
    }
    if(orchard){
      // Split-rail orchard fencing: aged, slightly uneven timber with iron ties.
      for(let x=left;x<end;x+=3.75){
        const h=.86+next()*.14
        p(shadowPieces,walnut,[x,.073+h/2,-4.075],[.112,h,.123],box,[0,next()*.1,-.04+next()*.08])
        p(pieces,darkSteel,[x,h+.064,-4.075],[.133,.053,.14])
        contacts.push([x,.078,-4.06])
        for(const y of [.385,.802]){
          p(pieces,next()>.5?timber:sunwood,[x+1.875,y,-4.143],[3.73,.097,.053],box,[0,0,next()*.011-.0055])
          p(pieces,darkSteel,[x,y,-4.008],[.041,.04,.016])
        }
      }
    }else if(port){
      // The harbor is an open, working quay. No fence disguises the water line.
      p(pieces,mortar,[center,.103,-4.09],[length,.19,.40])
      for(let x=left;x<end;x+=1.2){
        p(pieces,warnDark,[x,.17,-3.89],[1.2,.051,.055])
        p(pieces,paint,[x-.36,.17,-3.855],[.47,.051,.023])
      }
      for(let x=left+.24;x<end;x+=5.73){
        p(shadowPieces,darkSteel,[x,.173,-3.82],[.43,.216,.426],cylinder)
        p(pieces,blackPaint,[x,.327,-3.82],[.27,.285,.277],cylinder)
        p(pieces,paint,[x,.464,-3.82],[.409,.091,.405],cylinder)
        p(pieces,metal,[x,.516,-3.82],[.327,.019,.318],cylinder)
        for(const dx of [-.19,.19])p(pieces,rim,[x+dx,.128,-3.628],[.04,.087,.04])
        contacts.push([x,.077,-3.76])
        if(next()<.51)for(let j=0;j<3;j++)
          p(pieces,hemp,[x+.54,.113+j*.047,-3.553],[.55-j*.024,.56-j*.032,.28],dockRope,[PI/2,0,.26])
      }
    }else{
      // Two rolled flanges on a weathered steel safety rail, with reflectors.
      for(let x=left;x<end;x+=3.33){
        for(const y of [.47,.716]){
          p(pieces,rim,[x+1.665,y,-3.69],[3.325,.078,.067])
          p(pieces,darkSteel,[x+1.665,y-.044,-3.715],[3.325,.034,.052])
        }
        p(pieces,metal,[x+1.665,.588,-3.72],[3.325,.186,.04])
      }
      for(let x=left+1.57;x<end;x+=3.33){
        p(shadowPieces,darkSteel,[x,.439,-3.84],[.106,.756,.15])
        p(pieces,white,[x,.83,-3.828],[.111,.14,.13])
        p(pieces,amber,[x,.83,-3.754],[.082,.064,.033])
        p(pieces,frame,[x,.13,-3.835],[.21,.11,.211])
        p(pieces,frame,[x,.6,-3.696],[.037,.155,.014])
        p(pieces,rim,[x,.6,-3.681],[.055,.055,.02])
        contacts.push([x,.078,-3.832])
      }
    }
    // Near trees are sparse and genuinely pass in front of the distant rows.
    // A missing atlas leaves a clean view instead of spawning low-poly blobs.
    if(!port){
      for(let x=-3.65;x<end;x+=orchard?8+next()*8:10+next()*11){
        const h=(orchard?2.24:2.88)+next()*(orchard?.92:1.23)
        const tile:PhotographicTree['tile']=orchard?(next()<.45?0:3):2
        trees.push({x,y:.115,z:orchard?-4.25:-4.074,h,w:h*(orchard?.89+next()*.12:.667+next()*.10),yaw:-.45+next()*.37,tile})
      }
    }
    if(contacts.length){
      const seats=new T.InstancedMesh(new T.PlaneGeometry(1,1),foliageContactMat,contacts.length*2)
      for(let i=0;i<contacts.length;i++){
        const [x,y,z]=contacts[i]
        seats.setMatrixAt(i*2,makeMatrix([x,y,z],[.52,.35,1],[-PI/2,0,0]))
        seats.setMatrixAt(i*2+1,makeMatrix([x+.32,y,z-.09],[1.25,.31,1],[-PI/2,0,.22]))
      }
      seats.computeBoundingSphere();route.add(seats)
    }
    for(const [i,ev] of events.entries()) {
      const crest=pavement[i]!.origin
      const x=crest-(ev.kind==='hill'?.25:0)
      if(ev.kind==='bump'){
        profile(x,0,ridgeRubber,4.63,[-.46,-.29,-.105,.105,.29,.46].map(t=>[t,terrainHeight('bump',t)]))
        for(let i=-4;i<=4;i++){
          p(pieces,paint,[x,.119,i*.48],[.22,.011,.25])
          p(pieces,amber,[x-.196,.082,i*.48],[.191,.009,.25],box,[0,0,.376])
          p(pieces,warnDark,[x,.121,i*.48+.19],[.073,.012,.073])
        }
      }else if(ev.kind==='pothole'){
        // Broken aggregate on the lip of a sunken asphalt rut, clear of both
        // wheel paths. The painted chevrons identify it even without shadows.
        for(let i=0;i<25;i++){
          const z=(next()-.5)*1.72,u=(i%2?-1:1)*(.37+next()*.085)
          p(pieces,i%4?mortar:warnDark,[x+u,terrainHeight('pothole',u)+.008,z],
            [.028+next()*.048,.012+next()*.013,.027+next()*.044],box,[0,next()*PI,0])
        }
        for(const z of [-1.49,1.49]){
          p(pieces,paint,[x-.37,.011,z],[.71,.015,.085],box,[0,z>0?.58:-.58,0])
          p(pieces,paint,[x+.37,.011,z],[.71,.015,.085],box,[0,z>0?-.58:.58,0])
        }
      }else if(ev.kind==='brake'){
        for(let i=-4;i<=4;i++)p(pieces,white,[x,.009,i*.48],[.14,.012,.35])
        for(const z of [-1.88,1.88])p(pieces,paint,[x+.17,.009,z],[.47,.012,.10])
      }else{
        profile(x,0,rampSteel,4.71,[-1.1,-.32,.25,1.10].map(t=>[t,terrainHeight('hill',t-.25)]))
        for(let i=-4;i<=4;i++){
          p(pieces,paint,[x+.25,.172,i*.48],[.11,.008,.22])
          p(pieces,amber,[x-.16,.113,i*.48],[.355,.009,.22],box,[0,0,.146])
          p(pieces,warnDark,[x-.471,.069,i*.48],[1.237,.008,.019],box,[0,0,.114])
        }
      }
      p(shadowPieces,frame,[crest,.676,-3.094],[.055,1.233,.055],cylinder)
      p(pieces,metal,[crest,.119,-3.094],[.16,.089,.16])
      signboard(route,ev.kind.toUpperCase(),crest,1.275,-3.035,.685,.685,ev.kind==='brake'?'#fff1d9':'#2d3131',ev.kind==='brake'?'#9c3c30':'#e6b650')
    }
    const endX=routeEnd
    for(let i=-10;i<=10;i++)for(let j=0;j<2;j++)
      p(pieces,(i+j)%2===0?white:warnDark,[endX-.11+j*.22,.012,i*.22],[.22,.012,.22])
    for(const dx of [-1.06,1.06]){
      p(shadowPieces,frame,[endX+dx,.93,-3.15],[.094,1.8,.094])
      p(pieces,paint,[endX+dx,.38,-3.15],[.145,.62,.151])
    }
    p(pieces,wall,[endX,1.635,-3.15],[2.54,.724,.109])
    const arrival=new T.Mesh(new T.PlaneGeometry(2.412,.603),sign('DELIVERY','#f3efd3','#33494b'))
    arrival.position.set(endX,1.635,-3.09);route.add(arrival)
    instances(route,pieces)
    instances(route,shadowPieces,true)
    foliageCutouts=undefined;foliageContact=undefined
    if(options.foliageTextureUrl){
      foliageCutouts=buildPhotographicTrees(trees)
      if(foliageCutouts)route.add(foliageCutouts)
      if(trees.length){
        const contacts=new T.InstancedMesh(new T.PlaneGeometry(1,1),foliageContactMat,trees.length*2)
        for(let i=0;i<trees.length;i++){
          const {x,z}=trees[i]!
          contacts.setMatrixAt(i*2,makeMatrix([x+.045,.081,z],[.63,.35,1],[-PI/2,0,0]))
          contacts.setMatrixAt(i*2+1,makeMatrix([x+.25,.081,z-.07],[1.61,.55,1],[-PI/2,0,.14]))
        }
        contacts.computeBoundingSphere();contacts.visible=!!foliageMat.map
        foliageContact=contacts;route.add(contacts)
      }
    }
  }

  // Keep the prop skins out of the buildings' batches. The three existing
  // finish bands still merge all small parts, regardless of their base colour.
  const usedMetal=standard(0xffffff,.49,.31,wearMap)
  const usedMatte=standard(0xffffff,.86,.015,wearMap)
  const usedGloss=standard(0xffffff,.31,.065,wearMap)
  for(const m of [usedMetal,usedMatte,usedGloss]){
    m.vertexColors=true;m.bumpMap=wearMap;m.bumpScale=.0025
  }
  function mergeProps(group:T.Group,list:Piece[],limit=2){
    merge(group,list,true,true,limit)
    for(const mesh of group.children)if(mesh instanceof T.Mesh){
      if(mesh.material===metalVertex)mesh.material=usedMetal
      else if(mesh.material===matteVertex)mesh.material=usedMatte
      else if(mesh.material===satinVertex)mesh.material=usedGloss
    }
  }
  const axial:V3=[PI/2,0,0]
  const hex=own(new T.CylinderGeometry(.5,.5,1,6))
  const steel=standard(0xc1bcae,.47,.36),alloy=standard(0x7d8583,.44,.32)
  const inset=standard(0x292d2e,.62,.3),wear=standard(0x664430,.62,.26)
  function turned(profile:readonly [number,number][],steps=18){
    return own(new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),steps))
  }
  const tyre=turned([[.324,-.48],[.432,-.48],[.48,-.38],[.5,-.25],[.5,.25],[.48,.38],[.432,.48],[.324,.48],[.324,-.48]],22)
  const pressedHub=turned([[0,-.32],[.36,-.32],[.48,-.49],[.5,-.43],[.5,.43],[.48,.49],[.36,.32],[0,.32]],18)
  const strut=new T.Shape()
  strut.moveTo(-.047,.199);strut.lineTo(.135,.199);strut.lineTo(.045,-.025)
  strut.quadraticCurveTo(.009,-.078,-.038,-.038);strut.closePath()
  const fork=own(new T.ExtrudeGeometry(strut,{curveSegments:4,depth:.016,bevelEnabled:false}))
  // The handle is a continuous bent tube. Its uprights lean back beyond
  // column zero, so a vertical jug can fit in the last space without clipping.
  const hoop=own(new T.TubeGeometry(new T.CatmullRomCurve3([
    new T.Vector3(0,.436,-.50),new T.Vector3(-.12,1.188,-.50),
    new T.Vector3(-.136,1.255,-.464),new T.Vector3(-.144,1.288,-.38),
    new T.Vector3(-.144,1.288,.38),new T.Vector3(-.136,1.255,.464),
    new T.Vector3(-.12,1.188,.50),new T.Vector3(0,.436,.50),
  ]),36,.028,10))
  const woodBoards=Array.from({length:7},(_,index)=>{
    const board=own(new T.BoxGeometry(1,1,1))
    const uv=board.getAttribute('uv')
    for(let k=0;k<uv.count;k++){
      uv.setXY(k,((index%2?1-uv.getX(k):uv.getX(k))*.91+index*.014),((index*3)%7+uv.getY(k))/7)
    }
    return board
  })
  let deckContact:T.InstancedMesh

  function buildCart(length:number){
    const list:Piece[]=[]
    // Dark recessed underbed, seven oak boards, rolled enamel channel.
    p(list,darkSteel,[0,.41,0],[length-.04,.085,1.21])
    for(let i=0;i<woodBoards.length;i++){
      const z=(i-3)*.163
      p(list,deckMat,[0,.458,z],[length-.09,.061,.155],woodBoards[i])
      for(const end of [-1,1])p(list,inset,[end*(length/2-.092),.489,z],[.017,.003,.017],hex)
    }
    for(const side of [-1,1]){
      const z=side*.596,x=side*(length/2-.018)
      p(list,cartBody,[0,.422,z],[length,.133,.063],paperBox)
      p(list,cartBody,[x,.422,0],[.057,.133,1.16],paperBox)
      p(list,cartRail,[0,.356,z],[length-.025,.013,.069])
      p(list,cartRail,[x,.356,0],[.059,.013,1.175])
      for(const t of [-.447,-.264,.263,.448]){
        p(list,wear,[t*length,.421,side*.629],[.052,.007,.052],cylinder,axial)
        p(list,steel,[t*length,.421,side*.638],[.032,.018,.032],hex,axial)
      }
      for(const t of [-.363,.363])p(list,steel,[side*(length/2+.013),.421,t],[.034,.019,.034],hex,[0,0,PI/2])
    }
    const rear=-length/2+.028
    p(list,cartBody,[rear,0,0],[1,1,1],hoop)
    for(const z of [-.5,.5]){
      p(list,cartBody,[rear-.013,.509,z],[.076,.126,.076],cylinder,[0,0,.188])
      p(list,inset,[rear-.025,.57,z],[.077,.014,.077],cylinder,[0,0,.188])
    }
    axles=[]
    for(const x of [-wheelOffset(columnCount),wheelOffset(columnCount)]){
      const pin=new T.Group(),forks=new T.Group(),tyres=new T.Group()
      const forkParts:Piece[]=[],layers:Piece[]=[]
      pin.position.set(x,.166,0)
      // Body-mounted yokes; both pairs of steerable fork blades meet the pin.
      for(const z of [-.548,.548]){
        p(list,alloy,[x+.042,.347,z],[.226,.029,.204],box)
        for(const side of [-1,1]){
          p(forkParts,alloy,[0,0,z+side*.082-.008],[1,1,1],fork)
          p(forkParts,steel,[0,0,z+side*.098],[.059,.021,.059],hex,axial)
        }
        p(layers,rubber,[0,0,z],[.332,.134,.332],tyre,axial)
        p(layers,inset,[0,0,z],[.225,.136,.225],pressedHub,axial)
        p(layers,alloy,[0,0,z],[.105,.145,.105],cylinder,axial)
        for(let i=0;i<5;i++){
          const a=i*PI*2/5
          p(layers,inset,[Math.cos(a)*.087,Math.sin(a)*.087,z+Math.sign(z)*.064],[.027,.009,.027],hex,axial)
        }
      }
      mergeProps(forks,forkParts,1);mergeProps(tyres,layers,1)
      pin.add(forks,tyres);cart.add(pin)
      axles.push({x,pin,forks,tyres})
    }
    mergeProps(cart,list)
    deckContact=new T.InstancedMesh(new T.PlaneGeometry(1,1),fakeShadowMat,48)
    deckContact.count=0;deckContact.frustumCulled=false;cart.add(deckContact)

    cargoRoot=new T.Group()
    cart.add(cargoRoot)
    ghost=new T.InstancedMesh(box.clone(),ghostMaterial,48)
    ghost.count=0;ghost.visible=false;ghost.frustumCulled=false;ghost.renderOrder=6;cart.add(ghost)
  }
  function shape(spec:DepotCargoSpec){
    const w=Math.max(1,...spec.cells.map(q=>q.x+1)),h=Math.max(1,...spec.cells.map(q=>q.y+1))
    return {w,h}
  }
  // Author the profiles once; route changes re-use them. Rotate round bases
  // *before* sizing: for a clock's face it is Z, not Y, that sets thickness.
  const disc=own(new T.CylinderGeometry(.5,.5,1,24).rotateX(PI/2))
  const coil=own(new T.TorusGeometry(.386,.108,7,24).rotateX(PI/2))
  const binding=own(new T.TorusGeometry(.456,.032,6,20).rotateY(PI/2))
  const handle=own(new T.TorusGeometry(.413,.061,6,18))
  const apple=turned([[0,-.41],[.26,-.48],[.44,-.25],[.5,.16],[.39,.45],[.23,.50],[0,.35]],10)
  const earthenFoot=turned([[0,-.5],[.39,-.5],[.4,-.42],[.395,-.33],[.48,.12],[.5,.5]],24)
  const earthenBowl=turned([[.465,-.5],[.495,-.22],[.5,.13],[.455,.42],[.464,.5]],24)
  const earthenLid=turned([[.48,-.5],[.5,-.31],[.435,-.1],[.26,.28],[0,.41]],24)
  const knob=turned([[.28,-.5],[.29,-.12],[.50,.23],[.46,.44],[0,.5]],16)
  const planterBox=own(new T.CylinderGeometry(.705,.584,1,4).rotateY(PI/4))
  const leaflet=own(new T.SphereGeometry(.5,6,4))
  const chimney=turned([[0,-.5],[.29,-.49],[.47,-.354],[.5,-.125],[.364,.28],[.34,.5],[0,.5]],14)
  const lanternCap=turned([[.49,-.5],[.5,-.32],[.41,-.22],[.27,.39],[.32,.39],[.31,.5],[0,.5]],16)
  const arch=new T.Shape()
  arch.moveTo(-.49,-.43);arch.bezierCurveTo(-.36,-.4,-.42,.06,-.37,.22)
  arch.bezierCurveTo(-.28,.61,.28,.61,.37,.22)
  arch.bezierCurveTo(.42,.06,.36,-.4,.49,-.43);arch.closePath()
  const clockCase=own(new T.ExtrudeGeometry(arch,{curveSegments:7,depth:1,bevelEnabled:false}).translate(0,0,-.5))
  const jamJar=turned([[0,-.5],[.44,-.5],[.49,-.45],[.50,.21],[.47,.345],[.394,.40],[.394,.50]],12)
  const linenSack=turned([[0,-.5],[.17,-.405],[.44,-.29],[.498,.22],[.457,.437],[.339,.49],[0,.5]],18)
  const folds=linenSack.getAttribute('position')
  for(let i=0;i<folds.count;i++){
    const scale=1+.065*Math.sin(8*Math.atan2(folds.getX(i),folds.getZ(i))+folds.getY(i)*2)
    folds.setXYZ(i,folds.getX(i)*scale,folds.getY(i),folds.getZ(i)*scale)
  }
  linenSack.computeVertexNormals();linenSack.rotateZ(-PI/2)
  const eggCup=turned([[0,-.5],[.27,-.5],[.49,.32],[.5,.5],[0,.5]],10)
  const eggShape=turned([[0,-.5],[.31,-.435],[.48,-.23],[.5,-.04],[.41,.24],[.25,.426],[0,.5]],10)
  const jug=turned([[0,-.50],[.41,-.50],[.49,-.44],[.49,.29],[.46,.42],[.367,.50],[0,.50]],12)
  const shoulder=turned([[.49,-.5],[.454,-.22],[.297,.189],[.177,.427],[.159,.5],[0,.5]],14)
  const slope=shoulder.getAttribute('position')
  for(let i=0;i<slope.count;i++)slope.setX(i,slope.getX(i)-.15*(slope.getY(i)+.5))
  shoulder.computeVertexNormals()
  const grip=own(new T.TubeGeometry(new T.CatmullRomCurve3([
    new T.Vector3(.06,.304,0),new T.Vector3(.34,.244,0),
    new T.Vector3(.389,.018,0),new T.Vector3(.236,-.05,0)
  ]),10,.054,7))
  const berry=standard(0xa32c23,.4),butter=standard(0xdfab75,.65),cream=standard(0xf4deae,.79)
  const umber=standard(0x452917,.75),charcoal=standard(0x3b3f40,.58,.30)
  const crockBase=standard(0xb59068,.84),clay=standard(0x9b4c2a,.34)
  const petal=standard(0xfff8e1,.89),sage=standard(0x809242,.92)
  // The twisted fibres follow the UVs around each coil, including the knots.
  const braid=painted(128,(ctx,n)=>{
    const image=ctx.createImageData(n,n),next=rand(759)
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=4*(x+y*n),phase=(x*21-y*3)*2*PI/n
      const a=202+39*Math.cos(phase)+9*Math.cos(phase*2+.76)+16*(next()-.5)
      image.data[i]=image.data[i+1]=image.data[i+2]=a;image.data[i+3]=255
    }
    ctx.putImageData(image,0,0)
  })
  const twine=standard(0x90a77c,.92,0,braid)
  twine.bumpMap=braid;twine.bumpScale=.003
  const cord=standard(0x556651,.92)
  const caseWood=standard(0x542d1e,.55),honey=standard(0x9c6242,.54)
  const azure=standard(0x315c86,.42),saffron=standard(0xffcb76,.24)
  saffron.color.multiplyScalar(1.8)

  function createCargo(spec:DepotCargoSpec){
    const {w,h}=shape(spec), group=new T.Group(),list:Piece[]=[]
    const W=w*cell*.94,H=h*cell*.94,D=clamp(.60+w*.02,.61,.79)
    const key=(spec.id+' '+spec.name).toLowerCase()
    const add=(m:T.Material,pos:V3,s:V3,g:T.BufferGeometry=round,r:V3=ZERO)=>
      p(list,m,[pos[0]*W,pos[1]*H,pos[2]*D],[s[0]*W,s[1]*H,s[2]*D],g,r)
    if(/apple/.test(key)){
      add(umber,[0,-.39,0],[.98,.19,.96],box)
      for(const z of [-.46,.46]){
        for(const y of [-.30,-.03]){
          add(redWood,[0,y,z],[.99,.208,.073],box)
          add(paleWood,[0,y+.094,z],[.988,.024,.077],box)
          for(const x of [-.4,.4])add(inset,[x,y,z*1.084],[.027,.05,.01],box)
        }
        for(const x of [-.446,.446])add(paleWood,[x,-.17,z*.89],[.064,.65,.071],box)
      }
      for(const x of [-.471,.471])for(const y of [-.313,-.028])add(redWood,[x,y,0],[.056,.211,.87],box)
      for(let i=0;i<4;i++)for(let j=0;j<3;j++){
        const x=(i-1.5)*.214+.016*Math.sin(j*3+i),z=(j-1)*.257
        const y=.119+((i*7+j)%3)*.03,t=i*3+j
        add(t===8?yellowSkin:t%3===1?plumSkin:t%2===0?berry:redSkin,[x,y,z],[.218,.628,.252],apple,[0,i*.26,.16*Math.sin(t)])
        if(t%3!==1)add(darkMud,[x,y+.278,z],[.011,.106,.012],box,[0,0,.29])
        if(t%4===2)add(foliage,[x+.043,y+.291,z],[.099,.057,.053],leaflet,[0,.17,.23])
      }
    }else if(/tool/.test(key)){
      add(tool,[0,-.16,0],[.99,.656,.864],round)
      add(toolDark,[0,.244,0],[.998,.231,.876],round)
      add(inset,[0,.115,0],[.998,.042,.877],box)
      add(steel,[0,.141,0],[.999,.017,.879],box)
      for(const side of [-1,1]){
        const x=side*.309
        add(charcoal,[x,.061,.448],[.119,.278,.035],box)
        add(steel,[x,.059,.476],[.085,.224,.037],paperBox)
        add(inset,[x,.083,.497],[.056,.082,.009],box)
        add(zinc,[x,.019,.507],[.067,.041,.016],box)
        add(alloy,[side*.461,-.451,0],[.064,.093,.879],paperBox)
        add(alloy,[side*.163,.373,0],[.074,.058,.184],box)
        add(charcoal,[side*.153,.413,0],[.048,.115,.067],box,[0,0,side*.38])
        add(toolDark,[0,-.29,side*.433],[.81,.034,.012],box)
        add(alloy,[0,.354,side*.29],[.82,.027,.034],box)
      }
      add(rubber,[0,.468,0],[.317,.084,.096],round)
      for(const y of [-.302,-.230])add(inset,[-.498,y,0],[.008,.023,.53],box)
    }else if(/crock|stoneware/.test(key)){
      add(crockBase,[0,-.337,0],[.802,.309,.652],earthenFoot)
      add(clay,[0,.014,0],[.86,.403,.695],earthenBowl)
      add(glaze,[0,.218,0],[.815,.076,.656],cylinder)
      add(umber,[0,.245,0],[.79,.031,.648],cylinder)
      add(pot,[0,.328,0],[.818,.149,.66],earthenLid)
      add(clay,[0,.434,0],[.222,.128,.182],knob)
      for(const x of [-.398,.398])add(clay,[x,.141,0],[.217,.252,.32],torus,[0,x>0?.53:-.53,0])
    }else if(/flower/.test(key)){
      add(paleWood,[0,-.287,0],[.987,.411,.79],planterBox)
      add(walnut,[0,-.074,0],[.989,.077,.83],box)
      add(darkMud,[0,-.043,0],[.927,.038,.76],box)
      for(let k=-2;k<=2;k++)add(walnut,[k*.169,-.274,.364],[.018,.371,.035],box,[.16,0,0])
      const next=rand(417)
      for(let i=0;i<29;i++){
        const x=next()*.79-.397,z=next()*.53-.261,y=x<-.068?.09+next()*.16:-.043+next()*.042
        if(y>0)add(foliage,[x,y*.53,z],[.025,y+.041,.024],box)
        add(i%3===1?foliage:i%3===2?sage:foliageSun,[x,y,z],[.256,.168,.151],leaflet,[next()*.8,next()*2,next()-.52])
      }
      for(const [x,y,z] of [[-.364,.29,-.215],[-.167,.352,.041],[-.304,.245,.203],[-.113,.187,.22],[.179,.005,.054],[.309,.027,-.18]]){
        if(y>0)add(foliage,[x,y/2,z],[.021,y,.02],box)
        for(let i=0;i<6;i++){
          const angle=i*PI/3
          add(y>.32?flower:x>.28?flowerRed:petal,[x+.052*Math.cos(angle),y+.044*Math.sin(angle),z-.021*Math.sin(angle)],[.09,.057,.068],leaflet,[0,0,angle])
        }
        add(yellowSkin,[x,y+.011,z+.022],[.069,.057,.049],leaflet)
      }
    }else if(/lantern/.test(key)){
      // Recessed lantern in a timber shipping stand. Its two shoulders
      // support loads in cells either side of the wire handle.
      add(walnut,[0,-.439,0],[.99,.118,.66],box)
      for(const side of [-1,1]){
        const x=side*.347
        add(paleWood,[x,-.229,0],[.288,.407,.613],paperBox)
        add(walnut,[x,-.227,.318],[.29,.048,.026],box)
        add(brass,[x,-.038,0],[.306,.049,.645],box)
        add(alloy,[x,-.416,.338],[.043,.071,.009],disc)
      }
      add(brass,[0,-.351,0],[.356,.085,.442],cylinder)
      add(brass,[0,-.277,0],[.327,.156,.416],knob)
      add(saffron,[0,-.044,0],[.302,.41,.346],chimney)
      for(const side of [-1,1]){
        add(iron,[side*.162,-.062,0],[.024,.364,.027],cylinder,[0,0,side*.118])
        add(iron,[side*.042,-.036,.149],[.014,.413,.013],box,[0,0,side*.647])
      }
      add(brass,[0,.182,0],[.324,.185,.389],lanternCap)
      add(iron,[0,.308,0],[.296,.39,.267],handle)
    }else if(/rope/.test(key)){
      for(let i=0;i<6;i++)add(twine,[-.004*i,-.403+i*.156,0],[.995-i*.019,.735,.763-i*.009],coil,[.016,.051*i,.012*i])
      for(const x of [-.081,0,.081])add(twine,[x,-.006,0],[1.21,1,.801],binding,[0,0,.076])
      add(cord,[.229,.413,.084],[.48,.59,.33],coil,[-.151,.17,.13])
    }else if(/chest/.test(key)){
      // Its long upper cabinet overhangs one foot, not the reverse. This
      // matters when the player tucks a crate underneath either empty cell.
      add(iron,[0,.245,0],[.997,.483,.795],round)
      add(charcoal,[-.332,-.215,0],[.326,.549,.769],paperBox)
      add(inset,[0,.238,.408],[.864,.369,.024],paperBox)
      add(toolDark,[0,.238,.426],[.807,.303,.021],box)
      for(const x of [-.39,.39])add(alloy,[x,.227,.448],[.047,.229,.041],box)
      for(const y of [-.454,.012,.468])add(alloy,[y<0?-.33:0,y,0],[y<0?.33:.984,.049,.803],box)
      add(brass,[-.21,.24,.451],[.134,.196,.056],disc)
      add(inset,[-.21,.24,.481],[.077,.111,.021],disc)
      add(steel,[.039,.212,.461],[.223,.052,.043],box)
      add(iron,[-.33,-.179,.4],[.217,.21,.031],box)
      add(brass,[-.33,-.159,.428],[.119,.036,.035],box)
    }else if(/clock/.test(key)){
      add(caseWood,[0,-.339,0],[.984,.196,.582],paperBox)
      add(honey,[0,-.258,0],[.962,.051,.576],box)
      add(caseWood,[0,.074,0],[.993,.81,.524],clockCase)
      for(const x of [-.373,.373])add(brass,[x,-.449,0],[.1,.087,.43],box)
      add(brass,[0,.077,.273],[.686,.686,.066],disc)
      add(walnut,[0,.077,.307],[.626,.626,.02],disc)
      add(crateLabel,[0,.077,.327],[.581,.581,.026],disc)
      for(let i=0;i<12;i++){
        const a=i/12*PI*2
        add(umber,[Math.cos(a)*.242,.077+Math.sin(a)*.242,.344],[i%3?.022:.034,i%3?.049:.068,.012],box,[0,0,a-PI/2])
      }
      add(inset,[.084,.152,.359],[.032,.224,.02],box,[0,0,-.843])
      add(inset,[-.068,.121,.361],[.039,.168,.022],box,[0,0,.99])
      add(brass,[0,.077,.379],[.062,.062,.024],disc)
    }else if(/jars|jam/.test(key)){
      add(paleWood,[0,-.43,0],[.983,.132,.682],box)
      for(const x of [-.305,0,.305]){
        add(x===0?plumSkin:jam,[x,-.045,0],[.277,.7,.325],jamJar)
        add(crateLabel,[x,-.064,.163],[.169,.243,.013],box)
        add(berry,[x,-.057,.174],[.089,.088,.013],box)
        add(brass,[x,.353,0],[.252,.157,.301],cylinder)
        add(zinc,[x,.304,0],[.267,.032,.309],cylinder)
      }
      add(hemp,[0,-.262,.173],[.834,.046,.021],box)
    }else if(/linen/.test(key)){
      add(cream,[.029,-.01,0],[.913,.917,.575],linenSack)
      add(hemp,[-.374,-.009,0],[.278,.318,.237],knob,[0,0,PI/2])
      add(umber,[-.327,0,0],[.17,.493,.313],binding)
      add(walnut,[-.362,-.061,.206],[.19,.417,.152],handle,[0,.17,-.327])
    }else if(/egg/.test(key)){
      add(carton,[0,-.039,-.274],[.986,.868,.076],round,[-.26,0,0])
      add(pulp,[0,.049,-.261],[.876,.549,.063],round,[-.26,0,0])
      for(let i=0;i<3;i++)for(const z of [-.074,.183]){
        const x=(i-1)*.31
        add(carton,[x,-.266,z],[.308,.458,.241],eggCup)
        add(i===1||z<0?butter:egg,[x,.052,z],[.262,.736,.204],eggShape,[0,0,(i-1)*.093])
      }
      add(pulp,[0,-.098,.042],[.998,.087,.538],box)
      add(carton,[0,-.052,.046],[.998,.067,.548],box)
    }else if(/water|jug|milk|bottle/.test(key)){
      const isMilk=key.includes('milk'),body=isMilk?milk:blue,edge=isMilk?milkEdge:blueRing
      add(body,[0,-.216,0],[.922,.567,.418],jug)
      add(edge,[0,.157,0],[.928,.336,.416],shoulder)
      add(edge,[0,0,0],[1,1,.548],grip)
      add(edge,[-.141,.353,0],[.349,.113,.177],cylinder)
      add(isMilk?azure:crateLabel,[-.141,.434,0],[.421,.098,.194],cylinder)
      add(edge,[0,-.433,0],[.906,.033,.403],cylinder)
      add(isMilk?azure:crateLabel,[0,-.156,.196],[.534,.186,.031],box)
      add(crateLabel,[0,-.137,.216],[.326,.039,.013],box)

    }else if(/case|bag|luggage/.test(key)){
      add(pack,[0,-.06,0],[.99,.86,.84])
      add(packRib,[0,-.059,.419],[.91,.76,.09])
      for(let i=-2;i<=2;i++)add(darkSteel,[i*.145,-.063,.478],[.024,.62,.017])
      add(rubber,[0,.425,0],[.31,.102,.133])
      for(const x of [-.37,.37])add(rubber,[x,-.458,0],[.13,.085,.47])
      for(const x of [-.43,.43])add(zinc,[x,.34,.408],[.094,.12,.075])
    }else if(/glass|vase|plant/.test(key)){
      const ceramic=standard(spec.color||0x6c9c86,.44)
      ownedCargoMats.add(ceramic)
      add(ceramic,[0,-.12,0],[.86,.67,.82],sphere)
      add(ceramic,[0,.11,0],[.50,.43,.49],cylinder)
      add(ceramic,[0,.353,0],[.68,.105,.67],cylinder)
      add(pack,[0,.410,0],[.48,.052,.45],cylinder)
      if(/plant/.test(key))for(let i=0;i<5;i++)add(planter,[(i-2)*.095,.43+(i%2)*.13,0],[.14,.45,.24],sphere,[0,0,(i-2)*.24])
    }else{
      const color=new T.Color(spec.color||'#b98b50').lerp(new T.Color(0xc39a64),.58)
      const paper=standard(paperTexture?'#e4c6a1':'#'+color.getHexString(),.91,0,paperTexture)
      ownedCargoMats.add(paper);paperCargoMats.add(paper)
      if(spec.cells.length<w*h){
        for(const c of spec.cells){
          const x=((c.x+.5)/w)-.5,y=((c.y+.5)/h)-.5
          add(paper,[x,y,0],[1/w,.99/h,.91],box)
          add(tape,[x,y,.462],[.074,.72/h,.014],box)
        }
      }else {
        add(paper,[0,0,0],[1,1,.91],paperBox)
        add(tape,[0,.499,0],[.086,.012,.94],box)
        add(tape,[0,0,.46],[.086,.94,.019],box)
        add(white,[.20,.10,.469],[.232,.22,.014],box)
        for(let i=0;i<4;i++)add(pack,[.146+i*.031,.11,.48],[.012,.095,.008],box)
        add(carton,[0,-.393,.46],[.903,.023,.018],box)
      }
    }
    mergeProps(group,list)
    cargoRoot.add(group)
    cargoNodes.set(spec.id,{group,w,h,spec:key})
  }

  function setScenario(s:DepotScenario,eventDistance?:(event:DepotRoadEvent)=>number){
    if(dead)return
    damageFX.reset()
    finish(route);finish(cart)
    for(const m of ownedCargoMats){m.dispose();mats.delete(m)}ownedCargoMats.clear();paperCargoMats.clear()
    route=new T.Group();cart=new T.Group();scene.add(route,cart)
    cargoNodes=new Map()
    specs=new Map(s.cargo.map(spec=>[spec.id,spec]))
    routeLook=s.id==='harbor'||specs.has('chest')?'harbor':s.id==='switchback'||specs.has('jars')?'switchback':'orchard'
    wall.color.setHex(wallTexture?(routeLook==='harbor'?0xa6b6ba:0xdbddd5):(routeLook==='harbor'?0x647c85:0x919b9e))
    scene.fog=new T.FogExp2(routeLook==='harbor'?0xc5d4d9:routeLook==='switchback'?0xd5d1c1:0xd4ded5,.025)
    columnCount=clamp(Math.round(finite(s.board.columns,6)),2,14)
    rowCount=clamp(Math.round(finite(s.board.rows,6)),1,16)
    cell=clamp(2.37/columnCount,.25,.57)
    routeEnd=Math.max(13,finite(s.duration,8)*4)
    structure(s.road,eventDistance)
    buildCart(columnCount*cell+.11)
    wheelContacts.count=axles.length*2
    panorama.compose(camera,routeLook)
    for(const spec of s.cargo)createCargo(spec)
    shadow.scale.set(columnCount*cell+.37,1.55,1)
    primed=false
  }

  function resize(){
    if(dead)return false
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
    const pr=Math.min(window.devicePixelRatio||1,quality==='low'||w<550?1:1.45)
    renderer.shadowMap.enabled=quality==='balanced'&&w>=550
    hemi.intensity=renderer.shadowMap.enabled?1.37:1.57
    if(w===cssWidth&&h===cssHeight&&pixelRatio===pr)return false
    cssWidth=w;cssHeight=h;pixelRatio=pr;renderer.setDrawingBufferSize(w,h,pr)
    camera.aspect=w/h
    camera.fov=camera.aspect<.79?57:camera.aspect<1.16?52:43
    compose()
    primed=false;return true
  }
  function compose(){
    const portrait=camera.aspect<.79
    // Bring small cargo closer while packing without shrinking the road warning
    // distance. Ultrawide phones and narrow split-screen retain both handles.
    camera.zoom=mode==='ride' ? (portrait?Math.min(1,camera.aspect/.435):1)
      : portrait ? Math.min(1.15,camera.aspect/.418)
      : cssHeight<420 ? 1 : clamp(camera.aspect/1.34,1,1.24)
    camera.clearViewOffset()
    camera.position.set(portrait?-2.48:-2.9,portrait?3.65:2.82,portrait?7.25:6.38)
    camera.lookAt(CAM_TARGET.set(portrait?.82:1.16,portrait?.84:.62,0))
    camera.updateMatrixWorld()
    const center=COMPOSE_POINT.set(0,.98,0).project(camera)
    const x=mode==='load'?(portrait?0:cssHeight<420?.48:.37):-.12
    const y=mode==='load'?(portrait?cssWidth<355?.58:.415:-.12):-.20
    camera.setViewOffset(cssWidth,cssHeight,(center.x-x)*cssWidth*.5,(y-center.y)*cssHeight*.5,cssWidth,cssHeight)
    camera.updateProjectionMatrix()
    panorama.compose(camera,routeLook)
  }
  function setMode(next:'load'|'ride'){
    if(mode===next)return
    mode=next;compose();primed=false
    if(mode!=='load'&&ghost)ghost.visible=false
  }
  function setGhost(placement:DepotGhost|null){
    if(!ghost)return
    ghost.count=0;ghost.visible=!!placement&&mode==='load'
    if(!placement||!ghost.visible)return
    const spec=specs.get(placement.id);if(!spec)return
    const quarter=placement.turn%4
    const cells=spec.cells.map(c=>quarter===0?[c.x,c.y]:quarter===1?[c.y,-c.x]:quarter===2?[-c.x,-c.y]:[-c.y,c.x])
    if(!cells.length)return
    const minX=Math.min(...cells.map(c=>c[0]!)),minY=Math.min(...cells.map(c=>c[1]!))
    for(const c of cells.slice(0,48)){
      const x=placement.x+c[0]!-minX,y=placement.y+c[1]!-minY
      ghost.setMatrixAt(ghost.count++,makeMatrix([(x+.5-columnCount/2)*cell,DECK+(y+.5)*cell,.04],
        [cell*.94,cell*.94,.73],ZERO))
    }
    ghost.instanceMatrix.needsUpdate=true
    ghostMaterial.color.setHex(placement.valid===false?0xec795e:0x72e5b5)
  }
  function pickLoad(clientX:number,clientY:number){
    if(mode!=='load'||dead)return null
    const bounds=canvas.getBoundingClientRect()
    if(!bounds.width||!bounds.height)return null
    pointer.set((clientX-bounds.left)/bounds.width*2-1,1-(clientY-bounds.top)/bounds.height*2)
    if(Math.abs(pointer.x)>1||Math.abs(pointer.y)>1)return null
    ray.setFromCamera(pointer,camera)
    if(!ray.ray.intersectPlane(pickPlane,pickWorld))return null
    cart.worldToLocal(pickWorld)
    const x=Math.floor(pickWorld.x/cell+columnCount*.5)
    const y=Math.floor((pickWorld.y-DECK)/cell)
    if(x<0||x>=columnCount||y<0||y>=rowCount)return null
    return {x,y}
  }
  function rollAxles(frame:DepotFrame,distance:number,shift:number){
    const angle=cart.rotation.z,cos=Math.cos(angle),sin=Math.sin(angle)
    wheelContacts.position.x=distance
    let stamp=0
    for(const {x,pin,forks,tyres} of axles){
      const world=distance+x
      let grade=0,roadY=0
      for(const {origin,kind} of pavement){
        const u=world-origin
        if(u< -1.36||u>1.12)continue
        roadY=terrainHeight(kind,u)
        grade=Math.atan2(terrainHeight(kind,u+.05)-terrainHeight(kind,u-.05),.10)
        break
      }
      const sample=x>0?frame.cart.frontY:frame.cart.rearY
      // 30 Hz interpolated samples can miss a narrow crest between ticks.
      // Reproject the unsprung pin, not the sprung chassis, at display time.
      const lift=sample===undefined?roadY:clamp(finite(sample,roadY),roadY-.001,roadY+.001)
      // Inverse body transform: tyres roll on the street, not through it,
      // while the loaded chassis pitches and the springs compress independently.
      const dx=x-shift,dy=.166+lift-cart.position.y
      pin.position.set(cos*dx+sin*dy,cos*dy-sin*dx,0)
      const upperX=x-pin.position.x,upperY=.347-pin.position.y
      forks.rotation.z=-Math.atan2(upperX,upperY)
      forks.scale.y=Math.hypot(upperX,upperY)/.181
      tyres.rotation.z=-distance/.166-angle
      for(const z of [-.548,.548]){
        wheelContacts.setMatrixAt(stamp++,makeMatrix([x,roadY+.014,z],[.43,.33,1],[-PI/2,-grade,0]))
      }
    }
    wheelContacts.instanceMatrix.needsUpdate=true
  }
  function render(frame:DepotFrame,dt=1/60){
    if(dead)return
    resize()
    const x=finite(frame.cart.distance),shift=clamp(finite(frame.cart.shove)*.035,-.12,.12)
    cart.position.set(x+shift,clamp(finite(frame.cart.y),-.08,1.7),0)
    cart.rotation.z=clamp(finite(frame.cart.tilt),-.49,.49)
    shadow.position.x=x+shift
    shadow.material.opacity=clamp(.64-cart.position.y*.37,.22,.68)
    rollAxles(frame,x,shift)
    for(const node of cargoNodes.values())node.group.visible=false
    deckContact.count=0
    damageFX.begin(frame.t,cart,cell,columnCount,quality==='low'||cssWidth<550,reduced)
    for(const pose of frame.cargo){
      const v=cargoNodes.get(pose.id);if(!v)continue
      const odd=pose.turn%2===1,w=odd?v.h:v.w,h=odd?v.w:v.h
      v.group.visible=Math.abs(finite(pose.x))<columnCount+5&&finite(pose.y)>-3
      v.group.position.set((finite(pose.x)+w/2-columnCount/2)*cell,
        DECK+(finite(pose.y)+h/2)*cell,pose.fallen?.85*clamp((frame.t-(pose.fallAt??frame.t))/.38,0,1):0)
      v.group.rotation.z=-pose.turn*PI*.5+clamp(finite(pose.tilt),-1.6,1.6)
      damageFX.cargo(pose,v.group,v.w,v.h)
      if(!pose.fallen&&pose.y<.13&&deckContact.count<48){
        const x=v.group.position.x
        const width=Math.min((w+.53)*cell,columnCount*cell-2*Math.abs(x))
        if(width>0)deckContact.setMatrixAt(deckContact.count++,makeMatrix([x,.493,0],[width,.99,1],[-PI/2,0,0]))
      }
    }
    damageFX.end()
    if(deckContact.count)deckContact.instanceMatrix.needsUpdate=true
    const portrait=camera.aspect<.79, targetX=x+(portrait?.82:1.16)
    const cameraX=x-(portrait?2.48:2.9)
    const cameraY=portrait?3.65:2.82
    const cameraZ=portrait?7.25:6.38
    const targetY=portrait?.84:.62
    const blend=!primed||Math.abs(camX-cameraX)>6||reduced?1:1-Math.exp(-13*clamp(dt,0,.1))
    camX+=(cameraX-camX)*blend;camY+=(cameraY-camY)*blend;camZ+=(cameraZ-camZ)*blend
    aimX+=(targetX-aimX)*blend;aimY+=(targetY-aimY)*blend;primed=true
    camera.position.set(camX,camY,camZ)
    camera.lookAt(CAM_TARGET.set(aimX,aimY,0))
    sun.position.set(x-5.8,6.4,3.3)
    sun.target.position.set(x+1.6,0,0)
    panorama.travel(reduced?0:x/routeEnd)
    renderer.render(scene,camera)
  }
  function setQuality(next:'low'|'balanced'){quality=next;resize()}
  function setReducedMotion(value:boolean){reduced=value;if(value)primed=false}
  function stats(){
    return {calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      pixelRatio,shadows:renderer.shadowMap.enabled,textures:atlasCount,width:cssWidth,height:cssHeight}
  }
  function dispose(){
    if(dead)return
    dead=true
    damageFX.dispose()
    finish(route);finish(cart);shadow.geometry.dispose()
    for(const g of bases)g.dispose()
    for(const m of mats)m.dispose()
    for(const t of texs)t.dispose()
    wheelContacts.dispose()
    sun.shadow.dispose()
    renderer.dispose()
  }
  setScenario({board:{columns:6,rows:6},cargo:[],road:[],duration:8})
  resize()
  return {setScenario,render,resize,stats,dispose,setQuality,setReducedMotion,setMode,setGhost,pickLoad}
}
