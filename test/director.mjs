// Director (src/service/director.js): the topview-3d-cli launch flow (project init, studio open,
// browser), the render watcher that turns a new previz video into the shot's guidance, and the
// manual attach — all against a fake CLI, no browser, no network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Director, newVideos, scanVideos } from '../src/service/director.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-director-'))
let n = 0
const ok = (name, fn) => Promise.resolve(fn()).then(() => (n++, console.log(`ok  ${name}`)))

// a fake shared install: <XDG_DATA_HOME>/topview-3d-cli/venv/bin/topview-3d-cli
const dataHome = path.join(dir, 'xdg')
const binDir = path.join(dataHome, 'topview-3d-cli', 'venv', 'bin')
const cliLog = path.join(dir, 'cli.log')
fs.mkdirSync(binDir, { recursive: true })
fs.writeFileSync(
  path.join(binDir, 'topview-3d-cli'),
  `#!/bin/bash
echo "$@" >> "${cliLog}"
if [ "$1" == "--version" ]; then echo "topview-3d-cli 0.1.8"; exit 0; fi
if [ "$1" == "project" ] && [ "$2" == "init" ]; then mkdir -p "$3/.topview-3d"; echo "{\\"ok\\":true}"; exit 0; fi
if [ "$1" == "node" ] && [ "$2" == "batch" ]; then echo "{\\"ok\\":true,\\"createdIds\\":[]}"; exit 0; fi
if [ "$1" == "pose" ] && [ "$2" == "batch" ]; then echo "{\\"ok\\":true}"; exit 0; fi
if [ "$1" == "document" ] && [ "$2" == "get" ]; then echo "{\\"ok\\":true,\\"nodes\\":[{\\"id\\":\\"char_a\\"}]}"; exit 0; fi
if [ "$1" == "evaluate" ]; then echo "{\\"ok\\":true,\\"issues\\":[]}"; exit 0; fi
if [ "$1" == "camera" ] && [ "$2" == "presets" ]; then echo "{\\"presets\\":[{\\"id\\":\\"front-medium\\"}]}"; exit 0; fi
if [ "$1" == "render" ]; then mkdir -p "$2/.topview-3d/renders/fake"; touch "$2/.topview-3d/renders/fake/contact-sheet.png"; echo "{\\"ok\\":true,\\"runId\\":\\"fake\\"}"; exit 0; fi
if [ "$1" == "studio" ] && [ "$2" == "open" ]; then echo "{\\"url\\":\\"http://127.0.0.1:3002/p/cli-test\\"}"; exit 0; fi
echo "{\\"ok\\":false,\\"error\\":\\"unknown\\"}" >&2; exit 2
`
)
fs.chmodSync(path.join(binDir, 'topview-3d-cli'), 0o755)

const film = {
  id: 'film1',
  name: 'Walkies',
  cast: [{ as: 'Maya' }, { as: 'Theo' }],
  scenes: [{ id: 'sc1', heading: 'INT. APARTMENT - MORNING', inside: true, shots: [{ id: 'sh1', seconds: 4, camera: 'Wide, static', action: 'Maya waits.', characters: ['Maya', 'Theo'] }] }]
}
const guidance = []
const events = []
const opened = []
const env = { ...process.env, XDG_DATA_HOME: dataHome, XDG_CACHE_HOME: path.join(dir, 'cache') }
const director = new Director({
  dataDir: path.join(dir, 'data'),
  resourcesDir: path.resolve('resources'),
  films: () => ({ get: () => film, setShotGuidance: (filmId, shotId, file) => guidance.push({ filmId, shotId, file }) }),
  open: async (url) => opened.push(url),
  onChange: (e) => events.push(e),
  env
})

await ok('scanVideos fingerprints videos and newVideos reports only new or changed ones', () => {
  const root = path.join(dir, 'scan')
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true })
  fs.writeFileSync(path.join(root, 'a.mp4'), 'one')
  fs.writeFileSync(path.join(root, 'sub', 'b.txt'), 'not a video')
  const first = scanVideos([root])
  assert.equal(first.size, 1)
  assert.deepEqual(newVideos(first, first), [])
  fs.writeFileSync(path.join(root, 'sub', 'c.webm'), 'two')
  const fresh = newVideos(first, scanVideos([root]))
  assert.equal(fresh.length, 1)
  assert.ok(fresh[0].endsWith('c.webm'))
})

await ok('status finds the shared install and its version', async () => {
  const status = await director.status()
  assert.equal(status.installed, true)
  assert.match(status.version, /0\.1\.8/)
  assert.equal(status.node, true)
})

