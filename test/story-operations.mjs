import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { applyStoryOperation, normalizeBeats, shotBeats } from '../src/service/storyOperations.js'

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log(`ok  ${name}`) }

await ok('beat normalization supplies stable ids and frame ranges', () => {
  const beats = normalizeBeats({ id: 'sh1', seconds: 6, beats: [{ from: 0, to: 1.5, action: 'one' }, { from: 1.5, to: 4, action: 'two' }, { from: 4, to: 6, action: 'three' }] })
  assert.deepEqual(beats.map((b) => b.id), ['beat_sh1_1', 'beat_sh1_2', 'beat_sh1_3'])
  assert.deepEqual(beats.map((b) => [b.fromFrame, b.toFrame]), [[0, 36], [36, 96], [96, 144]])
  const rows = shotBeats({ scenes: [{ id: 'sc1', shots: [{ id: 'sh1', seconds: 6, beats: [] }] }] })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].toFrame, 144)
})

await ok('beat edits split, duplicate, reorder and remove with valid limits', () => {
  const film = { scenes: [{ id: 'sc1', shots: [{ id: 'sh1', seconds: 6, action: 'one', beats: [{ id: 'b1', from: 0, to: 6, action: 'one' }] }] }] }
  applyStoryOperation(film, { type: 'split_beat', sceneId: 'sc1', shotId: 'sh1', beatId: 'b1', at: 2 })
  assert.equal(film.scenes[0].shots[0].beats.length, 2)
  const splitId = film.scenes[0].shots[0].beats[1].id
  applyStoryOperation(film, { type: 'duplicate_beat', sceneId: 'sc1', shotId: 'sh1', beatId: splitId })
  assert.equal(film.scenes[0].shots[0].beats.length, 3)
  applyStoryOperation(film, { type: 'update_beat', sceneId: 'sc1', shotId: 'sh1', beatId: 'b1', patch: { framing: 'Wide establishing shot', secondary_motion: { intensity: 1, contact: 'handles settle' } } })
  assert.equal(film.scenes[0].shots[0].beats[0].framing, 'wide')
  assert.equal(film.scenes[0].shots[0].beats[0].secondary_motion.contact, 'handles settle')
  applyStoryOperation(film, { type: 'update_beat', sceneId: 'sc1', shotId: 'sh1', beatId: 'b1', patch: { framing: '' } })
  assert.equal('framing' in film.scenes[0].shots[0].beats[0], false)
  applyStoryOperation(film, { type: 'move_beat', sceneId: 'sc1', shotId: 'sh1', beatId: splitId, direction: -1 })
  assert.equal(film.scenes[0].shots[0].beats[1].id, splitId)
  assert.equal(film.scenes[0].shots[0].beats[1].from, 0, 'the moved beat takes the earlier time slot')
  applyStoryOperation(film, { type: 'remove_beat', sceneId: 'sc1', shotId: 'sh1', beatId: splitId })
  assert.equal(film.scenes[0].shots[0].beats.length, 2)
})

await ok('duration policies preserve or scale deliberate beat timing', () => {
  const make = () => ({ scenes: [{ id: 'sc1', shots: [{ id: 'sh1', seconds: 6, beats: [{ id: 'b1', from: 0, to: 2 }, { id: 'b2', from: 2, to: 6 }] }] }] })
  const scaled = make()
  applyStoryOperation(scaled, { type: 'duration', sceneId: 'sc1', shotId: 'sh1', seconds: 3, policy: 'scale' })
  assert.deepEqual(scaled.scenes[0].shots[0].beats.map((b) => b.to), [1, 3])
  const kept = make()
  applyStoryOperation(kept, { type: 'duration', sceneId: 'sc1', shotId: 'sh1', seconds: 4, policy: 'keep' })
  assert.deepEqual(kept.scenes[0].shots[0].beats.map((b) => [b.from, b.to]), [[0, 2], [2, 4]])
  const end = make()
  applyStoryOperation(end, { type: 'duration', sceneId: 'sc1', shotId: 'sh1', seconds: 4, policy: 'end' })
  assert.deepEqual(end.scenes[0].shots[0].beats.map((b) => [b.from, b.to]), [[0, 2], [2, 4]])
  assert.throws(() => applyStoryOperation(make(), { type: 'duration', sceneId: 'sc1', shotId: 'sh1', seconds: 4, policy: 'unknown' }), /Duration policy/)
})

await ok('production revisions reject stale story operations', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-story-ops-'))
  const productions = new Productions({ dataDir, studio: () => ({}), edits: null, localCopy: (f) => f })
  const film = productions.create({ name: 'Story' })
  productions.editScene(film.id, null, { add: true })
  const sceneId = productions.get(film.id).scenes[0].id
  productions.editShot(film.id, sceneId, null, { add: true, seconds: 5 })
  const shotId = productions.get(film.id).scenes[0].shots[0].id
  const revision = productions.get(film.id).revision
  productions.operate(film.id, { type: 'update_shot', sceneId, shotId, expectedRevision: revision, patch: { action: 'A readable action.' } })
  assert.equal(productions.get(film.id).scenes[0].shots[0].action, 'A readable action.')
  assert.throws(() => productions.operate(film.id, { type: 'update_shot', sceneId, shotId, expectedRevision: revision, patch: { action: 'stale write' } }), /story changed/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
