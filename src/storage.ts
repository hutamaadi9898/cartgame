type Prefs={mute:boolean;reduced:boolean;quality:'balanced'|'low'}
type Envelope={v:1;prefs:Prefs;records:Record<string,number>}
const defaults=():Envelope=>({v:1,prefs:{mute:false,reduced:false,quality:'balanced'},records:{}})
const key='last-bump:data:1'

export function createLocalDispatch(){
  let state=defaults()
  try{
    const parsed=JSON.parse(window.localStorage.getItem(key)??'null') as Partial<Envelope>|null
    if(parsed?.v===1){
      state.prefs={mute:parsed.prefs?.mute===true,reduced:parsed.prefs?.reduced===true,quality:parsed.prefs?.quality==='low'?'low':'balanced'}
      for(const [route,value] of Object.entries(parsed.records??{}).slice(0,180)){
        if(/^[a-zA-Z0-9-:_]{1,90}$/.test(route)&&typeof value==='number'&&Number.isFinite(value)&&value>=0)state.records[route]=value
      }
    }
  }catch{}
  function persist(){try{window.localStorage.setItem(key,JSON.stringify(state))}catch{}}
  return {
    get prefs(){return {...state.prefs}},
    setPrefs(prefs:Partial<Prefs>){state.prefs={...state.prefs,...prefs};persist()},
    best(id:string){return state.records[id]??null},
    record(id:string,score:number){
      if(state.records[id]!==undefined&&score<=state.records[id])return false
      const entries=Object.entries(state.records).filter(([route])=>route!==id).slice(-179)
      state.records=Object.fromEntries([...entries,[id,score]])
      persist();return true
    }
  }
}
