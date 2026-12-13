// Uncensored mode: the title-bar switch that draws every picture with MiniMax H3 Image on the person's RunPod
// cloud (src/service/images.js pick/_routeRec, the facade in src/main, and the via option in storyboard.js and
// productions.js). No GPU, no ComfyUI, no network: stand-in studios record what they were asked.
//   node test/uncensored-images.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Images } from '../src/service/images.js'
import { Storyboards } from '../src/service/storyboard.js'
import { Productions } from '../src/service/productions.js'
import { readSettings, writeSettings } from '../src/service/paths.js'
// StoryBuilder.jsx pulls these three in the renderer bundle; importing them here proves they resolve and export
// what it uses (the bundle itself is checked by `npm run build`).
import { MOVEMENTS, normalizeFraming, PACES, SHOT_SIZES } from '../src/service/camera.js'
import { normalizeBeats } from '../src/service/storyOperations.js'
import { agentPromptFor, LANGUAGE_CHOICES } from '../src/service/agent-prompt.js'

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log(`ok  ${name}`) }

// A stand-in ComfyUI: this one only has MiniMax H3 Image set up (the RunPod pod's lists)
const h3Info = {
  UNETLoader: { input: { required: { unet_name: [['minimax_h3_image_pruned_int8_convrot.safetensors']] } } },
  CLIPLoader: { input: { required: { clip_name: [['qwen3vl_32b_minimax_h3_int4_convrot.safetensors']], type: [['minimax']] } } },
  VAELoader: { input: { required: { vae_name: [['minimax_h3_image_vae_fp16.safetensors']] } } },
  LoraLoaderModelOnly: { input: { required: { lora_name: [[]] } } },
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [[]] } } },
  MiniMaxH3ImageConditioning: { input: { required: {} } }
}
// this one only has Z-Image (this PC's lists)
const zInfo = {
  ...h3Info,
  UNETLoader: { input: { required: { unet_name: [['z_image_turbo_bf16.safetensors']] } } },
  CLIPLoader: { input: { required: { clip_name: [['qwen_3_4b_fp8_mixed.safetensors']], type: [['lumina2']] } } },
  VAELoader: { input: { required: { vae_name: [['Z-ImageVAE.safetensors']] } } }
}
const makeStudio = (label, calls, info) => ({
  comfy: { objectInfo: async () => info, upload: async (p) => path.basename(p) },
  createProject: () => ({ id: `proj-${label}` }),
  submitGraph: async (j) => (calls.push(['submitGraph', label, j]), { id: `job-${label}`, status: 'queued' }),
  refreshJob: async (id) => (calls.push(['refreshJob', label, id]), { status: 'error', error: 'stand-in' }),
  cancelJob: async (id) => (calls.push(['cancelJob', label, id]), { result: 'stopped' })
})

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-uncensored-'))
const localCalls = []
const podCalls = []
const localStudio = makeStudio('local', localCalls, zInfo)
const podStudio = makeStudio('pod', podCalls, h3Info)
const podImages = new Images({ studio: podStudio, dataDir: tmp, forceFamily: 'h3image' })
let uncensoredOn = false
const router = new Images({ studio: localStudio, dataDir: tmp, runpod: () => podImages, uncensored: () => uncensoredOn })

await ok('StoryBuilder’s service imports resolve: camera, storyOperations, agent-prompt', () => {
  assert.ok(MOVEMENTS && PACES && SHOT_SIZES && typeof normalizeFraming === 'function')
  assert.equal(typeof normalizeBeats, 'function')
  assert.equal(typeof agentPromptFor, 'function')
  assert.ok(LANGUAGE_CHOICES.includes('English'))
})

await ok('the uncensored setting persists in settings.json', () => {
  writeSettings({ uncensored: true }, tmp)
  assert.equal(readSettings(tmp).uncensored, true)
  writeSettings({ uncensored: false }, tmp)
  assert.equal(readSettings(tmp).uncensored, false)
})

await ok('via runpod-h3 routes a create to the RunPod instance, which forces H3 Image and stamps the set', async () => {
  const rec = await router.create({ via: 'runpod-h3', model: 'runpod-h3', prompt: 'A red fox on a wall', aspect: '16:9' })
  assert.equal(rec.engine, 'runpod-h3')
  assert.equal(rec.family, 'h3image')
  assert.ok(podCalls.some(([what]) => what === 'submitGraph'), 'the pod’s ComfyUI got the job')
  assert.ok(!localCalls.length, 'this PC’s ComfyUI got nothing')
  const sent = podCalls.find(([what]) => what === 'submitGraph')[2].graph
  const cond = Object.values(sent).find((x) => x.class_type === 'MiniMaxH3ImageConditioning')
  assert.equal(cond.inputs.prompt, 'A red fox on a wall')
  assert.match(String(cond.inputs.width), /^\d+$/)
  // the model the page asked with ('runpod-h3') never reaches the graph: the family’s own checkpoint does
  const unet = Object.values(sent).find((x) => x.class_type === 'UNETLoader')
  assert.equal(unet.inputs.unet_name, 'minimax_h3_image_pruned_int8_convrot.safetensors')
})

await ok('with the switch on, a local model pick still draws on RunPod’s H3 Image', async () => {
  uncensoredOn = true
  const rec = await router.create({ model: 'z_image_turbo_bf16.safetensors', prompt: 'A bus stop at night', aspect: '16:9' })
  assert.equal(rec.engine, 'runpod-h3')
  assert.equal(rec.family, 'h3image')
  assert.ok(podCalls.filter(([what]) => what === 'submitGraph').length >= 2)
  assert.ok(!localCalls.length, 'this PC’s ComfyUI still got nothing')
  uncensoredOn = false
  const local = await router.create({ model: 'z_image_turbo_bf16.safetensors', prompt: 'A bus stop at night', aspect: '16:9' })
  assert.equal(local.engine, undefined, 'a plain create stays local and unmarked')
  assert.ok(localCalls.some(([what]) => what === 'submitGraph'))
})

