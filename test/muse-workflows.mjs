import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { museGraphToApi } from '../src/service/museapi.js'
import { directorTimeline, directorTimelineIsBlank, MuseWorkflows, validateMuseWorkflow } from '../src/service/museworkflows.js'
import { DMAD_LORA, setWidgetValue, TIMELINE_WIDGET, timelineWidgetIndex, widgetValue } from '../src/service/muse.js'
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
      { id: 4, type: 'MuseMinimaxDirectorV1_2', inputs: [{ name: 'model', type: 'MODEL', link: 2 }], widgets_values: Array.from({ length: 29 }, (_, i) => i === TIMELINE_WIDGET ? timeline : i === 0 ? 'Reference' : i === 1 ? 5 : i === 2 ? 5 : 0), outputs: [{ type: 'IMAGE' }] },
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
    MuseMinimaxDirectorV1_2: { input: { required, optional: { model_fl2va: ['MODEL'], prompt_override: ['STRING', { forceInput: true }] } }, input_order: { required: directorOrder, optional: ['model_fl2va', 'prompt_override'] } },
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
  const probe = structuredClone(cleanGui.nodes.find((n) => n.type === 'MuseMinimaxDirectorV1_2'))
  assert.equal(probe.widgets_values.length, 29, 'positional widgets_values omit serialize:false control_after_generate')
  assert.equal(probe.widgets_values[13], false, 'seed_hunt sits at serializable index 13')
  assert.equal(probe.widgets_values[TIMELINE_WIDGET], probe.widgets_values_named.timeline_data, 'timeline_data sits at serializable index 25')
  assert.equal(widgetValue(probe, TIMELINE_WIDGET), probe.widgets_values_named.timeline_data)
  setWidgetValue(probe, TIMELINE_WIDGET, '{"chunks":[]}')
  assert.equal(probe.widgets_values[25], '{"chunks":[]}')
  assert.equal(probe.widgets_values_named.timeline_data, '{"chunks":[]}')
  const legacy = {
    widgets_values: [...probe.widgets_values.slice(0, 13), 'fixed', ...probe.widgets_values.slice(13)],
    widgets_values_named: { ...probe.widgets_values_named }
  }
  assert.equal(timelineWidgetIndex(legacy), 26)
  assert.equal(widgetValue(legacy, TIMELINE_WIDGET), '{"chunks":[]}')
  setWidgetValue(legacy, TIMELINE_WIDGET, '{"chunks":[1]}')
  assert.equal(legacy.widgets_values[26], '{"chunks":[1]}')
  assert.equal(legacy.widgets_values_named.timeline_data, '{"chunks":[1]}')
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

