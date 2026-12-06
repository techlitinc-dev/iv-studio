// Scene Builder (src/service/scenebuilder.js): the seed from a film scene, the shared edits the page and the
// builder_* MCP tools use, normalization, and — when a browser is on the PC — a real headless render.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { docSeconds, normalizeDoc, SceneBuilder, seedCamera, seedDoc } from '../src/service/scenebuilder.js'
import { findBrowser } from '../src/service/shinobi.js'
import ffmpegStatic from 'ffmpeg-ffprobe-static'

const ffmpeg = ffmpegStatic.ffmpegPath || ffmpegStatic.default?.ffmpegPath || 'ffmpeg'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-scenebuilder-'))
let n = 0
const ok = (name, fn) => Promise.resolve(fn()).then(() => (n++, console.log(`ok  ${name}`)))

const film = {
  id: 'film1',
  name: 'Walkies',
  cast: [{ as: 'Maya' }, { as: 'Biscuit' }],
  scenes: [
    {
      id: 'sc1',
      heading: 'INT. SMALL APARTMENT - MORNING',
      location: 'Small Apartment',
      inside: true,
      shots: [
        { id: 'sh1', seconds: 4, camera: 'Wide, low, static', action: 'Biscuit trots across the room.', characters: ['Biscuit'] },
        { id: 'sh2', seconds: 6, camera: 'Close-up, slow dolly in', action: 'Maya sighs at the window.', characters: ['Maya'], speaker: 'Maya' }
      ]
    }
  ]
}
const guidance = []
const films = () => ({ get: (id) => (id === 'film1' ? film : (() => { throw new Error('No such film.') })()), setShotGuidance: (filmId, shotId, file) => guidance.push({ filmId, shotId, file }) })
const sb = new SceneBuilder({ dataDir: dir, resourcesDir: path.resolve('resources'), films, browser: () => findBrowser(), ffmpeg })

await ok('the seed reads the scene: cast, one cut per shot, cameras from the shots’ words', () => {
  const doc = sb.get('film1', 'sc1')
  assert.equal(doc.saved, false)
  assert.deepEqual(doc.cast.map((c) => c.name).sort(), ['Biscuit', 'Maya'])
  assert.equal(doc.cuts.length, 2)
  assert.deepEqual([doc.cuts[0].from, doc.cuts[0].to, doc.cuts[1].from, doc.cuts[1].to], [0, 4, 4, 10])
  assert.equal(doc.stage.kind, 'room')
  assert.ok(doc.cuts[0].camera.keys.length >= 1)
})

await ok('camera seeds: close/wide, low/high, and a dolly gets a second key', () => {
  assert.equal(seedCamera('Close-up, static').keys.length, 1)
  assert.ok(seedCamera('Wide establishing').keys[0].z > seedCamera('Close-up').keys[0].z)
  assert.ok(seedCamera('Low angle').keys[0].y < 1)
  assert.equal(seedCamera('Slow dolly in', { from: 2, to: 6 }).keys.length, 2)
  assert.equal(seedCamera('Slow dolly in', { from: 2, to: 6 }).keys[1].t, 6)
})

await ok('placeCharacter upserts by name; setPath and setCamera find their targets', () => {
  sb.placeCharacter('film1', 'sc1', { name: 'Maya', x: -2, z: 1, facing: 90 })
  sb.placeCharacter('film1', 'sc1', { name: 'Theo', x: 3, z: -1 })
  let doc = sb.get('film1', 'sc1')
  assert.equal(doc.saved, true)
  assert.equal(doc.cast.length, 3)
  assert.equal(doc.cast.find((c) => c.name === 'Maya').x, -2)
  sb.setPath('film1', 'sc1', { name: 'Maya', keys: [{ t: 0, x: -2, z: 1 }, { t: 4, x: 2, z: 1 }] })
  sb.setCamera('film1', 'sc1', { shotId: 'sh2', keys: [{ t: 4, x: 0, y: 1.7, z: 3, lx: 0, ly: 1.1, lz: 0, fov: 34 }, { t: 10, x: 0, y: 1.7, z: 1.8, lx: 0, ly: 1.1, lz: 0, fov: 34 }] })
  doc = sb.get('film1', 'sc1')
  assert.equal(doc.moves.length, 1)
  assert.equal(doc.moves[0].keys.length, 2)
  assert.equal(doc.cuts[1].camera.keys.length, 2)
  assert.equal(docSeconds(doc), 10)
})

await ok('a path for an unknown name is refused; normalization clamps loose numbers', () => {
  assert.throws(() => sb.setPath('film1', 'sc1', { name: 'Nobody', keys: [{ t: 0, x: 0, z: 0 }] }), /place them first/)
  const clean = normalizeDoc({ cast: [{ name: 'A', x: 'x' }], cuts: [{ from: -5, to: 999 }], stage: { w: 9999 }, moves: [{ who: 'ghost', keys: [] }] })
  assert.equal(clean.stage.w, 200)
  assert.equal(clean.cuts[0].from, 0)
  assert.equal(clean.cuts[0].to, 120)
  assert.equal(clean.moves.length, 0)
})

await ok('setStage merges and addProp appends; reset returns the seed', () => {
  sb.setStage('film1', 'sc1', { kind: 'outdoor' })
  sb.addProp('film1', 'sc1', { name: 'kettle', x: 1, z: -2, w: 0.4, d: 0.4, h: 0.3 })
  let doc = sb.get('film1', 'sc1')
  assert.equal(doc.stage.kind, 'outdoor')
  assert.equal(doc.stage.props.length, 1)
  doc = sb.reset('film1', 'sc1')
  assert.equal(doc.saved, false)
  assert.equal(doc.stage.kind, 'room')
  assert.equal(doc.moves.length, 0)
})

const browser = findBrowser()
if (browser) {
  await ok('a real headless render draws the timeline and attach makes it the shot’s guidance', async () => {
    const out = await sb.render('film1', 'sc1', { shotId: 'sh1', naturalMotion: true })
    assert.ok(fs.existsSync(out.file))
    assert.ok(fs.statSync(out.file).size > 10000)
    assert.equal(out.duration >= 3.5 && out.duration <= 4.5, true)
    const attached = await sb.attach('film1', 'sc1', 'sh1', { naturalMotion: true })
    assert.deepEqual(guidance[0], { filmId: 'film1', shotId: 'sh1', file: attached.file })
  })
} else console.log('skip  no browser on this PC: the headless render is untested here')

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${n} checks passed`)
