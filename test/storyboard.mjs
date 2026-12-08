import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { Productions } from '../src/service/productions.js'
import { Storyboards, storyboardManifest, storyboardPrompt, beatAnimaticPlan } from '../src/service/storyboard.js'
import { bundleFilm } from '../src/service/blender.js'

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log(`ok  ${name}`) }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fixture(dataDir) {
  const productions = new Productions({ dataDir, studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'proj1' }), getProject: () => ({}) }), edits: null, localCopy: (f) => f })
  const film = productions.create({ name: 'Bus Stop', aspect: '16:9', look: { notes: 'rainy naturalism' }, cast: [{ characterId: 'mara', as: 'Mara' }], locations: [{ name: 'Bus stop', description: 'wet shelter' }] })
  productions.editScene(film.id, null, { add: true, heading: 'EXT. BUS STOP - NIGHT', location: 'Bus stop' })
  const sceneId = productions.get(film.id).scenes[0].id
  productions.editShot(film.id, sceneId, null, { add: true, action: 'Mara lowers the bag.', camera: 'Medium close-up', seconds: 6 })
  const shotId = productions.get(film.id).scenes[0].shots[0].id
  productions.operate(film.id, { type: 'split_beat', sceneId, shotId, beatId: `beat_${shotId}_1`, at: 1.5 })
  const secondId = productions.get(film.id).scenes[0].shots[0].beats[1].id
  productions.operate(film.id, { type: 'split_beat', sceneId, shotId, beatId: secondId, at: 4 })
  return { productions, filmId: film.id, sceneId, shotId }
}

await ok('storyboard prompts draw low-poly mannequins on a basic-shapes set, and ban baked labels', () => {
  const film = { look: { notes: 'natural light' }, locations: [], cast: [{ as: 'Mara', outfit: 'yellow raincoat' }, { as: 'Dev' }] }
  const prompt = storyboardPrompt(film, { heading: 'INT. ROOM - DAY', location: '' }, { camera: 'Close-up', action: 'She listens.' }, { action: 'She breathes.', secondary_motion: { contact: 'paper settles' } })
  assert.match(prompt, /low-poly 3D animation previz frame/)
  assert.match(prompt, /Blender viewport playblast/)
  assert.match(prompt, /wooden-mannequin style 3D figures/)
  assert.match(prompt, /basic 3D blockout geometry/)
  assert.match(prompt, /Mara, a red mannequin wearing yellow raincoat/)
  assert.match(prompt, /Dev, a blue mannequin/, 'each character gets their own colour')
  assert.match(prompt, /keeps its own colour and hair shape so they are always told apart/)
  assert.match(prompt, /never real humans/)
  assert.match(prompt, /unmistakably a computer 3D render of mannequins and basic shapes/)
  assert.match(prompt, /She breathes/)
  assert.match(prompt, /paper settles/)
  assert.match(prompt, /no labels, no text/)
})

