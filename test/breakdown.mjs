// Pre-production (src/service/breakdown.js): setups, scene cast, the stripboard, auto-plan order,
// staleness and the day-out-of-days — all deterministic, no writer and no GPU.
//   node test/breakdown.mjs
import assert from 'node:assert/strict'
import { breakdownStale, dood, runBreakdown, sceneCast, setupOf, stripboard, stripOrderedScenes } from '../src/service/breakdown.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const scene = (heading, elements = [], shots = [], extra = {}) => ({
  id: extra.id || `sc_${heading}`,
  heading,
  location: extra.location ?? null,
  time: extra.time ?? null,
  elements,
  shots,
  ...(extra.breakdown && { breakdown: extra.breakdown })
})
const line = (who, text) => ({ type: 'dialogue', who, text })
const act = (text) => ({ type: 'action', text })
const shot = (seconds = 5, plan = null) => ({ id: `sh_${Math.random().toString(36).slice(2, 8)}`, seconds, ...(plan && { plan }) })

await ok('setupOf reads INT/EXT, place and time off the heading, with the scene fields winning', () => {
  assert.deepEqual(setupOf(scene('INT. BUS STOP - DAY', [], [], { location: 'Bus Stop', time: 'Day' })), {
    intExt: 'INT',
    location: 'Bus Stop',
    time: 'Day',
    key: 'INT|bus stop|day',
    label: 'INT · Bus Stop · Day'
  })
  assert.equal(setupOf(scene('EXT. ROOFTOP - NIGHT')).intExt, 'EXT')
  assert.equal(setupOf(scene('INT./EXT. CAR - MOVING')).intExt, 'INT/EXT')
  assert.equal(setupOf(scene('I/E. PORCH - DUSK')).intExt, 'INT/EXT')
  const bare = setupOf(scene('A quiet room'))
  assert.equal(bare.intExt, null)
  assert.equal(bare.key, '?|?|')
})

await ok('sceneCast finds speakers and named cast in the action, cast order first', () => {
  const sc = scene('INT. KITCHEN - DAY', [act('Mara puts the kettle on. Tess watches.'), line('Tess', 'Tea?'), line('Extra', 'Hello.')])
  assert.deepEqual(sceneCast(sc, [{ as: 'Tess' }, { as: 'Mara' }]), ['Tess', 'Mara', 'Extra'])
  // a name with regex specials doesn't break the match
  assert.deepEqual(sceneCast(scene('INT. X - DAY', [act('C.S. Lewis walks in.')]), [{ as: 'C.S. Lewis' }]), ['C.S. Lewis'])
})

const production = {
  id: 'p1',
  name: 'Reel one',
  cast: [{ as: 'Tess' }, { as: 'Mara' }],
  scenes: [
    scene('INT. KITCHEN - DAY', [line('Tess', 'Morning.')], [shot(5), shot(5)], { id: 'a' }),
    scene('EXT. STREET - DAY', [act('Tess runs.')], [shot(4)], { id: 'b' }),
    scene('INT. KITCHEN - NIGHT', [line('Mara', 'Late.')], [shot(6)], { id: 'c' }),
    scene('INT. KITCHEN - DAY', [act('Tess sleeps.')], [shot(3), shot(3)], { id: 'd' })
  ]
}

await ok('the stripboard groups by setup, script order inside, saved order first', () => {
  const strips = stripboard(production)
  assert.deepEqual(strips.map((s) => s.key), ['INT|kitchen|day', 'EXT|street|day', 'INT|kitchen|night'])
  assert.deepEqual(strips[0].scenes.map((s) => s.id), ['a', 'd'], 'same setup, script order')
  assert.equal(strips[0].shots, 4)
  assert.equal(strips[0].seconds, 16)
  const saved = stripboard({ ...production, stripOrder: ['INT|kitchen|night', 'INT|kitchen|day'] })
  assert.deepEqual(saved.map((s) => s.key), ['INT|kitchen|night', 'INT|kitchen|day', 'EXT|street|day'], 'saved order leads; the rest follow in script order')
})

await ok('stripOrderedScenes flattens the strips for the auto-plan', () => {
  assert.deepEqual(stripOrderedScenes({ ...production, stripOrder: ['EXT|street|day'] }).map((s) => s.id), ['b', 'a', 'd', 'c'])
})

await ok('runBreakdown stores per scene, skips the unchanged, redoes on request', async () => {
  const p = JSON.parse(JSON.stringify(production))
  const productions = { get: () => p, patch: (id, fn) => fn(p) }
  const r1 = await runBreakdown(productions, 'p1')
  assert.deepEqual([r1.done, r1.skipped, r1.errors.length], [4, 0, 0])
  assert.equal(p.scenes[0].breakdown.label, 'INT · Kitchen · Day')
  assert.deepEqual(p.scenes[0].breakdown.cast, ['Tess'])
  assert.equal(p.scenes[2].breakdown.intExt, 'INT')
  const r2 = await runBreakdown(productions, 'p1')
  assert.deepEqual([r2.done, r2.skipped], [0, 4], 'nothing changed, nothing re-read')
  p.scenes[1].elements.push(act('A dog follows her.'))
  assert.equal(breakdownStale(p.scenes[1]), true, 'the script moved on since the breakdown')
  const r3 = await runBreakdown(productions, 'p1')
  assert.deepEqual([r3.done, r3.skipped], [1, 3], 'only the changed scene')
  assert.equal(breakdownStale(p.scenes[1]), false)
  const r4 = await runBreakdown(productions, 'p1', { redo: true })
  assert.equal(r4.done, 4)
})

await ok('the DOOD flips the schedule: days per cast member and location', () => {
  const p1 = {
    name: 'Reel one',
    cast: [{ as: 'Tess' }, { as: 'Mara' }],
    scenes: [
      scene('INT. KITCHEN - DAY', [line('Tess', 'Morning.')], [shot(5, { start: '2026-03-02', end: '2026-03-02' }), shot(5, { start: '2026-03-02', end: '2026-03-02' })], { id: 'a' }),
      scene('EXT. STREET - DAY', [act('Tess runs.')], [shot(4, { start: '2026-03-03', end: '2026-03-03' })], { id: 'b' })
    ]
  }
  const p2 = {
    name: 'Reel two',
    cast: [{ as: 'Tess' }],
    scenes: [scene('INT. KITCHEN - DAY', [line('Tess', 'Again.')], [shot(5, { start: '2026-03-02', end: '2026-03-03' })], { id: 'c' }), scene('INT. CAR - NIGHT', [act('Nobody plans this.')], [shot(5)], { id: 'd' })]
  }
  const feature = { sequences: [{ id: 'p1', title: 'Reel one' }, { id: 'p2', title: 'Reel two' }] }
  const d = dood(feature, (pid) => ({ p1, p2 })[pid] || null)
  const tess = d.cast.find((c) => c.name === 'Tess')
  assert.deepEqual(tess.days.map((x) => x.date), ['2026-03-02', '2026-03-03'])
  assert.equal(tess.dayCount, 2)
  assert.equal(tess.days[0].shots, 3, 'two in the kitchen, one spanning from reel two')
  assert.deepEqual(tess.sequences.sort(), ['Reel one', 'Reel two'])
  const kitchen = d.locations.find((l) => l.name === 'Kitchen')
  assert.equal(kitchen.dayCount, 2)
  assert.equal(d.unscheduled, 1, 'the car scene has no dates yet')
})

console.log(`\n${n} ok`)
