type Cue='place'|'rotate'|'invalid'|'dispatch'|'bump'|'break'|'success'|'result'
export function createDispatchAudio(){
  let context:AudioContext|undefined
  let grit:AudioBuffer|undefined
  let enabled=true
  function unlock(){
    if(!enabled)return
    try {
      context??=new AudioContext()
      if(context.state==='suspended')void context.resume().catch(()=>{})
    }catch{}
  }
  function cue(name:Cue, detail:{kind?:string; strength?:number; rear?:boolean; cargo?:string; reason?:string}={}){
    const ctx=context
    if(!enabled||!ctx||ctx.state!=='running')return
    const t=ctx.currentTime
    const tone=(frequency:number,end:number,duration:number,level:number,wave:OscillatorType='sine',at=t)=>{
      const oscillator=ctx.createOscillator(),gain=ctx.createGain()
      oscillator.type=wave
      oscillator.frequency.setValueAtTime(frequency,at)
      oscillator.frequency.exponentialRampToValueAtTime(end,at+duration)
      gain.gain.setValueAtTime(.0001,at)
      gain.gain.exponentialRampToValueAtTime(level,at+.008)
      gain.gain.exponentialRampToValueAtTime(.0001,at+duration)
      oscillator.connect(gain).connect(ctx.destination);oscillator.start(at);oscillator.stop(at+duration+.02)
    }
    const noise=(duration:number,filter:number,level:number)=>{
      if(!grit){
        const size=Math.floor(ctx.sampleRate*.25)
        grit=ctx.createBuffer(1,size,ctx.sampleRate)
        const data=grit.getChannelData(0)
        let r=72852
        for(let n=0;n<size;n++){r=(Math.imul(r,1664525)+1013904223)>>>0;data[n]=(r/4294967295)*2-1}
      }
      const sample=ctx.createBufferSource(),cutoff=ctx.createBiquadFilter(),gain=ctx.createGain()
      cutoff.type='lowpass';cutoff.frequency.value=filter;sample.buffer=grit
      gain.gain.setValueAtTime(level,t);gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
      sample.connect(cutoff).connect(gain).connect(ctx.destination);sample.start(t);sample.stop(t+duration)
    }
    if(name==='place'){tone(130,64,.075,.095,'triangle');noise(.052,1100,.047)}
    if(name==='rotate')tone(345,245,.06,.036,'triangle')
    if(name==='invalid')tone(125,76,.115,.04,'triangle')
    if(name==='dispatch'){tone(213,292,.099,.043,'triangle');tone(331,440,.12,.025,'triangle',t+.078)}
    if(name==='bump'){
      const force=Math.max(.65,Math.min(1.45,detail.strength??1))*(detail.rear?.66:1)
      if(detail.kind==='brake'){noise(.21,740,.064*force);tone(157,68,.18,.045*force,'triangle')}
      else if(detail.kind==='pothole'){tone(84,34,.145,.12*force);noise(.11,580,.091*force)}
      else if(detail.kind==='hill'){tone(85,47,.17,.061*force);noise(.18,470,.068*force)}
      else {tone(106,52,.135,.10*force);noise(.143,520,.076*force)}
    }
    if(name==='break'){
      const item=detail.cargo??''
      const soft=/rope|linens|flowers/.test(item),glass=/lantern|jars|clock/.test(item)
      const metal=/toolbox|chest/.test(item), egg=item==='eggs'
      if(glass){noise(.205,5700,.085);tone(1720,880,.105,.022,'triangle');tone(2360,1390,.085,.012,'sine',t+.045)}
      else if(metal){noise(.13,3300,.067);tone(710,418,.18,.034,'triangle');tone(145,73,.12,.077)}
      else if(egg){noise(.075,3650,.081);tone(133,63,.083,.062,'triangle')}
      else if(item==='crock'){noise(.18,3250,.093);tone(410,262,.095,.061,'triangle')}
      else if(soft){noise(.125,1450,.064);tone(120,56,.105,.045)}
      else {noise(.14,2150,.079);tone(172,82,.11,.051,'triangle')}
      if(detail.reason==='slid off')tone(84,42,.16,.059,'sine',t+.13)
    }
    if(name==='result')tone(360,255,.145,.025,'triangle')
    if(name==='success'){
      tone(392,380,.18,.037,'triangle');tone(523,517,.20,.035,'triangle',t+.09);tone(659,651,.24,.028,'triangle',t+.17)
    }
  }
  return {unlock,cue,setEnabled(value:boolean){enabled=value}}
}
