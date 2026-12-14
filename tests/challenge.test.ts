import {describe,expect,it,vi} from 'vitest'
import {applyRescueEdit,challengeURL,changedCargo,decodeChallenge,encodeChallenge,isSingleCargoEdit,readChallengeURL,
  rescueResponse,rescueResultText,shareChallenge,validateChallengeLayout,type ChallengePlacement,type RescueChallenge} from '../src/challenge'

const setup:RescueChallenge={scenarioId:'daily-2026-12-14',placements:[
  {id:'water_jug',x:Math.PI,y:-0,turn:0},
  {id:'eggs',x:-2.002113123916626,y:.31,turn:1},
  {id:'orange-box',x:0,y:1.12,turn:2}
]}
const moved:ChallengePlacement={id:'eggs',x:-1.7,y:.31,turn:3}
const pack=(payload:unknown)=>{
  const body=btoa(JSON.stringify(payload)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
  let crc=~0
  for(const ch of body){
    crc^=ch.charCodeAt(0)
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  return `1.${body}.${(~crc>>>0).toString(16).padStart(8,'0')}`
}

describe('portable Last Bump challenge links',()=>{
  it('preserves exact IEEE coordinates, cargo order and historical daily identity',()=>{
    const code=encodeChallenge(setup),parsed=decodeChallenge(code)
    expect(code).toMatch(/^1\.[-_A-Za-z0-9]+\.[0-9a-f]{8}$/)
    expect(decodeChallenge(code.slice(0,2)+(code[2]==='A'?'B':'A')+code.slice(3))).toBeNull()
    expect(code.length).toBeLessThan(300)
    expect(parsed).toEqual(setup)
    expect(Object.is(parsed!.placements[0]!.y,-0)).toBe(true)
    expect(Object.isFrozen(parsed!.placements)).toBe(true)
    expect(Object.isFrozen(parsed!.placements[0]!)).toBe(true)
    expect(encodeChallenge(parsed!)).toBe(code)
    expect(decodeChallenge(encodeChallenge({...setup,scenarioId:'daily',date:'2024-02-29'}))?.date).toBe('2024-02-29')
  })

  it('keeps the deployment subpath but removes tracking, fragments and duplicated rescue data',()=>{
    const share=challengeURL('https://example.com/cartgame/play/?private=ignored&rescue=stale#pause',setup)
    const url=new URL(share)
    expect(url.origin+url.pathname).toBe('https://example.com/cartgame/play/')
    expect([...url.searchParams.keys()]).toEqual(['rescue'])
    expect(url.hash).toBe('')
    expect(readChallengeURL(url)).toEqual({status:'valid',challenge:setup})
    expect(readChallengeURL(new URL('https://example.com/cartgame/'))).toEqual({status:'none'})
    expect(readChallengeURL(share+'&rescue='+url.searchParams.get('rescue'))).toEqual({status:'invalid'})
    expect(readChallengeURL('https://example.com/?rescue=')).toEqual({status:'invalid'})
    expect(readChallengeURL('javascript:alert(0)')).toEqual({status:'invalid'})
    expect(()=>challengeURL('https://me:secret@example.com',setup)).toThrow()
  })

  it('rejects corrupted, oversized, duplicate, spoofed daily and malformed placements',()=>{
    const part=[['egg',0,0,2]]
    for(const invalid of [
      '', '1.', '1.=', '1. a', '1.A', '1.'+'V'.repeat(2048), '2.'+encodeChallenge(setup).slice(2),
      pack(['orchard',null,[]]),pack(['orchard',null,[...part,...part]]),
      pack(['orchard',null,[['a',0,0,4]]]),pack(['orchard',null,[['a',0,0]]]),
      pack(['orchard',null,[['a',0,0,0,'extra']]]),pack(['orchard',null,[['<a>',0,0,1]]]),
      pack(['orchard',null,[['a','2',0,3]]]),pack(['orchard',null,[['a',999999,0,3]]]),
      pack(['orchard',null,part,['different',1,0,3]]),pack(['orchard',null,part,part[0]]),
      pack(['daily',null,part]),pack(['daily','2026-02-30',part]),pack(['daily-2026-02-30',null,part]),
      pack(['daily-2026-12-14','2026-12-15',part]),pack(['orchard',null,part,undefined]),
      pack(['orchard',null,Array.from({length:13},(_,i)=>[`a${i}`,0,0,0])])
    ])expect(decodeChallenge(invalid),invalid.slice(0,70)).toBeNull()
    expect(()=>encodeChallenge({...setup,attempt:{...moved,y:Infinity}})).toThrow()
  })

  it('can share a response with exactly one changed item, no trusted score fields',()=>{
    const after=applyRescueEdit(setup.placements,setup.placements,moved)!
    const response=rescueResponse(setup,after)!
    expect(response.attempt).toEqual(moved)
    const decoded=decodeChallenge(encodeChallenge(response))!
    expect(decoded).toEqual({...setup,attempt:moved})
    expect(validateChallengeLayout(decoded,'valid',(_s,p)=>p.every(c=>Math.abs(c.x)<4))).toBe(true)
    expect(validateChallengeLayout(decoded,'rejected',(_s,p)=>p[1]!.x!==moved.x)).toBe(false)
    expect(rescueResponse(setup,setup.placements)).toBeNull()
    expect(rescueResultText({delivered:3,total:6,baselineDelivered:2,improved:true})).toContain('3/6 cargo delivered (before: 2/6)')
  })

  it('locks edits to one cargo identity and can release it by restoring the exact original',()=>{
    const before=setup.placements,first=applyRescueEdit(before,before,moved)!
    expect(changedCargo(before,first)).toEqual(['eggs'])
    expect(isSingleCargoEdit(before,first)).toBe(true)
    expect(applyRescueEdit(before,first,{id:'water_jug',x:1,y:0,turn:0})).toBeNull()
    const second=applyRescueEdit(before,first,{...moved,x:-1.5})!
    expect(changedCargo(before,second)).toEqual(['eggs'])
    const restored=applyRescueEdit(before,second,before[1]!)!
    expect(changedCargo(before,restored)).toEqual([])
    expect(changedCargo(before,[...restored].reverse())).toEqual([])
    expect(changedCargo(before,[...restored].slice(1))).toBeNull()
    expect(changedCargo(before,[restored[1]!,restored[1]!,restored[2]!])).toBeNull()
    expect(rescueResponse(setup,[first[0]!,first[1]!,{...first[2]!,x:2}])).toBeNull()
  })
})

describe('sharing explicitly chosen by the player',()=>{
  const url=challengeURL('https://example.com/cartgame/',setup)
  it('uses native share without copying and treats a native dismissal as final',async()=>{
    const writeText=vi.fn(async()=>{})
    const share=vi.fn(async(_data:ShareData)=>{})
    const device={share,clipboard:{writeText}}
    expect(await shareChallenge(url,{device})).toBe('shared')
    expect(share).toHaveBeenCalledWith({title:'Last Bump',text:'Can you save my run in one move?',url})
    expect(writeText).not.toHaveBeenCalled()
    share.mockRejectedValueOnce(new DOMException('Dismissed','AbortError'))
    expect(await shareChallenge(url,{device})).toBe('canceled')
    expect(writeText).not.toHaveBeenCalled()
  })

  it('uses copy on request, unsupported share, or denied native feature; otherwise returns manual',async()=>{
    const share=vi.fn(async()=>{}),writeText=vi.fn(async()=>{})
    const device={share,canShare:()=>false,clipboard:{writeText}}
    expect(await shareChallenge(url,{device})).toBe('copied')
    expect(share).not.toHaveBeenCalled()
    expect(writeText).toHaveBeenCalledWith(url)
    expect(await shareChallenge(url,{kind:'copy',device:{...device,canShare:()=>true}})).toBe('copied')
    expect(share).not.toHaveBeenCalled()
    share.mockRejectedValueOnce(new DOMException('Not allowed','NotAllowedError'))
    expect(await shareChallenge(url,{device:{share,clipboard:{writeText}}})).toBe('copied')
    writeText.mockRejectedValueOnce(new DOMException('Not allowed','NotAllowedError'))
    expect(await shareChallenge(url,{device:{clipboard:{writeText}}})).toBe('manual')
    expect(await shareChallenge(url,{device:{}})).toBe('manual')
  })
})

it('round-trips version-two UTC date ids and rejects impossible or contradictory days',()=>{
  const base={scenarioId:'daily2-2026-12-14',placements:[{id:'apples',x:4,y:0,turn:0 as const}]}
  const link=challengeURL('https://example.test/cart/',base)
  expect(readChallengeURL(link)).toEqual({status:'valid',challenge:base})
  expect(()=>challengeURL('https://example.test/cart/',{...base,scenarioId:'daily2-2026-02-29'})).toThrow()
  expect(()=>challengeURL('https://example.test/cart/',{...base,date:'2026-12-15'})).toThrow()
})

it('binds v3 daily rescue tokens to the exact UTC date, including leap years',()=>{
  const valid={scenarioId:'daily3-2028-02-29',placements:[{id:'apples',x:4,y:0,turn:0 as const}]}
  expect(readChallengeURL(challengeURL('https://example.test/cart/',valid))).toEqual({status:'valid',challenge:valid})
  for(const bad of [{...valid,scenarioId:'daily3-2027-02-29'},{...valid,scenarioId:'daily3-wrong'},{...valid,date:'2028-03-01'}]){
    expect(()=>challengeURL('https://example.test/cart/',bad)).toThrow()
  }
})
