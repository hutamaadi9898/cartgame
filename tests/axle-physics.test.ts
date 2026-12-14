import { expect, it } from 'vitest'
import {
  SCENARIOS, ROAD_SPEED, axleDelay, dropPlacement, roadDistance, sampleRun, simulate, terrainHeight, wheelOffset,
  type Placement, type Scenario, type Turn,
} from '../src/engine'

type Step = readonly [string, number, Turn?]
function pack(route: Scenario, steps: readonly Step[]) {
  const load: Placement[] = []
  for (const [id, x, turn = 0] of steps) {
    const next = dropPlacement(route, load, id, x, turn)
    if (!next) throw new Error('Invalid fixture: ' + id)
    load.push(next)
  }
  return load
}
const clears: readonly Step[][] = [
  [['toolbox',4],['crock',2],['milk',7],['apples',4],['flowers',8],['eggs',0]],
  [['chest',7,2],['rope',5],['clock',3],['milk',0,1],['lantern',1,3],['linens',7]],
  [['toolbox',8,1],['rope',4],['clock',6],['jars',3,1],['lantern',0],['flowers',1,2]],
]

it('tracks each road profile under both axles without turning a safe delivery into a loss', () => {
  const crest = { bump: .118, hill: .17, pothole: -.065, brake: 0 }
  for (const [index, route] of SCENARIOS.entries()) {
    const n = route.board.columns, axle = wheelOffset(n), lag = axleDelay(n)
    const run = simulate(route, pack(route, clears[index]))
    expect(run.delivered).toBe(6)
    expect(lag).toBeCloseTo(.45675, 6)
    for (const event of route.road) {
      const front = sampleRun(run, event.time).cart
      const rear = sampleRun(run, event.time + lag).cart
      const location = roadDistance(event, n)
      expect(front.distance + axle).toBeCloseTo(location, 7)
      expect(rear.distance - axle).toBeCloseTo(location, 7)
      expect(front.frontY).toBeCloseTo(crest[event.kind], 6)
      expect(Math.abs(rear.rearY! - crest[event.kind])).toBeLessThan(.011)
      // The 30 Hz timeline interpolates between corners. Check both faces of
      // every obstacle at 120 Hz rather than testing only the crest tick.
      let error = 0, peak = 0
      for (let tick = -42; tick <= 125; tick++) {
        const {cart, cargo} = sampleRun(run, event.time + tick / 120)
        const u = cart.distance - location
        error = Math.max(error,
          Math.abs(cart.frontY! - terrainHeight(event.kind, u + axle)),
          Math.abs(cart.rearY! - terrainHeight(event.kind, u - axle)))
        for (const p of cargo) peak = Math.max(peak, Math.hypot(p.x - p.homeX!, p.y - p.homeY!))
      }
      expect(error).toBeLessThan(.020)
      expect(peak).toBeGreaterThan(.13)
      expect(peak).toBeLessThan(1)
      const settled = sampleRun(run, event.time + 1.8)
      expect(settled.cart).toMatchObject({ y:0, tilt:0, shove:0, frontY:0, rearY:0 })
      for (const p of settled.cargo) {
        expect(p).toMatchObject({ x:p.homeX, y:p.homeY, tilt:0, broken:false, fallen:false })
      }
    }
  }
})

it('the same cargo in the same spot lifts less if made heavier', () => {
  const route = SCENARIOS[0], placements = pack(route, clears[0])
  const peak = (mass:number) => {
    const cargo = route.cargo.map(p => p.id === 'eggs' ? {...p, mass} : p)
    const run = simulate({...route, cargo}, placements)
    const start = route.road[0].time
    return Math.max(...run.timeline.filter(f => f.t >= start && f.t < start + .35)
      .map(f => f.cargo.find(p => p.id === 'eggs')!.y))
  }
  expect(peak(.55)).toBeGreaterThan(peak(3.7) * 1.25)
})

it('seeking to a break and then back does not leak broken state into earlier frames', () => {
  const route = SCENARIOS[0]
  const run = simulate(route, pack(route, [['eggs',0],['apples',0],['toolbox',0],['crock',6],['milk',8],['flowers',8]]))
  const when = run.breaks.find(b => b.id === 'eggs')!.time
  const impact = sampleRun(run, when)
  expect(impact.cargo.find(p => p.id === 'eggs')).toMatchObject({ broken:true, brokenAt:when })
  const before = sampleRun(run, when - .001)
  expect(before.cargo.find(p => p.id === 'eggs')!.broken).toBe(false)
  expect(before.cart.distance).toBeCloseTo((when - .001) * ROAD_SPEED)
  expect(sampleRun(run, when)).toEqual(impact)
})