await ok('a runpod-h3 set is read and cancelled on the pod even after the switch is off', async () => {
  const all = router.all()
  const made = all.find((r) => r.engine === 'runpod-h3')
  await router.get(made.id)
  assert.ok(podCalls.some(([what, , id]) => what === 'refreshJob' && id === made.jobId), 'get() polled the pod')
  await router.cancel(made.id)
  assert.ok(podCalls.some(([what, , id]) => what === 'cancelJob' && id === made.jobId), 'cancel() interrupted the pod')
})

await ok('the RunPod instance refuses clearly when H3 Image is not ready there', async () => {
  const emptyCalls = []
  const bare = new Images({ studio: makeStudio('bare', emptyCalls, { UNETLoader: { input: { required: { unet_name: [[]] } } }, CLIPLoader: { input: { required: { clip_name: [[]], type: [[]] } } }, VAELoader: { input: { required: { vae_name: [[]] } } }, LoraLoaderModelOnly: { input: { required: { lora_name: [[]] } } }, CheckpointLoaderSimple: { input: { required: { ckpt_name: [[]] } } } }), dataDir: tmp, forceFamily: 'h3image' })
  await assert.rejects(() => bare.create({ via: 'runpod-h3', model: 'runpod-h3', prompt: 'x' }), /RunPod/)
})

await ok('storyboard beats generate on RunPod when the picker asked for it (via)', async () => {
  const productions = new Productions({ dataDir: tmp, studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'proj1' }), getProject: () => ({}) }), edits: null, localCopy: (f) => f })
  const film = productions.create({ name: 'Bus Stop', aspect: '16:9', cast: [{ characterId: 'mara', as: 'Mara' }] })
  productions.editScene(film.id, null, { add: true, heading: 'EXT. BUS STOP - NIGHT', location: 'Bus stop' })
  const sceneId = productions.get(film.id).scenes[0].id
  productions.editShot(film.id, sceneId, null, { add: true, action: 'Mara waits.', camera: 'Medium shot', seconds: 4 })
  let podCreates = 0
  let localCreates = 0
  const imgs = {
    pick: ({ via } = {}) => (via === 'runpod-h3' ? pod : imgs),
    create: async () => (localCreates++, { id: 'local-1', status: 'success', files: [] }),
    get: async () => ({ status: 'success', files: [] }),
    cancel: async () => ({})
  }
  const pod = {
    create: async (opts) => {
      podCreates++
      const file = path.join(tmp, `beat-${podCreates}.png`)
      fs.writeFileSync(file, opts.prompt)
      return { id: `pod-${podCreates}`, status: 'success', files: [file], model: 'minimax_h3_image_pruned_int8_convrot.safetensors' }
    },
    get: async (id) => ({ id, status: 'success', files: [path.join(tmp, `beat-${id.split('-')[1]}.png`)] }),
    cancel: async () => ({})
  }
  const boards = new Storyboards({ films: () => productions, images: () => imgs, pollMs: 1 })
  const started = await boards.generate(film.id, { model: 'runpod-h3', via: 'runpod-h3', megapixels: 1 })
  assert.equal(started.started, true)
  while (boards.running.has(film.id)) await new Promise((r) => setTimeout(r, 5))
  assert.ok(podCreates > 0, 'beats were drawn on the pod')
  assert.equal(localCreates, 0, 'nothing went to the local image models')
  assert.equal(boards.get(film.id).images.filter((i) => i.status === 'ready').length, podCreates)
})

await ok('sketches: the h3image-runpod sketchPicture pick draws panels on RunPod’s H3 Image', async () => {
  const productions = new Productions({
    dataDir: tmp,
    studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'proj1' }), getProject: () => ({}) }),
    edits: null,
    localCopy: (f) => f,
    images: () => router,
    sketchPicture: () => 'h3image-runpod'
  })
  const film = productions.create({ name: 'Night Bus', aspect: '16:9', cast: [{ characterId: 'mara', as: 'Mara' }], locations: [{ name: 'Bus stop', description: 'wet shelter' }] })
  productions.editScene(film.id, null, { add: true, heading: 'EXT. BUS STOP - NIGHT', location: 'Bus stop' })
  const sceneId = productions.get(film.id).scenes[0].id
  productions.editShot(film.id, sceneId, null, { add: true, action: 'Mara lowers the bag.', camera: 'Medium shot', seconds: 5 })
  const before = podCalls.filter(([what]) => what === 'submitGraph').length
  const made = await productions.sketch(film.id)
  assert.ok(made.length >= 1, 'a sketch was queued for the shot')
  assert.ok(podCalls.filter(([what]) => what === 'submitGraph').length > before, 'the panels went to the pod')
  const sent = podCalls.filter(([what]) => what === 'submitGraph').map(([, , j]) => j.graph)
  assert.ok(sent.some((g) => Object.values(g).some((x) => x.class_type === 'MiniMaxH3ImageConditioning')), 'drawn with H3 Image')
  assert.ok(sent.every((g) => Object.values(g).every((x) => x.inputs?.unet_name !== 'z_image_turbo_bf16.safetensors')), 'never the local Z-Image')
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n} ok`)
