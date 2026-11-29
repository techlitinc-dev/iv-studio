// Saved shots (src/service/savedshots.js): the whole Create form kept per shot, for the queue's render-all.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SavedShots } from '../src/service/savedshots.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivss-'))
const s = new SavedShots({ dataDir: dir })
let n = 0
const ok = (name, fn) => (fn(), n++, console.log(`ok ${name}`))

const FORM = {
  projectId: 'p1', // passing details drop out (createmem.js)
  prompt: 'A waits at the gate.',
  character: 'tess',
  extraLoras: [{ name: 'noir.safetensors', strength: 0.8 }],
  refmods: [{ name: 'rain place', strength: 1, copies: 1 }],
  camera: { size: 'wide', movement: 'dolly', pace: 'slow' },
  beats: [{ from: 0, to: 5, camera: 'wide', action: 'waits' }],
  seed: 4242,
  seconds: 5,
  enhance: true,
  media: [{ kind: 'picture', path: 'gate.png', info: { w: 1 } }]
}

ok('empty to start', () => assert.deepEqual(s.list(), []))
ok('a save keeps everything, minus the passing details', () => {
  const shot = s.save({ name: 'Gate, wide', form: FORM })
  assert.equal(shot.name, 'Gate, wide')
  assert.equal(shot.form.projectId, undefined)
  assert.deepEqual(shot.form.extraLoras, FORM.extraLoras)
  assert.deepEqual(shot.form.refmods, FORM.refmods)
  assert.deepEqual(shot.form.camera, FORM.camera)
  assert.deepEqual(shot.form.beats, FORM.beats)
  assert.equal(shot.form.enhance, true)
  assert.equal(shot.form.seed, 4242)
  assert.deepEqual(shot.form.media, [{ kind: 'picture', path: 'gate.png' }])
})
ok('the list is a summary, the get is the whole shot', () => {
  const [row] = s.list()
  assert.equal(row.hasPrompt, true)
  assert.equal(row.enhance, true)
  assert.equal(row.seconds, 5)
  assert.equal(row.form, undefined)
  const full = s.get(row.id)
  assert.equal(full.form.prompt, 'A waits at the gate.')
})
ok('a save needs a name', () => assert.throws(() => s.save({ name: '  ', form: FORM }), /name/))
ok('saving under the same name replaces in place, keeping id and project', () => {
  const [before] = s.list()
  s.setProject(before.id, 'proj9')
  const after = s.save({ name: 'gate, WIDE', form: { ...FORM, prompt: 'A waits, then leaves.' } })
  assert.equal(after.id, before.id)
  assert.equal(after.projectId, 'proj9')
  assert.equal(s.list().length, 1)
  assert.equal(s.get(before.id).form.prompt, 'A waits, then leaves.')
})
ok('a save by id overwrites that shot', () => {
  const [row] = s.list()
  const after = s.save({ id: row.id, name: 'Gate, wide, night', form: FORM })
  assert.equal(after.id, row.id)
  assert.equal(s.get(row.id).name, 'Gate, wide, night')
})
ok('a second shot joins the list', () => {
  s.save({ name: 'Car chase', form: { prompt: 'F drives.', seconds: 8 } })
  assert.equal(s.list().length, 2)
  assert.equal(s.list()[1].seconds, 8)
})
ok('remove deletes one', () => {
  const [row] = s.list()
  s.remove(row.id)
  assert.equal(s.list().length, 1)
  assert.throws(() => s.get(row.id), /No saved shot/)
  assert.throws(() => s.remove(row.id), /No saved shot/)
})
ok('the slate note saves, shows in the list, and an empty note on replace keeps the old one', () => {
  const shot = s.save({ name: 'Car chase', form: { prompt: 'F drives.' }, note: 'the turn of the act' })
  assert.equal(s.list().find((x) => x.id === shot.id).note, 'the turn of the act')
  s.save({ name: 'Car chase', form: { prompt: 'F drives faster.' } })
  assert.equal(s.get(shot.id).note, 'the turn of the act', 'note kept when the replace sends none')
  s.save({ name: 'Car chase', form: { prompt: 'F drives.' }, note: '' })
  assert.equal(s.get(shot.id).note, null, 'an empty note clears it')
})
ok('move reorders the list the queue renders in', () => {
  s.save({ name: 'Gate, wide', form: { prompt: 'A waits.' } })
  const names = () => s.list().map((x) => x.name)
  assert.deepEqual(names(), ['Car chase', 'Gate, wide'])
  const gate = s.list()[1]
  s.move(gate.id, -1)
  assert.deepEqual(names(), ['Gate, wide', 'Car chase'])
  s.move(gate.id, -1)
  assert.deepEqual(names(), ['Gate, wide', 'Car chase'], 'the top stays the top')
  s.move(gate.id, 1)
  assert.deepEqual(names(), ['Car chase', 'Gate, wide'])
  assert.throws(() => s.move('nope', 1), /No saved shot/)
})
fs.rmSync(dir, { recursive: true, force: true })
console.log(`savedshots: ${n}/${n} passed`)
