import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Blender } from '../src/service/blender.js'
import { BlenderMcp } from '../src/service/blenderMcp.js'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-designed-live-'))
const film = {
  id: 'live-film', name: 'Two designed scenes', aspect: '16:9', logline: 'A train crossing and an empty platform.', locations: [], cast: [{ characterId: null, as: 'Maya' }], scenes: [
    { id: 'mountain', heading: 'EXT. MOUNTAIN RAIL - GOLDEN', location: 'Mountain rail', animatorNotes: 'Reveal the scale, then Maya signals the driver.', shots: [{ id: 'train-shot', shotNumber: 1, seconds: 2, action: 'A train crosses the high pass while Maya signals.', camera: 'FPV dive then close-up', characters: ['Maya'], beats: [] }] },
    { id: 'empty', heading: 'INT. EMPTY OBSERVATORY - NIGHT', location: 'Observatory', animatorNotes: 'No people: the machine moves by itself.', shots: [{ id: 'empty-shot', shotNumber: 1, seconds: 1, action: 'The empty telescope turns toward the sky.', camera: 'Slow crane up', characters: [], beats: [] }] }
  ]
}
const guidance = []
const films = { get: () => film, view: async () => film, shotList: () => '# Designed live test', setShotGuidance: (_film, shot, file) => guidance.push({ shot, file }) }
const blender = new Blender({ dataDir: dir, resourcesDir: path.join(root, 'resources'), films: () => films, characters: () => [], getExe: () => '/usr/bin/blender', exportsDir: path.join(dir, 'exports') })
const mcp = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const mountain = mcp.designs.begin({ filmId: film.id, sceneId: 'mountain', reset: true, brief: 'The train is tiny against the ridge. Maya’s signal is the story turn.', storyChange: 'Maya authorizes the crossing.', continuity: 'Train travels screen-left to screen-right.' })
mcp.designs.setEnvironment(mountain.id, { timeOfDay: 'GOLDEN', groundSize: 100, groundColor: [0.25, 0.3, 0.2, 1], fogDensity: 0.1 })
mcp.designs.append(mountain.id, 'terrains', [{ name: 'North_ridge', size: [90, 36], height: 9, roughness: 1.2, seed: 18, location: [0, 35, -2], color: [0.25, 0.28, 0.24, 1] }])
mcp.designs.append(mountain.id, 'objects', [
  { name: 'Train_body', shape: 'cube', location: [0, 0, 1.1], scale: [4.5, 1.1, 1.1], color: [0.12, 0.28, 0.5, 1], purpose: 'Moving train' },
  { name: 'Train_cab', shape: 'cube', location: [3.4, 0, 2.1], scale: [1.2, 1, 0.8], color: [0.08, 0.18, 0.32, 1] },
  { name: 'Signal_post', shape: 'cylinder', location: [-2, -2, 1.4], scale: [0.08, 0.08, 2.8], color: [0.2, 0.2, 0.22, 1] },
  { name: 'Signal_lamp', shape: 'sphere', location: [-2, -2, 2.9], scale: [0.25, 0.25, 0.25], color: [0.8, 0.12, 0.05, 1], emission: 3 }
])
mcp.designs.append(mountain.id, 'curves', [
  { name: 'Rail_left', points: [[-30, -0.65, 0.08], [30, -0.65, 0.08]], bevelDepth: 0.045 },
  { name: 'Rail_right', points: [[-30, 0.65, 0.08], [30, 0.65, 0.08]], bevelDepth: 0.045 }
])
mcp.designs.append(mountain.id, 'scatters', [{ name: 'Pine', shape: 'cone', area: { x: 0, y: 12, width: 50, length: 18 }, count: 30, seed: 9, scale: [0.8, 0.8, 3.5], scaleRange: [0.7, 1.5], colorRange: [[0.08, 0.22, 0.1, 1], [0.14, 0.3, 0.13, 1]] }])
mcp.designs.append(mountain.id, 'placeholders', [{ name: 'Maya', role: 'hero', location: [-4, -4, 0], facing: 0, paths: [{ frame: 1, location: [-4, -4, 0], facing: 0 }, { frame: 48, location: [-3.5, -3.5, 0], facing: 45 }], poses: [{ frame: 1, pose: 'stand' }, { frame: 25, pose: 'point', facing: 45 }] }])
mcp.designs.cameraPreset(mountain.id, { name: 'FPV_train', preset: 'fpv', shotId: 'train-shot', beatId: 'dive', startFrame: 1, endFrame: 24, lens: 24, waypoints: [{ location: [-12, -20, 16], lookAt: [0, 0, 1] }, { location: [1, -9, 6], lookAt: [0, 0, 1] }] })
mcp.designs.frameSubject(mountain.id, { name: 'Maya_signal', subject: 'Maya', shotSize: 'close-up', shotId: 'train-shot', beatId: 'signal', startFrame: 25, endFrame: 48, angle: 0 })
mcp.designs.setBeat(mountain.id, { id: 'dive', shotId: 'train-shot', startFrame: 1, endFrame: 24, camera: 'FPV_train', action: 'FPV dives toward the moving train.' })
mcp.designs.setBeat(mountain.id, { id: 'signal', shotId: 'train-shot', startFrame: 25, endFrame: 48, camera: 'Maya_signal', action: 'Maya raises her arm to authorize the crossing.' })
mcp.designs.append(mountain.id, 'textStrips', [{ text: 'EXT. MOUNTAIN RAIL — FPV / MAYA SIGNAL', startFrame: 1, endFrame: 48 }])
mcp.designs.writeText(mountain.id, 'Prompt_1_1', 'FPV dive over a mountain railway; cut to Maya signaling. Placeholder previz only.')