await ok('a saved workflow with a blank Director timeline is automatically repopulated from the shot', async () => {
  const shot = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  const d = shot.nodes.find((n) => n.type === 'MuseMinimaxDirectorV1_2')
  const blank = JSON.stringify({ characters: [null], background: {}, chunks: [{ segments: [{ prompt: '', weight: 1, duration_hint: '2.5' }] }] })
  d.widgets_values_named.timeline_data = blank
  d.widgets_values[timelineWidgetIndex(d)] = blank
  store.save({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1', graph: shot, expectedRevision: shot.revision })
  assert.equal(directorTimelineIsBlank(shot), true)
  const reopened = await store.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  assert.equal(directorTimelineIsBlank(reopened), false)
  const { timeline } = directorTimeline(reopened)
  assert.equal(timeline.characters[0].name, 'Mara')
  assert.equal(timeline.chunks[0].segments[0].prompt, 'Wide. Mara waits.')
  assert.equal(timeline.chunks[0].segments[0].duration_hint, '5')
})

await ok('rebuildAll regenerates every scene (and optionally every shot), skips empty scenes, and regen works on edited revisions', async () => {
  const withEmpty = {
    ...film,
    scenes: [...film.scenes, { id: 'scene-empty', heading: 'EXT. NOWHERE', shots: [] }]
  }
  const bulk = new MuseWorkflows({
    dataDir: path.join(dir, 'bulk'),
    templateFile,
    productions: () => ({ view: async () => withEmpty }),
    characters: () => [{ id: 'char1', name: 'Mara', lora: 'mara.safetensors' }]
  })
  // Make scene1 revision > 1 first, as happens after a ComfyUI edit
  const first = await bulk.get({ filmId: 'film1', sceneId: 'scene1' })
  bulk.save({ filmId: 'film1', sceneId: 'scene1', graph: first, expectedRevision: first.revision })
  const regenerated = await bulk.get({ filmId: 'film1', sceneId: 'scene1', regen: true })
  assert.ok(regenerated.revision > 2, 'regen on an edited workflow rebuilds instead of throwing a revision conflict')

  const scenesOnly = await bulk.rebuildAll({ filmId: 'film1' })
  assert.equal(scenesOnly.total, 1)
  assert.equal(scenesOnly.rebuilt[0].cuts, 2)
  assert.equal(scenesOnly.skipped.length, 1)
  assert.equal(scenesOnly.skipped[0].sceneId, 'scene-empty')

  const withShots = await bulk.rebuildAll({ filmId: 'film1', includeShots: true })
  assert.equal(withShots.total, 3, '1 scene workflow + 2 shot workflows')
  assert.deepEqual(withShots.rebuilt.map((r) => r.scope), ['scene', 'shot', 'shot'])
  const shotOne = await bulk.get({ filmId: 'film1', sceneId: 'scene1', shotId: 'shot1' })
  assert.equal(directorTimeline(shotOne).timeline.chunks[0].segments.length, 1)
  assert.equal(directorTimeline(shotOne).timeline.characters[0].name, 'Mara')
})

await ok('Muse Director uses Create’s exact images, videos, audio, prompt sections and LoRAs', async () => {
  const face = path.join(dir, 'mira.png')
  const room = path.join(dir, 'bedroom.png')
  const sketch = path.join(dir, 'sketch.png')
  const clip = path.join(dir, 'guide.mp4')
  const line = path.join(dir, 'voice.wav')
  for (const f of [face, room, sketch, clip, line]) fs.writeFileSync(f, 'x')
  const createFilm = {
    id: 'film-c', name: 'Create Film', look: { loras: [{ name: 'Look/cinematic.safetensors', strength: 0.5 }] },
    cast: [{ as: 'Mira', face, description: 'a young woman with dark hair', outfit: 'coral shirt' }],
    locations: [{ name: 'Bedroom', description: 'a small sunlit bedroom', pictures: [room] }],
    scenes: [{ id: 'sc-c', heading: 'INT. BEDROOM - DAY', location: 'Bedroom', shots: [{ id: 'sh-c', action: 'Mira taps her phone.', seconds: 5, characters: ['Mira'], prompt: 'Mira taps her phone.' }] }]
  }
  const createStore = new MuseWorkflows({
    dataDir: path.join(dir, 'create-backed'),
    templateFile,
    productions: () => ({
      view: async () => createFilm,
      shotRequest: async () => ({
        input: {
          seconds: 5,
          extraLoras: [{ name: 'Look/cinematic.safetensors', strength: 0.5 }],
          prompt: [
            'subject_definitions:',
            '<Picture 1> is the opening storyboard frame reference for [Shot 1].',
            '<Subject 1> is the setting in <Picture 2>, Bedroom: a small sunlit bedroom.',
            '<Subject 2> is Mira, defined by <Picture 3>: a young woman with dark hair, wearing coral shirt.',
            '',
            'detailed_description:',
            'Live-action 35mm cinematic film style, warm daylight.',
            '[Shot 1] Opening seamlessly from <Picture 1>, the scene unfolds inside <Subject 1>. <Subject 2> taps her phone.',
            '',
            'overall_soundscape:',
            'Curtains stirring in the breeze, quiet room tone.',
            '',
            'non_diegetic_music:',
            'Light playful piano.'
          ].join('\n')
        },
        storyBuilderRefs: {
          pictures: [
            { kind: 'picture', role: 'sketch', file: sketch, tag: '<Picture 1>' },
            { kind: 'picture', role: 'location', file: room, tag: '<Picture 2>', location: createFilm.locations[0] },
            { kind: 'picture', role: 'person', file: face, tag: '<Picture 3>', person: { name: 'Mira', description: 'a young woman with dark hair', outfit: 'coral shirt' } }
          ],
          videos: [{ kind: 'video', role: 'guidance', file: clip, tag: '<Video 1>', roleHint: 'camera movement reference' }],
          audios: [{ kind: 'audio', role: 'voice', file: line, tag: '<Audio 1>', speaker: 'Mira', roleHint: 'voice timbre for Mira' }],
          people: [{ name: 'Mira', outfit: 'coral shirt' }]
        }
      })
    }),
    characters: () => [{ id: 'mira-char', name: 'Mira', lora: 'Characters/mira.safetensors', strength: 0.8 }]
  })
  const wf = await createStore.get({ filmId: 'film-c', sceneId: 'sc-c', shotId: 'sh-c' })
  const { timeline } = directorTimeline(wf)
  assert.deepEqual(timeline.characters.map((c) => c.file), [sketch, face], 'sketch and Mira face fill Picture 1 and Picture 2 in Create order')
  assert.match(timeline.characters[1].description, /coral shirt/)
  assert.equal(timeline.background.file, room, 'location fills Picture 3')
  assert.equal(timeline.refVideos[0].file, clip)
  assert.equal(timeline.refAudios[0].file, line)
  const chunk = timeline.chunks[0]
  assert.match(chunk.style_line, /Live-action 35mm cinematic film style/)
  assert.match(chunk.overall_soundscape, /Curtains stirring in the breeze/)
  assert.match(chunk.non_diegetic_music, /Light playful piano/)
  assert.match(chunk.segments[0].prompt, /Opening seamlessly from <Picture 1>, the scene unfolds inside <Subject 3>\. <Subject 2> taps her phone\./)
  assert.deepEqual(chunk.segments[0].speakerCharIdxs, [1], 'Mira (characters[1]) is marked as the CUT speaker')
  const loraNames = wf.nodes.filter((n) => n.type === 'LoraLoaderModelOnly').map((n) => n.widgets_values[0])
  assert.ok(loraNames.includes('Characters/mira.safetensors') && loraNames.includes('Look/cinematic.safetensors'), 'character and look LoRAs chain in')
})

await ok('multi-shot Director workflows deduplicate shared cast/location images and remap every CUT tag', async () => {
  const face = path.join(dir, 'mira.png')
  const room = path.join(dir, 'bedroom.png')
  const sketch1 = path.join(dir, 'sketch-1.png')
  const sketch2 = path.join(dir, 'sketch-2.png')
  for (const f of [face, room, sketch1, sketch2]) fs.writeFileSync(f, 'x')
  const location = { name: 'Bedroom', description: 'a small sunlit bedroom', pictures: [room] }
  const promptFor = (sketchTag, action) => [
    'subject_definitions:',
    `${sketchTag} is the opening storyboard frame reference for [Shot 1].`,
    '<Subject 1> is the setting in <Picture 2>, Bedroom: a small sunlit bedroom.',
    '<Subject 2> is Mira, defined by <Picture 3>: a young woman with dark hair, wearing coral shirt.',
    '',
    'detailed_description:',
    'Live-action 35mm cinematic film style, warm daylight.',
    `[Shot 1] Opening seamlessly from ${sketchTag}, the scene unfolds inside <Subject 1>. <Subject 2> ${action}`,
    '',
    'overall_soundscape:',
    'Quiet room tone.',
    '',
    'non_diegetic_music:',
    'N/A'
  ].join('\n')
  const refsFor = (sketch) => ({
    pictures: [
      { kind: 'picture', role: 'sketch', file: sketch, tag: '<Picture 1>' },
      { kind: 'picture', role: 'location', file: room, tag: '<Picture 2>', location },
      { kind: 'picture', role: 'person', file: face, tag: '<Picture 3>', person: { name: 'Mira', description: 'a young woman with dark hair', outfit: 'coral shirt' } }
    ],
    videos: [],
    audios: [],
    people: [{ name: 'Mira' }]
  })
  const shots = [
    { id: 'sh-1', action: 'Mira taps her phone.', seconds: 5, characters: ['Mira'], prompt: 'Mira taps her phone.' },
    { id: 'sh-2', action: 'Mira looks up.', seconds: 4, characters: ['Mira'], prompt: 'Mira looks up.' }
  ]
  const multiStore = new MuseWorkflows({
    dataDir: path.join(dir, 'multi-shot'),
    templateFile,
    productions: () => ({
      view: async () => ({
        id: 'film-m', name: 'Multi',
        cast: [{ as: 'Mira', face, description: 'a young woman with dark hair', outfit: 'coral shirt' }],
        locations: [location],
        scenes: [{ id: 'sc-m', heading: 'INT. BEDROOM - DAY', location: 'Bedroom', shots }]
      }),
      shotRequest: async (_filmId, shotId) => ({
        input: { seconds: shotId === 'sh-1' ? 5 : 4, prompt: promptFor('<Picture 1>', shotId === 'sh-1' ? 'taps her phone.' : 'looks up.') },
        storyBuilderRefs: refsFor(shotId === 'sh-1' ? sketch1 : sketch2)
      })
    }),
    characters: () => []
  })
  const wf = await multiStore.get({ filmId: 'film-m', sceneId: 'sc-m' })
  const { timeline } = directorTimeline(wf)
  assert.deepEqual(timeline.characters.map((c) => c.file), [sketch1, face, sketch2], 'Mira is stored once at Picture 2; shot 2 sketch takes Picture 3')
  assert.equal(timeline.background.file, room)
  const segs = timeline.chunks[0].segments
  assert.equal(segs.length, 2)
  assert.equal(segs[0].prompt, 'Opening seamlessly from <Picture 1>, the scene unfolds inside <Subject 4>. <Subject 2> taps her phone.')
  assert.equal(segs[1].prompt, 'Opening seamlessly from <Picture 3>, the scene unfolds inside <Subject 4>. <Subject 2> looks up.')
  assert.deepEqual(segs.map((s) => s.speakerCharIdxs), [[1], [1]])
  assert.equal(Number(segs[1].duration_hint), 4)
  assert.match(timeline.chunks[0].style_line, /Live-action 35mm cinematic film style/)
  assert.equal(validateMuseWorkflow(wf).issues.length, 0)
})

await ok('multiple LoRAs (character + bible + look) chain in Create order with exact strengths and triggers', async () => {
  const room = path.join(dir, 'l-room.png')
  const miraFace = path.join(dir, 'l-mira.png')
  const leoFace = path.join(dir, 'l-leo.png')
  for (const f of [room, miraFace, leoFace]) fs.writeFileSync(f, 'x')
  const miraLora = 'Characters/Mira/mira.safetensors'
  const catalog = [
    {
      id: 'mira-char', name: 'Mira', lora: 'Characters\\Mira\\mira.safetensors', strength: 0.8, trigger: 'm1r4',
      models: { h3: { loras: [{ name: 'Outfits/coral_shirt.safetensors', strength: 0.6 }, { name: 'Styles/soft_skin.safetensors', strength: 0 }] } }
    },
    { id: 'leo-char', name: 'Leo', lora: 'Characters/leo.safetensors', strength: 0.9, trigger: 'l30' }
  ]
  const lookLoras = [
    { name: 'Look/cinematic.safetensors', strength: 0.5 },
    { name: 'Look/grain.safetensors', strength: 0.3 },
    { name: miraLora, strength: 0.7 },
    { name: DMAD_LORA, strength: 1 }
  ]
  const location = { name: 'Bedroom', description: 'a sunlit bedroom', pictures: [room] }
  const shots = [
    { id: 'sh-l1', character: 'mira-char', characters: ['Mira', 'Leo'], action: 'Mira taps her phone.', seconds: 5 },
    { id: 'sh-l2', character: 'leo-char', characters: ['Mira', 'Leo'], action: 'Leo looks up.', seconds: 5 }
  ]
  const loraFilm = {
    id: 'film-l', name: 'LoRA Film', look: { loras: lookLoras },
    cast: [{ as: 'Mira', characterId: 'mira-char', face: miraFace }, { as: 'Leo', characterId: 'leo-char', face: leoFace }],
    locations: [location],
    scenes: [{ id: 'sc-l', heading: 'INT. BEDROOM - DAY', location: 'Bedroom', shots }]
  }
  const loraStore = new MuseWorkflows({
    dataDir: path.join(dir, 'multi-lora'),
    templateFile,
    productions: () => ({
      view: async () => loraFilm,
      shotRequest: async (_filmId, shotId) => {
        const sh = shots.find((s) => s.id === shotId)
        return {
          input: {
            character: sh.character,
            seconds: 5,
            extraLoras: lookLoras,
            prompt: [
              'detailed_description:',
              'Live-action 35mm cinematic film style.',
              `[Shot 1] Inside <Subject 1>, {char} moves across the room.`,
              '',
              'overall_soundscape:',
              'Quiet room tone.',
              '',
              'non_diegetic_music:',
              'N/A'
            ].join('\n')
          },
          storyBuilderRefs: {
            pictures: [
              { kind: 'picture', role: 'location', file: room, tag: '<Picture 1>', location },
              { kind: 'picture', role: 'person', file: miraFace, tag: '<Picture 2>', person: { name: 'Mira' } },
              { kind: 'picture', role: 'person', file: leoFace, tag: '<Picture 3>', person: { name: 'Leo' } }
            ],
            videos: [],
            audios: [],
            people: [{ name: 'Mira' }, { name: 'Leo' }]
          }
        }
      }
    }),
    characters: () => catalog
  })
  const wf = await loraStore.get({ filmId: 'film-l', sceneId: 'sc-l' })
  const expected = [
    [DMAD_LORA, 1],
    [miraLora, 0.8],
    ['Outfits/coral_shirt.safetensors', 0.6],
    ['Styles/soft_skin.safetensors', 0],
    ['Characters/leo.safetensors', 0.9],
    ['Look/cinematic.safetensors', 0.5],
    ['Look/grain.safetensors', 0.3]
  ]
  const loraNodes = wf.nodes.filter((n) => n.type === 'LoraLoaderModelOnly')
  assert.deepEqual(loraNodes.map((n) => n.widgets_values), expected, 'speed → character main + bible → look LoRAs, deduped, zero strength kept, speed not doubled')
  for (const n of loraNodes) {
    assert.deepEqual(n.widgets_values_named, { lora_name: n.widgets_values[0], strength_model: n.widgets_values[1] })
  }
  assert.equal(wf.iv_muse.loras.length, 6)
  assert.ok(wf.iv_muse.notes.some((n) => /mira\.safetensors is listed more than once; using strength 0\.8/.test(n)))

  const { timeline } = directorTimeline(wf)
  const segs = timeline.chunks[0].segments
  assert.match(segs[0].prompt, /m1r4 moves across the room\./)
  assert.match(segs[1].prompt, /l30 moves across the room\./)
  assert.ok(!segs.some((s) => s.prompt.includes('{char}')), '{char} is replaced by each shot character’s trigger')

  const checked = validateMuseWorkflow(wf)
  assert.deepEqual(checked.issues, [])
  assert.ok(checked.warnings.some((w) => /6 LoRAs stacked/.test(w)), 'heavy stacking (>4 LoRAs) is flagged in preflight')

  // Walk the MODEL chain end-to-end from the active UNETLoader to ModelAttentionBackend.
  const byId = new Map(wf.nodes.map((n) => [n.id, n]))
  const linkById = new Map(wf.links.map((l) => [l[0], l]))
  const chain = []
  let cur = loraNodes[0]
  while (cur) {
    chain.push(cur.widgets_values[0])
    const outId = cur.outputs[0].links?.[0]
    if (!outId) break
    const next = byId.get(linkById.get(outId)[3])
    if (next?.type === 'LoraLoaderModelOnly') cur = next
    else {
      assert.equal(next?.type, 'ModelAttentionBackend', 'the last chained LoRA feeds ModelAttentionBackend')
      break
    }
  }
  assert.deepEqual(chain, expected.map(([name]) => name))

  const manifest = JSON.parse(fs.readFileSync('resources/models.json', 'utf8'))
  const allLoraNames = expected.map(([name]) => name)
  const schemas = new Proxy({
    LoraLoaderModelOnly: { input: { required: { model: ['MODEL'], lora_name: [allLoraNames], strength_model: ['FLOAT'] } } }
  }, {
    get: (target, key) => {
      if (target[key]) return target[key]
      if (key === 'MuseMinimaxDirectorV1_2') {
        const d = wf.nodes.find((n) => n.type === key)
        const required = {}
        for (const k of Object.keys(d.widgets_values_named)) required[k] = ['FLOAT']
        required.mode = [['Reference']]; required.seed_hunt = ['BOOLEAN']; required.timeline_data = ['STRING']
        for (const k of ['model', 'clip', 'vae', 'audio_vae', 'model_fl2va']) required[k] = ['MODEL']
        return { input: { required } }
      }
      const sample = wf.nodes.find((n) => n.type === key)
      const required = {}
      for (const inp of sample?.inputs || []) if (inp.link != null) required[inp.name] = [inp.type === '*' ? '*' : inp.type || '*']
      for (const k of Object.keys(sample?.widgets_values_named || {})) if (!(k in required)) required[k] = ['FLOAT']
      return { input: { required, optional: {} }, ...(key === 'VHS_VideoCombine' || key === 'PreviewImage' ? { output_node: true } : {}) }
    }
  })
  const api = museGraphToApi(wf, schemas, { manifest })
  const apiLoras = Object.values(api).filter((n) => n.class_type === 'LoraLoaderModelOnly').map((n) => [n.inputs.lora_name, n.inputs.strength_model])
  assert.deepEqual(apiLoras, expected, 'every chained LoRA survives GUI → API conversion for RunPod')
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed`)
