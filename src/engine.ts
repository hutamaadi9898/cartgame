export type Turn = 0 | 1 | 2 | 3
export type Cell = Readonly<{ x: number; y: number }>
export type Placement = Readonly<{ id: string; x: number; y: number; turn: Turn }>
export type CargoSpec = Readonly<{
  id: string; name: string; color: string; cells: readonly Cell[]; mass: number; durability: number
}>
export type RoadKind = 'bump' | 'pothole' | 'brake' | 'hill'
export type RoadEvent = Readonly<{ id: string; label: string; time: number; kind: RoadKind; strength: number }>
export type Scenario = Readonly<{
  id: string; title: string; description: string; seed: number; duration: number; revision?: 2 | 3
  board: Readonly<{ columns: number; rows: number }>
  cargo: readonly CargoSpec[]; road: readonly RoadEvent[]
}>
export type CargoPose = Readonly<{
  id: string; x: number; y: number; turn: Turn; tilt: number
  broken: boolean; fallen: boolean; stress: number
  homeX?: number; homeY?: number; brokenAt?: number; breakReason?: BreakReason
  fallAt?: number; groundAt?: number; groundX?: number
}>
export type RunFrame = Readonly<{
  t: number; cart: Readonly<{ distance: number; y: number; tilt: number; shove: number; frontY?: number; rearY?: number }>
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
const ROUTES_V2: readonly Scenario[] = Object.freeze([
  routeV2(ORIGINALS[0], 'Keep weight off the eggs.', [.82, 1.09, .94, 1.29]),
  routeV2(ORIGINALS[1], 'Hard stop. Brace the front edge.', [.94, 1.12, 1.43, 1.44]),
  routeV2(ORIGINALS[2], 'Steep turns. Build low and wide.', [1.30, 1.27, 1.43, 1.12, 1.35],
    [jars, lantern, tools, rope, flowers, clock])
])

// Keep exact v2 physics on published rescue links. Version three adds force
// transmitted through stacks; the authored manifests and checkpoints stay put.
export const SCENARIOS: readonly Scenario[] = Object.freeze(ROUTES_V2.map(route =>
  Object.freeze({ ...route, id: route.id.replace(/-v2$/, '-v3'), revision: 3 as const })))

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
function dailyFor(day: string, revision: 1 | 2 | 3): Scenario {
  const original = revision === 1
  const pool = original ? ORIGINALS : revision === 2 ? ROUTES_V2 : SCENARIOS
  // Keep the v2 route seed for v3. The same UTC day is the same road, with a
  // different scoring revision, even if two clients update at different times.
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
  const route = make((original ? 'daily-' : 'daily' + revision + '-') + day, 'Daily Delivery',
    base.title + ' · ' + day + ' UTC', seed, base.duration, cargo, road)
  return revision === 1 ? route : Object.freeze({ ...route, revision })
}
export function dailyScenario(date: string | Date = new Date()): Scenario {
  const day = utcKey(date)
  if (!day) throw new RangeError('Use a valid UTC date (YYYY-MM-DD).')
  return dailyFor(day, 3)
}
export function getScenario(id: string, date?: string | Date): Scenario | undefined {
  if (id === 'daily') {
    const day = utcKey(date ?? new Date())
    return day ? dailyFor(day, 1) : undefined
  }
  if (/^daily[23]?-/.test(id)) {
    const day = utcKey(id.slice(id.indexOf('-') + 1))
    if (!day || (date !== undefined && utcKey(date) !== day)) return undefined
    return dailyFor(day, id.startsWith('daily3-') ? 3 : id.startsWith('daily2-') ? 2 : 1)
  }
  return SCENARIOS.find(s => s.id === id) ?? ROUTES_V2.find(s => s.id === id) ?? ORIGINALS.find(s => s.id === id)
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
  return choices.sort((a, b) => (s.revision ? a.turn - b.turn || a.y - b.y : a.y - b.y || a.turn - b.turn) ||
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

// Downward impact load, in gameplay mass units. A direct contact carries the
// full load; compliance attenuates the impulse by half at each extra layer.
// Deck contact absorbs its share. Interlocked shapes must not return force to
// an item on the same path. Enumerate in a stable order even on shared links.
function transmittedLoads(active: Map<string, Placed>): Map<Placed, number> {
  const parts = [...new Set(active.values())].sort((a, b) => a.spec.id < b.spec.id ? -1 : 1)
  const graph = new Map(parts.map(part => [part, supports(part, active)]))
  const loads = new Map<Placed, number>()
  const path = new Set<Placed>()
  function transmit(part: Placed, impulse: number) {
    const feet = graph.get(part)!
    if (!feet.length) return
    path.add(part)
    const share = impulse / feet.length
    for (const { part: support } of feet) {
      if (!support || path.has(support)) continue
      loads.set(support, (loads.get(support) ?? 0) + share)
      transmit(support, share * .5)
    }
    path.delete(part)
  }
  for (const part of parts) transmit(part, part.spec.mass)
  return loads
}

/** One risk on the current board, never an auto-solve or a promise of success. */
export function packingWarning(s: Scenario, placements: readonly Placement[]): string {
  const layout = layoutOf(s, placements)
  if (!layout) return ''
  const { cells, items } = layout
  if (!s.revision) {
    for (const part of items) {
      if (part.spec.mass < 2.2) continue
      for (const foot of supports(part, cells)) {
        const below = foot.part?.spec
        if (below && below.durability < 2.3) return part.spec.name + ' rests on ' + below.name.toLowerCase() + '. Keep heavy cargo low.'
      }
    }
    return ''
  }
  if (s.revision === 3 && items.length === s.cargo.length) {
    // Only forecast this load, never search alternatives or reveal a score.
    // The order of taps must not decide which vulnerable support gets flagged.
    const loss = impacts(s, layout, false).summary.breaks[0]
    if (!loss) return ''
    const part = items.find(p => p.spec.id === loss.id)!
    if (loss.reason === 'slid off') return loss.name + ' may slide. Brace it or move it inward.'
    if ((transmittedLoads(cells).get(part) ?? 0) > 0) return 'Take weight off ' + loss.name + '.'
    if (loss.reason === 'tipped') return loss.name + ' may tip. Give it a wider base.'
    return 'Check the support under ' + loss.name + '.'
  }
  const footing = items.map(part => ({ part, coverage: supports(part, cells).length / part.shape.feet.length }))
  for (const road of s.road) {
    const horizontal = terrain[road.kind][1] * road.strength
    for (const { part, coverage } of footing) {
      if (lateral(part, cells, s.board.columns, coverage, horizontal).slips)
        return road.label + ': move ' + part.spec.name + ' inward.'
    }
  }
  const loads = s.revision === 3 ? transmittedLoads(cells) : undefined
  const demand = (part: Placed) => (loads ? loads.get(part) ?? 0 : weightAbove(part, cells)) / part.spec.mass
  const supportsByRisk = loads ? [...items].sort((a, b) =>
    demand(b) / b.spec.durability - demand(a) / a.spec.durability) : items
  for (const part of supportsByRisk) {
    if (demand(part) > 1.5)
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
type Reaction = { time: number; dx: number; dy: number; spin: number; brake: boolean }
type BodyTrack = Body & { brokenAt?: number; breakReason?: BreakReason; history: { time: number; damage: number; broken: boolean }[]; reactions: Reaction[] }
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
    const loads = s.revision === 3 ? transmittedLoads(active) : undefined
    const [verticalBase, horizontalBase] = terrain[road.kind]
    const vertical = verticalBase * road.strength, horizontal = horizontalBase * road.strength
    const direction = Math.sign(horizontal), force = Math.abs(horizontal)
    const breakCargo = (b: BodyTrack, reason: BreakReason, hint = hints[reason]) => {
      if (b.broken) return
      b.broken = true
      if (record) { b.brokenAt = road.time; b.breakReason = reason }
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
      const load = loads ? loads.get(b.part) ?? 0 : weightAbove(b.part, active)
      const height = p.y + (shape.height - 1) * .25
      const leverage = (.13 + .24 * orientedHeight + .13 * p.y + .56 * (1 - coverage) + .35 * eccentric)
      // In v2 a concentrated load can crush a lightweight item well before the
      // final bump. A tall stack needs a high brace under abrupt braking.
      const pressure = s.revision ? 1 + clamp((load / spec.mass - 1) * .38, 0, .95) : 1
      const crush = vertical * load * (.17 + (spec.mass < 1 ? .06 : 0)) * pressure
      const hardTurn = !!s.revision && force > 1.28 && !braced
      const leverageGain = hardTurn ? 1 + Math.max(0, orientedHeight - 1) * .48 + Math.max(0, p.y - 1) * .20 : 1
      const tip = force * Math.max(.05, leverage) * (sideContact ? (hardTurn ? .86 : .56) : 1) * leverageGain
      const shake = vertical * (.22 + .10 * height + .18 * (1 - coverage) + (exposed ? .08 : .01))
      const shockBudget = .71 * 4 / s.road.length * (s.road.length >= 5 ? .88 : 1)
      const bedDamping = p.y === 0 && coverage >= .6 ? .88 : 1
      const amount = crush * .85 + (tip + shake + slide * .13) * shockBudget * bedDamping
      const falls = !under.length || slips
      b.damage = Math.min(2 * spec.durability, b.damage + amount)
      if (record) {
        // The same support, weight and lateral calculations drive both the
        // damage model and visible motion. Unsecured, lighter loads lift more.
        const mobility = clamp(1 / Math.sqrt(.53 + .50 * spec.mass + .19 * load), .48, 1.15)
        const liftGain = 1 + .14 * p.y + .32 * (1 - coverage)
        b.reactions.push({ time: road.time, brake: road.kind === 'brake',
          dx: direction * Math.min(.38, (slide * .31 + (sideContact ? .008 : .05) * force) * mobility),
          dy: Math.min(.62, vertical * .268 * mobility * liftGain),
          spin: -direction * Math.min(.29, (tip * .20 + slide * .07 + .03 * vertical + .045 * (1 - coverage)) * mobility) })
      }
      if (!b.broken && (b.damage >= spec.durability || falls)) {
        const reason: BreakReason = falls ? 'slid off' : crush > Math.max(tip, shake) ? 'crushed' :
          tip > shake * 1.15 ? 'tipped' : 'shattered'
        breakCargo(b, reason)
      }
      if (falls) fall(b)
    }
    // Resolve support loss on this impact. Without this pass a piece can hang
    // in the air for seconds, or count as delivered over a missing base.
    if (s.revision && bodies.some(b => b.fallAt === road.time)) {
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
// Contact coordinates are world metres. Authored event.time is when the
// FRONT axle reaches the crest (or the bottom of a pothole), not when the
// cart centre happens to pass the sign. Mesh placement and simulation share it.
export const ROAD_SPEED = 4
const cellMetres = (columns: number) => clamp(2.37 / columns, .25, .57)
export const wheelOffset = (columns = BOARD.columns as number) => (columns * cellMetres(columns) + .11) * .35
export const axleDelay = (columns = BOARD.columns as number) => 2 * wheelOffset(columns) / ROAD_SPEED
export const roadDistance = (ev: Pick<RoadEvent, 'time'>, columns = BOARD.columns as number) =>
  ev.time * ROAD_SPEED + wheelOffset(columns)

type Profile = readonly (readonly [number, number])[]
const profiles: Record<RoadKind, Profile> = {
  bump: [[-.46, 0], [-.29, .045], [-.105, .118], [.105, .118], [.29, .045], [.46, 0]],
  hill: [[-1.35, 0], [-.57, .086], [0, .17], [.85, 0]],
  pothole: [[-.48, 0], [-.39, .025], [-.33, 0], [-.06, -.065], [.06, -.065], [.33, 0], [.39, .025], [.48, 0]],
  brake: []
}
export function terrainHeight(kind: RoadKind, localX: number): number {
  const points = profiles[kind]
  if (!points.length || localX <= points[0][0] || localX >= points[points.length - 1][0]) return 0
  for (let i = 1; i < points.length; ++i) {
    const [x1, y1] = points[i]
    if (localX <= x1) {
      const [x0, y0] = points[i - 1]
      return y0 + (y1 - y0) * (localX - x0) / (x1 - x0)
    }
  }
  return 0
}

// A fast tyre / load impulse with a weaker counter-swing. Never driven by
// animation-frame deltas: seek, replay and a missed render get the same state.
function pulse(age: number, frequency: number, damping: number): number {
  return age > 0 && age < 1.25
    ? 1.75 * Math.sin(age * frequency) * Math.exp(-age * damping) * Math.min(1, (1.25 - age) * 4)
    : 0
}
function lift(age: number, height: number, cell: number): number {
  if (age <= 0 || height <= 0) return 0
  // The upward velocity is inferred from peak height. On landing retain only
  // 32% of velocity; stop rather than oscillating below the deck.
  const flight = 2 * Math.sqrt(2 * height * cell / 9.81)
  const q = age / flight
  if (q < 1) return height * 4 * q * (1 - q)
  if (q >= 1.32) return 0
  const bounce = (q - 1) / .32
  return height * .32 ** 2 * 4 * bounce * (1 - bounce)
}

function frame(s: Scenario, tracks: BodyTrack[], seats: number[][], t: number): RunFrame {
  const columns = s.board.columns, cell = cellMetres(columns), axle = wheelOffset(columns), delay = axleDelay(columns)
  let frontY = 0, rearY = 0, heave = 0, pitch = 0, shove = 0
  for (const road of s.road) {
    const age = t - road.time
    if (age < -.35 || age > 1.25 + delay) continue
    const [vertical, horizontal] = terrain[road.kind]
    frontY += terrainHeight(road.kind, age * ROAD_SPEED)
    rearY += terrainHeight(road.kind, (age - delay) * ROAD_SPEED)
    const front = pulse(age, 13.5, 6)
    const rear = road.kind === 'brake' ? 0 : pulse(age - delay, 13.5, 6)
    heave += .012 * vertical * road.strength * (front + rear)
    pitch += road.strength * (.009 * vertical * (front - rear) - .018 * horizontal * (front + .36 * rear))
    shove += horizontal * road.strength * (road.kind === 'brake' ? 1.4 : .30) * pulse(age, 8, 4.5)
  }
  const y = (frontY + rearY) / 2 + heave
  const tilt = Math.asin(clamp((frontY - rearY) / (2 * axle), -1, 1)) + pitch
  const cargo = tracks.map(b => {
    const { placement: p, shape } = b.part
    const home = { homeX: p.x, homeY: p.y }
    const fallAge = t - b.fallAt
    let dx = 0, dy = 0, spin = 0, broken = false, stress = 0
    const side = 2 * (p.x + shape.center) / columns - 1
    for (const r of b.reactions) {
      const start = t - r.time
      if (start < 0 || start > delay + 1.25) continue
      // The nearest axle lifts its end most. Braking transfers load forward
      // once; there is no second, imaginary stop when the rear crosses a line.
      const impacts = r.brake ? 1 : 2
      for (let i = 0; i < impacts; ++i) {
        const age = start - i * delay
        if (age < 0) continue
        const gain = r.brake ? 1 : i === 0 ? .92 + .42 * side : .81 - .42 * side
        dx += r.dx * gain * pulse(age, 8.2, 4.5)
        dy += lift(age, r.dy * gain, cell)
        spin += r.spin * gain * pulse(age, 9.5, 4.5)
      }
    }
    for (const h of b.history) {
      if (h.time > t) break
      broken = h.broken
      stress = clamp(h.damage / b.part.spec.durability, 0, 1)
    }
    const damage = broken ? { brokenAt: b.brokenAt, breakReason: b.breakReason } : {}
    if (fallAge >= 0) {
      // Slide to the edge, fly under gravity, then lose speed on the asphalt.
      // A spilled object must not continue to travel attached to the trolley.
      const release = .15, drop = .49 + p.y * cell, flight = Math.sqrt(2 * drop / 9.81)
      const groundAt = b.fallAt + release + flight, after = Math.max(0, t - groundAt)
      const slide = clamp(fallAge / release, 0, 1), air = clamp((fallAge - release) / flight, 0, 1)
      const edge = (columns * cell + .11) * .5 + .05 + shape.width * cell / 2
      const initial = (p.x + shape.width / 2 - columns / 2) * cell
      const out = b.direction * edge
      const groundX = groundAt * ROAD_SPEED + out + b.direction * .7 * flight
      const drift = Math.min(.47, after)
      const relX = after > 0
        ? groundX + (ROAD_SPEED + b.direction * .7) * drift * (1 - drift / .94) - t * ROAD_SPEED
        : initial + (out - initial) * slide + b.direction * .7 * air * flight
      dx = (relX - initial) / cell
      spin = -b.direction * Math.PI / 2 * air
      const halfHeight = (shape.width * Math.abs(Math.sin(spin)) + shape.height * Math.abs(Math.cos(spin))) / 2
      dy = -drop * air * air / cell + (halfHeight - shape.height / 2) * air + lift(after, .105, cell)
      return { id: p.id, x: p.x + dx, y: p.y + dy, turn: p.turn, tilt: spin,
        broken, fallen: true, stress, ...home, ...damage, fallAt: b.fallAt, groundAt, groundX }
    }
    // Rotate about the resting edge rather than through the floor.
    dy += Math.max(0, (shape.width * Math.abs(Math.sin(spin)) + shape.height * (Math.cos(spin) - 1)) / 2)
    return { id: p.id, x: p.x + dx, y: p.y + dy, turn: p.turn, tilt: spin, broken, fallen: false, stress, ...home, ...damage }
  })
  // Base-to-top contact projection. A light item can lift off, but cannot sink
  // into a bouncing support. At most six rounds, usually one, including bridges.
  for (let n = 0; n < cargo.length; ++n) {
    let changed = false
    for (let i = 0; i < cargo.length; ++i) {
      if (cargo[i].fallen) continue
      for (const below of seats[i]) {
        if (cargo[below].fallen) continue
        const gap = cargo[i].homeY - cargo[below].homeY
        const floor = cargo[below].y + gap
        if (cargo[i].y + 1e-7 < floor) { cargo[i].y = floor; changed = true }
      }
    }
    if (!changed) break
  }
  for (const pose of cargo) Object.freeze(pose)
  return Object.freeze({ t, cart: Object.freeze({ distance: t * ROAD_SPEED, y, tilt, shove, frontY, rearY }),
    cargo: Object.freeze(cargo) })
}
export function simulate(s: Scenario, placements: readonly Placement[]): RunResult {
  const layout = checked(s, placements)
  const { summary, tracks } = impacts(s, layout, true)
  const seats = tracks.map(b => [...new Set(supports(b.part, layout.cells)
    .map(foot => tracks.findIndex(other => other.part === foot.part)).filter(i => i >= 0))])
  const ticksPerFrame = FIXED_HZ / FRAME_HZ
  const ticks = Math.round(s.duration * FIXED_HZ)
  const timeline = Array.from({ length: ticks / ticksPerFrame + 1 }, (_, n) => frame(s, tracks, seats, n * ticksPerFrame / FIXED_HZ))
  return Object.freeze({ ...summary, scenarioId: s.id, placements: Object.freeze(tracks.map(b => Object.freeze({ ...b.part.placement }))),
    timeline: Object.freeze(timeline) })
}
export function sampleRun(run: RunResult, time: number): RunFrame {
  const t = clamp(Number.isFinite(time) ? time : 0, 0, run.duration)
  const whole = t * FRAME_HZ, tick = Math.min(run.timeline.length - 1, Math.floor(whole + 1e-9))
  // Rounding may select the following tick a few ulps before contact.
  const i = tick > 0 && run.timeline[tick].t > t ? tick - 1 : tick
  const a = run.timeline[i], b = run.timeline[i + 1] ?? a, q = whole - i
  if (a === b || q <= 0) return a
  const lerp = (x: number, y: number) => x + (y - x) * q
  const cart = { distance: lerp(a.cart.distance, b.cart.distance), y: lerp(a.cart.y, b.cart.y),
    tilt: lerp(a.cart.tilt, b.cart.tilt), shove: lerp(a.cart.shove, b.cart.shove),
    frontY: lerp(a.cart.frontY ?? 0, b.cart.frontY ?? 0), rearY: lerp(a.cart.rearY ?? 0, b.cart.rearY ?? 0) }
  return { t, cart, cargo: a.cargo.map((from, n) => {
    const to = b.cargo[n]
    // Damage and departure are discrete, not interpolated. Between replay
    // ticks, activate them at the authored contact, never before or one tick late.
    const broke = !from.broken && to.brokenAt !== undefined && to.brokenAt <= t
    const fell = !from.fallen && to.fallAt !== undefined && to.fallAt <= t
    const state = fell ? to : broke
      ? { ...from, broken: true, brokenAt: to.brokenAt, breakReason: to.breakReason, stress: to.stress }
      : from
    return { ...state, x: lerp(from.x, to.x), y: lerp(from.y, to.y), tilt: lerp(from.tilt, to.tilt) }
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
