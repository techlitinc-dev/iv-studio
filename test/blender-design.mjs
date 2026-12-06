import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BlenderDesigns, applySceneDesign, cameraPreset } from '../src/service/blenderDesign.js'
import { BlenderMcp } from '../src/service/blenderMcp.js'
import { bundleFilm } from '../src/service/blender.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-design-'))
let passed = 0
const ok = (name) => { passed++; console.log(`ok  ${name}`) }
const film = {
  id: 'film1', name: 'Designed film', aspect: '16:9', scenes: [
    { id: 'mountain', heading: 'EXT. MOUNTAIN PASS - DAY', location: 'Mountain pass', shots: [{ id: 'train-shot', seconds: 5, action: 'The train crosses the pass.' }] },
    { id: 'station', heading: 'INT. STATION - NIGHT', location: 'Station', shots: [{ id: 'maya-shot', seconds: 5, action: 'Maya points down the platform.' }] }
  ]
}
const films = { get: () => film }
const designs = new BlenderDesigns({ dataDir: dir, films: () => films })
const design = designs.begin({ filmId: 'film1', sceneId: 'mountain', brief: 'The pass isolates the train.', reset: true })
designs.setEnvironment(design.id, { timeOfDay: 'GOLDEN', groundSize: 120 })
designs.append(design.id, 'objects', [{ name: 'Train_body', shape: 'cube', location: [0, 0, 1], scale: [4, 1, 1], color: [0.2, 0.3, 0.5, 1] }])
designs.append(design.id, 'curves', [{ name: 'Rail_left', points: [[-20, 0, 0], [20, 0, 0]], vehicle: { object: 'Train_body', startFrame: 1, endFrame: 120 } }])
designs.append(design.id, 'terrains', [{ name: 'North_ridge', size: 80, height: 12, seed: 7 }])
designs.append(design.id, 'scatters', [{ name: 'Pines', shape: 'cone', area: { width: 30, length: 20 }, count: 25, seed: 4 }])
assert.equal(designs.get(design.id).objects[0].name, 'Train_body')
assert.equal(designs.get(design.id).scatters[0].count, 25)
ok('structured environment, object, curve, terrain and scatter instructions persist')

designs.cameraPreset(design.id, { name: 'FPV_train', preset: 'fpv', startFrame: 1, endFrame: 120, waypoints: [{ location: [-8, -5, 8], lookAt: [0, 0, 1] }, { location: [8, 2, 3], lookAt: [0, 0, 1] }] })
designs.setBeat(design.id, { id: 'crossing', shotId: 'train-shot', startFrame: 1, endFrame: 120, camera: 'FPV_train', action: 'Train crosses.' })
const merged = applySceneDesign(film.scenes[0], designs.get(design.id))
assert.equal(merged.compose.objects.length, 1)
assert.equal(merged.shots[0].beats[0].from, 0)
assert.equal(merged.shots[0].beats[0].to, 5)
assert.equal(merged.shots[0].beats[0].camera, 'FPV_train')
ok('inclusive beat frames convert to exact shot timing and retain the designed camera')

const orbit = cameraPreset({ preset: 'orbit-left', startFrame: 1, endFrame: 121, location: [0, -5, 2], lookAt: [0, 0, 1], degrees: 90 })
assert.equal(orbit.keyframes.length, 9)
assert.equal(orbit.keyframes[0].frame, 1)
assert.equal(orbit.keyframes[8].frame, 121)
assert.ok(Math.abs(orbit.keyframes[8].location[0] - 5) < 0.00001)
ok('camera presets generate deterministic position, look-at and lens paths')

const second = designs.begin({ filmId: 'film1', sceneId: 'station', reset: true })
designs.append(second.id, 'placeholders', [{ name: 'Maya', role: 'hero', location: [0, 0, 0] }])
designs.pose(second.id, 'Maya', { frame: 48, pose: 'point', facing: 90 })
designs.move(second.id, 'Maya', [{ frame: 1, location: [2, 1, 0], facing: 45 }, { frame: 120, location: [3, 0, 0], facing: 90 }])
const framed = designs.frameSubject(second.id, { subject: 'Maya', shotSize: 'close-up', shotId: 'maya-shot', startFrame: 1, endFrame: 120 })
assert.equal(framed.camera.lens, 65)
assert.equal(framed.camera.focusObject, 'Maya')
assert.equal(designs.get(second.id).placeholders[0].poses[0].pose, 'point')
assert.deepEqual(designs.get(second.id).placeholders[0].location, [2, 1, 0])
assert.equal(designs.get(second.id).placeholders[0].facing, 45)
assert.equal(designs.get(second.id).placeholders[0].paths.length, 0)
ok('placeholders support roles, poses, static repositioning and automatic subject framing')

const asset = designs.saveAsset({ designId: design.id, name: 'Mountain rail set', objectNames: ['Train_body'] })
assert.equal(asset.objects.length, 1)
assert.equal(asset.terrains.length, 0)
designs.appendAsset(second.id, asset.id, { offset: [10, 0, 0], prefix: 'Saved_' })
assert.equal(designs.get(second.id).objects[0].name, 'Saved_Train_body')
assert.deepEqual(designs.get(second.id).objects[0].location, [10, 0, 1])
assert.equal(designs.listAssets({ query: 'mountain' }).length, 1)
ok('set assets save selected geometry and recall it with continuity-preserving offsets')