await ok('model-selectable generation caches images, approves them and maps exact VSE frames', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-storyboard-'))
  const { productions, filmId } = fixture(dataDir)
  const made = []
  const images = {
    create: async (opts) => {
      const file = path.join(dataDir, `image-${made.length + 1}.png`)
      fs.writeFileSync(file, `png-${made.length + 1}`)
      made.push(opts)
      return { id: `job-${made.length}`, status: 'running', files: [] }
    },
    get: async (id) => ({ id, status: 'success', model: 'zimage.safetensors', files: [path.join(dataDir, `image-${id.split('-')[1]}.png`)] })
  }
  const boards = new Storyboards({ films: () => productions, images: () => images, pollMs: 1 })
  await boards.finalize(filmId)
  const started = await boards.generate(filmId, { model: 'zimage.safetensors', megapixels: 1 })
  assert.equal(started.started, true)
  assert.equal(started.count, 3)
  while (boards.running.has(filmId)) await wait(5)
  assert.equal(made.length, 3)
  assert.ok(made.every((opts) => opts.model === 'zimage.safetensors' && opts.count === 1 && opts.megapixels === 1))
  assert.equal(boards.get(filmId).images.filter((item) => item.status === 'ready').length, 3)
  // current beat images travel to Blender even before approval — the VSE reference is where drafts are judged
  const draftManifest = storyboardManifest(productions.get(filmId))
  assert.ok(draftManifest.shots[0].beats.every((b) => b.image && b.status === 'draft'), 'unapproved current images export as drafts, not null')
  productions.patch(filmId, (f) => {
    f.cast = [{ characterId: 'mara', as: 'Mara', outfit: 'yellow raincoat' }]
  })
  assert.deepEqual(boards.get(filmId).cast, [{ name: 'Mara', color: 'red', outfit: 'yellow raincoat' }])
  assert.ok('framing' in boards.get(filmId).images[0] && 'secondaryMotion' in boards.get(filmId).images[0])
  boards.approve(filmId, { final: true })
  assert.equal(boards.get(filmId).approved, true)
  const second = await boards.generate(filmId, { model: 'zimage.safetensors' })
  assert.equal(second.started, false, 'unchanged approved images are not generated again')
  const manifest = storyboardManifest(productions.get(filmId))
  assert.deepEqual(manifest.shots[0].beats.map((b) => [b.fromFrame, b.toFrame]), [[0, 36], [36, 96], [96, 144]])
  assert.ok(manifest.shots[0].beats.every((b) => b.status === 'approved'))
  const packed = bundleFilm(productions.get(filmId))
  assert.equal(packed.files.length, 3)
  assert.ok(packed.storyboard.shots[0].beats.every((b) => b.image.startsWith('media/')))
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('editing one beat stales only its image and useImage hands the approved frame to Create', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-storyboard-stale-'))
  const { productions, filmId, sceneId, shotId } = fixture(dataDir)
  const images = {
    create: async (opts) => {
      const file = path.join(dataDir, `${opts.name.replaceAll(' ', '_')}.png`)
      fs.writeFileSync(file, opts.name)
      return { id: opts.name, status: 'running', files: [] }
    },
    get: async (id) => ({ id, status: 'success', model: 'zimage', files: [path.join(dataDir, `${id.replaceAll(' ', '_')}.png`)] })
  }
  const boards = new Storyboards({ films: () => productions, images: () => images, pollMs: 1 })
  await boards.generate(filmId, { model: 'zimage' })
  while (boards.running.has(filmId)) await wait(5)
  const target = boards.get(filmId).images[1]
  productions.operate(filmId, { type: 'update_beat', sceneId, shotId, beatId: target.beatId, expectedRevision: productions.get(filmId).revision, patch: { action: 'A changed action.' } })
  assert.equal(boards.get(filmId).images.find((item) => item.beatId === target.beatId).status, 'stale')
  assert.equal(boards.get(filmId).images.filter((item) => item.status === 'ready').length, 2)
  const first = boards.get(filmId).images[0]
  const used = boards.useImage(filmId, first.beatId)
  assert.equal(used.shotId, shotId)
  assert.equal(productions.get(filmId).scenes[0].shots[0].sketch, used.file)
  productions.operate(filmId, { type: 'update_shot', sceneId, shotId, expectedRevision: productions.get(filmId).revision, patch: { prompt: 'integrated_multimodal_description: [Shot 1] Mara lowers the bag.' } })
  const result = await productions.createRequest(filmId, shotId)
  assert.equal(result.request.mode, 'frames')
  assert.equal(result.request.media[0].kind, 'picture')
  assert.equal(result.request.media[0].file, used.file, 'the approved storyboard image is the direct video first frame')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('split-scene storyboard frames are rebased to the selected scene timeline', () => {
  const film = { scenes: [
    { id: 'room', shots: [{ id: 'room-shot', seconds: 3, action: 'Maya waits.' }] },
    { id: 'forest', shots: [{ id: 'forest-shot', seconds: 6, action: 'Theo runs.' }] }
  ] }
  const full = storyboardManifest(film)
  const local = storyboardManifest({ ...film, scenes: [film.scenes[1]] }, (file) => file, { local: true })
  assert.equal(full.shots[1].startFrame, 73)
  assert.equal(full.shots[1].beats[0].fromFrame, 73)
  assert.equal(local.shots[0].startFrame, 0)
  assert.equal(local.shots[0].endFrame, 144)
  assert.equal(local.shots[0].beats[0].fromFrame, 0)
  assert.equal(local.shots[0].beats[0].toFrame, 144)
  assert.equal(local.shots[0].sceneId, 'forest')
})

await ok('images drawn in an older style read as stale until regenerated in the previz style', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-storyboard-style-'))
  const { productions, filmId } = fixture(dataDir)
  const prompts = []
  const images = {
    create: async (opts) => {
      prompts.push(opts.prompt)
      const file = path.join(dataDir, `${opts.name.replaceAll(' ', '_')}.png`)
      fs.writeFileSync(file, opts.name)
      return { id: opts.name, status: 'running', files: [] }
    },
    get: async (id) => ({ id, status: 'success', model: 'zimage', files: [path.join(dataDir, `${id.replaceAll(' ', '_')}.png`)] })
  }
  const boards = new Storyboards({ films: () => productions, images: () => images, pollMs: 1 })
  await boards.generate(filmId, { model: 'zimage' })
  while (boards.running.has(filmId)) await wait(5)
  assert.equal(boards.get(filmId).images.filter((item) => item.status === 'ready').length, 3)
  // pretend the first image was drawn before the previz style existed, with the old realistic prompt stored on it
  const first = boards.get(filmId).images[0]
  productions.patch(filmId, (film) => {
    delete film.storyboard.images[first.beatId].style
    film.storyboard.images[first.beatId].prompt = 'A cinematic, naturalistic storyboard reference image.'
  })
  const view = boards.get(filmId)
  assert.equal(view.images[0].status, 'stale', 'an old-style image is stale even though the story did not change')
  assert.equal(view.images.filter((item) => item.status === 'ready').length, 2)
  assert.match(view.images[0].prompt, /Blender viewport playblast/, 'regenerating uses the current style words, not the stored old prompt')
  assert.throws(() => boards.approve(filmId, { beatId: first.beatId }), /stale/)
  await boards.generate(filmId, { model: 'zimage', beatIds: [first.beatId] })
  while (boards.running.has(filmId)) await wait(5)
  assert.equal(boards.get(filmId).images[0].status, 'ready')
  assert.match(prompts.at(-1), /Blender viewport playblast/, 'the image model is called with the fresh previz prompt, never the stored old one')
  assert.match(prompts.at(-1), /never real humans/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the beat animatic plan holds each image for exactly its beat length, scoped as asked', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-storyboard-animatic-'))
  const { productions, filmId } = fixture(dataDir) // one 6s shot, three beats: 0-1.5, 1.5-4, 4-6
  const images = {
    create: async (opts) => {
      const file = path.join(dataDir, `${opts.name.replaceAll(' ', '_')}.png`)
      fs.writeFileSync(file, opts.name)
      return { id: opts.name, status: 'running', files: [] }
    },
    get: async (id) => ({ id, status: 'success', model: 'zimage', files: [path.join(dataDir, `${id.replaceAll(' ', '_')}.png`)] })
  }
  const boards = new Storyboards({ films: () => productions, images: () => images, pollMs: 1 })
  await boards.generate(filmId, { model: 'zimage' })
  while (boards.running.has(filmId)) await wait(5)
  const film = productions.get(filmId)

  const all = beatAnimaticPlan(film)
  assert.equal(all.length, 3)
  assert.deepEqual(all.map((s) => s.seconds), [1.5, 2.5, 2], 'each beat holds for exactly its own length')
  assert.deepEqual(all.map((s) => s.at), [0, 1.5, 4], 'the beats play back to back in story order')
  assert.ok(all.every((s) => s.image && fs.existsSync(s.image)), 'the generated beat images are used')
  assert.equal(all[0].beat, 1)
  assert.ok(beatAnimaticPlan(film, { shotId: film.scenes[0].shots[0].id }).length === 3)
  assert.equal(beatAnimaticPlan(film, { sceneId: 'no-such-scene' }).length, 0)
  assert.equal(beatAnimaticPlan(film, { actId: film.acts[0].id }).length, 3)
  assert.equal(beatAnimaticPlan(film, { actId: 'no-such-act' }).length, 0)

  // a beat with no image of its own falls back to the shot's sketch, then to a dark card
  productions.patch(filmId, (f) => {
    delete f.storyboard.images[all[1].beatId]
  })
  const withGap = beatAnimaticPlan(productions.get(filmId))
  assert.equal(withGap[1].image, null, 'no image: the dark card carries the action words')
  assert.equal(withGap[1].action.length > 0, true)

  // without the desktop's ffmpeg the animatic says so
  await assert.rejects(() => boards.animatic(filmId), /needs Techlit Studio/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

const python = spawnSync('python3', ['test/blender_storyboard.py'], { encoding: 'utf8' })
if (python.status !== 0) throw new Error(python.stderr || python.stdout)
process.stdout.write(python.stdout)
n++
console.log(`\n${n} ok`)
