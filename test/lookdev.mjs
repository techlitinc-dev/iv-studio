import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { LookDev, lookdevPrompt } from '../src/service/lookdev.js'
import { buildTimelineBeats, buildStoryBuilderRef2VAPrompt, collectStoryBuilderReferences } from '../src/service/storybuilder-ref2va.js'

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log(`ok  ${name}`) }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fixture(dataDir) {
  const productions = new Productions({ dataDir, studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'proj1' }), getProject: () => ({}) }), edits: null, localCopy: (f) => f })
  const film = productions.create({ name: 'Bus Stop', aspect: '16:9', look: { notes: 'rainy naturalism' }, cast: [{ characterId: 'mara', as: 'Mara', outfit: 'yellow raincoat' }], locations: [{ name: 'Bus stop', description: 'wet shelter' }] })
  productions.editScene(film.id, null, { add: true, heading: 'EXT. BUS STOP - NIGHT', location: 'Bus stop' })
  const sceneId = productions.get(film.id).scenes[0].id
  productions.editShot(film.id, sceneId, null, { add: true, action: 'Mara lowers the bag.', camera: 'Medium close-up', seconds: 6 })
  const shotId = productions.get(film.id).scenes[0].shots[0].id
  productions.operate(film.id, { type: 'split_beat', sceneId, shotId, beatId: `beat_${shotId}_1`, at: 1.5 })
  const secondId = productions.get(film.id).scenes[0].shots[0].beats[1].id
  productions.operate(film.id, { type: 'split_beat', sceneId, shotId, beatId: secondId, at: 4 })
  const frame = path.join(dataDir, 'blender-beat.png')
  fs.writeFileSync(frame, 'png-blender-frame')
  const face = path.join(dataDir, 'face.png')
  fs.writeFileSync(face, 'png-face')
  return { productions, filmId: film.id, sceneId, shotId, frame, face }
}

// a fake image service: MiniMax H3 Image, ready; every create makes `count` files and remembers its options
function fakeImages(dataDir, made, { ready = true } = {}) {
  return {
    status: async () => ({ families: [{ id: 'h3image', label: 'MiniMax H3 Image', ready, edit: ready, models: ready ? ['minimax_h3_image.safetensors'] : [], missing: ready ? [] : ['text encoder qwen3vl_32b_minimax_h3'], sizes: [4, 8, 16], defaultMp: 4, maxRefs: 16, tips: 'Call the pictures <Picture 1>, <Picture 2>.' }] }),
    create: async (opts) => {
      const id = `job-${made.length + 1}`
      made.push({ ...opts, id })
      return { id, status: 'running', files: [], seed: 4200 + made.length }
    },
    get: async (id) => {
      const job = made.find((m) => m.id === id)
      const files = Array.from({ length: job.count || 1 }, (_, i) => {
        const file = path.join(dataDir, `${id}-${i + 1}.png`)
        if (!fs.existsSync(file)) fs.writeFileSync(file, `${id}-${i + 1}`)
        return file
      })
      return { id, status: 'success', model: job.model, seed: job.seed ?? 4200, files }
    },
    cancel: async () => {}
  }
}

const beatIds = (lookdev, filmId) => lookdev.get(filmId).acts.flatMap((a) => a.scenes.flatMap((sc) => sc.shots.flatMap((sh) => sh.beats.map((b) => b.beatId))))
const stepsOf = (lookdev, filmId) => Object.fromEntries(lookdev.get(filmId).acts[0].scenes[0].shots[0].steps.map((s) => [s.id, s.done]))

await ok('the default prompt gives the Blender frame the composition role and bans labels', () => {
  const film = { name: 'Bus Stop', look: { notes: 'rainy naturalism' }, locations: [] }
  const prompt = lookdevPrompt(film, { heading: 'EXT. BUS STOP - NIGHT' }, { camera: 'Medium close-up', action: 'Mara waits.' }, { action: 'She lowers the bag.', secondary_motion: { contact: 'bag handles swing once' } })
  assert.match(prompt, /<Picture 1> is a grey 3D previz frame rendered in Blender/)
  assert.match(prompt, /keep its exact composition/)
  assert.match(prompt, /Do not copy its grey materials/)
  assert.match(prompt, /rainy naturalism/)
  assert.match(prompt, /bag handles swing once/)
  assert.match(prompt, /No text, no labels/)
})