const reloaded = new BlenderDesigns({ dataDir: dir, films: () => films })
assert.equal(reloaded.find('film1', 'mountain').cameras[0].name, 'FPV_train')
reloaded.writeText(design.id, 'SCENE_BRIEF', 'User revised the brief in another process.')
assert.equal(designs.find('film1', 'mountain').brief, 'User revised the brief in another process.')
ok('designs and brief edits round-trip across desktop and MCP processes')

const audio = path.join(dir, 'train.wav')
fs.writeFileSync(audio, 'sound')
designs.append(design.id, 'audio', [{ kind: 'sfx', file: audio, startFrame: 1, endFrame: 120 }])
const packed = bundleFilm({ ...film, scenes: [applySceneDesign(film.scenes[0], designs.get(design.id))] })
assert.ok(packed.film.scenes[0].compose.audio[0].file.startsWith('media/'))
assert.ok(packed.files.some((entry) => entry.src === audio))
ok('designed audio is bundled beside the film for synchronized Blender strips')

const blender = { async inspectBlend(file) { return { file, working: { sceneId: 'mountain', frameStart: 1, frameEnd: 120, cameras: [{ name: 'FPV_train', frameStart: 1, frameEnd: 120 }], markers: [{ frame: 1, camera: 'FPV_train' }], people: [], sceneBrief: 'brief' }, references: [], proof: null, proofs: [] } } }
const mcp = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const blend = path.join(dir, 'Scene_01_pass.blend')
fs.writeFileSync(blend, 'original')
const operation = { id: 'blender_test', filmId: 'film1', filmName: film.name, status: 'completed', createdAt: new Date().toISOString(), scenes: [{ id: 'mountain', number: 1, heading: 'Pass', status: 'ready', blendFiles: [blend], blendHashes: { [blend]: 'original-hash' }, warnings: [] }] }
mcp.write(operation)
const revision = mcp.revisionFor('film1', 'mountain')
assert.equal(revision.previzRevision, 2)
assert.equal(revision.previousUserEdited, true)
assert.equal(revision.previousBlend, blend)
ok('a changed previous .blend is detected and the next build is revision-safe')

const report = mcp.writeReport(mcp.get(operation.id))
assert.ok(fs.existsSync(report.html))
assert.ok(fs.existsSync(report.markdown))
assert.match(fs.readFileSync(report.markdown, 'utf8'), /Designed film/)
mcp.writeProductionNotes('film1', 'Shared film palette and continuity notes.')
assert.equal(mcp.productionNotes('film1'), 'Shared film palette and continuity notes.')
ok('morning reports and film-wide production notes persist')

const feedback = []
const power = []
let agentMcp
const agentBlender = {
  async exportBlend(_filmId, opts) {
    const bundle = path.join(dir, `agent-${feedback.length}`)
    fs.mkdirSync(path.join(bundle, 'scenes'), { recursive: true })
    const file = path.join(bundle, 'scenes', 'Scene_01.blend')
    fs.writeFileSync(file, 'agent-built')
    assert.ok(opts.designs.mountain)
    return { dir: bundle, blends: [file] }
  },
  async inspectBlend(file) {
    return { file, working: { sceneId: 'mountain', frameStart: 1, frameEnd: 120, cameras: [{ name: 'Cam', frameStart: 1 }], markers: [{ frame: 1, camera: 'Cam' }], people: [], sceneBrief: 'Designed brief' }, references: [], proof: null, proofs: [] }
  }
}
agentMcp = new BlenderMcp({
  dataDir: dir,
  blender: agentBlender,
  films: () => films,
  onPower: (active) => power.push(active),
  designer: async ({ sceneId, previousError }) => {
    feedback.push(previousError || null)
    if (feedback.length === 1) throw new Error('Design needs a camera revision')
    agentMcp.designs.begin({ filmId: 'film1', sceneId, reset: true })
  }
})
const agentRun = agentMcp.start('film1', { sceneIds: ['mountain'], mode: 'agent-designed', overnight: true })
for (let i = 0; i < 100 && !['completed_with_errors', 'completed'].includes(agentMcp.get(agentRun.id).status); i++) await new Promise((resolve) => setTimeout(resolve, 5))
assert.equal(agentMcp.get(agentRun.id).status, 'completed_with_errors')
agentMcp.resume(agentRun.id)
for (let i = 0; i < 100 && agentMcp.get(agentRun.id).status !== 'completed'; i++) await new Promise((resolve) => setTimeout(resolve, 5))
assert.equal(agentMcp.get(agentRun.id).status, 'completed', JSON.stringify(agentMcp.get(agentRun.id).scenes.map((scene) => ({ status: scene.status, error: scene.error }))))
assert.deepEqual(feedback, [null, 'Design needs a camera revision'])
assert.deepEqual(power, [true, false, true, false])
ok('agent-designed overnight queues preserve failure feedback and manage wake locks')

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} checks passed`)
