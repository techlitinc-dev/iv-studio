// The per-film Create setups (src/service/createsetups.js, Tushar's plan): the approve gate's store, the
// form→request/refs mappers, the overnight batch, the Muse build's approved-setup path, and the previz
// rewrite's writer round-trip. No GPU, no ComfyUI: renders and writers are stood in.
//   node test/create-setups.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CreateSetups, requestOfForm, refsOfForm, setupKey } from '../src/service/createsetups.js'
import { cleanForm } from '../src/service/createform.js'
import { MuseWorkflows } from '../src/service/museworkflows.js'
import { rewritePrevisPrompt } from '../src/service/previzrewrite.js'

let n = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok ', name)
  } catch (err) {
    console.log('FAIL', name, '-', err.message)
    process.exitCode = 1
  }
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-setups-'))
const FORM = {
  mode: 'reference', engine: 'h3', character: 'none', prompt: '[Shot 1] Mara waits.',
  aspect: '16:9', seconds: 5, media: [{ kind: 'video', path: '/clips/previz.mp4', previs: true }, { kind: 'picture', path: '/looks/room.png' }], voiceLine: null, extraLoras: []
}
const FILM = { scenes: [{ id: 's1', heading: 'EXT. GATE', shots: [{ id: 'a', action: 'Mara waits.' }, { id: 'b', action: 'The gate opens.' }, { id: 'c', action: 'She walks through.' }] }] }
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