await ok('upload, prompt, LoRAs, refs, generate, history, approve, send — with provenance and steps', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-'))
  const { productions, filmId, shotId, frame, face } = fixture(dataDir)
  const made = []
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1 })
  const [first, second] = beatIds(lookdev, filmId)

  // steps: prompt done (the shot has action), everything else waiting
  assert.deepEqual(stepsOf(lookdev, filmId), { prompt: true, frame: false, generated: false, approved: false, sent: false })

  // generating without the uploaded Blender frame is refused
  await assert.rejects(() => lookdev.generate(filmId, first), /Upload the beat’s Blender frame/)

  // the user's own prompt, LoRAs, size, count, seed and an extra reference are saved on the beat
  lookdev.setSource(filmId, first, frame)
  lookdev.setSource(filmId, second, frame)
  lookdev.setSource(filmId, beatIds(lookdev, filmId)[2], frame)
  lookdev.updateBeat(filmId, first, { prompt: '<Picture 1> is fully preserved. Make it a rainy night film frame.', loras: [{ name: 'film_look.safetensors', strength: 0.8 }], megapixels: 8, count: 2, seed: 77 })
  lookdev.addRef(filmId, first, face)
  let view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.customPrompt, true)
  assert.deepEqual(view.loras, [{ name: 'film_look.safetensors', strength: 0.8 }])
  assert.deepEqual(view.refs, [face])
  assert.equal(stepsOf(lookdev, filmId).frame, true)

  // generate: MiniMax H3 Image edit, the Blender frame first, then the references
  await lookdev.generate(filmId, first)
  while (lookdev.running.size) await wait(5)
  const job = made[0]
  assert.equal(job.mode, 'edit')
  assert.equal(job.model, 'minimax_h3_image.safetensors')
  assert.deepEqual(job.refs, [frame, face])
  assert.equal(job.megapixels, 8)
  assert.equal(job.count, 2)
  assert.equal(job.seed, 77)
  assert.equal(job.aspect, '16:9')
  assert.equal(job.keepAspect, true, 'an edit keeps the film’s shape')
  assert.deepEqual(job.loras, [{ name: 'film_look.safetensors', strength: 0.8 }])
  view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.status, 'ready')
  assert.equal(view.history.length, 2)
  assert.ok(view.history.every((h) => h.seed === 77 && h.model === 'minimax_h3_image.safetensors' && h.sha256 && h.source === frame && h.sourceFingerprint))

  // a second run appends: earlier images stay, and can be references for the next run
  lookdev.addRef(filmId, first, view.history[0].file)
  await lookdev.generate(filmId, first)
  while (lookdev.running.size) await wait(5)
  view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.history.length, 4, 'nothing is deleted')
  assert.deepEqual(made[1].refs, [frame, face, view.history[0].file])

  // approve one, send it: it becomes the shot's opening frame in Create, and the steps move on
  lookdev.approve(filmId, first, 3)
  const used = lookdev.useImage(filmId, first)
  assert.equal(productions.get(filmId).scenes[0].shots[0].sketch, used.file)
  productions.operate(filmId, { type: 'update_shot', sceneId: view.sceneId, shotId, expectedRevision: productions.get(filmId).revision, patch: { prompt: 'integrated_multimodal_description: [Shot 1] Mara lowers the bag.' } })
  const request = await productions.createRequest(filmId, shotId)
  assert.equal(request.request.mode, 'frames')
  assert.equal(request.request.media[0].file, used.file)
  const steps = stepsOf(lookdev, filmId)
  assert.equal(steps.approved, false, 'the other beats are not approved yet')
  assert.equal(steps.sent, false)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('all five steps turn done as every beat of the shot advances', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-steps-'))
  const { productions, filmId, frame } = fixture(dataDir)
  const made = []
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1 })
  const ids = beatIds(lookdev, filmId)
  assert.deepEqual(stepsOf(lookdev, filmId), { prompt: true, frame: false, generated: false, approved: false, sent: false })
  assert.equal(lookdev.get(filmId).acts[0].scenes[0].shots[0].video, 'draft', 'the dashboard reads the shot’s video status')
  for (const id of ids) lookdev.setSource(filmId, id, frame)
  assert.equal(stepsOf(lookdev, filmId).frame, true)
  for (const id of ids) {
    await lookdev.generate(filmId, id)
    while (lookdev.running.size) await wait(5)
  }
  assert.equal(stepsOf(lookdev, filmId).generated, true)
  for (const id of ids) lookdev.approve(filmId, id, 0)
  assert.equal(stepsOf(lookdev, filmId).approved, true)
  for (const id of ids) lookdev.useImage(filmId, id)
  assert.equal(stepsOf(lookdev, filmId).sent, true)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('editing a beat stales its images: they stay for reference but cannot be approved or sent', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-stale-'))
  const { productions, filmId, sceneId, shotId, frame } = fixture(dataDir)
  const made = []
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1 })
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  await lookdev.generate(filmId, first)
  while (lookdev.running.size) await wait(5)
  lookdev.approve(filmId, first, 0)
  productions.operate(filmId, { type: 'update_beat', sceneId, shotId, beatId: first, expectedRevision: productions.get(filmId).revision, patch: { action: 'A changed action.' } })
  const view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.status, 'stale')
  assert.equal(view.history.length, 2, 'stale images stay visible')
  assert.equal(stepsOf(lookdev, filmId).generated, false, 'the step timeline asks for a regenerate')
  assert.throws(() => lookdev.approve(filmId, first, 0), /stale/)
  assert.throws(() => lookdev.useImage(filmId, first), /Approve an image first|stale/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('references are capped at H3 Image’s limit and removable', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-refs-'))
  const { productions, filmId, face } = fixture(dataDir)
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), pollMs: 1 })
  const [first] = beatIds(lookdev, filmId)
  lookdev.addRef(filmId, first, face)
  lookdev.addRef(filmId, first, face)
  assert.equal(lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0].refs.length, 1, 'no duplicates')
  for (let i = 0; i < 14; i++) {
    const extra = path.join(dataDir, `extra-${i}.png`)
    fs.writeFileSync(extra, `png-${i}`)
    lookdev.addRef(filmId, first, extra)
  }
  const last = path.join(dataDir, 'one-too-many.png')
  fs.writeFileSync(last, 'png')
  assert.throws(() => lookdev.addRef(filmId, first, last), /up to 16 pictures/)
  lookdev.removeRef(filmId, first, face)
  assert.ok(!lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0].refs.includes(face))
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('an unready MiniMax H3 Image says what is missing', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-notready-'))
  const { productions, filmId, frame } = fixture(dataDir)
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, [], { ready: false }), pollMs: 1 })
  const st = await lookdev.status()
  assert.equal(st.ready, false)
  assert.ok(st.missing.length)
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  await assert.rejects(() => lookdev.generate(filmId, first), /isn't ready/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the approved image wins the Ref2VA beat-image slot; stale ones are never sent', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-ref2va-'))
  const { productions, filmId, sceneId, shotId, frame } = fixture(dataDir)
  const made = []
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1 })
  const beatsOf = () => {
    const film = productions.get(filmId)
    const shot = film.scenes[0].shots[0]
    return { film, scene: film.scenes[0], shot, beats: buildTimelineBeats(shot, { defaultSeconds: shot.seconds }) }
  }
  const collect = () => {
    const { film, scene, shot, beats } = beatsOf()
    return collectStoryBuilderReferences({ film, scene, shot, beats, sketch: null, room: null, location: film.locations[0], video: null, videoKind: null, characterOf: () => null, facePictureOf: () => null })
  }
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  await lookdev.generate(filmId, first)
  while (lookdev.running.size) await wait(5)
  lookdev.approve(filmId, first, 0)
  let refs = collect()
  const lookPic = refs.pictures.find((p) => p.role === 'beatImage' && p.look)
  assert.ok(lookPic, 'the approved LookDev frame is attached')
  assert.ok(lookPic.file.endsWith('job-1-1.png'))
  const prompt = buildStoryBuilderRef2VAPrompt({ film: productions.get(filmId), scene: beatsOf().scene, shot: beatsOf().shot, beats: beatsOf().beats, refs, outside: true })
  assert.match(prompt, /approved look development frame/)
  assert.match(prompt, /final character appearance, environment, materials, lighting and colour palette/)

  productions.operate(filmId, { type: 'update_beat', sceneId, shotId, beatId: first, expectedRevision: productions.get(filmId).revision, patch: { action: 'Changed again.' } })
  refs = collect()
  assert.ok(!refs.pictures.some((p) => p.look), 'stale LookDev images are never sent to video')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('Hermes looks at the pictures and rewrites the prompt; cinematography phrases ride along', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-hermes-'))
  const { productions, filmId, frame, face } = fixture(dataDir)
  const seen = []
  const writer = {
    jpegOf: async ({ file }) => `jpeg:${file}`,
    localWriterModel: async (_model, opts) => {
      assert.equal(opts.needsEyes, 'look at the beat’s pictures')
      return { name: 'qwen3-vl' }
    },
    localChat: async (req) => {
      seen.push(req)
      return { prompt: '<Picture 1> is fully preserved in composition. A photorealistic rainy night frame, wet shelter glass, Mara in a soaked yellow raincoat, sodium light, film grain.' }
    }
  }
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), pollMs: 1, writer })
  productions.patch(filmId, (f) => {
    f.look.notes = 'rainy naturalism'
  })
  const [first] = beatIds(lookdev, filmId)
  await assert.rejects(() => lookdev.refinePrompt(filmId, first), /Upload the beat’s Blender frame/)
  lookdev.setSource(filmId, first, frame)
  lookdev.addRef(filmId, first, face)
  const out = await lookdev.refinePrompt(filmId, first)
  assert.match(out.prompt, /photorealistic rainy night frame/)
  const req = seen[0]
  assert.equal(req.model, 'qwen3-vl')
  assert.deepEqual(req.messages[0].images, [`jpeg:${frame}`, `jpeg:${face}`], 'Hermes sees the frame first, then the references')
  assert.match(req.messages[0].content, /EXT\. BUS STOP - NIGHT/)
  assert.match(req.messages[0].content, /rainy naturalism/)
  assert.match(req.system, /grey 3D previz frame/)
  assert.match(req.system, /full photorealism/)
  assert.match(req.system, /visible pores/)
  assert.equal(lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0].prompt, out.prompt, 'the rewritten prompt is saved on the beat')

  // cinematography setups are stored per beat and their phrases live in the prompt
  const cinema = [{ id: 'kodak-portra', label: 'Kodak Portra', snippet: 'shot on Kodak Portra 800, soft grain' }]
  lookdev.updateBeat(filmId, first, { cinema, prompt: `${out.prompt} shot on Kodak Portra 800, soft grain` })
  const view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.deepEqual(view.cinema, cinema)
  assert.match(view.prompt, /Kodak Portra 800/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the agent harness refines the prompt and knows the beat’s LoRAs', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-harness-'))
  const { productions, filmId, frame, face } = fixture(dataDir)
  const seen = []
  const writer = {
    jpegOf: async ({ file }) => `jpeg:${file}`,
    localWriterModel: async () => ({ name: 'unused-locally' }),
    localChat: async () => { throw new Error('the local writer must not be called for a harness engine') }
  }
  const harness = {
    isHarness: (engine) => engine === 'hermes',
    harnessJson: async (req) => {
      seen.push(req)
      return { prompt: '<Picture 1> is fully preserved. Photorealistic rainy night, soaked yellow raincoat, sodium light.' }
    }
  }
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), pollMs: 1, writer, harness })
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  lookdev.addRef(filmId, first, face)
  lookdev.updateBeat(filmId, first, { loras: [{ name: 'film_look.safetensors', strength: 0.8 }] })
  const out = await lookdev.refinePrompt(filmId, first, { engine: 'hermes', model: '' })
  assert.equal(out.engine, 'hermes')
  assert.match(out.prompt, /Photorealistic rainy night/)
  assert.equal(seen.length, 1)
  const req = seen[0]
  assert.equal(req.engine, 'hermes')
  assert.match(req.system, /LoRAs are listed as attached/)
  assert.match(req.user, /film_look\.safetensors at strength 0\.8/, 'the LoRAs on the beat are named for the writer')
  assert.match(req.user, /keep their trigger words/)
  assert.deepEqual(req.images.map((im) => im.name), ['lookdev-1.jpg', 'lookdev-2.jpg'], 'the agent gets the frame and the reference as named pictures')
  assert.equal(lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0].prompt, out.prompt, 'the refined prompt is saved on the beat')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the storyboard’s 3D-blockout frame can be the guide: it is copied, set as Picture 1 and repainted', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-sb-'))
  const { productions, filmId, frame } = fixture(dataDir)
  const made = []
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1, dataDir })
  const [first] = beatIds(lookdev, filmId)

  // no storyboard frame yet: a clear error, and the upload path still works
  assert.throws(() => lookdev.useStoryboardFrame(filmId, first), /No storyboard frame/)

  // the app's 3D-blockout render for the beat
  const sbFile = path.join(dataDir, 'storyboard-b1.png')
  fs.writeFileSync(sbFile, 'png-blockout-frame')
  productions.patch(filmId, (film) => {
    film.storyboard ||= { images: {} }
    film.storyboard.images[first] = { file: sbFile, status: 'ready', prompt: 'A low-poly 3D previz frame…' }
  })
  let view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.storyboardImage, sbFile, 'the beat view offers the storyboard frame')

  lookdev.useStoryboardFrame(filmId, first)
  view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.ok(view.source && view.source !== sbFile, 'the source is a copy, not the storyboard file itself')
  assert.ok(view.source.startsWith(path.join(dataDir, 'lookdev')), 'the copy lives in the data folder')
  assert.equal(fs.readFileSync(view.source, 'utf8'), 'png-blockout-frame')

  // the blockout guide drives a photoreal repaint exactly like an uploaded Blender frame
  await lookdev.generate(filmId, first)
  while (lookdev.running.size) await wait(5)
  assert.deepEqual(made[0].refs[0], view.source, 'the blockout frame is Picture 1 of the repaint')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('LookDev refine keeps prompt history for Undo, stores Look DNA, roles and director note, and warns when Hermes cannot see pictures', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-undo-'))
  const { productions, filmId, frame, face } = fixture(dataDir)
  const seen = []
  const harness = {
    isHarness: (e) => e === 'hermes',
    harnessJson: async (req) => {
      seen.push(req)
      req.onMeta?.({ picturesSent: 0, requested: req.images.length, seesPictures: false })
      return {
        prompt: '<Picture 1> keeps its composition. Photoreal rainy night, <Picture 2> face, sodium light.',
        look_summary: 'Cold blue night with warm sodium practicals.',
        palette: ['#101820', '#d99a2b'],
        lighting: 'Sodium streetlight key, soft sky fill',
        materials: 'Wet wool, damp skin',
        ref_roles: [{ tag: '<Picture 2>', role: 'face', subject: 'Mara' }],
        warnings: ['Reference backdrop is brighter than the film lookbook.']
      }
    }
  }
  const writer = { jpegOf: async ({ file }) => `jpeg:${file}` }
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), pollMs: 1, writer, harness })
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  lookdev.addRef(filmId, first, face)
  lookdev.updateBeat(filmId, first, { prompt: 'Original draft prompt.', cinema: [{ id: 'portra', label: 'Portra 800', snippet: 'shot on Kodak Portra 800' }] })
  const out = await lookdev.refinePrompt(filmId, first, { engine: 'hermes', note: 'Keep her raincoat dripping.' })
  assert.match(out.prompt, /Photoreal rainy night/)
  assert.match(out.visionWarning, /did not accept the pictures/)
  assert.equal(out.lookDna.palette.length, 2)
  assert.deepEqual(out.warnings, ['Reference backdrop is brighter than the film lookbook.'])
  assert.match(seen[0].user, /Keep her raincoat dripping/)
  assert.match(seen[0].user, /shot on Kodak Portra 800/)
  assert.match(seen[0].user, /Original draft prompt/)
  let view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.canUndo, true)
  assert.equal(view.refRoles[face], 'face', 'auto role filled from Hermes ref_roles')
  assert.equal(view.lookDna.lighting, 'Sodium streetlight key, soft sky fill')
  lookdev.undoPrompt(filmId, first)
  view = lookdev.get(filmId).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.prompt, 'Original draft prompt.')
  assert.equal(view.canUndo, false)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('LookDev shows more than six references via a contact sheet and offers three trigger-safe variants', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-sheet-'))
  const { productions, filmId, frame, face } = fixture(dataDir)
  const seen = []
  const writer = {
    jpegOf: async ({ file }) => `jpeg:${file}`,
    contactSheetOf: async (files) => `sheet:${files.length}`,
    localWriterModel: async () => ({ name: 'qwen3-vl' }),
    localChat: async (req) => {
      seen.push(req)
      if (req.schema.properties.variants) {
        return { variants: [
          { label: 'Faithful to previz', prompt: '<Picture 1> preserved. rain_look, realistic frame.' },
          { label: 'Cinematic light', prompt: '<Picture 1> preserved. Cinematic rim light.' },
          { label: 'Texture & lens', prompt: '<Picture 1> preserved. Fine grain and 50mm lens.' }
        ] }
      }
      return { prompt: 'Contact sheet used.' }
    }
  }
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), pollMs: 1, writer, loraLibrary: () => ({ files: {}, prefs: { 'rain_look.safetensors': { triggers: ['rain_look'], strength: 0.8 } } }) })
  const [first] = beatIds(lookdev, filmId)
  lookdev.setSource(filmId, first, frame)
  for (let i = 0; i < 8; i++) {
    const extra = path.join(dataDir, `ref-${i}.png`)
    fs.writeFileSync(extra, `png-${i}`)
    lookdev.addRef(filmId, first, extra)
  }
  lookdev.addRef(filmId, first, face)
  lookdev.updateBeat(filmId, first, { loras: [{ name: 'rain_look.safetensors', strength: 0.8 }] })
  await lookdev.refinePrompt(filmId, first)
  assert.equal(seen[0].messages[0].images.length, 7, '6 full pictures + 1 contact sheet')
  assert.equal(seen[0].messages[0].images[6], 'sheet:4', 'remaining 4 references go on the contact sheet')
  assert.match(seen[0].messages[0].content, /<Picture 10> to <Picture 10>|contact sheet/)

  const v = await lookdev.promptVariants(filmId, first)
  assert.equal(v.variants.length, 3)
  assert.equal(v.variants[0].label, 'Faithful to previz')
  assert.ok(v.variants.every((x) => x.prompt.includes('rain_look')), 'missing trigger restored into every variant')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('External project: standalone image and video look-dev without a film, video scrub stales old frames, persists on disk', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-ext-'))
  const { productions, frame, face } = fixture(dataDir)
  const filmsBefore = productions.list().length
  const made = []
  const seeks = []
  const writer = {
    jpegOf: async ({ file, at }) => {
      seeks.push([file, at])
      return `jpeg:${file}:${at}`
    }
  }
  const harness = {
    isHarness: (e) => e === 'hermes',
    harnessJson: async () => ({ prompt: '<Picture 1> keeps its framing. Photoreal product film frame, rain_look, soft studio light.', look_summary: 'Clean studio look.', palette: ['#222222'], ref_roles: [] })
  }
  const lookdev = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, made), pollMs: 1, writer, harness, dataDir, loraLibrary: () => ({ files: {}, prefs: { 'rain_look.safetensors': { triggers: ['rain_look'] } } }) })
  const { id } = lookdev.createExternal('Client — Perfume Ad')
  assert.ok(id.startsWith('ext_'))
  assert.equal(lookdev.listExternal().length, 1)

  // 1. an external image board
  lookdev.addExternalItem(id, { title: 'Hero bottle', file: frame })
  // 2. an external video board: frame extracted at 25%
  const clip = path.join(dataDir, 'external-clip.mp4')
  fs.writeFileSync(clip, 'fake-video')
  await lookdev.addExternalItem(id, { title: 'Opening frame', file: clip, at: 0.25 })
  assert.deepEqual(seeks[0], [clip, 0.25])
  let view = lookdev.get(id)
  assert.equal(view.external, true)
  assert.equal(view.name, 'Client — Perfume Ad')
  const [imgBeat, vidBeat] = view.acts[0].scenes[0].shots[0].beats
  assert.equal(imgBeat.title, 'Hero bottle')
  assert.equal(imgBeat.source, frame)
  assert.equal(vidBeat.sourceVideo.file, clip)
  assert.ok(vidBeat.source.endsWith('.jpg') && fs.existsSync(vidBeat.source), 'extracted frame saved to disk')

  // refine with Hermes + generate + approve + send for the video item
  lookdev.updateBeat(id, vidBeat.beatId, { loras: [{ name: 'rain_look.safetensors', strength: 0.8 }] })
  const refined = await lookdev.refinePrompt(id, vidBeat.beatId, { engine: 'hermes' })
  assert.match(refined.prompt, /Photoreal product film frame/)
  await lookdev.generate(id, vidBeat.beatId)
  while (lookdev.running.size) await wait(5)
  lookdev.approve(id, vidBeat.beatId, 0)
  const used = lookdev.useImage(id, vidBeat.beatId)
  assert.equal(used.external, true)
  assert.ok(used.file.endsWith('job-1-0.png') || used.file.endsWith('job-1-1.png'))

  // scrubbing the video to 75% extracts a new guide frame and stales the approved generation
  await lookdev.setExternalGuide(id, vidBeat.beatId, { file: clip, at: 0.75 })
  assert.deepEqual(seeks.at(-1), [clip, 0.75])
  view = lookdev.get(id)
  const vidAfter = view.acts[0].scenes[0].shots[0].beats[1]
  assert.equal(vidAfter.stale, true)
  assert.equal(vidAfter.sourceVideo.at, 0.75)
  assert.throws(() => lookdev.useImage(id, vidBeat.beatId), /Approve an image first|stale/)

  // persisted on disk: a fresh LookDev instance sees the same external project; no film was created
  const again = new LookDev({ films: () => productions, images: () => fakeImages(dataDir, []), dataDir })
  assert.equal(again.listExternal()[0].name, 'Client — Perfume Ad')
  assert.equal(again.get(id).acts[0].scenes[0].shots[0].beats.length, 2)
  assert.equal(productions.list().length, filmsBefore, 'no production/film was created')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('External project notifies listeners with the fresh board on add, and Generate mode works without a guide on another model family', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-gen-'))
  const { productions, frame } = fixture(dataDir)
  const made = []
  const events = []
  const images = {
    ...fakeImages(dataDir, made),
    status: async () => ({
      families: [
        { id: 'h3image', label: 'MiniMax H3 Image', ready: true, edit: true, models: ['h3.safetensors'], sizes: [4, 8, 16], defaultMp: 4, maxRefs: 16 },
        { id: 'flux3', label: 'Flux 3 Klein', ready: true, edit: true, models: ['flux3-klein.safetensors'], sizes: [0.5, 1, 2], defaultMp: 1, maxRefs: 6, tips: 'Concrete paragraph.' }
      ]
    })
  }
  const harness = { isHarness: (e) => e === 'hermes', harnessJson: async () => ({ prompt: 'A glass perfume bottle on wet black stone, soft studio light, rain_look.' }) }
  const lookdev = new LookDev({
    films: () => productions,
    images: () => images,
    pollMs: 1,
    harness,
    dataDir,
    onChange: (v) => { if (v?.acts) events.push(v) },
    loraLibrary: () => ({ files: {}, prefs: { 'rain_look.safetensors': { triggers: ['rain_look'] } } })
  })
  const { id } = lookdev.createExternal('Standalone')
  events.length = 0
  await lookdev.addExternalItem(id, { title: 'Bottle still', file: frame })
  assert.ok(events.length >= 1, 'onChange fired after adding an image')
  const last = events.at(-1)
  const beats = last.acts[0].scenes[0].shots[0].beats
  assert.equal(beats.length, 1, 'the pushed view already contains the new item')
  assert.equal(beats[0].source, frame)

  // Generate mode on Flux 3 Klein without any guide picture
  const st = await lookdev.status()
  assert.equal(st.families.length, 2)
  const itemId = beats[0].beatId
  lookdev.updateBeat(id, itemId, { mode: 'generate', family: 'flux3', prompt: 'rain_look, a glass perfume bottle on wet black stone.' })
  const refined = await lookdev.refinePrompt(id, itemId, { engine: 'hermes' })
  assert.match(refined.prompt, /perfume bottle/)
  await lookdev.generate(id, itemId)
  while (lookdev.running.size) await wait(5)
  assert.equal(made[0].mode, 'generate')
  assert.equal(made[0].model, 'flux3-klein.safetensors')
  assert.equal(made[0].keepAspect, false)
  const after = lookdev.get(id).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(after.status, 'ready')
  assert.equal(after.history.length, 2)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('LookDev multi-model: family switch clears LoRAs, family-aware ref cap, negative/steps/CFG reach the render', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-fam-'))
  const { productions, frame } = fixture(dataDir)
  const made = []
  const images = {
    ...fakeImages(dataDir, made),
    status: async () => ({
      families: [
        { id: 'h3image', label: 'MiniMax H3 Image', ready: true, edit: true, models: ['h3.safetensors'], sizes: [4, 8, 16], defaultMp: 4, maxRefs: 16, noNegative: true },
        { id: 'flux2', label: 'Flux.2 Klein 9B', ready: true, edit: true, models: ['flux2.safetensors'], sizes: [0.5, 1, 2], defaultMp: 1, maxRefs: 3, steps: 4, cfg: 1, noNegative: false }
      ]
    })
  }
  const lookdev = new LookDev({ films: () => productions, images: () => images, pollMs: 1, dataDir })
  await lookdev.status()
  const { id } = lookdev.createExternal('Multi')
  await lookdev.addExternalItem(id, { title: 'Shot', file: frame })
  const itemId = lookdev.get(id).acts[0].scenes[0].shots[0].beats[0].beatId
  lookdev.updateBeat(id, itemId, { loras: [{ name: 'h3_style.safetensors', strength: 0.8 }], prompt: '<Picture 1> as a photo.' })
  lookdev.updateBeat(id, itemId, { family: 'flux2', negative: 'blurry', steps: 12, cfg: 3.5 })
  let view = lookdev.get(id).acts[0].scenes[0].shots[0].beats[0]
  assert.equal(view.family, 'flux2')
  assert.deepEqual(view.loras, [], 'switching model families clears the old family’s LoRAs')
  assert.equal(view.negative, 'blurry')
  assert.equal(view.steps, 12)
  assert.equal(view.cfg, 3.5)

  const extra = path.join(dataDir, 'extra.png')
  const extra2 = path.join(dataDir, 'extra2.png')
  fs.writeFileSync(extra, 'png')
  fs.writeFileSync(extra2, 'png')
  lookdev.addRef(id, itemId, extra)
  lookdev.addRef(id, itemId, extra2)
  assert.throws(() => lookdev.addRef(id, itemId, frame), /Flux\.2 Klein 9B takes up to 3 pictures/)
  await lookdev.generate(id, itemId)
  while (lookdev.running.size) await wait(5)
  assert.equal(made[0].negative, 'blurry')
  assert.equal(made[0].steps, 12)
  assert.equal(made[0].cfg, 3.5)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('LookDev post-pass restores Picture 1 lock and Cinema phrases, warns on clay/negatives, craft tools and external lookbook work', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lookdev-post-'))
  const { productions, frame, face } = fixture(dataDir)
  const made = []
  const seen = []
  const harness = {
    isHarness: (e) => e === 'hermes',
    harnessJson: async (req) => {
      seen.push(req)
      if (req.user.includes('TASK: Shorten')) return { prompt: '<Picture 1> kept. rain_look, wet street, Portra 800.' }
      if (req.user.includes('TASK:')) return { prompt: `<Picture 1> kept, no people in the background. rain_look, 3d render look. shot on Kodak Portra 800` }
      return { prompt: 'rain_look, a wet night street, 3d render look, no people. shot on Kodak Portra 800', look_summary: 'Rainy night.' }
    }
  }
  const lookdev = new LookDev({
    films: () => productions,
    images: () => fakeImages(dataDir, made),
    pollMs: 1,
    harness,
    dataDir,
    lookbookFn: async (_w, { source }) => ({ source, fields: { tone: 'Moody naturalism' }, words: `Moody naturalism for ${source}.` }),
    loraLibrary: () => ({ files: {}, prefs: { 'rain_look.safetensors': { triggers: ['rain_look'] } } })
  })
  const { id } = lookdev.createExternal('Post')
  await lookdev.addExternalItem(id, { title: 'Street', file: frame })
  const itemId = lookdev.get(id).acts[0].scenes[0].shots[0].beats[0].beatId
  lookdev.addRef(id, itemId, face)
  lookdev.updateBeat(id, itemId, {
    loras: [{ name: 'rain_look.safetensors', strength: 0.8 }],
    cinema: [{ id: 'portra', label: 'Portra 800', snippet: 'shot on Kodak Portra 800' }]
  })
  const r = await lookdev.refinePrompt(id, itemId, { engine: 'hermes' })
  assert.match(r.prompt, /^<Picture 1> keeps its exact composition/, 'missing Picture 1 lock restored')
  assert.match(r.prompt, /rain_look/)
  assert.ok(r.warnings.some((w) => w.includes('<Picture 2>')), 'unused reference flagged')
  assert.ok(r.warnings.some((w) => w.includes('3D/clay/viewport')), 'clay leakage flagged')
  assert.ok(r.warnings.some((w) => w.includes('positive wording')), 'negative phrasing flagged')

  const t = await lookdev.craftPrompt(id, itemId, { tool: 'tighten', engine: 'hermes' })
  assert.match(t.prompt, /wet street/)
  assert.ok(lookdev.get(id).acts[0].scenes[0].shots[0].beats[0].canUndo, 'craft tool pushed prompt history')

  await lookdev.updateExternal(id, { lookNotes: 'moody naturalism' })
  await lookdev.externalLookbook(id, 'rain-soaked 90s night', { engine: 'hermes' })
  assert.match(lookdev.get(id).lookbook.words, /Moody naturalism/)
  assert.equal(lookdev.get(id).lookNotes, 'moody naturalism')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
