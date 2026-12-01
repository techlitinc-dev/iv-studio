import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Animator } from '../src/service/animator.js'
import { Productions } from '../src/service/productions.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-animator-test-'))
const productions = new Productions({
  dataDir: dir,
  studio: () => ({ characters: () => [], gpuBusy: async () => false, createProject: () => ({ id: 'project1' }), getProject: () => ({ id: 'project1', name: 'Animated Film' }) }),
  localCopy: (file) => file
})
const film = productions.create({ name: 'Animated Film', aspect: '16:9' })
productions.patch(film.id, (p) => {
  p.scenes = [{ id: 'scene1', heading: 'EXT. ROOF - DAY', shots: [{ id: 'shot1', action: 'Maya crosses the roof.', prompt: '[Shot 1] Maya crosses the roof.', seconds: 5, characters: ['Maya'] }] }]
})
const execCalls = []
const animator = new Animator({
  dataDir: dir,
  films: () => productions,
  ffmpeg: '/ffmpeg',
  exec: async (exe, args) => {
    execCalls.push([exe, args])
    fs.writeFileSync(args.at(-1), 'mp4')
  }
})

const empty = animator.loadProject(film.id, 'shot1')
assert.equal(empty.text, null)
assert.equal(empty.scene.number, 1)
assert.equal(empty.shot.number, 1)
assert.equal(empty.shot.seconds, 5)
console.log('ok  a shot without a 3D project opens with its film, scene and shot metadata')

const saved = animator.saveProject(film.id, 'shot1', JSON.stringify({ format: 'project-v2', name: 'Roof shot', characters: [] }))
assert.ok(fs.existsSync(saved.file))
const loaded = animator.loadProject(film.id, 'shot1')
assert.equal(JSON.parse(loaded.text).name, 'Roof shot')
assert.throws(() => animator.saveProject(film.id, 'shot1', '{'), /not valid JSON/)
assert.throws(() => animator.saveProject(film.id, 'shot1', '{"format":"other"}'), /unsupported format/)
assert.throws(() => animator.loadProject(film.id, 'missing'), /No shot missing/)
console.log('ok  editable Animare projects save atomically per shot and reject invalid data')

const session = animator.startRender(film.id, 'shot1', { fps: 24 })
animator.writeFrame(session.id, 0, new Uint8Array([1, 2, 3]))
animator.writeFrame(session.id, 1, new Uint8Array([4, 5, 6]))
assert.throws(() => animator.startRender(film.id, 'shot1', { fps: 24 }), /already rendering/)
const rendered = await animator.finishRender(session.id)
assert.equal(rendered.frames, 2)
assert.equal(rendered.fps, 24)
assert.equal(rendered.duration, 0.083)
assert.ok(fs.existsSync(rendered.file))
assert.equal(productions.find(productions.get(film.id), 'shot1').sh.guidance, rendered.file)
assert.equal(execCalls.length, 1)
assert.ok(execCalls[0][1].includes('-framerate'))
assert.ok(execCalls[0][1].some((arg) => arg.includes('f%05d.png')))
await assert.rejects(() => animator.finishRender(session.id), /no longer active/)
console.log('ok  deterministic frames encode to MP4 and attach as the exact shot guidance')

const request = await productions.shotRequest(film.id, 'shot1')
assert.equal(request.input.mode, 'reference')
assert.deepEqual(request.input.media, [{ kind: 'video', file: rendered.file, hasAudio: false }])
assert.match(request.input.prompt, /follow <Video 1> exactly/)
console.log('ok  the Animare previz flows into AI generation as <Video 1> reference guidance')

const cancelled = animator.startRender(film.id, 'shot1', { fps: 30 })
const tempDir = animator.sessions.get(cancelled.id).dir
animator.writeFrame(cancelled.id, 0, new Uint8Array([1]))
assert.equal(animator.cancelRender(cancelled.id), true)
assert.equal(fs.existsSync(tempDir), false)
assert.equal(animator.cancelRender(cancelled.id), false)
assert.throws(() => animator.startRender(film.id, 'shot1', { fps: 120 }), /between 1 and 60/)
console.log('ok  cancelled renders clean temporary frames and invalid frame rates are rejected')

fs.rmSync(dir, { recursive: true, force: true })
console.log('\n5 checks passed')
