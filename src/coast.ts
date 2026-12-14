import * as T from 'three'

export type Coast = 'orchard'|'harbor'|'switchback'

// One original photograph-style atlas. Draw the selected horizon at infinity:
// no geometry carries it through the foreground, and screen rotation never
// reprojects a neighbouring strip. Each crop uses its own eye line and focal point.
export function coastBackdrop(){
  const span = new T.Vector4()
  const material = new T.ShaderMaterial({
    uniforms:{pano:{value:null},crop:{value:span},row:{value:0}},
    fog:false,toneMapped:false,depthWrite:false,
    vertexShader:`
      varying vec2 sheet;
      void main() {
        sheet = vec2(uv.x,1.0 - uv.y);
        gl_Position = vec4(position.xy,1.0,1.0);
      }`,
    fragmentShader:`
      uniform sampler2D pano;
      uniform vec4 crop;
      uniform float row;
      varying vec2 sheet;
      void main() {
        vec2 local = clamp(crop.xy + sheet * crop.zw,vec2(0.005,0.016),vec2(0.995,0.984));
        gl_FragColor = texture2D(pano,vec2(local.x,1.0 - (local.y+row)/3.0));
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material)
  mesh.frustumCulled=false
  // Opaque foreground is written first, so only sky and water pixels need shading.
  mesh.renderOrder=20
  mesh.visible=false
  let start=0,drift=0
  const l=new T.Vector3(), r=new T.Vector3()
  return {
    mesh,
    load(texture:T.Texture){
      texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping
      material.uniforms.pano.value=texture;mesh.visible=true
    },
    compose(camera:T.PerspectiveCamera,coast:Coast){
      const index=coast==='orchard'?0:coast==='harbor'?1:2
      material.uniforms.row.value=index
      // Project the verge to the screen, including asymmetric packing offsets.
      l.set(camera.position.x,.09,-4.35).project(camera)
      r.set(camera.position.x+9,.09,-4.35).project(camera)
      const slope=(r.y-l.y)/(r.x-l.x)
      const edge=(1-l.y+(1+l.x)*slope)*.5
      const bottom=index===1?.95:.962
      const height=Math.max(.17,edge/(bottom-.19),camera.aspect/3.84)
      const width=Math.min(.954,camera.aspect/(height*4))
      const focal=index===0?.464:index===1?.592:.66
      start=T.MathUtils.clamp(focal-width*.57,.007,.993-width)
      drift=Math.min(.23,.994-width-start)
      span.set(start,Math.max(.02,bottom-edge/height),width,1/height)
    },
    travel(progress:number){span.x=start+drift*T.MathUtils.clamp(progress,0,1)},
  }
}

// A worn loading lane, not a painted-on road: asphalt albedo and directional
// lighting come from the road below. A single overlay adds markings, runoff,
// rubber tracks and broken aggregate. Both edges tile exactly along travel.
export function laneWear(){
  const surface=document.createElement('canvas')
  const w=1536,h=512
  surface.width=w;surface.height=h
  const c=surface.getContext('2d')!
  let seed=5289
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const band=(y:number,r:number,color:string)=>{
    const gradient=c.createLinearGradient(0,y-r,0,y+r)
    gradient.addColorStop(0,'rgba(19,19,16,0)')
    gradient.addColorStop(.5,color);gradient.addColorStop(1,'rgba(19,19,16,0)')
    c.fillStyle=gradient;c.fillRect(0,y-r,w,r*2)
  }
  for(const y of [0,h])band(y,62,'rgba(35,23,15,.34)')
  for(const y of [191,317])band(y,27,'rgba(21,24,23,.18)')
  for(const y of [12,500])band(y,16,'rgba(56,42,28,.38)')
  for(let i=0;i<180;i++){
    const x=20+random()*(w-40),y=random()*h,r=9+random()*49
    const stain=c.createRadialGradient(x,y,0,x,y,r)
    stain.addColorStop(0,i%4?'rgba(57,40,24,.14)':'rgba(193,169,128,.075)')
    stain.addColorStop(1,'rgba(90,77,66,0)')
    c.fillStyle=stain;c.fillRect(x-r,y-r,r*2,r*2)
  }
  for(let i=0;i<17;i++){
    let x=40+random()*(w-80),y=random()*h,a=random()*6.28
    c.beginPath();c.moveTo(x,y)
    for(let j=0;j<9+random()*17;j++){
      a+=(random()-.52)*1.5
      x+=Math.cos(a)*(2+random()*11);y+=Math.sin(a)*(2+random()*11)
      c.lineTo(x,y)
      if(random()<.20){
        c.lineTo(x+Math.sin(a)*18,y+Math.cos(a)*14);c.moveTo(x,y)
      }
    }
    c.lineWidth=3.7;c.strokeStyle='#302c261f';c.stroke()
    c.lineWidth=.82;c.strokeStyle='#1819139a';c.stroke()
  }
  c.fillStyle='#f7bb50bd';c.fillRect(0,47,w,8)
  c.fillStyle='#fff7d9ab'
  for(let x=30;x<w;x+=384)c.fillRect(x,432,184,8)
  // Eroded paint keeps hard geometry reserved for obstacles.
  c.globalCompositeOperation='destination-out'
  for(const y of [47,432])for(let i=0;i<1550;i++){
    c.fillStyle=random()<.25?'#000':'#0007';c.fillRect(random()*w,y-2+random()*12,random()*5,.25+random()*2)
  }
  c.globalCompositeOperation='source-over'
  for(let i=0;i<2550;i++){
    const y=random()**2*51
    c.fillStyle=i%3?'#241d19a1':'#d2bd8f74'
    c.fillRect(random()*w,i%2?y:h-y,.6+random()*3,.6+random()*1.4)
  }
  const texture=new T.CanvasTexture(surface)
  texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=T.RepeatWrapping;texture.anisotropy=2
  return texture
}
