// The Blender guidance loop: a clip rendered in Blender becomes the shot's guidance video, and Film it
// sends it as <Video 1> (productions.js shotRequest + withRoom's guide words), plus the bundle's
// attach-back matching (blender.js attachGuidance).
//   node test/guidance.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions, withRoom } from '../src/service/productions.js'
import { Blender } from '../src/service/blender.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-guidance-test-'))

const makeProductions = (dataDir) =>
  new Productions({
    dataDir,
    studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'proj1' }), getProject: () => ({}) }),
    edits: null,
    localCopy: (f) => f,
    previs: () => null
  })

await ok('withRoom writes the follow-the-video words for a guidance clip without a stage', () => {
  const out = withRoom('[Shot 1] Tess waits.', { place: 'Bus Stop', sketch: false, room: false, guide: true })
  assert.match(out, /Its camera move and blocking follow <Video 1>\./)
  assert.match(out, /<Video 1> \(camera movement and blocking\): partially_preserved/)
  assert.match(out, /follow <Video 1> exactly/)
  const plain = withRoom('[Shot 1] Tess waits.', { place: 'Bus Stop', sketch: false, room: false })
  assert.ok(!plain.includes('<Video 1>'), 'no video, no video words')
})

await ok('a shot with guidance films in reference mode with the clip as <Video 1>', async () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const guide = path.join(dataDir, 'render.mp4')
  fs.writeFileSync(guide, 'video')
  const p = productions.create({ name: 'Film' })
  productions.patch(p.id, (q) => {
    q.scenes = [{ id: 'sc1', heading: 'EXT. BUS STOP - DAY', location: 'Bus Stop', time: 'Day', elements: [], actId: q.acts[0].id, shots: [{ id: 'sh1', action: 'Tess waits.', prompt: '[Shot 1] Tess waits.', seconds: 5, characters: [] }] }]
  })
  // without guidance: text mode (no sketch, no room, no faces)
  let { input } = await productions.shotRequest(p.id, 'sh1')
  assert.equal(input.mode, 'text')
  // attach guidance
  productions.setShotGuidance(p.id, 'sh1', guide)
  ;({ input } = await productions.shotRequest(p.id, 'sh1'))
  assert.equal(input.mode, 'reference')
  assert.deepEqual(input.media, [{ kind: 'video', file: guide, hasAudio: false }])
  assert.match(input.prompt, /follow <Video 1> exactly/)
  const { filmed } = await productions.shotRequest(p.id, 'sh1')
  assert.equal(filmed.guidance, guide)
  // clearing goes back to text mode
  productions.setShotGuidance(p.id, 'sh1', null)
  ;({ input } = await productions.shotRequest(p.id, 'sh1'))
  assert.equal(input.mode, 'text')
  assert.throws(() => productions.setShotGuidance(p.id, 'sh1', '/gone.mp4'), /isn’t there/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('attachGuidance matches clips to shots by manifest id, then by filename label', () => {
  const dataDir = tmp()
  const dir = path.join(dataDir, 'bundle')
  const outDir = path.join(dir, 'out')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify({ filmId: 'film1', shotMap: [{ id: 'shA', label: '1.1' }, { id: 'shB', label: '1.2' }, { id: 'shC', label: '2.1' }] }))
  // 1.1 matched by the manifest's id, 1.2 by its filename, 9.9 matches nothing
  fs.writeFileSync(path.join(outDir, 'shot_1_1.mp4'), 'a')
  fs.writeFileSync(path.join(outDir, 'shot_1_2.mp4'), 'b')
  fs.writeFileSync(path.join(outDir, 'shot_9_9.mp4'), 'c')
  fs.writeFileSync(path.join(outDir, 'previz.json'), JSON.stringify({ shots: [{ id: 'shA', label: '1.1', file: 'shot_1_1.mp4' }] }))
  const calls = []
  const b = new Blender({ dataDir, resourcesDir: dataDir, films: () => ({ setShotGuidance: (fid, sid, file) => calls.push([fid, sid, path.basename(file)]) }) })
  const r = b.attachGuidance('film1', dir)
  assert.deepEqual(r.attached.map((x) => x.shotId), ['shA', 'shB'])
  assert.deepEqual(r.missed, ['shot_9_9.mp4'])
  assert.deepEqual(calls, [['film1', 'shA', 'shot_1_1.mp4'], ['film1', 'shB', 'shot_1_2.mp4']])
  // a single file attaches alone
  calls.length = 0
  const one = b.attachGuidance('film1', dir, { file: path.join(outDir, 'shot_1_2.mp4') })
  assert.deepEqual(one.attached.map((x) => x.shotId), ['shB'])
  assert.equal(calls.length, 1)
  assert.throws(() => b.attachGuidance('film1', path.join(dataDir, 'nowhere')), /No out folder/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
