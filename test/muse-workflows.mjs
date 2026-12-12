import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { museGraphToApi } from '../src/service/museapi.js'
import { directorTimeline, MuseWorkflows, validateMuseWorkflow } from '../src/service/museworkflows.js'
import { DMAD_LORA, setWidgetValue } from '../src/service/muse.js'
import { cloudCatalog, planFor } from '../src/service/cloudprep.js'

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

await ok('pulling a newer RunPod edit moves the local revision forward, not backward', async () => {
  const local = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot2' })
  const remote = { ...local, revision: 7 }
  setWidgetValue(directorTimeline(remote).node, 5, 9)
  const synced = store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot2', graph: remote, expectedRevision: local.revision, touch: false })
  assert.equal(synced.revision, 7)
  const next = store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot2', graph: synced, expectedRevision: 7 })
  assert.equal(next.revision, 8, 'a later local edit continues from the synced revision')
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

await ok('the bundled Director template converts with aligned widgets, no unused GGUF branch, and RunPod model names', async () => {
  const manifest = JSON.parse(fs.readFileSync('resources/models.json', 'utf8'))
  const cloud = JSON.parse(fs.readFileSync('resources/cloud/cloud.json', 'utf8'))
  const gui = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  const director = gui.nodes.find((n) => n.type === 'MuseMinimaxDirectorV1_2')
  setWidgetValue(director, 12, 77)
  assert.equal(director.widgets_values_named.seed, 77, 'setWidgetValue keeps widgets_values_named in sync')
  setWidgetValue(director, 12, 42)

  // The pinned MiniMaxH3-Director-V1.2 INPUT_TYPES order (muse_minimax_director.py), plus the loaders' real lists.
  const directorOrder = [
    'mode', 'model', 'clip', 'vae', 'audio_vae', 'aspect_ratio', 'megapixels', 'multiple', 'resize_method',
    'duration_seconds', 'chunk_duration_seconds', 'ref_image_size', 'hybrid_continuation', 'seam_interpolation_frames',
    'vae_reencode_carry_test', 'vae_reencode_carry_length', 'seed', 'seed_hunt', 'use_prompt_override', 'steps',
    'sampler_name', 'scheduler', 'two_stage_sampling', 'two_stage_first_pass_steps', 'two_stage_upscale_factor',
    'two_stage_upscale_method', 'two_stage_seed_hunt_latent_only', 'shift_video', 'shift_audio', 'timeline_data',
    'candidate_2', 'candidate_3', 'candidate_4'
  ]
  const combos = {
    mode: [['Reference (Omni) — up to 9 images, 3 videos, 3 audio', 'First/Last Frame — zero, one, or two frame images']],
    aspect_ratio: [['16:9 (Widescreen)']], resize_method: [['crop']], ref_image_size: [['match']],
    seed_hunt: ['BOOLEAN'], use_prompt_override: ['BOOLEAN'],
    sampler_name: [['res_multistep', 'euler', 'euler_ancestral', 'dpmpp_2m']],
    scheduler: [['simple', 'normal', 'beta', 'sgm_uniform']],
    two_stage_upscale_method: [['nearest-exact', 'bilinear']]
  }
  const required = {}
  for (const name of directorOrder) required[name] = combos[name] || (['model', 'clip', 'vae', 'audio_vae'].includes(name) ? [name.toUpperCase()] : ['FLOAT'])
  const known = {
    MuseMinimaxDirectorV1_2: { input: { required, optional: { model_fl2va: ['MODEL'], prompt_override: ['STRING'] } }, input_order: { required: directorOrder, optional: ['model_fl2va', 'prompt_override'] } },
    LazySwitchKJ: { input: { required: { switch: ['BOOLEAN'], on_false: ['*', { lazy: true }], on_true: ['*', { lazy: true }] } } },
    MuseModelRoute: { input: { required: { model: ['MODEL'], switch: ['BOOLEAN'] } } },
    UNETLoader: { input: { required: { unet_name: [['Minimax H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'Minimax H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors']], weight_dtype: [['default']] } } },
    CLIPLoader: { input: { required: { clip_name: [['qwen3vl_32b_minimax_h3_int4_convrot.safetensors']], type: [['minimax']] }, optional: { device: [['default']] } } },
    VAELoader: { input: { required: { vae_name: [['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_audio_vae_fp32.safetensors', 'taeltx2_3.safetensors']] } } },
    LoraLoaderModelOnly: { input: { required: { model: ['MODEL'], lora_name: [['MiniMax H3/Turbo/minimax_h3_DMAD_4step_full_lora_avg_rank_39_bf16.safetensors']], strength_model: ['FLOAT'] } } },
    ModelPreviewOverrideKJ: { input: { required: { model: ['MODEL'], max_resolution: ['INT'], jpeg_quality: ['INT'], suppress_default_preview: ['BOOLEAN'], preview_frames: ['INT'], preview_fps: ['INT'] }, optional: { vae: ['VAE'], tiny_vae: ['COMBO', { options: ['none'], default: 'none' }] } } },
    UnetLoaderGGUF: { input: { required: { unet_name: [[]] } } },
    H3ClipLoaderAny: { input: { required: { clip_name: [[]], type: [['minimax']] }, optional: { mmproj_name: [['(auto)']] } } },
    VHS_VideoCombine: { output_node: true, input: { required: { images: ['IMAGE'] }, optional: {} } },
    PreviewImage: { output_node: true, input: { required: { images: ['IMAGE'] }, optional: {} } }
  }
  const byType = new Map(gui.nodes.map((n) => [n.type, n]))
  const schemas = new Proxy(known, {
    get: (target, key) => {
      if (target[key]) return target[key]
      const required = {}
      for (const inp of byType.get(key)?.inputs || []) if (inp.link != null) required[inp.name] = [inp.type === '*' ? '*' : inp.type || '*']
      return { input: { required, optional: {} } }
    }
  })
  const api = museGraphToApi(gui, schemas, { manifest })

  assert.equal(api['307'].inputs.steps, 8)
  assert.equal(api['307'].inputs.sampler_name, 'euler')
  assert.equal(api['307'].inputs.scheduler, 'beta')
  assert.equal(api['307'].inputs.seed, 42)
  assert.equal(api['307'].inputs.seed_hunt, false)
  assert.equal(api['307'].inputs.duration_seconds, 8, 'the saved shot duration reaches the named widget map')
  assert.equal(api['307'].inputs.chunk_duration_seconds, 5)
  assert.ok(!api['319'] && !api['320'], 'the inactive GGUF branch is pruned from the prompt')
  assert.equal(api['127'].inputs.unet_name, 'Minimax H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors')
  assert.equal(api['119'].inputs.vae_name, 'minimax_h3_video_vae_int8_convrot.safetensors')
  assert.equal(api['128'].inputs.clip_name, 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors')
  assert.equal(api['239'].inputs.lora_name, DMAD_LORA)
  assert.equal(api['146'].inputs.tiny_vae, 'none')

  const frontendSaved = structuredClone(gui)
  for (const n of frontendSaved.nodes) delete n.widgets_values_named
  const cleanFrontend = store.remapForComfy(frontendSaved, schemas, { manifest })
  assert.ok(!cleanFrontend.nodes.some((n) => n.id === 319 || n.id === 320), 'a frontend-saved workflow without widgets_values_named also drops the unavailable GGUF branch')

  const cleanGui = store.remapForComfy(gui, schemas, { manifest })
  const cleanIds = new Set(cleanGui.nodes.map((n) => n.id))
  for (const id of [319, 320, 321, 322, 325, 327, 328, 329]) assert.ok(!cleanIds.has(id), `unavailable GGUF branch node #${id} removed from the GUI canvas`)
  for (const id of [245, 162, 127, 128]) assert.ok(cleanIds.has(id), `live node #${id} kept on the GUI canvas`)
  assert.equal(cleanGui.nodes.find((n) => n.id === 146).widgets_values_named.tiny_vae, 'none')
  const cleanLinks = new Set(cleanGui.links.map((l) => l[0]))
  for (const n of cleanGui.nodes) {
    for (const inp of n.inputs || []) if (inp.link != null) assert.ok(cleanLinks.has(inp.link), `input link ${inp.link} exists`)
    for (const out of n.outputs || []) for (const lid of out.links || []) assert.ok(cleanLinks.has(lid), `output link ${lid} exists`)
  }

  const have = new Set([
    'diffusion_models/Minimax H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors',
    'diffusion_models/Minimax H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    'text_encoders/qwen3vl_32b_minimax_h3_int4_convrot.safetensors',
    'vae/minimax_h3_video_vae_int8_convrot.safetensors',
    'vae/minimax_h3_audio_vae_fp32.safetensors',
    `loras/${DMAD_LORA}`
  ])
  const plan = planFor(api, { catalog: cloudCatalog(manifest, cloud), have })
  assert.deepEqual(plan.download.map((d) => d.id), ['taeltx2_3'], 'only the 23 MB preview VAE is missing from the setup models')
  assert.deepEqual(plan.upload.map((u) => u.remote), ['loras/mara.safetensors'], 'only the cast LoRA uploads from this PC')
  assert.deepEqual(plan.missing, [])
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed`)
