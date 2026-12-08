import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BlenderMcp } from '../src/service/blenderMcp.js'
import { Blender } from '../src/service/blender.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-mcp-'))
const film = {
  id: 'film1',
  name: 'Three Scenes',
  scenes: [
    { id: 's1', heading: 'INT. ONE - DAY', shots: [{ id: 'a', action: 'One', seconds: 5 }] },
    { id: 's2', heading: 'INT. TWO - DAY', shots: [{ id: 'b', action: 'Two', seconds: 5 }] },
    { id: 's3', heading: 'EXT. THREE - NIGHT', shots: [{ id: 'c', action: 'Three', seconds: 5 }] }
  ]
}
const films = { get: () => film }
const calls = []
const blender = {
  exports: [],
  async exportBlend(_filmId, opts) {
    calls.push(opts)
    if (opts.scenes[0] === 's2' && !this.recovered) throw new Error('Scene two failed')
    const outDir = path.join(dir, `bundle-${opts.scenes[0]}-${calls.length}`)
    this.exports.push({ dir: outDir, blends: [path.join(outDir, 'Scene.blend')] })
    return { dir: outDir, blends: [path.join(outDir, 'Scene.blend')] }
  },
  async build(dir) { return { added: [{ bundle: dir, file: `${dir}/shot.mp4` }] } },
  attachGuidance(_filmId, dir) { return { attached: [{ file: `${dir}/shot.mp4` }], missed: [] } },
  sync() { return [] },
  runs() { return this.exports.flatMap((e) => [{ bundle: e.dir, file: `${e.dir}/shot.mp4` }]) },
  cancelBuild() { this.cancelled = true }
}
const wait = async (mcp, id, statuses) => {
  for (let i = 0; i < 100; i++) {
    const operation = mcp.get(id)
    if (statuses.includes(operation.status)) return operation
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error(`Operation did not reach ${statuses}`)
}

const mcp = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const started = mcp.start('film1', { render: true, takes: true })
let operation = await wait(mcp, started.id, ['completed_with_errors'])
assert.equal(operation.completed, 2)
assert.equal(operation.failed, 1)
assert.equal(operation.scenes[0].status, 'attached')
assert.equal(operation.scenes[1].status, 'error')
assert.equal(operation.scenes[2].status, 'attached')
assert.equal(calls.every((opts) => opts.scenes.length === 1), true)
assert.equal(new Set(operation.scenes.map((s) => s.dir)).size, 3)
console.log('ok  scenes build independently and one failure preserves the other scenes')

blender.recovered = true
mcp.resume(operation.id, { sceneIds: ['s2'] })
operation = await wait(mcp, started.id, ['completed'])
assert.equal(operation.failed, 0)
assert.equal(operation.scenes[1].status, 'attached')
assert.equal(calls.filter((opts) => opts.scenes[0] === 's1').length, 1)
assert.equal(calls.filter((opts) => opts.scenes[0] === 's2').length, 2)
assert.equal(calls.filter((opts) => opts.scenes[0] === 's3').length, 1)
console.log('ok  resume retries only the failed scene')

const cancelling = mcp.start('film1', { render: false })
assert.equal(mcp.cancel(cancelling.id), true)
operation = await wait(mcp, cancelling.id, ['cancelled'])
assert.equal(operation.status, 'cancelled')
mcp.resume(cancelling.id)
operation = await wait(mcp, cancelling.id, ['completed'])
assert.equal(operation.completed, 3)
assert.equal(mcp.cancel(cancelling.id), false)
console.log('ok  cancellation stops the queue and resume completes pending scenes')

operation.status = 'running'
operation.scenes[0].status = 'building'
mcp.write(operation)
const restarted = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const paused = restarted.get(cancelling.id)
assert.equal(paused.status, 'paused')
assert.equal(paused.scenes[0].status, 'paused')
restarted.resume(cancelling.id)
operation = await wait(restarted, cancelling.id, ['completed'])
assert.equal(operation.completed, 3)
console.log('ok  operations persist and restart as explicitly resumable, never unexpectedly rendering')

const imported = restarted.importRenders(cancelling.id)
assert.equal(imported.attached.length, 3)
assert.equal(restarted.list().length, 2)
assert.equal(restarted.list()[0].id, cancelling.id)
console.log('ok  imports are scoped to each scene and operation history stays queryable')

const lockFile = path.join(dir, 'blender', 'mcp-operations', 'build.lock')
fs.writeFileSync(lockFile, JSON.stringify({ id: 'other-process', pid: process.pid, at: new Date().toISOString() }))
assert.throws(() => restarted.start('film1'), /other-process/)
fs.rmSync(lockFile, { force: true })
console.log('ok  the cross-process lock prevents desktop and MCP clients from building concurrently')

const manual = new Blender({ dataDir: dir, resourcesDir: dir, films: () => films })
const remote = new Blender({ dataDir: dir, resourcesDir: dir, films: () => films, exportsDir: path.join(dir, 'blender', 'mcp-exports') })
assert.notEqual(manual.exportsDir, remote.exportsDir)
assert.equal(remote.exportsDir, path.join(dir, 'blender', 'mcp-exports'))
console.log('ok  manual and MCP exports use separate folder trees')

// agent-designed mode fails fast at queue time when Hermes isn't there, instead of erroring every scene
const guarded = new BlenderMcp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-mcp-guard-')), blender, films: () => films, designer: () => {}, designerReady: () => false })
assert.throws(() => guarded.start('film1', { mode: 'agent-designed' }), /needs Hermes/)
guarded.start('film1', { mode: 'template-designed' })
await wait(guarded, guarded.list()[0].id, ['completed', 'completed_with_errors'])
console.log('ok  agent-designed mode without Hermes fails at queue time, not per scene')

// deleting an operation removes its record and report; the exports on disk stay
const keptDir = restarted.get(cancelling.id).scenes.find((s) => s.dir)?.dir
if (keptDir) fs.mkdirSync(keptDir, { recursive: true })
const remaining = restarted.remove(cancelling.id)
assert.equal(remaining.some((op) => op.id === cancelling.id), false)
assert.equal(fs.existsSync(path.join(dir, 'blender', 'mcp-operations', `${cancelling.id}.json`)), false)
assert.equal(!keptDir || fs.existsSync(keptDir), true)
assert.throws(() => restarted.get(cancelling.id), /No Blender MCP operation/i)
console.log('ok  deleting an operation removes its record and keeps exports on disk')

// the external-agent kit: the brief and beat images go out, the agent's design JSON comes back
const { beatFingerprint, normalizeBeats } = await import('../src/service/storyOperations.js')
const { STORYBOARD_STYLE } = await import('../src/service/storyboard.js')
const beatImage = path.join(dir, 'beat.png')
fs.writeFileSync(beatImage, 'png')
film.cast = [{ as: 'Riya', outfit: 'blue dress' }]
const normBeat = normalizeBeats(film.scenes[0].shots[0])[0]
film.storyboard = { images: { [normBeat.id]: { file: beatImage, style: STORYBOARD_STYLE, sourceFingerprint: beatFingerprint(film.scenes[0].shots[0], normBeat), approved: true } } }
const kit = restarted.exportAgentKit('film1', { sceneIds: ['s1'] })
assert.equal(kit.scenes, 1)
assert.equal(kit.images, 1)
const briefText = fs.readFileSync(kit.brief, 'utf8')
assert.match(briefText, /Riya: a red mannequin wearing blue dress/)
assert.match(briefText, /design_<sceneId>\.json/)
assert.match(briefText, /frames 1–120/)
assert.ok(fs.existsSync(path.join(kit.dir, 'contract.json')))
assert.equal(fs.readdirSync(path.join(kit.dir, 'images')).length, 1)
const designFile = path.join(dir, 'design_s1.json')
fs.writeFileSync(designFile, JSON.stringify({ filmId: 'film1', sceneId: 's1', name: 'INT. ONE - DAY', placeholders: [{ name: 'Riya', color: [0.8, 0.15, 0.15, 1] }], cameras: [{ name: 'CAM_1', startFrame: 1, endFrame: 120 }] }))
const design = restarted.importDesign('film1', designFile)
assert.equal(design.sceneId, 's1')
assert.equal(design.placeholders.length, 1)
assert.equal(restarted.designs.get(design.id).sceneId, 's1')
assert.throws(() => restarted.importDesign('film1', path.join(dir, 'nope.json')), /not valid JSON/)
console.log('ok  the external agent kit exports the brief and beat images, and its design imports back')

// a stale beat image never travels in the kit — and no sketch or stand-in takes its place
const sketch = path.join(dir, 'sketch.png')
fs.writeFileSync(sketch, 'sketch')
film.scenes[0].shots[0].sketch = sketch
film.storyboard.images[normBeat.id].style = 1 // an old-style record: exists, but not current
const kit2 = restarted.exportAgentKit('film1', { sceneIds: ['s1'] })
assert.equal(kit2.stale, 1)
assert.equal(kit2.images, 0, 'only Story Builder beat images travel — a stale one leaves the beat without a picture')
assert.equal(fs.readdirSync(path.join(kit2.dir, 'images')).length, 0)
assert.match(fs.readFileSync(kit2.brief, 'utf8'), /no current Story Builder reference image/)
console.log('ok  the kit carries Story Builder beat images only; stale ones stay out, with a note')

// reusable environments: built once per location, linked into scene builds, stale on description change
film.locations = [{ name: 'Flat', description: 'a compact flat' }]
film.scenes[0].location = 'Flat'
const envBlend = path.join(dir, 'env-src.blend')
fs.writeFileSync(envBlend, 'blend')
const envCalls = []
const prevExport = blender.exportBlend
blender.exportBlend = async (_f, opts) => {
  envCalls.push(opts)
  return { dir, blends: [envBlend] }
}
const env = await restarted.buildEnvironment('film1', 'Flat')
assert.equal(env.built, true)
assert.equal(env.stale, false)
assert.equal(envCalls[0].environmentOnly, true)
assert.equal(envCalls[0].characters, false)
assert.ok(fs.existsSync(env.file))
// a scene build in that location links the saved environment
restarted.start('film1', { sceneIds: ['s1'] })
await wait(restarted, restarted.list()[0].id, ['completed'])
assert.equal(envCalls.at(-1).environment, env.file, 'the scene build links the location’s environment')
// a hand-edited .blend can replace it; a changed location description marks it stale
const mine = path.join(dir, 'mine.blend')
fs.writeFileSync(mine, 'my set')
assert.equal(restarted.useEnvironmentFile('film1', 'Flat', mine).source, 'file')
film.locations[0].description = 'a compact flat with a balcony'
assert.equal(restarted.environments('film1')[0].stale, true)
assert.equal(restarted.removeEnvironment('film1', 'Flat')[0].built, false)
blender.exportBlend = prevExport
console.log('ok  environments build once per location, link into scene builds, and go stale with the location')

// rows say which scene they build from; matching forgives case and unset location fields
film.scenes[0].location = ''
let envRow = restarted.environments('film1').find((e) => e.location === 'Flat')
assert.equal(envRow.scene, null, 'no scene claims the location yet')
await assert.rejects(() => restarted.buildEnvironment('film1', 'Flat'), /No scene is set/)
film.scenes[0].heading = 'INT. FLAT - DAY'
envRow = restarted.environments('film1').find((e) => e.location === 'Flat')
assert.equal(envRow.scene.id, 's1', 'the heading match forgives case')
console.log('ok  environment rows show their source scene and matching forgives case')

fs.rmSync(dir, { recursive: true, force: true })
console.log('\n13 checks passed')