await ok('Create uses the pure createform.js so the dev renderer never loads Node built-ins', () => {
  const createSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/src/components/Create.jsx'), 'utf8')
  assert.match(createSrc, /import \{ cleanForm \} from '\.\.\/\.\.\/\.\.\/service\/createform'/)
  const formSrc = fs.readFileSync(path.join(ROOT, 'src/service/createform.js'), 'utf8')
  assert.doesNotMatch(formSrc, /from ['"]node:|require\(['"]node:/)
  assert.equal(setupKey(FORM), JSON.stringify(cleanForm(FORM)), 'window and main compute the same setup key')
})

await ok('the store persists scene defaults and shot approvals, and the gate tracks changes', () => {
  const dir = tmp()
  const store = new CreateSetups({ dataDir: dir })
  store.saveScene('f1', 's1', { ...FORM, seconds: 7 })
  const inherited = store.setupFor('f1', 's1', 'a')
  assert.equal(inherited.inherited, true)
  assert.equal(inherited.form.seconds, 7)
  assert.equal(store.gate('f1', 's1', 'a', FORM), 'draft', 'a scene default is not an approval')
  const entry = store.approve('f1', 's1', 'a', FORM)
  assert.equal(entry.approved, true)
  assert.equal(entry.version, 1)
  assert.equal(store.gate('f1', 's1', 'a', FORM), 'approved')
  assert.equal(store.gate('f1', 's1', 'a', { ...FORM, seconds: 6 }), 'stale', 'any change makes it stale')
  assert.equal(store.approve('f1', 's1', 'a', { ...FORM, seconds: 6 }).version, 2, 're-approving bumps the version')
  assert.equal(store.unapprove('f1', 'a').approved, false)
  assert.equal(store.gate('f1', 's1', 'a', { ...FORM, seconds: 6 }), 'draft')
  // a fresh instance over the same folder reads the same store
  const again = new CreateSetups({ dataDir: dir })
  const left = again.setupFor('f1', 's1', 'a')
  assert.equal(left.inherited, false)
  assert.equal(left.approved, false, 'unapproving keeps the entry but drops the approval')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('an approved scene setup is inherited by unapproved shots and filters by act overnight', () => {
  const dir = tmp()
  const film = {
    acts: [{ id: 'act1', title: 'Act 1' }, { id: 'act2', title: 'Act 2' }],
    scenes: [
      { id: 's1', actId: 'act1', heading: 'EXT. GATE', shots: [{ id: 'a', action: 'A' }, { id: 'b', action: 'B' }] },
      { id: 's2', actId: 'act2', heading: 'INT. CAR', shots: [{ id: 'c', action: 'C' }] }
    ]
  }
  const store = new CreateSetups({ dataDir: dir })
  store.saveScene('f1', 's1', FORM)
  assert.equal(store.approvedFor('f1', 's1', 'a'), null, 'a saved scene default is not approved yet')
  const sceneEntry = store.approveScene('f1', 's1')
  assert.equal(sceneEntry.approved, true)
  assert.equal(sceneEntry.version, 1)
  const inherited = store.approvedFor('f1', 's1', 'a')
  assert.equal(inherited.inherited, true)
  assert.equal(inherited.form.prompt, FORM.prompt)
  // a shot's own entry wins over the scene default, even when that shot was unapproved
  store.approve('f1', 's1', 'b', { ...FORM, seconds: 9 })
  store.unapprove('f1', 'b')
  assert.equal(store.approvedFor('f1', 's1', 'b'), null, 'an explicitly unapproved shot does not fall back to the scene')
  // saving a changed scene default drops its approval; saving the same form keeps it
  store.saveScene('f1', 's1', { ...FORM, seconds: 7 })
  assert.equal(store.approvedFor('f1', 's1', 'a'), null, 'changing the scene default requires re-approval')
  store.approveScene('f1', 's1')
  store.saveScene('f1', 's1', { ...FORM, seconds: 7 })
  assert.equal(store.approvedFor('f1', 's1', 'a').inherited, true, 'saving the unchanged form keeps the scene approval')
  const act1 = store.night('f1', film, { actId: 'act1' })
  assert.deepEqual(act1.map((i) => [i.shotId, i.runnable, i.inherited, i.actTitle]), [['a', true, true, 'Act 1'], ['b', false, false, 'Act 1']])
  const act2 = store.night('f1', film, { actId: 'act2' })
  assert.deepEqual(act2.map((i) => [i.shotId, i.approved, i.actTitle]), [['c', false, 'Act 2']])
  store.unapproveScene('f1', 's1')
  assert.equal(store.approvedFor('f1', 's1', 'a'), null)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('requestOfForm maps media and the previs flag, and refsOfForm numbers tags in order', () => {
  const req = requestOfForm({ ...FORM, voiceLine: { path: '/lines/line.wav', info: {} }, projectId: 'p9', projectName: 'x' })
  assert.deepEqual(req.media, [
    { kind: 'video', file: '/clips/previz.mp4', previs: true },
    { kind: 'picture', file: '/looks/room.png' }
  ])
  assert.equal(req.voiceLine, '/lines/line.wav', 'a probed voice line object becomes its path')
  assert.equal(req.projectId, undefined)
  const cont = requestOfForm({ mode: 'continue', engine: 'h3', media: [{ kind: 'video', path: '/v.mp4' }] })
  assert.equal(cont.continueFull, true)
  const refs = refsOfForm(FORM)
  assert.equal(refs.videos[0].tag, '<Video 1>')
  assert.equal(refs.videos[0].role, 'previs')
  assert.equal(refs.pictures[0].tag, '<Picture 1>')
})

await ok('the overnight batch renders only approved setups without takes, skipping ahead on errors', async () => {
  const dir = tmp()
  const rendered = []
  const takes = new Set()
  const store = new CreateSetups({
    dataDir: dir,
    hasTakes: (shot) => takes.has(shot.id),
    render: async ({ shotId, request }) => {
      rendered.push({ shotId, request })
      if (shotId === 'c') throw new Error('the model refused')
      takes.add(shotId)
      return { status: 'success' }
    },
    onNight: () => {}
  })
  store.approve('f1', 's1', 'a', FORM)
  store.approve('f1', 's1', 'c', FORM)
  const list = store.night('f1', FILM)
  assert.deepEqual(list.map((i) => [i.shotId, i.runnable, i.skipReason]), [['a', true, null], ['b', false, 'not approved'], ['c', true, null]])
  const out = await store.runNight('f1', FILM)
  assert.deepEqual(rendered.map((r) => r.shotId), ['a', 'c'], 'b has no approval, a and c render in order')
  assert.equal(rendered[0].request.media[0].previs, true)
  assert.deepEqual(out.results.map((r) => r.status), ['rendered', 'error'])
  assert.match(out.results[1].error, /refused/)
  takes.add('c')
  await assert.rejects(() => store.runNight('f1', FILM), /Nothing to render/, 'a finished night leaves nothing runnable — takes now cover every rendered shot')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the overnight batch honours a mid-run approval withdrawal, and cancel stops after the current shot', async () => {
  const dir = tmp()
  const store = new CreateSetups({
    dataDir: dir,
    render: async ({ shotId }) => {
      if (shotId === 'a') store.unapprove('f1', 'b')
      if (shotId === 'c') store.cancelNight()
      return { status: 'success' }
    }
  })
  store.approve('f1', 's1', 'a', FORM)
  store.approve('f1', 's1', 'b', FORM)
  store.approve('f1', 's1', 'c', FORM)
  const out = await store.runNight('f1', FILM)
  assert.deepEqual(out.results.map((r) => r.status), ['rendered', 'skipped', 'rendered'], "shot b's withdrawn approval is honoured at its turn; c finishes as the cancelled current shot")
  assert.equal(out.cancelled, true, 'the cancel during shot c stops the night after it')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a Director workflow builds from the approved setup, never calling shotRequest for it', async () => {
  const dir = tmp()
  const store = new CreateSetups({ dataDir: dir })
  store.approve('f1', 's1', 'a', { ...FORM, prompt: '[Shot 1] Mara waits, approved words.' })
  let shotRequestCalled = false
  const muse = new MuseWorkflows({
    dataDir: dir,
    templateFile: path.join(dir, 'none.json'),
    productions: () => ({ shotRequest: async () => (shotRequestCalled = true, { input: { prompt: 'draft words' }, storyBuilderRefs: { pictures: [], videos: [], audios: [] } }) }),
    characters: () => [],
    setups: () => store
  })
  const bundle = await muse.fromCreateRequests({ id: 'f1', cast: [], locations: [], name: 'F', scenes: FILM.scenes }, { id: 's1', location: 'Gate' }, [{ id: 'a', seconds: 5 }], [])
  assert.equal(shotRequestCalled, false, 'the approved snapshot replaces shotRequest')
  assert.match(bundle.segments[0].prompt, /approved words/)
  assert.equal(bundle.refVideos[0].file, '/clips/previz.mp4')
  assert.equal(bundle.refVideos[0].name, 'S1 previs')
  assert.ok(bundle.notes.some((note) => /approved Create setup/.test(note)))
  // without an approval it falls back to shotRequest (the old path)
  const fallback = await muse.fromCreateRequests({ id: 'f1', cast: [], locations: [], name: 'F', scenes: FILM.scenes }, { id: 's1', location: 'Gate' }, [{ id: 'z', seconds: 5 }], [])
  assert.equal(shotRequestCalled, true)
  assert.match(fallback.segments[0].prompt, /draft words/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the previz rewrite asks the writer for camera-and-blocking words and refuses an empty answer', async () => {
  let seen = null
  const out = await rewritePrevisPrompt({ prompt: '[Shot 1] Mara waits by the gate.', seconds: 5, mode: 'reference', previs: '/clips/previz.mp4' }, {
    writer: { engine: 'local', model: 'test-model' },
    call: async ({ system, user, schema }) => {
      seen = { system, user, schema }
      return '[Shot 1] Mara waits by the gate. The camera circles her slowly, its path, speed and framing follow <Video 1>, whose camera and blocking the shot follows — never its look.'
    }
  })
  assert.match(out, /<Video 1>/)
  assert.match(seen.system, /previsualization clip/i)
  assert.match(seen.system, /camera path, speed and framing/i)
  assert.match(seen.system, /never/i)
  assert.match(seen.user, /5 seconds/)
  assert.ok(seen.user.includes('[Shot 1] Mara waits by the gate.'))
  assert.equal(seen.schema.required[0], 'prompt')
  await assert.rejects(() => rewritePrevisPrompt({ prompt: 'x' }, { writer: { engine: 'local' }, call: async () => '' }), /nothing back/)
  await assert.rejects(() => rewritePrevisPrompt({ prompt: '  ' }, { writer: { engine: 'local' }, call: async () => 'x' }), /nothing to rewrite/)
})

await ok('an uploaded previs keeps its flag and is named by its real <Video N> position', async () => {
  const media = [{ kind: 'video', path: '/clips/acting_ref.mp4' }, { kind: 'video', path: '/clips/blender_export.mp4', previs: true }]
  const req = requestOfForm({ ...FORM, media })
  assert.equal(req.media[1].previs, true)
  let seen = null
  const out = await rewritePrevisPrompt({ prompt: '[Shot 1] Mara waits by the gate.', seconds: 5, mode: 'reference', previs: '/clips/blender_export.mp4', media }, {
    writer: { engine: 'local' },
    call: async ({ system, user }) => {
      seen = { system, user }
      return '[Shot 1] Mara waits by the gate. Camera and blocking follow <Video 2>, never its look.'
    }
  })
  assert.match(seen.system, /<Video 2>/)
  assert.doesNotMatch(seen.system, /attached to the shot as video reference <Video 1>/)
  assert.match(out, /<Video 2>/)
})

await ok('approved snapshots keep picture roles, RefMod notes and the Look Brief, and role edits turn stale', () => {
  const dir = tmp()
  const form = {
    ...FORM,
    media: [{ kind: 'picture', path: '/refs/coat.png', role: 'wardrobe', roleHint: 'wardrobe reference' }],
    refmods: [{ name: 'places/bus_stop', strength: 1, copies: 1, role: 'place', note: 'Shelter' }]
  }
  const store = new CreateSetups({
    dataDir: dir,
    briefOf: (clean) => ({ version: 2, mode: clean.mode, pictureRoles: clean.media.map((m) => m.role || 'auto') })
  })
  const entry = store.approve('f1', 's1', 'a', form)
  assert.equal(entry.form.media[0].role, 'wardrobe')
  assert.equal(entry.form.refmods[0].note, 'Shelter')
  assert.deepEqual(entry.lookBrief.pictureRoles, ['wardrobe'])
  assert.equal(store.gate('f1', 's1', 'a', form), 'approved')
  const edited = { ...form, media: [{ ...form.media[0], role: 'face' }] }
  assert.equal(store.gate('f1', 's1', 'a', edited), 'stale', 'changing a picture role requires re-approval')
  const req = requestOfForm(entry.form, { lookBrief: entry.lookBrief })
  assert.equal(req.media[0].role, 'wardrobe')
  assert.equal(req.media[0].roleHint, 'wardrobe reference')
  assert.deepEqual(req.lookBrief, entry.lookBrief)
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
