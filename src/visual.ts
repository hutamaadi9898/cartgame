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
}
export interface DepotFrame {
  t:number; cart:{distance:number;y:number;tilt:number;shove:number}
  cargo:readonly DepotCargoPose[]
}
export interface DepotViewOptions { quality?:'low'|'balanced'; reducedMotion?:boolean; roadTextureUrl?:string; warehouseTextureUrl?:string; cardboardTextureUrl?:string; foliageTextureUrl?:string; onVisualDirty?:()=>void }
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
  o.traverse(node=>{if(node instanceof T.Mesh)node.geometry.dispose()})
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
  scene.background=new T.Color(0xd6e2e6)
  scene.fog=new T.FogExp2(0xd9e1df,.025)
  const camera=new T.PerspectiveCamera(47,1,.06,100)
  const hemi=new T.HemisphereLight(0xbfd5ee,0x6a4e35,1.03)
  const sun=new T.DirectionalLight(0xffdcad,3.05)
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
  let wheels:T.Group[]=[]
  let cargoNodes=new Map<string,{group:T.Group;w:number;h:number;spec:string;broken:T.Mesh}>()
  let columnCount=6,rowCount=6,cell=.37,routeEnd=32
  let quality=options.quality??'balanced',reduced=!!options.reducedMotion
  let mode:'load'|'ride'='ride', ghost:T.InstancedMesh|undefined
  let roadTexture:T.Texture|undefined,wallTexture:T.Texture|undefined,paperTexture:T.Texture|undefined
  let foliageCutouts:T.Mesh|undefined,foliageContact:T.InstancedMesh|undefined,foliageFallback:T.Group|undefined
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
  const tire=own(new T.CylinderGeometry(.5,.5,1,22))
  const torus=own(new T.TorusGeometry(.38,.115,8,18))
  const round=own(new RoundedBoxGeometry(1,1,1,1,.068))
  const paperBox=own(new RoundedBoxGeometry(1,1,1,1,.032))
  const leaves=own(new T.SphereGeometry(.5,10,7))
  const canopy=own(new T.SphereGeometry(.5,8,6))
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
  const deckMap=painted(128,(c,n)=>{
    const next=rand(1218)
    c.fillStyle='#3f4240';c.fillRect(0,0,n,n)
    for(let i=0;i<1800;i++){c.fillStyle=i%3?'#a9a4a824':'#24282b32';c.fillRect(next()*n,next()*n,1+next()*5,.3+next()*1)}
    for(let x=-6;x<n+12;x+=16)for(let y=-6;y<n+12;y+=16){
      c.save();c.translate(x+(y%32?8:0),y);c.rotate((x+y)%32?PI/4:-PI/4)
      c.fillStyle='#72766f54';c.fillRect(-4,-1.2,8,2.4);c.restore()
    }
  })
  const paintScuff=painted(128,(c,n)=>{
    c.fillStyle='#a65635';c.fillRect(0,0,n,n)
    const next=rand(32134)
    for(let i=0;i<800;i++){c.fillStyle=i%4?'#dec5a325':'#4e2a211e';c.fillRect(next()*n,next()*n,.4+next()*3,.3+next()*1)}
  })
  const velvet=standard(0x292e2e,.92),lane=standard(0xa5a59e,.95,0,asphalt),slab=standard(0xbcb8a8,.96,0,concrete)
  const curb=standard(0x918e80,.94),nearWall=standard(0xafaaa0,.96,0,concrete)
  const foundation=standard(0xa9a08e,.98)
  const mortar=standard(0x777570,.96),metal=standard(0x67747b,.51,.3)
  const darkSteel=standard(0x31434a,.78,.28),rim=standard(0x899597,.52,.42)
  const wall=standard(0x8b9ba1,.89,.06),frame=standard(0x435558,.76,.15)
  wall.bumpMap=corrugation;wall.bumpScale=.027
  const deckMat=standard(0xadb3a8,.85,.08,deckMap)
  const garage=standard(0x586a73,.72,.19),glass=standard(0x789098,.26,.22)
  const plum=standard(0x77473b,.74),white=standard(0xf2e8ca,.83)
  const zinc=standard(0xd2b78b,.47,.35),amber=standard(0xe6a52f,.71)
  const warnDark=standard(0x2c3231,.82),planter=standard(0x5d7364,.96)
  const paint=standard(0xda9e3f,.79),rubber=standard(0x1d211f,.94)
  const cartBody=standard(0xf3ddc7,.64,.24,paintScuff),cartRail=standard(0x777e7a,.65,.49)
  const carton=standard(0xa87848,.91),tape=standard(0xac8b69,.81)
  const pulp=standard(0x9c8561,.91),egg=standard(0xf3e5cb,.57)
  const blue=standard(0x6b91a0,.25,.12),blueRing=standard(0x82a0aa,.32,.12)
  const milk=standard(0xd3dcd4,.31,.07),milkEdge=standard(0xbdc9c6,.39,.10)
  const pack=standard(0x344047,.73,.09),packRib=standard(0x485756,.76)
  const damage=standard(0x693026,.95)
  const blackPaint=standard(0x252b29,.88)
  const redWood=standard(0x863f2c,.91)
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
  const flowerCream=standard(0xd9c4a3,.89)
  const tool=standard(0x657477,.61,.23)
  const toolDark=standard(0x455457,.66,.17)
  const hemp=standard(0xa5855d,.97)
  const jam=standard(0x7f3335,.59)
  const cloth=standard(0x92a1a6,.95)
  const brass=standard(0xa58455,.54,.36)
  const lanternGlass=standard(0xb49d69,.24,.10)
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
  const foliageMat=new T.MeshBasicMaterial({color:0xf1f0da,alphaTest:.35,toneMapped:false})
  mats.add(foliageMat)
  optionalTexture(options.foliageTextureUrl,texture=>{
    // One photographic atlas; static distant geometry has no actor or shadow update.
    texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping
    foliageMat.map=texture;foliageMat.needsUpdate=true
    if(foliageFallback)foliageFallback.visible=false
    if(foliageCutouts)foliageCutouts.visible=true
    if(foliageContact)foliageContact.visible=true
  })
  function repeatRoad(){
    const repeat=Math.max(1,(routeEnd+34)/3.7)
    asphalt.repeat.set(repeat,2.5);roadTexture?.repeat.set(repeat,2.5)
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
    roadTexture=texture;repeatRoad();lane.map=texture;lane.color.setHex(0xbabdb0);lane.needsUpdate=true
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
      c.fillStyle=bg;c.fillRect(0,0,s,s)
      c.strokeStyle=ink;c.lineWidth=2.2;c.strokeRect(12,12,s-24,s-24)
      c.textAlign='center';c.textBaseline='middle';c.fillStyle=ink
      c.font='700 44px system-ui';c.fillText(text,s/2,s/2,s-40)
      c.fillRect(40,178,s-80,3)
    })
    const mat=standard(0xffffff,.86,0,map);signs.set(key,mat);return mat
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
  scene.add(shadow)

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
      let byG=table.get(piece.m);if(!byG)table.set(piece.m,byG=new Map())
      let batch=byG.get(piece.g);if(!batch)byG.set(piece.g,batch=[])
      batch.push(piece)
    }
    for(const [m,geos] of table)for(const [geo,pieces] of geos){
      const mesh=new T.InstancedMesh(geo.clone(),m,pieces.length)
      for(let i=0;i<pieces.length;i++){
        const x=pieces[i]!;mesh.setMatrixAt(i,makeMatrix(x.p,x.s,x.r))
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
    m.position.set(x,y,z);group.add(m)
  }
  function profile(x:number,z:number,m:T.Material,width:number,verts:readonly [number,number][]){
    const shape=new T.Shape()
    shape.moveTo(verts[0]![0],verts[0]![1])
    for(const a of verts.slice(1))shape.lineTo(...a)
    shape.closePath()
    const g=new T.ExtrudeGeometry(shape,{depth:width,bevelEnabled:false})
    const mesh=new T.Mesh(g,m);mesh.position.set(x,-.005,z-width/2)
    mesh.receiveShadow=true;route.add(mesh)
  }
  type PhotographicTree={x:number;y:number;z:number;h:number;w:number;yaw:number;tile:0|1|2|3}
  function buildPhotographicTrees(trees:PhotographicTree[]){
    if(!trees.length)return undefined
    const position:number[]=[],uv:number[]=[],indices:number[]=[]
    for(const {x,y,z,h,w,yaw,tile} of trees){
      const dx=Math.cos(yaw)*w*.5,dz=-Math.sin(yaw)*w*.5,j=position.length/3
      const u=(tile%2)*.5,v=(tile<2?.5:0)
      // Atlas cells are square with transparent gutters and feet 4% up from bottom.
      position.push(x-dx,y-h*.04,z-dz,x+dx,y-h*.04,z+dz,x+dx,y+h*.96,z+dz,x-dx,y+h*.96,z-dz)
      uv.push(u,v,u+.5,v,u+.5,v+.5,u,v+.5)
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
  function structure(events:readonly DepotRoadEvent[],eventDistance?:(event:DepotRoadEvent)=>number){
    const length=routeEnd+34,left=-12,end=left+length
    repeatRoad()
    concrete.repeat.set(Math.max(1,length/4.6),1)
    plane(route,left+length/2,0,length+12,27,foundation,-.065)
    plane(route,left+length/2,0,length,5.75,lane)
    plane(route,left+length/2,-3.79,length,1.96,slab,.065)
    plane(route,left+length/2,3.88,length,2.02,slab,.044)
    const pieces:Piece[]=[],shadowPieces:Piece[]=[],next=rand(14312)
    const fallback:Piece[]=[],trees:PhotographicTree[]=[]
    p(pieces,curb,[left+length/2,.038,-2.85],[length,.15,.18])
    p(pieces,curb,[left+length/2,.024,2.85],[length,.12,.16])
    for(let x=left;x<end;x+=2.8){
      for(const z of [-3.74,3.78])p(pieces,mortar,[x,.067,z],[.021,.007,1.72])
      p(pieces,white,[x,.006,1.97],[1.11,.006,.052])
      if(x%3<1.5)p(pieces,plum,[x,.008,-2.60],[.74,.009,.088])
    }
    for(let x=left+4,i=0;x<end;x+=7.6,i++){
      const z=-6.6-(i%3)*.9,h=3.45+(i%4)*.42
      if(routeLook==='orchard'&&i%4===1){
        p(pieces,canvasEarth,[x,.08,-5.28],[7.33,.17,2.08])
        p(pieces,curb,[x,.18,-4.31],[7.42,.25,.12])
        p(pieces,paleWood,[x,1.05,-6.54],[7.34,2.08,.15])
        for(const offset of [-2.37,.85]) {
          const tx=x+offset,tz=-5.52,far=offset<0
          trees.push({x:tx,y:.16,z:tz,h:far?3.89:3.49,w:far?3.85:3.62,yaw:far?-.32:-.12,tile:far?0:3})
          p(fallback,walnut,[tx,.77,tz],[.17,1.49,.18],cylinder,[0,0,-.06])
          p(fallback,walnut,[tx-.17,1.21,tz],[.11,.69,.12],cylinder,[0,0,.63])
          p(fallback,walnut,[tx+.18,1.25,tz-.10],[.095,.65,.10],cylinder,[0,0,-.56])
          for(let j=0;j<7;j++){
            const a=j*PI*.786
            p(fallback,j%3===0?foliageSun:foliage,[tx+Math.sin(a)*.62,1.81+(j%3)*.27,tz+Math.cos(a)*.42],
              [.99+next()*.42,.87+next()*.43,.84+next()*.40],canopy,[0,next()*PI,0])
          }
        }
        signboard(route,'ORCHARD',x-.43,1.46,-4.42,1.52,.52,'#e9dfc8','#4a5b44')
        p(pieces,amber,[x+1.8,.31,-3.13],[.16,.54,.16],cylinder)
        continue
      }
      if(routeLook==='harbor'&&i%5===1){
        trees.push({x:x+2.94,y:-.06,z:-11.9,w:5.7,h:5.2,yaw:-.37,tile:1})
      }else if(routeLook==='switchback'&&i%4===0){
        trees.push({x:x+2.8,y:-.06,z:-12.3,w:6.1,h:6.2,yaw:-.24,tile:2})
        trees.push({x:x-1.0,y:-.06,z:-12.65,w:5.5,h:5.5,yaw:-.44,tile:2})
      }
      p(pieces,routeLook==='switchback'&&i%3===2?nearWall:wall,[x,h/2,z],[7.28,h,4.72])
      const front=z+2.37
      p(pieces,nearWall,[x,.15,front],[7.28,.28,.14])
      p(pieces,frame,[x,h-.21,front+.07],[7.35,.28,.16])
      p(pieces,metal,[x,h+.005,z],[7.6,.16,4.98])
      if(i%3!==2){
        p(pieces,blackPaint,[x,1.34,front+.012],[2.42,2.56,.08])
        p(pieces,garage,[x,1.23,front+.076],[2.18,2.27,.052])
        for(let j=0;j<13;j++)p(pieces,frame,[x,.21+j*.17,front+.11],[2.16,.021,.018])
        for(const offset of [-1.17,1.17])p(pieces,rim,[x+offset,1.31,front+.128],[.116,2.56,.11])
        p(shadowPieces,darkSteel,[x,2.72,front+.45],[3.31,.14,.82])
        p(pieces,blackPaint,[x,2.52,front+.123],[2.24,.128,.047])
        p(pieces,amber,[x,2.65,front+.85],[3.28,.044,.04])
        if(i<3||i%4===0)signboard(route,routeLook==='harbor'?'QUAY '+String(i+1).padStart(2,'0'):routeLook==='switchback'?'SUPPLY':'BAY '+String(i+1).padStart(2,'0'),x+1.99,2.15,front+.10,.86,.43)
      }else{
        for(const xoff of [-1.5,-.15,1.17]){
          p(pieces,darkSteel,[x+xoff,2.19,front+.07],[1.16,1.01,.12])
          p(pieces,glass,[x+xoff,2.19,front+.15],[.96,.81,.067])
          p(pieces,rim,[x+xoff,2.19,front+.19],[.037,.84,.02])
        }
        p(pieces,plum,[x+.3,.75,front+.08],[3.45,.78,.12])
      }
      for(const o of [-2.92,2.92]){
        p(pieces,frame,[x+o,h*.55,front+.15],[.13,h*.90,.18],cylinder)
        p(pieces,zinc,[x+o,h-.74,front+.26],[.36,.2,.19])
        p(pieces,amber,[x+o*.68,.34,-3.19],[.16,.58,.16],cylinder)
        p(pieces,warnDark,[x+o*.68,.49,-3.19],[.167,.094,.167],cylinder)
      }
      if(i%3===0){
        const ox=x+2.85, oz=-3.68
        p(pieces,mortar,[ox,.105,oz],[.95,.19,.72])
        for(let j=0;j<4;j++)p(pieces,carton,[ox+(j%2===0?-.21:.21),.37+Math.floor(j/2)*.34,oz],[.395,.333,.61])
        for(const dx of [-.21,.21])p(pieces,tape,[ox+dx,.879,oz],[.05,.015,.61])
      }else if(i%3===1){
        p(pieces,planter,[x+2.86,.40,-3.72],[.62,.53,.53],cylinder)
        for(let j=0;j<6;j++)p(pieces,planter,[x+2.86+(next()-.5)*.55,.76+next()*.28,-3.72+(next()-.5)*.4],[.23,.42,.27],sphere,[0,next()*PI,next()-.5])
      }
      if(i%3===0){
        p(pieces,darkSteel,[x-3.15,1.72,-3.13],[.105,3.22,.105],cylinder)
        p(pieces,darkSteel,[x-3.15,3.26,-2.81],[.107,.11,.68])
        p(pieces,rim,[x-3.15,3.21,-2.48],[.31,.10,.31])
      }
    }
    for(const ev of events) {
      const x=finite(eventDistance?.(ev)??ev.time*4)
      if(ev.kind==='bump'){
        profile(x,0,velvet,4.63,[[-.46,0],[-.29,.045],[-.105,.118],[.105,.118],[.29,.045],[.46,0]])
        for(let i=-4;i<=4;i++)p(pieces,paint,[x,.119,i*.48],[.22,.011,.25])
      }else if(ev.kind==='pothole'){
        p(pieces,blackPaint,[x,.009,0],[1.92,.93,1],flat,[-PI/2,0,-.14])
        p(pieces,mortar,[x+.25,.015,-.08],[1.11,.49,1],flat,[-PI/2,0,-.21])
        for(let i=0;i<9;i++)p(pieces,curb,[x+(next()-.5)*1.25,.016,(next()-.5)*.53],[.07+next()*.10,.012,.045],box,[0,next()*PI,0])
        for(const z of [-1.03,1.03])p(pieces,paint,[x-.37,.013,z],[.56,.019,.065],box,[0,z>0?.58:-.58,0])
      }else if(ev.kind==='brake'){
        for(let i=-4;i<=4;i++)p(pieces,white,[x-.17,.009,i*.48],[.14,.012,.35])
        for(const z of [-1.88,1.88])p(pieces,paint,[x+.17,.009,z],[.47,.012,.10])
      }else{
        profile(x,0,garage,4.71,[[-1.1,0],[-.32,.086],[.25,.17],[1.10,0]])
        for(let i=-4;i<=4;i++)p(pieces,paint,[x+.25,.172,i*.48],[.11,.008,.22])
      }
      p(pieces,frame,[x,.49,-3.02],[.065,.91,.065],cylinder)
      signboard(route,ev.kind.toUpperCase(),x,.88,-2.98,.56,.34,ev.kind==='brake'?'#fff1d9':'#2d3131',ev.kind==='brake'?'#9c3c30':'#e6b650')
    }
    const endX=routeEnd
    for(let i=-4;i<=4;i++)for(let j=0;j<2;j++)if((i+j)%2===0)
      p(pieces,white,[endX-.12+j*.21,.012,i*.49],[.21,.012,.49])
    for(const z of [-2.45,2.45])p(pieces,frame,[endX,1.54,z],[.105,3.08,.105])
    p(pieces,frame,[endX,3.07,0],[.16,.16,5.08])
    signboard(route,'DELIVERY',endX,2.74,-1.48,1.79,.50,'#f3efd3','#33494b')
    instances(route,pieces)
    instances(route,shadowPieces,true)
    foliageFallback=undefined;foliageCutouts=undefined;foliageContact=undefined
    if(fallback.length){
      foliageFallback=new T.Group()
      foliageFallback.visible=!foliageMat.map
      instances(foliageFallback,fallback)
      route.add(foliageFallback)
    }
    if(options.foliageTextureUrl){
      foliageCutouts=buildPhotographicTrees(trees)
      if(foliageCutouts)route.add(foliageCutouts)
      if(routeLook==='orchard'&&trees.length){
        const contacts=new T.InstancedMesh(new T.PlaneGeometry(1,1),foliageContactMat,trees.length*2)
        for(let i=0;i<trees.length;i++){
          const {x,z}=trees[i]!
          contacts.setMatrixAt(i*2,makeMatrix([x+.045,.167,z],[.63,.35,1],[-PI/2,0,0]))
          contacts.setMatrixAt(i*2+1,makeMatrix([x+.25,.167,z-.07],[1.61,.55,1],[-PI/2,0,.14]))
        }
        contacts.computeBoundingSphere();contacts.visible=!!foliageMat.map
        foliageContact=contacts;route.add(contacts)
      }
    }
  }

  function buildCart(length:number){
    const list:Piece[]=[]
    p(list,cartBody,[0,.383,0],[length,.11,1.24],round)
    p(list,deckMat,[0,.445,0],[length-.12,.068,1.105],round)
    for(const z of [-.617,.617]){
      p(list,cartRail,[0,.5,z],[length+.035,.077,.058],round)
      p(list,darkSteel,[0,.30,z],[length-.10,.063,.059])
      for(let k=0;k<columnCount;k++){
        const x=(k+.5-columnCount/2)*cell
        p(list,cartRail,[x,.493,z],[.026,.015,.046])
      }
    }
    for(const x of [-length*.5,length*.5]){
      p(list,cartRail,[x,.473,0],[.075,.077,1.25],round)
      p(list,amber,[x*.98,.381,.627],[.16,.076,.027])
    }
    const rear=-length/2+.08
    for(const z of [-.423,.423]) {
      p(list,cartRail,[rear,.752,z],[.060,.49,.060],cylinder,[0,0,-.15])
      p(list,cartBody,[rear-.044,.936,z],[.084,.12,.084],round)
    }
    p(list,cartRail,[rear-.07,1.01,0],[.063,.063,.954],round)
    p(list,rubber,[rear-.075,1.012,0],[.087,.095,.66],round)
    for(const z of [-.518,.518])p(list,rim,[0,.255,z],[length*.81,.046,.048])
    merge(cart,list,true)
    wheels=[]
    for(const x of [-length*.35,length*.35])for(const z of [-.585,.585]){
      const wheel=new T.Group(),layers:Piece[]=[]
      wheel.position.set(x,.166,z)
      p(layers,rubber,[0,0,0],[.332,.126,.332],tire,[PI/2,0,0])
      p(layers,metal,[0,0,0],[.231,.136,.231],cylinder,[PI/2,0,0])
      p(layers,zinc,[0,0,0],[.105,.157,.105],cylinder,[PI/2,0,0])
      for(let k=0;k<6;k++){
        const a=k/6*PI*2;const sx=Math.cos(a),sy=Math.sin(a)
        for(const side of [-1,1])p(layers,darkSteel,[sx*.087,sy*.087,side*.072],[.018,.022,.012],box)
      }
      merge(wheel,layers,true,true,1);wheels.push(wheel);cart.add(wheel)
    }
    cargoRoot=new T.Group()
    cart.add(cargoRoot)
    ghost=new T.InstancedMesh(box.clone(),ghostMaterial,48)
    ghost.count=0;ghost.visible=false;ghost.frustumCulled=false;ghost.renderOrder=6;cart.add(ghost)
  }
  function shape(spec:DepotCargoSpec){
    const w=Math.max(1,...spec.cells.map(q=>q.x+1)),h=Math.max(1,...spec.cells.map(q=>q.y+1))
    return {w,h}
  }
  function createCargo(spec:DepotCargoSpec){
    const {w,h}=shape(spec), group=new T.Group(),list:Piece[]=[]
    const W=w*cell*.94,H=h*cell*.94,D=clamp(.60+w*.02,.61,.79)
    const key=(spec.id+' '+spec.name).toLowerCase()
    const add=(m:T.Material,pos:V3,s:V3,g:T.BufferGeometry=round,r:V3=ZERO)=>
      p(list,m,[pos[0]*W,pos[1]*H,pos[2]*D],[s[0]*W,s[1]*H,s[2]*D],g,r)
    if(/apple/.test(key)){
      add(paleWood,[0,-.38,0],[1,.24,.91],paperBox)
      for(const z of [-.44,.44]){
        for(const y of [-.28,-.074,.135])add(redWood,[0,y,z],[1,.156,.078],paperBox)
        for(const x of [-.453,.453])add(paleWood,[x,-.10,z],[.07,.67,.105],paperBox)
      }
      for(const x of [-.475,.475])add(redWood,[x,-.095,0],[.053,.63,.91],paperBox)
      for(let i=0;i<4;i++)for(const z of [-.18,.17]){
        const x=(i-1.5)*.206,y=.23+((i*7+(z>0?1:0))%3)*.038
        add(i%3===0?plumSkin:i%3===1?redSkin:yellowSkin,[x,y,z],[.206,.57,.29],leaves,[0,i*.21,i*.12-.17])
        if(i%2===0)add(darkMud,[x,y+.27,z],[.023,.085,.021],box,[0,0,.21])
      }
    }else if(/tool/.test(key)){
      add(tool,[0,-.115,0],[1,.77,.90],paperBox)
      add(toolDark,[0,.233,0],[1,.114,.92],paperBox)
      for(const x of [-.32,.32]){
        add(rim,[x,.150,.472],[.116,.22,.055],paperBox)
        add(darkSteel,[x,.149,.502],[.056,.084,.017],box)
      }
      add(toolDark,[0,.417,0],[.48,.106,.156],round)
      for(const x of [-.194,.194])add(toolDark,[x,.344,0],[.078,.18,.12],round)
      for(const x of [-.446,.446])add(darkSteel,[x,-.403,.463],[.062,.115,.047],box)
    }else if(/crock|stoneware/.test(key)){
      add(pot,[0,-.176,0],[.84,.63,.81],sphere)
      add(pot,[0,-.014,0],[.76,.57,.74],cylinder)
      add(glaze,[0,.233,0],[.82,.085,.80],cylinder)
      add(glaze,[0,.312,0],[.80,.205,.79],sphere)
      add(pot,[0,.446,0],[.228,.106,.25],cylinder)
      for(const x of [-.387,.387])add(glaze,[x,.077,0],[.21,.35,.205],torus,[0,x>0?.48:-.48,0])
      for(const y of [-.32,-.25])add(glaze,[0,y,0],[.82,.031,.80],cylinder)
    }else if(/flower/.test(key)){
      add(pot,[0,-.268,0],[1,.464,.90],paperBox)
      add(glaze,[0,-.055,0],[1,.088,.97],paperBox)
      add(darkMud,[0,-.022,0],[.93,.045,.82],paperBox)
      const stalks=[[-.34,.19,-.26],[-.139,.295,.02],[-.374,.31,.17],[-.202,.209,-.16],[.065,-.01,-.20],[.29,-.011,.08]]
      for(let i=0;i<stalks.length;i++){
        const [x,y,z]=stalks[i]!
        if(y>0)add(foliage,[x,y*.53,z],[.027,y,.021],cylinder,[0,0,i%2?.18:-.30])
        add(foliageSun,[x,y*.6+.012,z],[.16,.125,.23],leaves,[0,0,i*.46])
        const petal=i%3===0?flower:i%3===1?flowerCream:flowerRed
        add(petal,[x,y+.076,z],[.226,.137,.215],leaves)
        add(yellowSkin,[x,y+.093,z+.074],[.073,.055,.066],sphere)
      }
    }else if(/lantern/.test(key)){
      add(iron,[0,-.354,0],[1,.285,.87],paperBox)
      add(brass,[0,-.294,0],[.89,.076,.87],paperBox)
      add(lanternGlass,[0,-.019,0],[.39,.453,.49],cylinder)
      for(const sx of [-1,1])for(const sz of [-1,1])
        add(iron,[sx*.197,-.048,sz*.218],[.036,.485,.036],box)
      add(brass,[0,.202,0],[.50,.075,.63],cylinder)
      add(iron,[0,.330,0],[.28,.333,.37],torus)
    }else if(/rope/.test(key)){
      add(canvasEarth,[0,-.366,0],[.96,.24,.87],round)
      for(let i=0;i<5;i++)add(hemp,[0,-.25+i*.141,0],[.97-i*.032,.12,.86-i*.022],torus,[PI/2,0,.24*i])
      add(hemp,[.14,.347,.216],[.46,.21,.31],torus,[.8,-.1,.34])
    }else if(/chest/.test(key)){
      add(iron,[0,-.278,0],[1,.441,.88],paperBox)
      add(toolDark,[-.324,.091,0],[.338,.699,.861],paperBox)
      add(iron,[-.324,.408,0],[.352,.144,.888],paperBox)
      for(const x of [-.33,.30])add(brass,[x,-.237,.465],[.083,.22,.067],paperBox)
    }else if(/clock/.test(key)){
      add(walnut,[0,-.36,0],[.997,.267,.85],paperBox)
      add(walnut,[0,.038,0],[.85,.88,.72],round)
      add(brass,[0,.093,.385],[.65,.57,.038],cylinder,[PI/2,0,0])
      add(crateLabel,[0,.093,.416],[.548,.521,.028],cylinder,[PI/2,0,0])
      for(let i=0;i<12;i++){
        const a=i/12*PI*2
        add(walnut,[Math.cos(a)*.216,.093+Math.sin(a)*.21,.444],[.021,.034,.017],box,[0,0,a-PI/2])
      }
      add(iron,[.043,.143,.46],[.022,.162,.02],box,[0,0,-.77])
      add(iron,[-.037,.071,.461],[.022,.117,.021],box,[0,0,1.07])
    }else if(/jars|jam/.test(key)){
      add(paleWood,[0,-.371,0],[1,.242,.86],paperBox)
      for(const x of [-.30,0,.30]){
        add(jam,[x,-.012,0],[.252,.70,.50],cylinder)
        add(white,[x,.105,.261],[.168,.32,.023],paperBox)
        add(brass,[x,.379,0],[.267,.138,.53],cylinder)
      }
    }else if(/linen/.test(key)){
      add(cloth,[0,-.085,0],[1,.829,.80],round)
      add(foliageSun,[0,.199,0],[.913,.073,.825],round)
      for(const x of [-.20,.20])add(white,[x,.277,0],[.238,.401,.11],torus)
    }else if(/egg/.test(key)){
      add(carton,[0,-.213,0],[1,.57,1],paperBox)
      add(pulp,[0,.088,0],[.97,.09,.98],box)
      for(let i=0;i<3;i++)for(const z of [-.20,.20]){
        const x=(i-1)*.29
        add(carton,[x,.143,z],[.263,.16,.38],sphere)
        add(egg,[x,.30,z],[.225,.342,.31],sphere,[0,0,(i-1)*.15])
      }
      add(white,[.148,-.18,.502],[.52,.27,.025],box)
      add(plum,[.148,-.20,.518],[.40,.037,.013],box)
    }else if(/water|jug|milk|bottle/.test(key)){
      const isMilk=key.includes('milk'),body=isMilk?milk:blue,edge=isMilk?milkEdge:blueRing
      add(body,[0,-.10,0],[.74,.74,.74],cylinder)
      add(body,[0,.245,0],[.71,.26,.73],sphere)
      for(const y of [-.38,-.18,.07,.21])add(edge,[0,y,0],[.751,.031,.752],cylinder)
      add(edge,[0,.345,0],[.30,.17,.31],cylinder)
      add(isMilk?blue:crateLabel,[0,.453,0],[.32,.092,.35],cylinder)
      add(edge,[.34,.16,0],[.38,.49,.19],torus)
      add(isMilk?blue:crateLabel,[0,.02,.369],[.43,.18,.045],box)
      add(crateLabel,[0,.04,.394],[.26,.041,.012],box)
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
    merge(group,list,true)
    const indicator=new T.Mesh(new T.BoxGeometry(W*.70,.018,D*.022),damage)
    indicator.position.set(0,0,D*.508);indicator.rotation.z=.31;indicator.visible=false
    group.add(indicator);cargoRoot.add(group)
    cargoNodes.set(spec.id,{group,w,h,spec:key,broken:indicator})
  }

  function setScenario(s:DepotScenario,eventDistance?:(event:DepotRoadEvent)=>number){
    if(dead)return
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
    for(const spec of s.cargo)createCargo(spec)
    shadow.scale.set(columnCount*cell+.37,1.55,1)
    primed=false
  }

  function resize(){
    if(dead)return false
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
    const pr=Math.min(window.devicePixelRatio||1,quality==='low'||w<550?1:1.45)
    renderer.shadowMap.enabled=quality==='balanced'&&w>=550
    hemi.intensity=renderer.shadowMap.enabled?1.03:1.27
    if(w===cssWidth&&h===cssHeight&&pixelRatio===pr)return false
    cssWidth=w;cssHeight=h;pixelRatio=pr;renderer.setDrawingBufferSize(w,h,pr)
    camera.aspect=w/h
    camera.fov=camera.aspect<.79?57:camera.aspect<1.16?52:43
    compose()
    primed=false;return true
  }
  function compose(){
    const portrait=camera.aspect<.79
    camera.clearViewOffset()
    camera.position.set(portrait?-1.65:-2.9,portrait?4.40:3.56,portrait?7.25:6.38)
    camera.lookAt(CAM_TARGET.set(portrait?.82:1.16,portrait?.84:.62,0))
    camera.updateMatrixWorld()
    const center=COMPOSE_POINT.set(0,.98,0).project(camera)
    const x=mode==='load'?(portrait?0:cssHeight<420?.48:.34):-.12
    const y=mode==='load'?(portrait?cssWidth<355?.64:.45:-.12):-.20
    camera.setViewOffset(cssWidth,cssHeight,(center.x-x)*cssWidth*.5,(y-center.y)*cssHeight*.5,cssWidth,cssHeight)
    camera.updateProjectionMatrix()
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
  function render(frame:DepotFrame,dt=1/60){
    if(dead)return
    resize()
    const x=finite(frame.cart.distance),shift=clamp(finite(frame.cart.shove)*.035,-.12,.12)
    cart.position.set(x+shift,clamp(finite(frame.cart.y),-.08,1.7),0)
    cart.rotation.z=clamp(finite(frame.cart.tilt),-.49,.49)
    shadow.position.x=x
    shadow.material.opacity=clamp(.64-cart.position.y*.37,.22,.68)
    for(const wheel of wheels)wheel.rotation.z=-x/.166
    for(const node of cargoNodes.values())node.group.visible=false
    for(const pose of frame.cargo){
      const v=cargoNodes.get(pose.id);if(!v)continue
      const odd=pose.turn%2===1,w=odd?v.h:v.w,h=odd?v.w:v.h
      v.group.visible=Math.abs(finite(pose.x))<columnCount+5&&finite(pose.y)>-3
      v.group.position.set((finite(pose.x)+w/2-columnCount/2)*cell,
        DECK+(finite(pose.y)+h/2)*cell,pose.fallen?.032:0)
      v.group.rotation.z=-pose.turn*PI*.5+clamp(finite(pose.tilt),-1.6,1.6)
      v.broken.visible=!!pose.broken
    }
    const portrait=camera.aspect<.79, targetX=x+(portrait?.82:1.16)
    const cameraX=x-(portrait?1.65:2.9)
    const cameraY=portrait?4.40:3.56
    const cameraZ=portrait?7.25:6.38
    const targetY=portrait?.84:.62
    const blend=!primed||Math.abs(camX-cameraX)>6||reduced?1:1-Math.exp(-13*clamp(dt,0,.1))
    camX+=(cameraX-camX)*blend;camY+=(cameraY-camY)*blend;camZ+=(cameraZ-camZ)*blend
    aimX+=(targetX-aimX)*blend;aimY+=(targetY-aimY)*blend;primed=true
    camera.position.set(camX,camY,camZ)
    camera.lookAt(CAM_TARGET.set(aimX,aimY,0))
    sun.position.set(x-5.8,6.4,3.3)
    sun.target.position.set(x+1.6,0,0)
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
    finish(route);finish(cart);shadow.geometry.dispose()
    for(const g of bases)g.dispose()
    for(const m of mats)m.dispose()
    for(const t of texs)t.dispose()
    sun.shadow.dispose()
    renderer.dispose()
  }
  setScenario({board:{columns:6,rows:6},cargo:[],road:[],duration:8})
  resize()
  return {setScenario,render,resize,stats,dispose,setQuality,setReducedMotion,setMode,setGhost,pickLoad}
}
