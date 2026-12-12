import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { museGraphToApi } from '../src/service/museapi.js'
import { directorTimeline, MuseWorkflows, validateMuseWorkflow } from '../src/service/museworkflows.js'
import { setWidgetValue } from '../src/service/muse.js'

let passed = 0
const ok = async (name, fn) => {
  await fn()
  passed++
  console.log('ok ', name)
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-muse-workflows-'))
const face = path.join(dir, 'mara.png')
const previz = path.join(dir, 'previz.mp4')
const voice = path.join(dir, 'line.wav')
for (const file of [face, previz, voice]) fs.writeFileSync(file, file)
const templateFile = path.resolve('resources/workflows/muse_minimax_h3_director_V1.2.json')
const film = {
  id: 'film1', name: 'Night film',
  cast: [{ as: 'Mara', characterId: 'char1', face }],
  locations: [{ name: 'Room', pictures: [face] }],
  scenes: [{ id: 'scene1', heading: 'INT. ROOM', location: 'Room', shots: [
    { id: 'shot1', action: 'Mara waits.', camera: 'Wide', seconds: 5, prompt: 'Wide. Mara waits.', characters: ['Mara'], guidance: previz, voiceLine: { file: voice } },
    { id: 'shot2', action: 'She turns.', seconds: 6, prompt: 'Close. She turns.', characters: ['Mara'] }
  ] }]
}
const productions = {
  view: async () => film,
  ensureShotProject: (id, shotId) => `project-${shotId}`
}
const store = new MuseWorkflows({ dataDir: dir, templateFile, productions: () => productions, characters: () => [{ id: 'char1', name: 'Mara', lora: 'mara.safetensors' }], localInputDir: () => path.join(dir, 'local-input') })

await ok('real bundled template builds scene and shot workflows offline', async () => {
  const scene = await store.get({ filmId: 'film1', sceneId: 'scene1' })
  assert.equal(validateMuseWorkflow(scene).issues.length, 0)
  assert.equal(directorTimeline(scene).timeline.chunks[0].segments.length, 2)
  assert.equal(directorTimeline(scene).timeline.chunks[0].segments[0].prompt, 'Wide. Mara waits.')
  const shot = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot2' })
  assert.equal(shot.iv_muse.scope, 'shot')
  assert.equal(directorTimeline(shot).timeline.chunks[0].segments.length, 1)
  assert.equal(directorTimeline(shot).timeline.chunks[0].segments[0].prompt, 'Close. She turns.')
  assert.notEqual(store.file('film1', 'scene1'), store.file('film1', 'scene1', 'shot2'))
})

await ok('local saves are revisioned and reject a stale overwrite', async () => {
  const first = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  const revision = first.revision
  setWidgetValue(directorTimeline(first).node, 5, 8)
  const saved = store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1', graph: first, expectedRevision: revision })
  assert.equal(saved.revision, revision + 1)
  assert.throws(() => store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1', graph: first, expectedRevision: revision }), /changed from revision/)
  const opened = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  assert.equal(opened.iv_muse.scope, 'shot')
  const bookkeeping = store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1', graph: opened, expectedRevision: opened.revision, touch: false })
  assert.equal(bookkeeping.revision, opened.revision)
})

await ok('staging uploads local references once and leaves the saved local graph intact', async () => {
  const source = await store.get({ filmId: 'film1', sceneId: 'scene1' })
  const calls = []
  const staged = await store.stage(source, { upload: async (file, folder) => (calls.push([file, folder]), `staged/${path.basename(file)}`) })
  const timeline = directorTimeline(staged).timeline
  assert.equal(timeline.characters[0].file, 'staged/mara.png')
  assert.equal(timeline.background.file, 'staged/mara.png')
  assert.equal(timeline.refVideos[0].file, 'staged/previz.mp4')
  assert.equal(timeline.refAudios[0].file, 'staged/line.wav')
  assert.equal(calls.length, 3)
  assert.equal(directorTimeline(source).timeline.characters[0].file, face)
})

await ok('local ComfyUI media is saved locally and uploaded from there on RunPod', async () => {
  const source = await store.get({ filmId: 'film1', sceneId: 'scene1' })
  const local = store.stageLocal(source)
  const localTimeline = directorTimeline(local).timeline
  assert.match(localTimeline.characters[0].file, /^muse\/film1\/scene1\//)
  const localFile = path.join(dir, 'local-input', ...localTimeline.characters[0].file.split('/'))
  assert.equal(fs.existsSync(localFile), true)
  assert.equal(local.iv_muse.localMedia[localTimeline.characters[0].file], face)
  const uploads = []
  const remote = await store.stage(local, { upload: async (file) => (uploads.push(file), `runpod/${path.basename(file)}`) })
  assert.equal(remote.iv_muse.scope, 'scene')
  assert.equal(directorTimeline(remote).timeline.characters[0].file, 'runpod/mara.png')
  assert.deepEqual(uploads.sort(), [face, previz, voice].sort())
  assert.equal(directorTimeline(local).timeline.characters[0].file, localTimeline.characters[0].file, 'remote staging leaves the local preset untouched')
})

await ok('GUI conversion resolves Get/Set routes and preserves Director widgets', async () => {
  const timeline = JSON.stringify({ chunks: [{ segments: [{ prompt: 'A waits.', duration_hint: '5' }] }] })
  const graph = {
    nodes: [
      { id: 1, type: 'UNETLoader', widgets_values: ['model.safetensors'], outputs: [{ type: 'MODEL' }] },
      { id: 2, type: 'SetNode', widgets_values: ['MODEL'], inputs: [{ name: 'MODEL', type: 'MODEL', link: 1 }] },
      { id: 3, type: 'GetNode', widgets_values: ['MODEL'], outputs: [{ type: 'MODEL', links: [2] }] },
      { id: 4, type: 'MuseMinimaxDirectorV1_2', inputs: [{ name: 'model', type: 'MODEL', link: 2 }], widgets_values: Array.from({ length: 27 }, (_, i) => i === 26 ? timeline : i === 0 ? 'Reference' : i === 1 ? 5 : i === 2 ? 5 : 0), outputs: [{ type: 'IMAGE' }] },
      { id: 5, type: 'VHS_VideoCombine', inputs: [{ name: 'images', type: 'IMAGE', link: 3 }], widgets_values: { frame_rate: 24, filename_prefix: 'Muse/test' } }
    ],
    links: [[1, 1, 0, 2, 0, 'MODEL'], [2, 3, 0, 4, 0, 'MODEL'], [3, 4, 0, 5, 0, 'IMAGE']]
  }
  const schemas = {
    UNETLoader: { input: { required: { unet_name: ['STRING'] } } },
    MuseMinimaxDirectorV1_2: { input: { required: { model: ['MODEL'], mode: [['Reference']], duration_seconds: ['FLOAT'], chunk_duration_seconds: ['FLOAT'] }, hidden: { timeline_data: ['STRING'] } } },
    VHS_VideoCombine: { output_node: true, input: { required: { images: ['IMAGE'] }, optional: { frame_rate: ['FLOAT'], filename_prefix: ['STRING'] } } }
  }
  const api = museGraphToApi(graph, schemas)
  assert.deepEqual(Object.keys(api).sort(), ['1', '4', '5'])
  assert.deepEqual(api['4'].inputs.model, ['1', 0])
  assert.equal(api['4'].inputs.timeline_data, timeline)
  assert.equal(api['4'].inputs.duration_seconds, 5)
  assert.equal(api['5'].inputs.filename_prefix, 'Muse/test')
  assert.deepEqual(api['5'].inputs.images, ['4', 0])

  graph.iv_muse = { scope: 'shot', title: 'Shot 1', projectId: 'project-shot1', filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' }
  graph.revision = 3
  const runStore = Object.create(store)
  runStore.get = async () => graph
  let submitted
  const studio = {
    comfy: { realObjectInfo: async () => schemas },
    getProject: () => ({}),
    submitGraph: async (job) => ((submitted = job), { id: 'muse-job', projectId: job.projectId })
  }
  const job = await runStore.run({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' }, studio, { expectedRevision: 3 })
  assert.equal(job.id, 'muse-job')
  assert.equal(submitted.kind, 'muse')
  assert.equal(submitted.projectId, 'project-shot1')
  assert.equal(submitted.plan.muse.revision, 3)
  assert.equal(submitted.graph['4'].inputs.timeline_data, timeline)
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed`)
