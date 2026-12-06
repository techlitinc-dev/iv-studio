import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BlenderMcp } from '../src/service/blenderMcp.js'
import { Blender } from '../src/service/blender.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-mcp-'))
const film = {
  id: 'film1',
  name: 'Three Scenes',
  scenes: [
    { id: 's1', heading: 'INT. ONE - DAY', shots: [{ id: 'a', action: 'One', seconds: 5 }] },
    { id: 's2', heading: 'INT. TWO - DAY', shots: [{ id: 'b', action: 'Two', seconds: 5 }] },
    { id: 's3', heading: 'EXT. THREE - NIGHT', shots: [{ id: 'c', action: 'Three', seconds: 5 }] }
  ]
}
const films = { get: () => film }
const calls = []
const blender = {
  exports: [],
  async exportBlend(_filmId, opts) {
    calls.push(opts)
    if (opts.scenes[0] === 's2' && !this.recovered) throw new Error('Scene two failed')
    const outDir = path.join(dir, `bundle-${opts.scenes[0]}-${calls.length}`)
    this.exports.push({ dir: outDir, blends: [path.join(outDir, 'Scene.blend')] })
    return { dir: outDir, blends: [path.join(outDir, 'Scene.blend')] }
  },
  async build(dir) { return { added: [{ bundle: dir, file: `${dir}/shot.mp4` }] } },
  attachGuidance(_filmId, dir) { return { attached: [{ file: `${dir}/shot.mp4` }], missed: [] } },
  sync() { return [] },
  runs() { return this.exports.flatMap((e) => [{ bundle: e.dir, file: `${e.dir}/shot.mp4` }]) },
  cancelBuild() { this.cancelled = true }
}
const wait = async (mcp, id, statuses) => {
  for (let i = 0; i < 100; i++) {
    const operation = mcp.get(id)
    if (statuses.includes(operation.status)) return operation
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error(`Operation did not reach ${statuses}`)
}

const mcp = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const started = mcp.start('film1', { render: true, takes: true })
let operation = await wait(mcp, started.id, ['completed_with_errors'])
assert.equal(operation.completed, 2)
assert.equal(operation.failed, 1)
assert.equal(operation.scenes[0].status, 'attached')
assert.equal(operation.scenes[1].status, 'error')
assert.equal(operation.scenes[2].status, 'attached')
assert.equal(calls.every((opts) => opts.scenes.length === 1), true)
assert.equal(new Set(operation.scenes.map((s) => s.dir)).size, 3)
console.log('ok  scenes build independently and one failure preserves the other scenes')

blender.recovered = true
mcp.resume(operation.id, { sceneIds: ['s2'] })
operation = await wait(mcp, started.id, ['completed'])
assert.equal(operation.failed, 0)
assert.equal(operation.scenes[1].status, 'attached')
assert.equal(calls.filter((opts) => opts.scenes[0] === 's1').length, 1)
assert.equal(calls.filter((opts) => opts.scenes[0] === 's2').length, 2)
assert.equal(calls.filter((opts) => opts.scenes[0] === 's3').length, 1)
console.log('ok  resume retries only the failed scene')

const cancelling = mcp.start('film1', { render: false })
assert.equal(mcp.cancel(cancelling.id), true)
operation = await wait(mcp, cancelling.id, ['cancelled'])
assert.equal(operation.status, 'cancelled')
mcp.resume(cancelling.id)
operation = await wait(mcp, cancelling.id, ['completed'])
assert.equal(operation.completed, 3)
assert.equal(mcp.cancel(cancelling.id), false)
console.log('ok  cancellation stops the queue and resume completes pending scenes')

operation.status = 'running'
operation.scenes[0].status = 'building'
mcp.write(operation)
const restarted = new BlenderMcp({ dataDir: dir, blender, films: () => films })
const paused = restarted.get(cancelling.id)
assert.equal(paused.status, 'paused')
assert.equal(paused.scenes[0].status, 'paused')
restarted.resume(cancelling.id)
operation = await wait(restarted, cancelling.id, ['completed'])
assert.equal(operation.completed, 3)
console.log('ok  operations persist and restart as explicitly resumable, never unexpectedly rendering')

const imported = restarted.importRenders(cancelling.id)
assert.equal(imported.attached.length, 3)
assert.equal(restarted.list().length, 2)
assert.equal(restarted.list()[0].id, cancelling.id)
console.log('ok  imports are scoped to each scene and operation history stays queryable')

const lockFile = path.join(dir, 'blender', 'mcp-operations', 'build.lock')
fs.writeFileSync(lockFile, JSON.stringify({ id: 'other-process', pid: process.pid, at: new Date().toISOString() }))
assert.throws(() => restarted.start('film1'), /other-process/)
fs.rmSync(lockFile, { force: true })
console.log('ok  the cross-process lock prevents desktop and MCP clients from building concurrently')

const manual = new Blender({ dataDir: dir, resourcesDir: dir, films: () => films })
const remote = new Blender({ dataDir: dir, resourcesDir: dir, films: () => films, exportsDir: path.join(dir, 'blender', 'mcp-exports') })
assert.notEqual(manual.exportsDir, remote.exportsDir)
assert.equal(remote.exportsDir, path.join(dir, 'blender', 'mcp-exports'))
console.log('ok  manual and MCP exports use separate folder trees')

// agent-designed mode fails fast at queue time when Hermes isn't there, instead of erroring every scene
const guarded = new BlenderMcp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-mcp-guard-')), blender, films: () => films, designer: () => {}, designerReady: () => false })
assert.throws(() => guarded.start('film1', { mode: 'agent-designed' }), /needs Hermes/)
guarded.start('film1', { mode: 'template-designed' })
await wait(guarded, guarded.list()[0].id, ['completed', 'completed_with_errors'])
console.log('ok  agent-designed mode without Hermes fails at queue time, not per scene')

// deleting an operation removes its record and report; the exports on disk stay
const keptDir = restarted.get(cancelling.id).scenes.find((s) => s.dir)?.dir
if (keptDir) fs.mkdirSync(keptDir, { recursive: true })
const remaining = restarted.remove(cancelling.id)
assert.equal(remaining.some((op) => op.id === cancelling.id), false)
assert.equal(fs.existsSync(path.join(dir, 'blender', 'mcp-operations', `${cancelling.id}.json`)), false)
assert.equal(!keptDir || fs.existsSync(keptDir), true)
assert.throws(() => restarted.get(cancelling.id), /No Blender MCP operation/i)
console.log('ok  deleting an operation removes its record and keeps exports on disk')

fs.rmSync(dir, { recursive: true, force: true })
console.log('\n9 checks passed')
