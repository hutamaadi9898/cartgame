export type Turn = 0 | 1 | 2 | 3
export type Cell = Readonly<{ x: number; y: number }>
export type Placement = Readonly<{ id: string; x: number; y: number; turn: Turn }>
export type CargoSpec = Readonly<{
  id: string; name: string; color: string; cells: readonly Cell[]; mass: number; durability: number
}>
export type RoadKind = 'bump' | 'pothole' | 'brake' | 'hill'
export type RoadEvent = Readonly<{ id: string; label: string; time: number; kind: RoadKind; strength: number }>
export type Scenario = Readonly<{
  id: string; title: string; description: string; seed: number; duration: number; revision?: 2
  board: Readonly<{ columns: number; rows: number }>
  cargo: readonly CargoSpec[]; road: readonly RoadEvent[]
}>
export type CargoPose = Readonly<{
  id: string; x: number; y: number; turn: Turn; tilt: number
  broken: boolean; fallen: boolean; stress: number
}>
export type RunFrame = Readonly<{
  t: number; cart: Readonly<{ distance: number; y: number; tilt: number; shove: number }>
  cargo: readonly CargoPose[]
}>
export type BreakReason = 'slid off' | 'tipped' | 'crushed' | 'shattered'
export type CargoBreak = Readonly<{
  id: string; name: string; event: string; eventId: string; label: string; kind: RoadKind; time: number
  reason: BreakReason; hint: string
}>
export type RunSummary = Readonly<{ duration: number; score: number; delivered: number; breaks: readonly CargoBreak[] }>
export type RunResult = RunSummary & Readonly<{
  timeline: readonly RunFrame[]; scenarioId: string; placements: readonly Placement[]
}>
export type Rescue = RunSummary & Readonly<{ placements: readonly Placement[]; move: Placement; previous: Placement }>

export const FIXED_HZ = 60
export const FRAME_HZ = 30
const BOARD = Object.freeze({ columns: 10, rows: 6 })
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const turns = [0, 1, 2, 3] as const
const key = (x: number, y: number) => x + ',' + y

function goods(id: string, name: string, color: string, shape: readonly string[], mass: number, durability: number): CargoSpec {
  const cells: Cell[] = []
  shape.forEach((row, j) => Array.from(row).forEach((c, x) => {
    if (c === '#') cells.push(Object.freeze({ x, y: shape.length - j - 1 }))
  }))
  return Object.freeze({ id, name, color, cells: Object.freeze(cells), mass, durability })
}
const apple = goods('apples', 'Apple Crate', '#df6b53', ['###'], 1.1, 2.8)
const eggs = goods('eggs', 'Egg Carton', '#f4c978', ['##'], .55, 1.72)
const milk = goods('milk', 'Milk Jug', '#a2cde7', ['#', '#'], 1.3, 2.17)
const tools = goods('toolbox', 'Toolbox', '#728789', ['###', '###'], 3.7, 4.1)
const crock = goods('crock', 'Stoneware', '#e58b5d', ['##', '##'], 2.25, 2.32)
const flowers = goods('flowers', 'Flower Box', '#a6c47c', ['#.', '##'], .86, 2.14)
const lantern = goods('lantern', 'Glass Lantern', '#facf79', ['.#.', '###'], 1.02, 2.04)
const rope = goods('rope', 'Rope Coil', '#68b6a0', ['##', '##'], 1.85, 3.42)
const chest = goods('chest', 'Cast-Iron Chest', '#747e9b', ['###', '#..'], 3.8, 3.95)
const clock = goods('clock', 'Mantel Clock', '#e6a469', ['##', '##'], 1.7, 2.19)
const jars = goods('jars', 'Jam Jars', '#b784ae', ['###'], 1.65, 1.93)
const linens = goods('linens', 'Linen Bag', '#a4bce2', ['##'], .64, 3.5)
const event = (id: string, label: string, time: number, kind: RoadKind, strength: number): RoadEvent =>
  Object.freeze({ id, label, time, kind, strength })
const make = (id: string, title: string, description: string, seed: number, duration: number,
  cargo: CargoSpec[], road: RoadEvent[]): Scenario =>
  Object.freeze({ id, title, description, seed, duration, board: BOARD, cargo: Object.freeze(cargo), road: Object.freeze(road) })