const empty = mcp.designs.begin({ filmId: film.id, sceneId: 'empty', reset: true, brief: 'An empty observatory. No character placeholders. The telescope moves on its own.', storyChange: 'The machine appears autonomous.' })
mcp.designs.setEnvironment(empty.id, { timeOfDay: 'NIGHT', groundSize: 30, groundColor: [0.08, 0.09, 0.13, 1] })
mcp.designs.append(empty.id, 'objects', [
  { name: 'Observatory_floor', shape: 'cylinder', location: [0, 0, 0.15], scale: [4, 4, 0.3], color: [0.2, 0.22, 0.28, 1] },
  { name: 'Telescope_base', shape: 'cylinder', location: [0, 0, 1], scale: [0.6, 0.6, 2], color: [0.3, 0.32, 0.38, 1] },
  { name: 'Telescope_tube', shape: 'cylinder', location: [0, 0, 2.5], rotation: [0, 55, 0], scale: [0.35, 0.35, 3.5], color: [0.35, 0.42, 0.52, 1], keyframes: [{ frame: 1, rotation: [0, 35, 0] }, { frame: 24, rotation: [0, 70, 0] }] },
  { name: 'Control_screen', shape: 'text', text: 'AUTO TRACK', location: [-2, 1, 1.4], rotation: [90, 0, 0], scale: [0.5, 0.5, 0.5], color: [0.1, 0.7, 0.8, 1], emission: 2 }
])
mcp.designs.cameraPreset(empty.id, { name: 'Observatory_crane', preset: 'crane-up', shotId: 'empty-shot', startFrame: 1, endFrame: 24, location: [5, -7, 1.4], lookAt: [0, 0, 1.8], height: 3, lens: 32 })
mcp.designs.setBeat(empty.id, { id: 'empty-machine', shotId: 'empty-shot', startFrame: 1, endFrame: 24, camera: 'Observatory_crane', action: 'The empty telescope turns.' })
mcp.writeProductionNotes(film.id, 'Golden exteriors and cool night interiors. No real people. Color-only previz.')

const started = mcp.start(film.id, { sceneIds: film.scenes.map((scene) => scene.id), render: true, mode: 'design-ready', overnight: true })
let operation
for (let i = 0; i < 1200; i++) {
  operation = mcp.get(started.id)
  if (['completed', 'completed_with_errors', 'error'].includes(operation.status)) break
  await new Promise((resolve) => setTimeout(resolve, 500))
}
assert.equal(operation.status, 'completed', JSON.stringify(operation.scenes.map((scene) => ({ id: scene.id, status: scene.status, error: scene.error }))))
assert.equal(operation.completed, 2)
assert.equal(guidance.length, 2)
assert.ok(guidance.every((item) => fs.existsSync(item.file)))
assert.ok(operation.report?.html && fs.existsSync(operation.report.html))

const builtMountain = operation.scenes.find((scene) => scene.id === 'mountain')
const builtEmpty = operation.scenes.find((scene) => scene.id === 'empty')
assert.equal(builtMountain.validation.working.people.length, 1)
assert.equal(builtEmpty.validation.working.people.length, 0)
assert.ok(builtMountain.validation.working.sceneBrief.includes('Maya'))
assert.ok(builtEmpty.validation.working.sceneBrief.includes('no character figures'))
assert.ok(builtMountain.validation.working.markers.some((marker) => marker.frame === 25 && marker.camera === 'Maya_signal'))
assert.ok(builtMountain.validation.working.objects.some((object) => object.name === 'Train_body'))
assert.ok(builtEmpty.validation.working.objects.some((object) => object.name === 'Telescope_tube'))
assert.notDeepEqual(builtMountain.validation.working.objects.map((object) => object.name), builtEmpty.validation.working.objects.map((object) => object.name))
for (const scene of operation.scenes) {
  assert.equal(scene.proofs.length, 3)
  assert.ok(scene.renders.some((render) => render.file.endsWith('.mp4')))
  assert.ok(fs.existsSync(path.join(scene.dir, 'out', `previz_scene_${String(scene.number).padStart(2, '0')}.mp4`)))
}
const brief = await mcp.readTextBlock({ designId: mountain.id, name: 'SCENE_BRIEF' })
assert.match(brief.content, /STORY CONTEXT/)
const review = await mcp.renderPreview({ designId: mountain.id, frames: [1, 25, 48] })
assert.equal(review.previews.length, 3)

const revisionOperation = mcp.saveDesign(mountain.id, { render: false })
let revision
for (let i = 0; i < 300; i++) {
  revision = mcp.get(revisionOperation.id)
  if (['completed', 'completed_with_errors', 'error'].includes(revision.status)) break
  await new Promise((resolve) => setTimeout(resolve, 100))
}
assert.equal(revision.status, 'completed')
assert.match(path.basename(revision.scenes[0].blendFiles[0]), /_v2\.blend$/)
assert.notEqual(revision.scenes[0].blendFiles[0], builtMountain.blendFiles[0])
assert.ok(fs.existsSync(builtMountain.blendFiles[0]))

console.log(JSON.stringify({ dir, operation: { id: operation.id, report: operation.report, scenes: operation.scenes.map((scene) => ({ id: scene.id, dir: scene.dir, blend: scene.blendFiles[0], proofs: scene.proofs, warnings: scene.warnings, objects: scene.validation.working.objects.length, cameras: scene.validation.working.cameras.length, people: scene.validation.working.people.length })) }, review: review.previews, revision: revision.scenes[0].blendFiles[0], guidance }, null, 2))
console.log('\nLIVE BLENDER DESIGN CHECKS PASSED')
if (!process.argv.includes('--keep')) fs.rmSync(dir, { recursive: true, force: true })
