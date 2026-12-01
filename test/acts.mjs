// Acts in a project (production.md: a movie is acts → scenes → shots): the acts model on Productions,
// scene assignment keeping acts contiguous, the feature → project migration, and the acts day-out-of-days.
//   node test/acts.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { migrateFeatures } from '../src/service/feature.js'
import { doodActs } from '../src/service/breakdown.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-acts-test-'))

const makeProductions = (dataDir) =>
  new Productions({
    dataDir,
    studio: () => ({ characters: () => [], gpuBusy: async () => false }),
    edits: null,
    localCopy: (f) => f
  })

const shot = (seconds = 5, extra = {}) => ({ id: `sh_${Math.random().toString(36).slice(2, 8)}`, action: 'x', seconds, ...extra })
const scene = (id, heading, actId, shots = []) => ({ id, heading, location: '', time: '', elements: [], shots, ...(actId && { actId }) })

await ok('an old file without acts gets one, its scenes assigned, updatedAt untouched', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const p = productions.create({ name: 'Old film' })
  // simulate a pre-acts file
  const raw = JSON.parse(fs.readFileSync(productions.file(p.id), 'utf8'))
  delete raw.acts
  raw.updatedAt = '2020-01-01T00:00:00.000Z'
  raw.scenes = [scene('a', 'INT. A - DAY', null, [shot()]), scene('b', 'EXT. B - DAY', null, [shot()])]
  fs.writeFileSync(productions.file(p.id), JSON.stringify(raw))
  const got = productions.get(p.id)
  assert.equal(got.acts.length, 1)
  assert.equal(got.acts[0].title, 'Act 1')
  assert.ok(got.scenes.every((sc) => sc.actId === got.acts[0].id))
  assert.equal(JSON.parse(fs.readFileSync(productions.file(p.id), 'utf8')).updatedAt, '2020-01-01T00:00:00.000Z', 'the migration write does not bump updatedAt')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('setActs validates and re-homes scenes of a removed act; editScene keeps acts as blocks', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const p = productions.create({ name: 'Film' })
  const [act1] = p.acts
  productions.setActs(p.id, [act1, { title: 'Act 2', minutes: 20 }])
  const acts = productions.get(p.id).acts
  assert.equal(acts.length, 2)
  assert.throws(() => productions.setActs(p.id, []), /at least one act/)
  assert.throws(() => productions.setActs(p.id, [{ title: '', minutes: 5 }]), /needs a title/)
  // three scenes in act 1
  productions.editScene(p.id, null, { add: true, heading: 'INT. ONE - DAY' })
  productions.editScene(p.id, null, { add: true, heading: 'INT. TWO - DAY' })
  productions.editScene(p.id, null, { add: true, heading: 'INT. THREE - DAY' })
  let v = productions.get(p.id)
  assert.ok(v.scenes.every((sc) => sc.actId === acts[0].id))
  // assign the middle scene to act 2: it moves to act 2's block (the end)
  const middle = v.scenes[1]
  productions.editScene(p.id, middle.id, { actId: acts[1].id })
  v = productions.get(p.id)
  assert.deepEqual(v.scenes.map((sc) => sc.heading), ['INT. ONE - DAY', 'INT. THREE - DAY', 'INT. TWO - DAY'])
  assert.equal(v.scenes[2].actId, acts[1].id)
  // removing act 2 re-homes its scene into act 1
  productions.setActs(p.id, [acts[0]])
  v = productions.get(p.id)
  assert.ok(v.scenes.every((sc) => sc.actId === acts[0].id))
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('a scene moved across an act boundary joins the act it moved into', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const p = productions.create({ name: 'Film' })
  const [act1] = p.acts
  productions.setActs(p.id, [act1, { title: 'Act 2', minutes: 20 }])
  const acts = productions.get(p.id).acts
  productions.editScene(p.id, null, { add: true, heading: 'INT. ONE - DAY' })
  productions.editScene(p.id, null, { add: true, heading: 'INT. TWO - DAY', actId: acts[1].id })
  let v = productions.get(p.id)
  const one = v.scenes[0]
  productions.editScene(p.id, one.id, { move: 1 })
  v = productions.get(p.id)
  assert.deepEqual(v.scenes.map((sc) => sc.heading), ['INT. TWO - DAY', 'INT. ONE - DAY'])
  assert.equal(v.scenes[1].actId, acts[1].id, 'the moved scene took the act it landed in')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('migration: a feature and its sequences become one project with acts', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  // two sequence productions
  const s1 = productions.create({ name: 'Film · Opening' })
  productions.patch(s1.id, (q) => {
    q.scenes = [{ ...scene('a1', 'INT. KITCHEN - DAY', q.acts[0].id, [shot(5, { plan: { start: '2026-03-02', end: '2026-03-02' } })]), elements: [{ type: 'action', text: 'Tess waits by the kettle.' }] }]
    q.cast = [{ characterId: 'tess', as: 'Tess' }]
    q.locations = [{ id: 'l1', name: 'Kitchen', description: '', pictures: [] }]
  })
  const s2 = productions.create({ name: 'Film · Chase' })
  productions.patch(s2.id, (q) => {
    q.scenes = [{ ...scene('b1', 'EXT. STREET - NIGHT', q.acts[0].id, [shot(4, { plan: { start: '2026-03-03', end: '2026-03-03' } })]), elements: [{ type: 'action', text: 'Tess runs. Mara follows.' }] }]
    q.cast = [{ characterId: 'tess', as: 'Tess' }, { characterId: null, as: 'Mara', description: '', face: null }]
  })
  // the feature over them
  const featuresDir = path.join(dataDir, 'features')
  fs.mkdirSync(featuresDir, { recursive: true })
  fs.writeFileSync(
    path.join(featuresDir, 'feat01.json'),
    JSON.stringify({
      id: 'feat01',
      kind: 'feature',
      name: 'The Film',
      logline: 'Two people.',
      aspect: '16:9',
      targetMinutes: 90,
      story: 'It begins in a kitchen.',
      acts: [
        { id: 'actA', n: 1, title: 'Act I', minutes: 30 },
        { id: 'actB', n: 2, title: 'Act II', minutes: 60 }
      ],
      sequences: [
        { id: s2.id, actId: 'actB', order: 1, title: 'Chase', logline: '' },
        { id: s1.id, actId: 'actA', order: 1, title: 'Opening', logline: '' }
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
  )
  const r = migrateFeatures({ dataDir, productions })
  assert.equal(r.migrated, 1)
  const film = productions.list().find((p) => p.name === 'The Film')
  assert.ok(film, 'the merged project is in the list')
  const v = productions.get(film.id)
  assert.deepEqual(v.acts.map((a) => a.title), ['Act I', 'Act II'])
  assert.equal(v.scenes.length, 2)
  assert.equal(v.scenes[0].heading, 'INT. KITCHEN - DAY', 'act order, then sequence order')
  assert.equal(v.scenes[0].actId, 'actA')
  assert.equal(v.scenes[1].actId, 'actB')
  assert.deepEqual(v.cast.map((c) => c.as), ['Tess', 'Mara'], 'cast unioned by name')
  assert.equal(v.story, 'It begins in a kitchen.')
  assert.equal(v.targetSeconds, 5400)
  // the sequences are archived out of the list, the feature marked
  assert.ok(!productions.list().some((p) => p.id === s1.id || p.id === s2.id), 'sequences hidden from Projects')
  assert.equal(JSON.parse(fs.readFileSync(path.join(featuresDir, 'feat01.json'), 'utf8')).migratedTo, film.id)
  // idempotent
  assert.equal(migrateFeatures({ dataDir, productions }).migrated, 0)
  // and the acts DOOD reads the merged project
  const d = doodActs(v)
  const tess = d.cast.find((c) => c.name === 'Tess')
  assert.deepEqual(tess.days.map((x) => x.date), ['2026-03-02', '2026-03-03'])
  assert.deepEqual(tess.sequences.sort(), ['Act I', 'Act II'])
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('doodActs counts a scene without dates as unscheduled', () => {
  const p = {
    name: 'Film',
    acts: [{ id: 'a1', title: 'Act 1', minutes: 10 }],
    cast: [{ as: 'Tess' }],
    scenes: [
      { ...scene('a', 'INT. X - DAY', 'a1', [shot(5)]), elements: [{ type: 'action', text: 'Tess waits.' }] },
      { ...scene('b', 'INT. Y - DAY', 'a1', [shot(5, { plan: { start: '2026-03-02', end: '2026-03-02' } })]), elements: [{ type: 'action', text: 'Tess runs.' }] }
    ]
  }
  const d = doodActs(p)
  assert.equal(d.unscheduled, 1)
  assert.equal(d.cast[0].dayCount, 1)
})

console.log(`\n${n} ok`)
