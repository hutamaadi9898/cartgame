import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  FRAME_HZ, SCENARIOS, canPlace, canRemove, completeLayout, dailyScenario, dropPlacement,
  evaluate, findRescue, getScenario, sampleRun, shapeCells, simulate, suggestPlacement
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
  assert.equal(daily.id, 'daily-2026-12-14')
  assert.deepEqual(daily, getScenario(daily.id))
  assert.deepEqual(daily, getScenario('daily', '2026-12-14'))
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

test('authored routes have reachable perfect deliveries and finish between 20 and 40 seconds', () => {
  for (const s of SCENARIOS) {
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
