import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  FRAME_HZ, SCENARIOS, canPlace, canRemove, completeLayout, dailyScenario, dropPlacement,
  evaluate, findRescue, getScenario, packingWarning, sampleRun, shapeCells, simulate, suggestPlacement
} from '../src/engine'

function suggested(scenario) {
  return scenario.cargo.reduce((placed, cargo) => {
    const next = suggestPlacement(scenario, placed, cargo.id)
    assert.ok(next)
    return [...placed, next]
  }, [])
}

test('UTC daily is independent of local date and is immutable and reproducible from its exact ID', () => {
  const daily = dailyScenario(new Date('2026-12-15T00:30:00+07:00'))
  assert.equal(daily.id, 'daily2-2026-12-14')
  assert.deepEqual(daily, getScenario(daily.id))
  assert.deepEqual(getScenario('daily-2026-12-14'), getScenario('daily', '2026-12-14'))
  assert.notEqual(daily.seed, getScenario('daily-2026-12-14').seed)
  assert.equal(getScenario('daily2-2026-02-29'), undefined)
  assert.equal(getScenario('daily2-2026-12-14', '2026-12-15'), undefined)
  assert.notEqual(daily.seed, dailyScenario('2026-12-15').seed)
  assert.equal(getScenario('daily-2026-02-29'), undefined)
  assert.equal(getScenario('unlisted-route'), undefined)
  assert.throws(() => dailyScenario('invalid'), RangeError)
  assert.throws(() => { daily.cargo[0].cells[0].x = 99 }, TypeError)
  assert.throws(() => { daily.road[0].strength = 999 }, TypeError)
})

test('native column placement snaps to the highest contact and excludes floating and obstructed arrangements', () => {
  const s = SCENARIOS[0]
  const tool = { id: 'toolbox', x: 3, y: 0, turn: 0 }
  assert.deepEqual(dropPlacement(s, [], tool.id, tool.x, tool.turn), tool)
  const apples = { id: 'apples', x: 3, y: 2, turn: 0 }
  assert.deepEqual(dropPlacement(s, [tool], apples.id, apples.x, apples.turn), apples)
  assert.equal(canPlace(s, [tool], { ...apples, y: 1 }), false)
  assert.equal(canPlace(s, [tool], { ...apples, y: 3 }), false)
  assert.equal(canPlace(s, [tool], { ...apples, x: -1 }), false)
  assert.equal(canRemove(s, [tool, apples], tool.id), false)
  assert.equal(canRemove(s, [tool, apples], apples.id), true)
  assert.equal(dropPlacement(s, [tool, apples], tool.id, 0, 0), null)
  assert.equal(dropPlacement(s, [tool], apples.id, 8, 0), null)
  assert.equal(completeLayout(s, [tool, apples]), false)
  assert.throws(() => simulate(s, [tool, apples]), RangeError)
})

test('clockwise shape footprints normalize, preserve area, and distinguish the actual L orientations', () => {
  const flowers = SCENARIOS[0].cargo.find(cargo => cargo.id === 'flowers')
  const rotations = [0, 1, 2, 3].map(turn => shapeCells(flowers, turn))
  assert.equal(new Set(rotations.map(shape => JSON.stringify(shape))).size, 4)
  for (const cells of rotations) {
    assert.equal(cells.length, 3)
    assert.equal(Math.min(...cells.map(c => c.x)), 0)
    assert.equal(Math.min(...cells.map(c => c.y)), 0)
  }
  assert.deepEqual(rotations[1], [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }])
})

test('quarter turns and no more than one changed piece rescue a provably failed delivery', () => {
  const s = getScenario('harbor')
  const p = suggested(s)
  const initial = evaluate(s, p)
  assert.equal(initial.score, 697)
  assert.equal(initial.delivered, 5)
  assert.deepEqual(initial.breaks.map(b => [b.id, b.reason, b.eventId, b.time]), [
    ['chest', 'slid off', 'bollard', 12.4]
  ])
  const repair = findRescue(s, p)
  assert.ok(repair)
  assert.equal(repair.delivered, 6)
  assert.equal(repair.score, 849)
  assert.deepEqual(repair.move, { id: 'chest', x: 7, y: 0, turn: 3 })
  assert.deepEqual(dropPlacement(s, p, repair.move.id, repair.move.x, repair.move.turn), repair.move)
  const changed = repair.placements.filter(now => {
    const before = p.find(placed => placed.id === now.id)
    return before.x !== now.x || before.y !== now.y || before.turn !== now.turn
  })
  assert.deepEqual(changed, [repair.move])
  assert.deepEqual(evaluate(s, repair.placements), { score: 849, delivered: 6, breaks: [], duration: 24 })
})

test('original v1 routes retain their one-move clears and run times', () => {
  for (const id of ['orchard', 'harbor', 'switchback']) {
    const s = getScenario(id)
    const p = suggested(s)
    const baseline = evaluate(s, p)
    const solved = baseline.delivered === 6 ? baseline : findRescue(s, p)
    assert.ok(solved)
    assert.equal(solved.delivered, 6, s.id)
    assert.ok(s.duration >= 20 && s.duration <= 40)
  }
})

test('reordered source layouts produce identical 30 Hz frames and fractional playback is rewindable', () => {
  const s = getScenario('harbor'), placed = suggested(s), result = simulate(s, placed)
  assert.deepEqual(result, simulate(s, [...placed].reverse()))
  assert.equal(result.timeline.length, s.duration * FRAME_HZ + 1)
  assert.equal(sampleRun(result, -5).t, 0)
  assert.equal(sampleRun(result, 1e9).t, s.duration)
  const sample = sampleRun(result, 12.4111)
  assert.ok(sample.cart.distance > 49.6)
  assert.equal(sample.cargo.find(c => c.id === 'chest').fallen, true)
  assert.equal(sampleRun(result, 12.399).cargo.find(c => c.id === 'chest').fallen, false)
  assert.deepEqual(sampleRun(result, 12.4111), sample)
  assert.ok(sampleRun(result, 13).cargo.find(c => c.id === 'chest').y < -1)
  assert.throws(() => { result.timeline[0].cart.y = 99 }, TypeError)
})