// Published rescue links pin all the original cargo, road, score and failure rules.
const ORIGINALS: readonly Scenario[] = Object.freeze([
  make('orchard', 'Orchard Lane', 'Low bridges, loose gravel and one nasty rut.', 401, 23,
    [apple, eggs, milk, tools, crock, flowers], [
      event('gravel', 'Gravel lip', 4, 'bump', .76), event('rut', 'Orchard rut', 8, 'pothole', 1.02),
      event('crossing', 'Gate crossing', 13, 'brake', .94), event('last-bump', 'The last bump', 18.5, 'bump', 1.38)
    ]),
  make('harbor', 'Harbor Run', 'Dock boards shake, then the quay falls away.', 809, 24,
    [lantern, rope, chest, clock, milk, linens], [
      event('boards', 'Loose dock board', 3.5, 'bump', .87), event('ramp', 'Quay ramp', 7.7, 'hill', 1.07),
      event('bollard', 'Bollard stop', 12.4, 'brake', 1.3), event('last-bump', 'The last bump', 19.2, 'pothole', 1.42)
    ]),
  make('switchback', 'Rocky Switchback', 'The wheels lean; the heavy stuff does not.', 1201, 25,
    [jars, flowers, lantern, tools, rope, clock], [
      event('grade', 'Steep grade', 4.3, 'hill', 1.02), event('ridge', 'Rock ridge', 8.8, 'bump', 1.12),
      event('hairpin', 'Hairpin brake', 13.5, 'brake', 1.25), event('notch', 'Wheel notch', 17.3, 'pothole', 1.03),
      event('last-bump', 'The last bump', 21, 'bump', 1.35)
    ])
])
function routeV2(base: Scenario, description: string, strengths: readonly number[], cargo = base.cargo): Scenario {
  const road = base.road.map((r, i) => event(r.id, r.label, r.time, r.kind, strengths[i]))
  return Object.freeze({ ...base, id: base.id + '-v2', revision: 2, description,
    cargo: Object.freeze(cargo), road: Object.freeze(road) })
}
export const SCENARIOS: readonly Scenario[] = Object.freeze([
  routeV2(ORIGINALS[0], 'Keep weight off the eggs.', [.82, 1.09, .94, 1.29]),
  routeV2(ORIGINALS[1], 'Hard stop. Brace the front edge.', [.94, 1.12, 1.43, 1.44]),
  routeV2(ORIGINALS[2], 'Steep turns. Build low and wide.', [1.30, 1.27, 1.43, 1.12, 1.35],
    [jars, lantern, tools, rope, flowers, clock])
])

