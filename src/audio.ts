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
  function cue(name:Cue){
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
    if(name==='bump'){tone(102,51,.16,.09);noise(.17,350,.07)}
    if(name==='break'){noise(.14,2900,.085);tone(179,103,.08,.03,'triangle')}
    if(name==='result')tone(360,255,.145,.025,'triangle')
    if(name==='success'){
      tone(392,380,.18,.037,'triangle');tone(523,517,.20,.035,'triangle',t+.09);tone(659,651,.24,.028,'triangle',t+.17)
    }
  }
  return {unlock,cue,setEnabled(value:boolean){enabled=value}}
}