test('explicit deck support changes what breaks without changing the authored road', () => {
  const s = getScenario('switchback'), placed = suggested(s), initial = evaluate(s, placed)
  assert.equal(initial.breaks[0].reason, 'crushed')
  assert.equal(initial.breaks[0].id, 'jars')
  assert.equal(initial.breaks[0].eventId, 'last-bump')
  const rescue = findRescue(s, placed)
  assert.ok(rescue)
  assert.equal(rescue.move.id, 'rope')
  assert.equal(rescue.breaks.length, 0)
  assert.equal(rescue.duration, initial.duration)
})

// Each solution is a legal sequence of player inputs, not hard-coded Y coordinates.
// Tuple: [cargo, zero-based column, clockwise turns]. Use zero turns by default.
const solutions = [
  [['toolbox',4],['crock',2],['milk',7],['apples',4],['flowers',8],['eggs',0]],
  [['chest',7,2],['rope',5],['clock',3],['milk',0,1],['lantern',1,3],['linens',7]],
  [['toolbox',8,1],['rope',4],['clock',6],['jars',3,1],['lantern',0],['flowers',1,2]]
]
function load(s, steps) {
  const placed = []
  for (const [id,x,turn=0] of steps) {
    const next = dropPlacement(s, placed, id, x, turn)
    if (!next) throw new Error('Failed drop: ' + id)
    placed.push(next)
  }
  return placed
}

test('v2 repeated Place is not a solve: each route warns of a different early loss', () => {
  const checks = [
    ['orchard-v2', 5, 713, 'eggs', 'rut', 8, /Egg Carton/],
    ['harbor-v2', 4, 567, 'lantern', 'bollard', 12.4, /Glass Lantern/],
    ['switchback-v2', 3, 432, 'flowers', 'grade', 4.3, /Flower Box/]
  ]
  for (const [i, s] of SCENARIOS.entries()) {
    // Use the actual controller order: first the heaviest piece, then tray order.
    const heaviest = [...s.cargo].sort((a, b) => b.mass - a.mass)[0]
    const p = suggested({ ...s, cargo: [heaviest, ...s.cargo.filter(c => c !== heaviest)] })
    const result = evaluate(s, p)
    const first = result.breaks[0]
    assert.deepEqual([s.id, result.delivered, result.score, first.id, first.eventId, first.time], checks[i].slice(0, 6))
    assert.match(packingWarning(s, p), checks[i][6])
    assert.deepEqual(evaluate(s, [...p].reverse()), result)
    assert.ok(evaluate(s, suggested(s)).delivered < 6)
    const repair = findRescue(s, p)
    assert.equal(repair.delivered, [6, 5, 4][i])
    if (i === 1) {
      const run = simulate(s, p)
      const jug = t => sampleRun(run, t).cargo.find(c => c.id === 'milk')
      assert.equal(jug(12.39).fallen, false)
      assert.equal(jug(12.4).fallen, true, 'Do not leave the jug floating after its support slides off')
    }
  }
})

test('each v2 route has a stable clear, a deliberate top-heavy failure and an exact one-move rescue', () => {
  const mistakes = [['crock', 7], ['rope', 6], ['rope', 5]]
  for (const [i, s] of SCENARIOS.entries()) {
    const solved = load(s, solutions[i])
    assert.equal(packingWarning(s, solved), '')
    const clear = evaluate(s, solved)
    assert.deepEqual([clear.delivered, clear.score], [6, [864, 878, 848][i]])
    const [id, x] = mistakes[i]
    const mistake = dropPlacement(s, solved, id, x, 0)
    assert.ok(mistake && mistake.y >= 2)
    const bad = solved.map(p => p.id === id ? mistake : p)
    assert.equal(evaluate(s, bad).score, [562, 570, 415][i])
    const repaired = findRescue(s, bad)
    assert.ok(repaired)
    assert.deepEqual(repaired.placements, s.cargo.map(c => solved.find(p => p.id === c.id)))
    assert.equal(repaired.delivered, 6)
  }
})

test('v1 rescue keeps its historical score; identical v2 placement uses the new rules', () => {
  const loadout = [['apples', 5], ['eggs', 5], ['milk', 7], ['toolbox', 2], ['crock', 8], ['flowers', 5]]
  for (const [route, before, after] of [['orchard', 699, 853], ['orchard-v2', 694, 848]]) {
    const s = getScenario(route)
    const start = evaluate(s, load(s, loadout))
    assert.deepEqual([start.delivered, start.score], [5, before])
    const rescued = evaluate(s, load(s, [...loadout.slice(0, -1), ['flowers', 0]]))
    assert.deepEqual([rescued.delivered, rescued.score], [6, after])
  }
})

test('a leap year of daily routes varies the hazard order and keeps a legal six-item clear', () => {
  const schedules = new Set()
  for (let i = 0; i < 366; i++) {
    const s = dailyScenario(new Date(Date.UTC(2028, 0, i + 1)))
    const fixture = solutions.find(steps => steps.every(([id]) => s.cargo.some(c => c.id === id)))
    assert.ok(fixture, s.id)
    assert.equal(evaluate(s, load(s, fixture)).delivered, 6, s.id)
    schedules.add(s.road.map(e => e.id).join('/'))
    assert.equal(s.road.at(-1).id, 'last-bump')
  }
  assert.equal(schedules.size, 6)
})
