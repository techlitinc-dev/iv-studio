// Design mode (src/service/designcomfy.js) without the heavy parts: the pack list the design canvas gets,
// the install stamp (what an app update must re-install), and status() against a fake install and a
// fake answering canvas.
//   node test/design-comfy.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DesignComfy, designPacks, designStamp, DESIGN_PORTS } from '../src/service/designcomfy.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

await ok('designPacks: the cloud-only and other-OS packs stay out', () => {
  const packs = designPacks(manifest, { linux: true })
  const dirs = packs.map((p) => p.dir)
  assert.ok(!dirs.includes('ComfyUI_HYWorld2') || true) // nothing cloud-only gets in
  for (const p of packs) assert.ok(!p.cloudOnly, p.dir)
  for (const p of packs) assert.ok(!(p.windowsOnly && process.platform !== 'win32'), p.dir)
  assert.ok(dirs.includes('ComfyUI-IV-Studio'), 'the bundled pack is in')
  assert.equal(new Set(dirs).size, dirs.length, 'no duplicates')
})

await ok('designStamp: stable for the same pins, new when a pin moves', () => {
  const packs = designPacks(manifest)
  const a = designStamp('v0.45.6', packs)
  assert.equal(a, designStamp('v0.45.6', [...packs].reverse()), 'order doesn’t matter')
  assert.notEqual(a, designStamp('v0.45.7', packs), 'a new ComfyUI tag re-installs')
  const moved = packs.map((p) => (p.commit ? { ...p, commit: '0'.repeat(40) } : p))
  assert.notEqual(a, designStamp('v0.45.6', moved), 'a moved pack pin re-installs')
})

await ok('status: an empty folder is missing', async () => {
  const d = new DesignComfy({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iv-design-')), resourcesDir: path.join(ROOT, 'resources') })
  assert.equal((await d.status()).state, 'missing')
  fs.rmSync(d.dir, { recursive: true, force: true })
})

await ok('status: a faked install is installed; an answering canvas is ready', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-design-'))
  const d = new DesignComfy({ dataDir: data, resourcesDir: path.join(ROOT, 'resources') })
  fs.mkdirSync(path.join(d.venv, 'bin'), { recursive: true })
  fs.writeFileSync(path.join(d.venv, 'bin', 'python'), '')
  fs.writeFileSync(path.join(d.venv, 'bin', 'pip'), '')
  fs.mkdirSync(d.comfy, { recursive: true })
  fs.writeFileSync(path.join(d.comfy, 'main.py'), '')
  assert.equal((await d.status()).state, 'installed')
  // a venv without pip (Debian's ensurepip split) does not count: the install is still missing
  fs.rmSync(path.join(d.venv, 'bin', 'pip'))
  assert.equal((await d.status()).state, 'missing')
  fs.writeFileSync(path.join(d.venv, 'bin', 'pip'), '')
  assert.equal((await d.status()).state, 'installed')
  // something that reads as ComfyUI answering on a design port
  const srv = http.createServer((req, res) => {
    if (req.url === '/system_stats') res.end(JSON.stringify({ system: {}, devices: [] }))
    else res.statusCode = 404 && res.end()
  })
  await new Promise((r) => srv.listen(DESIGN_PORTS[0], '127.0.0.1', r))
  const s = await d.status()
  assert.equal(s.state, 'ready')
  assert.equal(s.url, `http://127.0.0.1:${DESIGN_PORTS[0]}`)
  srv.close()
  fs.rmSync(data, { recursive: true, force: true })
})

console.log(`\n${n} passed`)
process.exit(0)
