import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { Productions } from '../src/service/productions.js'
import { Edits } from '../src/service/edits.js'
import { RenderQueue } from '../src/service/renderqueue.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-persistence-'))
const cwd = process.cwd()
const conflict = (fn) => assert.throws(fn, (error) => error.code === 'IV_WRITE_CONFLICT')

try {
  const a = new Productions({ dataDir: root, studio: () => null })
  const b = new Productions({ dataDir: root, studio: () => null })
  const film = a.create({ name: 'Race' })
  const first = a.get(film.id)
  const stale = b.get(film.id)
  first.story = 'First writer'
  stale.logline = 'Stale writer'
  a.write(first)
  conflict(() => b.write(stale))
  assert.equal(a.get(film.id).story, 'First writer')
  assert.equal(a.get(film.id).revision, 2)
  console.log('ok  two production service instances reject a stale whole-record write')

  const editsA = new Edits({ dataDir: root })
  const editsB = new Edits({ dataDir: root })
  const edit = editsA.create('Race')
  const editFirst = editsA.get(edit.id)
  const editStale = editsB.get(edit.id)
  editFirst.name = 'First editor'
  editStale.name = 'Stale editor'
  editsA.write(editFirst)
  conflict(() => editsB.write(editStale))
  assert.equal(editsA.get(edit.id).name, 'First editor')
  conflict(() => editsB.save(edit.id, { name: 'Renderer autosave', expectedRevision: 1 }))
  assert.equal(editsA.get(edit.id).name, 'First editor')
  console.log('ok  edit writes and renderer autosaves use the same revision guard')

  async function processRace(kind) {
    const module = kind === 'production' ? 'productions.js' : 'edits.js'
    const Store = kind === 'production' ? 'Productions' : 'Edits'
    const id = kind === 'production' ? film.id : edit.id
    const code = `
      import { ${Store} } from './src/service/${module}';
      const store = new ${Store}({ dataDir: ${JSON.stringify(root)}, studio: () => null });
      const before = store.get(${JSON.stringify(id)});
      process.stdout.write('ready\\n');
      process.stdin.once('data', () => {
        try {
          if (${JSON.stringify(kind)} === 'production') { before.logline = process.argv[1]; store.write(before); }
          else store.save(before.id, { name: process.argv[1], expectedRevision: before.revision });
          console.log('saved');
        } catch (error) { console.log(error.code || error.message); }
      });`
    const run = (label) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code, label], { cwd, stdio: ['pipe', 'pipe', 'inherit'] })
      return new Promise((resolve, reject) => {
        let output = ''
        child.stdout.on('data', (chunk) => {
          output += chunk
          if (output.includes('ready\n') && !child.sent) {
            child.sent = true
            resolve({ child, output: () => output, go: () => child.stdin.end('go\n') })
          }
        })
        child.on('error', reject)
      })
    }
    const one = await run(`${kind} one`)
    const two = await run(`${kind} two`)
    const done = (child) => new Promise((resolve) => child.child.on('close', () => resolve(child.output())))
    one.go()
    two.go()
    const results = await Promise.all([done(one), done(two)])
    assert.equal(results.filter((text) => text.includes('saved')).length, 1, results.join('\n'))
    assert.equal(results.filter((text) => text.includes('IV_WRITE_CONFLICT')).length, 1, results.join('\n'))
  }

  await processRace('production')
  await processRace('edit')
  console.log('ok  separate production and edit processes serialize commits and report one conflict')

  const queueFile = path.join(root, 'queue', 'render-queue.json')
  const queue = new RenderQueue({ file: queueFile })
  queue.items = [{ shotId: 'one', status: 'waiting' }]
  queue.running = true
  queue.emit()
  assert.ok(fs.existsSync(queueFile))
  assert.equal(fs.readdirSync(path.dirname(queueFile)).filter((name) => name.includes('.tmp')).length, 0)
  const resumed = new RenderQueue({ file: queueFile })
  assert.equal(resumed.interrupted, true)
  assert.equal(resumed.persistenceError, null)
  fs.mkdirSync(path.join(root, 'blocked'))
  const blocked = new RenderQueue({ file: path.join(root, 'blocked') })
  blocked.emit()
  assert.match(blocked.state().persistenceError, /recovery state could not be saved/)
  console.log('ok  queue recovery writes are atomic and persistence failures are visible')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