function utcKey(value: string | Date): string | null {
  if (typeof value === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = typeof value === 'string' ? new Date(value + 'T00:00:00Z') : value
  if (!Number.isFinite(date.getTime())) return null
  const day = date.toISOString().slice(0, 10)
  return typeof value === 'string' && day !== value ? null : day
}
function hash(value: string): number {
  let h = 2166136261
  for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
function dailyFor(day: string, original: boolean): Scenario {
  const pool = original ? ORIGINALS : SCENARIOS
  const seed = hash((original ? 'last-bump-v1:' : 'last-bump-v2:') + day), base = pool[seed % pool.length]
  const rotate = (seed >>> 6) % base.cargo.length
  const cargo = [...base.cargo.slice(rotate), ...base.cargo.slice(0, rotate)]
  // Switch the order of the opening hazards, not just the crate list. Keep the
  // checkpoint times and last impact fixed for the camera and rescue clock.
  const hazards = [...base.road]
  if (!original && (seed & 16)) [hazards[0], hazards[1]] = [hazards[1], hazards[0]]
  const road = hazards.map((e, i) => {
    const variation = ((seed >>> ((i * 5) % 23)) & 15) - 7
    const strength = e.strength * (1 + variation * (original ? .010 : .006))
    return event(e.id, e.label, base.road[i].time, e.kind, Math.round(strength * 1000) / 1000)
  })
  const route = make((original ? 'daily-' : 'daily2-') + day, 'Daily Delivery',
    base.title + ' · ' + day + ' UTC', seed, base.duration, cargo, road)
  return original ? route : Object.freeze({ ...route, revision: 2 })
}
export function dailyScenario(date: string | Date = new Date()): Scenario {
  const day = utcKey(date)
  if (!day) throw new RangeError('Use a valid UTC date (YYYY-MM-DD).')
  return dailyFor(day, false)
}
export function getScenario(id: string, date?: string | Date): Scenario | undefined {
  if (id === 'daily') {
    const day = utcKey(date ?? new Date())
    return day ? dailyFor(day, true) : undefined
  }
  if (id.startsWith('daily-') || id.startsWith('daily2-')) {
    const day = utcKey(id.slice(id.indexOf('-') + 1))
    if (!day || (date !== undefined && utcKey(date) !== day)) return undefined
    return dailyFor(day, id.startsWith('daily-'))
  }
  return SCENARIOS.find(s => s.id === id) ?? ORIGINALS.find(s => s.id === id)
}

type Geometry = { cells: readonly Cell[]; feet: readonly Cell[]; width: number; height: number; center: number }
const shapeCache = new WeakMap<CargoSpec, Geometry[]>()
function geometry(cargo: CargoSpec, turn: Turn): Geometry {
  let forms = shapeCache.get(cargo)
  if (!forms) {
    forms = turns.map((steps) => {
      const points = cargo.cells.map(({ x, y }) => {
        for (let i = 0; i < steps; i++) [x, y] = [y, -x]
        return { x, y }
      })
      const minX = Math.min(...points.map(c => c.x)), minY = Math.min(...points.map(c => c.y))
      const cells = Object.freeze(points.map(c => Object.freeze({ x: c.x - minX, y: c.y - minY }))
        .sort((a, b) => a.y - b.y || a.x - b.x))
      const feet = new Map<number, Cell>()
      for (const c of cells) if (!feet.has(c.x)) feet.set(c.x, c)
      return { cells, feet: [...feet.values()], width: 1 + Math.max(...cells.map(c => c.x)),
        height: 1 + Math.max(...cells.map(c => c.y)), center: cells.reduce((total, c) => total + c.x + .5, 0) / cells.length }
    })
    shapeCache.set(cargo, forms)
  }
  return forms[turn]
}
export function shapeCells(cargo: CargoSpec, turn: Turn): readonly Cell[] { return geometry(cargo, turn).cells }
type Placed = { placement: Placement; spec: CargoSpec; shape: Geometry }
type Layout = { items: Placed[]; cells: Map<string, Placed> }
function layoutOf(s: Scenario, placements: readonly Placement[], mustFit = true): Layout | null {
  const items: Placed[] = [], cells = new Map<string, Placed>(), ids = new Set<string>()
  for (const p of placements) {
    const spec = s.cargo.find(c => c.id === p.id)
    if (!spec || ids.has(p.id) || !Number.isInteger(p.x) || !Number.isInteger(p.y) || !turns.includes(p.turn)) return null
    const shape = geometry(spec, p.turn)
    if (p.x < 0 || p.y < 0 || p.x + shape.width > s.board.columns || p.y + shape.height > s.board.rows) return null
    const part = { placement: p, spec, shape }
    items.push(part)
    ids.add(p.id)
    for (const c of shape.cells) {
      const name = key(p.x + c.x, p.y + c.y)
      if (cells.has(name)) return null
      cells.set(name, part)
    }
  }
  if (mustFit && anchoredItems(items, cells).size !== items.length) return null
  return { items, cells }
}
function anchoredItems(items: readonly Placed[], cells: Map<string, Placed>): Set<Placed> {
  const anchored = new Set<Placed>()
  for (let changed = true; changed;) {
    changed = false
    for (const item of items) {
      if (anchored.has(item)) continue
      if (supports(item, cells).some(support => !support.part || anchored.has(support.part))) {
        anchored.add(item)
        changed = true
      }
    }
  }
  return anchored
}
function supports(part: Placed, cells: Map<string, Placed>): { x: number; part?: Placed }[] {
  const { x, y } = part.placement
  const result: { x: number; part?: Placed }[] = []
  for (const c of part.shape.feet) {
    const bottom = y + c.y, column = x + c.x, under = cells.get(key(column, bottom - 1))
    if (bottom === 0 || (under && under !== part)) result.push({ x: column + .5, part: under })
  }
  return result
}
export function canPlace(s: Scenario, placements: readonly Placement[], next: Placement): boolean {
  return Boolean(layoutOf(s, [...placements.filter(p => p.id !== next.id), next]))
}
export function completeLayout(s: Scenario, placements: readonly Placement[]): boolean {
  return placements.length === s.cargo.length && Boolean(layoutOf(s, placements))
}
export function canRemove(s: Scenario, placements: readonly Placement[], id: string): boolean {
  return Boolean(layoutOf(s, placements.filter(p => p.id !== id)))
}
export function dropPlacement(s: Scenario, placements: readonly Placement[], id: string, x: number, turn: Turn): Placement | null {
  const spec = s.cargo.find(c => c.id === id)
  if (!spec || !turns.includes(turn) || !Number.isInteger(x)) return null
  const shape = geometry(spec, turn)
  if (x < 0 || x + shape.width > s.board.columns) return null
  const occupied = layoutOf(s, placements.filter(p => p.id !== id), false)
  if (!occupied) return null
  let y = s.board.rows - shape.height
  const obstructed = (level: number) => level < 0 || shape.cells.some(c => occupied.cells.has(key(x + c.x, level + c.y)))
  if (obstructed(y)) return null
  while (!obstructed(y - 1)) y--
  const next = { id, x, y, turn }
  return canPlace(s, placements, next) ? Object.freeze(next) : null
}
export function suggestPlacement(s: Scenario, placements: readonly Placement[], id: string, turn?: Turn): Placement | null {
  const choices = (turn === undefined ? turns : [turn]).flatMap(t =>
    Array.from({ length: s.board.columns }, (_, x) => dropPlacement(s, placements, id, x, t)))
    .filter((p): p is Placement => !!p)
  // A suggested column is not a solver. Keep the chosen orientation on v2
  // rather than silently rotating the next item onto a free patch of bed.
  return choices.sort((a, b) => (s.revision === 2 ? a.turn - b.turn || a.y - b.y : a.y - b.y || a.turn - b.turn) ||
    Math.abs(a.x - (s.board.columns - 1) / 2) - Math.abs(b.x - (s.board.columns - 1) / 2) || a.x - b.x)[0] ?? null
}

const terrain: Record<RoadKind, readonly [vertical: number, shove: number]> = {
  bump: [1.2, .36], pothole: [.98, -.49], brake: [.34, 1.28], hill: [.28, -.96]
}
const hints: Record<BreakReason, string> = {
  'slid off': 'Move it inward or let neighboring cargo block the slide.',
  tipped: 'Rotate it onto its wide side or give it full support.',
  crushed: 'Keep heavy cargo on the bed and fragile cargo out from under it.',
  shattered: 'Lower it on the cart and keep the whole base supported.'
}
// The same contact calculation drives the packing hint and the actual ride.
// Touching at the foot can resist a slide but not a top-heavy overturn.
function lateral(part: Placed, active: Map<string, Placed>, columns: number, coverage: number, horizontal: number) {
  const { shape, placement: p, spec } = part
  const direction = Math.sign(horizontal), force = Math.abs(horizontal)
  const behindEdge = direction > 0 ? columns - p.x - shape.width : p.x
  const exposed = behindEdge === 0
  let sideContact = false, braced = false
  for (const c of shape.cells) {
    const side = active.get(key(p.x + c.x + direction, p.y + c.y))
    if (side && side !== part) {
      sideContact = true
      if (c.y >= (shape.height - 1) / 2) braced = true
    }
  }
  const slide = force * (.30 + .17 * p.y + .64 * (1 - coverage) + .08 * (shape.height / shape.width) + .22 * Number(exposed))
    * (sideContact ? .30 : 1) / (.84 + .07 * spec.mass)
  const slips = !sideContact && (exposed ? slide > 1.14 : behindEdge <= 1 && slide > 1.68)
  return { slide, sideContact, braced, exposed, slips }
}

function weightAbove(part: Placed, active: Map<string, Placed>) {
  const { shape, placement: p } = part
  const above = new Set<Placed>()
  for (const c of shape.cells) {
    const other = active.get(key(p.x + c.x, p.y + c.y + 1))
    if (other && other !== part) above.add(other)
  }
  return [...above].reduce((mass, item) => {
    const feet = supports(item, active)
    return mass + item.spec.mass * feet.filter(foot => foot.part === part).length / Math.max(1, feet.length)
  }, 0)
}

/** One risk on the current board, never an auto-solve or a promise of success. */
export function packingWarning(s: Scenario, placements: readonly Placement[]): string {
  const layout = layoutOf(s, placements)
  if (!layout) return ''
  const { cells, items } = layout
  if (s.revision !== 2) {
    for (const part of items) {
      if (part.spec.mass < 2.2) continue
      for (const foot of supports(part, cells)) {
        const below = foot.part?.spec
        if (below && below.durability < 2.3) return part.spec.name + ' rests on ' + below.name.toLowerCase() + '. Keep heavy cargo low.'
      }
    }
    return ''
  }
  const footing = items.map(part => ({ part, coverage: supports(part, cells).length / part.shape.feet.length }))
  for (const road of s.road) {
    const horizontal = terrain[road.kind][1] * road.strength
    for (const { part, coverage } of footing) {
      if (lateral(part, cells, s.board.columns, coverage, horizontal).slips)
        return road.label + ': move ' + part.spec.name + ' inward.'
    }
  }
  for (const part of items) {
    if (weightAbove(part, cells) > part.spec.mass * 1.5)
      return 'Crush risk. Take weight off ' + part.spec.name + '.'
  }
  for (const { part, coverage } of footing) {
    if (coverage < .67 || (part.placement.y >= 2 && coverage < 1))
      return part.spec.name + ' overhangs. Turn it or support its base.'
  }
  const high = items.find(part => part.placement.y >= 2 && part.spec.durability < 2.4)
  return high ? 'Try a lower spot for ' + high.spec.name + '.' : ''
}

type Body = { part: Placed; damage: number; broken: boolean; fallen: boolean; fallAt: number; direction: number }
type Reaction = { time: number; dx: number; dy: number; spin: number }
type BodyTrack = Body & { history: { time: number; damage: number; broken: boolean }[]; reactions: Reaction[] }
type RunModel = { summary: RunSummary; tracks: BodyTrack[] }

function impacts(s: Scenario, layout: Layout, record: boolean): RunModel {
  const byId = new Map(layout.items.map(part => [part.spec.id, part]))
  const bodies: BodyTrack[] = s.cargo.map(c => ({
    part: byId.get(c.id)!, damage: 0, broken: false, fallen: false, fallAt: Infinity, direction: 1,
    history: [], reactions: []
  }))
  const breaks: CargoBreak[] = []
  for (const road of s.road) {
    const active = new Map(layout.cells)
    for (const b of bodies) if (b.fallen) {
      for (const c of b.part.shape.cells) active.delete(key(b.part.placement.x + c.x, b.part.placement.y + c.y))
    }
    const [verticalBase, horizontalBase] = terrain[road.kind]
    const vertical = verticalBase * road.strength, horizontal = horizontalBase * road.strength
    const direction = Math.sign(horizontal), force = Math.abs(horizontal)
    const breakCargo = (b: BodyTrack, reason: BreakReason, hint = hints[reason]) => {
      if (b.broken) return
      b.broken = true
      const { id, name } = b.part.spec
      breaks.push(Object.freeze({ id, name, event: road.label, eventId: road.id, label: road.label,
        kind: road.kind, time: road.time, reason, hint }))
    }
    const fall = (b: BodyTrack) => {
      b.fallen = true
      b.fallAt = road.time
      b.direction = direction
    }
    for (const b of bodies) {
      if (b.fallen) continue
      const { spec, shape, placement: p } = b.part
      const under = supports(b.part, active)
      const coverage = under.length / shape.feet.length
      const supportCenter = under.length ? under.reduce((n, z) => n + z.x, 0) / under.length : p.x + shape.center - .9 * direction
      const eccentric = clamp((p.x + shape.center - supportCenter) * direction, -.6, 1.6)
      const orientedHeight = shape.height / shape.width
      const { slide, sideContact, braced, exposed, slips } = lateral(b.part, active, s.board.columns, coverage, horizontal)
      const load = weightAbove(b.part, active)
      const height = p.y + (shape.height - 1) * .25
      const leverage = (.13 + .24 * orientedHeight + .13 * p.y + .56 * (1 - coverage) + .35 * eccentric)
      // In v2 a concentrated load can crush a lightweight item well before the
      // final bump. A tall stack needs a high brace under abrupt braking.
      const pressure = s.revision === 2 ? 1 + clamp((load / spec.mass - 1) * .38, 0, .95) : 1
      const crush = vertical * load * (.17 + (spec.mass < 1 ? .06 : 0)) * pressure
      const hardTurn = s.revision === 2 && force > 1.28 && !braced
      const leverageGain = hardTurn ? 1 + Math.max(0, orientedHeight - 1) * .48 + Math.max(0, p.y - 1) * .20 : 1
      const tip = force * Math.max(.05, leverage) * (sideContact ? (hardTurn ? .86 : .56) : 1) * leverageGain
      const shake = vertical * (.22 + .10 * height + .18 * (1 - coverage) + (exposed ? .08 : .01))
      const shockBudget = .71 * 4 / s.road.length * (s.road.length >= 5 ? .88 : 1)
      const bedDamping = p.y === 0 && coverage >= .6 ? .88 : 1
      const amount = crush * .85 + (tip + shake + slide * .13) * shockBudget * bedDamping
      const falls = !under.length || slips
      b.damage = Math.min(2 * spec.durability, b.damage + amount)
      if (record) b.reactions.push({ time: road.time,
        dx: direction * Math.min(.25, slide * .155), dy: Math.min(.26, vertical * (.08 + .04 * p.y + .07 * (1 - coverage))),
        spin: -direction * Math.min(.28, tip * .21 + (1 - coverage) * .034) })
      if (!b.broken && (b.damage >= spec.durability || falls)) {
        const reason: BreakReason = falls ? 'slid off' : crush > Math.max(tip, shake) ? 'crushed' :
          tip > shake * 1.15 ? 'tipped' : 'shattered'
        breakCargo(b, reason)
      }
      if (falls) fall(b)
    }
    // Resolve support loss on this impact. Without this pass a piece can hang
    // in the air for seconds, or count as delivered over a missing base.
    if (s.revision === 2 && bodies.some(b => b.fallAt === road.time)) {
      for (const b of bodies) if (b.fallAt === road.time) {
        for (const c of b.part.shape.cells) active.delete(key(b.part.placement.x + c.x, b.part.placement.y + c.y))
      }
      const anchored = anchoredItems(bodies.filter(b => !b.fallen).map(b => b.part), active)
      for (const b of bodies) if (!b.fallen && !anchored.has(b.part)) {
        breakCargo(b, 'slid off', 'Its support slid out. Brace the base or pack it lower.')
        fall(b)
      }
    }
    if (record) for (const b of bodies) if (b.fallAt >= road.time) {
      b.history.push({ time: road.time, damage: b.damage, broken: b.broken })
    }
  }
  const survivors = bodies.filter(b => !b.broken)
  const care = survivors.reduce((total, b) => total + 1 - b.damage / b.part.spec.durability, 0)
  return { tracks: bodies, summary: Object.freeze({
    score: survivors.length * 125 + Math.round(250 * care / s.cargo.length),
    delivered: survivors.length, breaks: Object.freeze(breaks), duration: s.duration
  }) }
}
function checked(s: Scenario, placements: readonly Placement[]): Layout {
  const layout = layoutOf(s, placements)
  if (!layout || layout.items.length !== s.cargo.length) throw new RangeError('Load all six cargo pieces in a supported layout before riding.')
  return layout
}
export function evaluate(s: Scenario, placements: readonly Placement[]): RunSummary {
  return impacts(s, checked(s, placements), false).summary
}
function pulse(age: number, frequency: number, damping: number): number {
  return age >= 0 && age < 1.25 ? Math.sin(age * frequency) * Math.exp(-age * damping) : 0
}
function frame(s: Scenario, tracks: BodyTrack[], t: number): RunFrame {
  let y = 0, tilt = 0, shove = 0
  for (const road of s.road) {
    const age = t - road.time, [vertical, horizontal] = terrain[road.kind]
    y += vertical * road.strength * .46 * pulse(age, 11, 3.8)
    tilt -= (horizontal * .12 + vertical * .058) * road.strength * pulse(age, 7.8, 3.4)
    shove += horizontal * road.strength * .28 * pulse(age, 9.4, 4.4)
  }
  const cargo = tracks.map(b => {
    const p = b.part.placement
    const fallAge = t - b.fallAt
    let dx = 0, dy = 0, spin = 0, broken = false, stress = 0
    for (const r of b.reactions) {
      const age = t - r.time
      dx += r.dx * pulse(age, 8, 3.4)
      dy += r.dy * Math.abs(pulse(age, 11, 4.1))
      spin += r.spin * pulse(age, 9, 3.45)
    }
    for (const h of b.history) {
      if (h.time > t) break
      broken = h.broken
      stress = clamp(h.damage / b.part.spec.durability, 0, 1)
    }
    const fallen = fallAge >= 0
    if (fallen) {
      const age = Math.min(1.3, fallAge)
      dx += b.direction * (2.6 * age + .4 * age * age)
      dy += .5 * age - 4.6 * age * age
      spin -= b.direction * Math.min(2.8, age * 2.2)
    }
    return Object.freeze({ id: p.id, x: p.x + dx, y: p.y + dy, turn: p.turn, tilt: spin, broken, fallen, stress })
  })
  return Object.freeze({ t, cart: Object.freeze({ distance: t * 4, y, tilt, shove }), cargo: Object.freeze(cargo) })
}
export function simulate(s: Scenario, placements: readonly Placement[]): RunResult {
  const { summary, tracks } = impacts(s, checked(s, placements), true)
  const ticksPerFrame = FIXED_HZ / FRAME_HZ
  const ticks = Math.round(s.duration * FIXED_HZ)
  const timeline = Array.from({ length: ticks / ticksPerFrame + 1 }, (_, n) => frame(s, tracks, n * ticksPerFrame / FIXED_HZ))
  return Object.freeze({ ...summary, scenarioId: s.id, placements: Object.freeze(tracks.map(b => Object.freeze({ ...b.part.placement }))),
    timeline: Object.freeze(timeline) })
}
export function sampleRun(run: RunResult, time: number): RunFrame {
  const t = clamp(Number.isFinite(time) ? time : 0, 0, run.duration)
  const whole = t * FRAME_HZ, i = Math.min(run.timeline.length - 1, Math.floor(whole + 1e-9))
  const a = run.timeline[i], b = run.timeline[i + 1] ?? a, q = whole - i
  if (a === b || q <= 0) return a
  const lerp = (x: number, y: number) => x + (y - x) * q
  const cart = { distance: lerp(a.cart.distance, b.cart.distance), y: lerp(a.cart.y, b.cart.y),
    tilt: lerp(a.cart.tilt, b.cart.tilt), shove: lerp(a.cart.shove, b.cart.shove) }
  return { t, cart, cargo: a.cargo.map((from, n) => {
    const to = b.cargo[n]
    return { ...from, x: lerp(from.x, to.x), y: lerp(from.y, to.y), tilt: lerp(from.tilt, to.tilt) }
  }) }
}
export function findRescue(s: Scenario, placements: readonly Placement[], reference?: RunSummary): Rescue | null {
  const start = reference ?? evaluate(s, placements)
  const source = s.cargo.map(c => placements.find(p => p.id === c.id)!)
  let best: Rescue | null = null
  for (const previous of source) for (const turn of turns) for (let x = 0; x < s.board.columns; x++) {
    const move = dropPlacement(s, source, previous.id, x, turn)
    if (!move || (previous.x === move.x && previous.y === move.y && previous.turn === move.turn)) continue
    const candidate = source.map(p => p.id === previous.id ? move : p)
    const summary = evaluate(s, candidate)
    const improves = (older: RunSummary) => summary.delivered > older.delivered ||
      (summary.delivered === older.delivered && summary.score > older.score)
    if (improves(start) && (!best || improves(best))) {
      best = Object.freeze({ ...summary, placements: Object.freeze([...candidate]), move, previous })
    }
  }
  return best
}
