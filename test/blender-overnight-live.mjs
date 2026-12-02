import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Blender } from '../src/service/blender.js'
import { BlenderMcp } from '../src/service/blenderMcp.js'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-overnight-'))
const scenes = Array.from({ length: 50 }, (_, index) => ({
  id: `scene_${String(index + 1).padStart(3, '0')}`,
  heading: `${index % 2 ? 'INT' : 'EXT'}. BATCH SET ${index + 1} - ${index % 2 ? 'NIGHT' : 'DAY'}`,
  location: `Batch set ${index + 1}`,
  shots: [{ id: `shot_${index + 1}`, seconds: 1, action: `Blockout variation ${index + 1}`, characters: [] }]
}))
const film = { id: 'overnight-film', name: 'Fifty scene overnight test', aspect: '16:9', scenes, cast: [], locations: [] }
const guidance = []
const films = { get: () => film, view: async () => film, shotList: () => '', setShotGuidance: (_film, shot, file) => guidance.push({ shot, file }) }
const blender = new Blender({ dataDir: dir, resourcesDir: path.join(root, 'resources'), films: () => films, characters: () => [], getExe: () => '/usr/bin/blender', exportsDir: path.join(dir, 'exports') })
const mcp = new BlenderMcp({ dataDir: dir, blender, films: () => films })
for (const [index, scene] of film.scenes.entries()) {
  const design = mcp.designs.begin({ filmId: film.id, sceneId: scene.id, reset: true, brief: `Batch scene ${index + 1}: one editable story block, no characters.` })
  mcp.designs.setEnvironment(design.id, { timeOfDay: index % 2 ? 'NIGHT' : 'DAY', groundSize: 20 })
  mcp.designs.append(design.id, 'objects', [{ name: `Story_block_${index + 1}`, shape: index % 3 ? 'cube' : 'cylinder', location: [index % 5 - 2, 0, 1], scale: [1 + index % 3, 1, 1 + index % 4], color: [0.15 + index % 5 * 0.12, 0.3, 0.5, 1] }])
  mcp.designs.createCamera(design.id, { name: `Camera_${index + 1}`, shotId: scene.shots[0].id, startFrame: 1, endFrame: 24, lens: 30 + index % 4 * 5, location: [index % 3 - 1, -7, 3], lookAt: [0, 0, 1] })
  mcp.designs.setBeat(design.id, { id: `beat_${index + 1}`, shotId: scene.shots[0].id, startFrame: 1, endFrame: 24, camera: `Camera_${index + 1}`, action: scene.shots[0].action })
}
const startedAt = Date.now()
const started = mcp.start(film.id, { sceneIds: film.scenes.map((scene) => scene.id), render: true, includeStoryboard: false, mode: 'design-ready', overnight: true })
let operation
for (let i = 0; i < 7200; i++) {
  operation = mcp.get(started.id)
  if (['completed', 'completed_with_errors', 'error'].includes(operation.status)) break
  await new Promise((resolve) => setTimeout(resolve, 500))
}
assert.equal(operation.status, 'completed', JSON.stringify(operation.scenes.filter((scene) => scene.status === 'error').map((scene) => ({ id: scene.id, error: scene.error }))))
assert.equal(operation.completed, 50)
assert.equal(operation.failed, 0)
assert.equal(guidance.length, 50)
assert.equal(new Set(operation.scenes.map((scene) => scene.validation.working.objects.find((object) => object.name.startsWith('Story_block_'))?.name)).size, 50)
assert.ok(operation.scenes.every((scene) => scene.validation.working.people.length === 0))
assert.ok(operation.scenes.every((scene) => scene.validation.working.sceneBrief.includes('Batch scene')))
assert.ok(operation.scenes.every((scene) => scene.proofs.length === 3))
assert.ok(fs.existsSync(operation.report.html))
assert.ok(fs.existsSync(operation.report.markdown))
console.log(JSON.stringify({ dir, operationId: operation.id, completed: operation.completed, guidance: guidance.length, elapsedSeconds: Math.round((Date.now() - startedAt) / 1000), report: operation.report }, null, 2))
console.log('\n50-SCENE OVERNIGHT CHECK PASSED')
if (!process.argv.includes('--keep')) fs.rmSync(dir, { recursive: true, force: true })