await ok('direct inits the project, builds the scene from the shots, opens Studio and starts watching', async () => {
  const out = await director.direct('film1', 'sc1', 'sh1')
  assert.equal(out.url, 'http://127.0.0.1:3002/p/cli-test')
  assert.deepEqual(opened, ['http://127.0.0.1:3002/p/cli-test'])
  assert.ok(fs.existsSync(path.join(out.projectDir, '.topview-3d')))
  assert.deepEqual(out.built, { characters: 2, cameras: 1 })
  const calls = fs.readFileSync(cliLog, 'utf8')
  assert.match(calls, /node batch/)
  assert.match(calls, /pose batch/)
  const status = await director.status()
  assert.equal(status.sessions.length, 1)
  assert.equal(status.sessions[0].shotId, 'sh1')
})

await ok('buildSpec turns the seeded shots into characters, story cameras and the layout camera', () => {
  const doc = { cast: [{ id: 'a', name: 'Maya', x: -1, z: 0, facing: 90 }, { id: 'b', name: 'Theo', x: 1, z: 0, facing: -90 }], cuts: [{ label: 'S1', from: 0, to: 4, camera: { keys: [{ t: 0, x: 0, y: 1.7, z: 4, lx: 0, ly: 1.1, lz: 0, fov: 34 }] } }] }
  const spec = director.buildSpec(doc)
  assert.equal(spec.characters, 2)
  assert.equal(spec.cameras, 1)
  const kinds = spec.changes.map((c) => c.action)
  assert.deepEqual(kinds, ['add_library', 'add_library', 'add_camera', 'add_camera'])
  assert.equal(spec.changes[0].name, 'Maya')
  assert.equal(spec.changes[0].rotation.y, 90)
  assert.ok(spec.changes[0].libraryId.startsWith('a3d_char_'))
  assert.equal(spec.changes[2].presetId, 'front-close') // fov 34 reads as a close shot
  assert.deepEqual(spec.changes[2].view.position, { x: 0, y: 1.7, z: 4 })
  assert.equal(spec.changes[3].presetId, 'bird-eye')
})

await ok('a new previz video in the project attaches itself as the shot’s guidance', async () => {
  const renders = path.join(director.projectDir('film1', 'sc1'), '.topview-3d', 'renders', 'run1')
  fs.mkdirSync(renders, { recursive: true })
  const video = path.join(renders, 'previz.mp4')
  fs.writeFileSync(video, 'fake video bytes')
  await director.check('sh1')
  assert.deepEqual(guidance, [{ filmId: 'film1', shotId: 'sh1', file: video }])
  assert.ok(events.some((e) => e.kind === 'attached' && e.shotId === 'sh1'))
  // the same video does not attach twice
  await director.check('sh1')
  assert.equal(guidance.length, 1)
})

await ok('the agent surface drives the CLI JSON contract: document, batch, evaluate, render, poses', async () => {
  const doc = await director.document('film1', 'sc1')
  assert.equal(doc.nodes[0].id, 'char_a')
  await assert.rejects(() => director.nodeBatch('film1', 'sc1', []), /1-64/)
  const batch = await director.nodeBatch('film1', 'sc1', [{ action: 'add_camera', nodeId: 'cam_x', presetId: 'front-wide' }])
  assert.equal(batch.ok, true)
  const plan = await director.evaluate('film1', 'sc1', { changes: [{ action: 'update', nodeId: 'char_a', position: { x: 1, z: 0 } }] })
  assert.equal(plan.ok, true)
  const shot = await director.renderFrames('film1', 'sc1', { cameraNodeId: 'cam_x' })
  assert.ok(shot.contactSheet.endsWith('contact-sheet.png'))
  assert.ok(fs.existsSync(shot.contactSheet))
  const presets = await director.cameraPresets()
  assert.equal(presets.presets[0].id, 'front-medium')
  const poses = director.poses()
  assert.ok(poses.total >= 100)
  assert.ok(poses.byCategory.sit.length > 10)
})

await ok('a newer export replaces the guidance; manual attach works and missing files refuse', async () => {
  const drafts = director.draftsDir()
  fs.mkdirSync(drafts, { recursive: true })
  const newer = path.join(drafts, 'export.mp4')
  await new Promise((r) => setTimeout(r, 20))
  fs.writeFileSync(newer, 'newer export')
  await director.check('sh1')
  assert.equal(guidance.length, 2)
  assert.equal(guidance[1].file, newer)
  await assert.rejects(() => director.attach('film1', 'sh1', path.join(dir, 'nope.mp4')), /not on this PC/)
  director.dispose()
  assert.equal((await director.status()).sessions.length, 0)
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${n} checks passed`)
