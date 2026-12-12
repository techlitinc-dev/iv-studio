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
import { DesignComfy, designPacks, designStamp } from '../src/service/designcomfy.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

await ok('designPacks: matches RunPod’s pack list (no cloud-only, PC-only or other-OS packs)', () => {
  const packs = designPacks(manifest, { linux: true })
  const dirs = packs.map((p) => p.dir)
  const podDirs = manifest.node_packs.filter((p) => !p.cloudOnly && !p.windowsOnly && p.cloud !== false).map((p) => p.dir)
  assert.deepEqual(dirs, podDirs, 'the local editor installs exactly what a Linux RunPod pod installs')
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
  const bumped = packs.map((p) => (p.bundled ? { ...p, version: (p.version || 0) + 1 } : p))
  assert.notEqual(a, designStamp('v0.45.6', bumped), 'a bumped bundled pack version re-installs')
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
  for (const pack of designPacks(manifest)) fs.mkdirSync(path.join(d.comfy, 'custom_nodes', pack.dir), { recursive: true })
  assert.equal((await d.status({ ports: [] })).state, 'installed')
  // a venv without pip (Debian's ensurepip split) does not count: the install is still missing
  fs.rmSync(path.join(d.venv, 'bin', 'pip'))
  assert.equal((await d.status()).state, 'missing')
  fs.writeFileSync(path.join(d.venv, 'bin', 'pip'), '')
  assert.equal((await d.status({ ports: [] })).state, 'installed')
  // something that reads as ComfyUI answering on a design port
  const srv = http.createServer((req, res) => {
    if (req.url === '/system_stats') res.end(JSON.stringify({ system: {}, devices: [] }))
    else res.statusCode = 404 && res.end()
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  const s = await d.status({ ports: [port] })
  assert.equal(s.state, 'ready')
  assert.equal(s.url, `http://127.0.0.1:${port}`)
  srv.close()
  fs.rmSync(data, { recursive: true, force: true })
})

await ok('config validates the port and toggles model mirroring', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-design-cfg-'))
  const d = new DesignComfy({ dataDir: data, resourcesDir: path.join(ROOT, 'resources') })
  assert.deepEqual(d.config(), { port: null, mirrorModels: true })
  assert.deepEqual(d.configure({ port: 8234 }), { port: 8234, mirrorModels: true })
  assert.deepEqual(new DesignComfy({ dataDir: data, resourcesDir: path.join(ROOT, 'resources') }).config(), { port: 8234, mirrorModels: true })
  assert.throws(() => d.configure({ port: 80 }), /between 1024 and 65535/)
  assert.deepEqual(d.configure({ port: '', mirrorModels: false }), { port: null, mirrorModels: false })
  fs.rmSync(data, { recursive: true, force: true })
})

await ok('model mirror creates 0-byte stand-ins, links local LoRAs, never touches real files, and prunes only its own stand-ins', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-design-mirror-'))
  const d = new DesignComfy({ dataDir: data, resourcesDir: path.join(ROOT, 'resources') })
  fs.mkdirSync(path.join(d.comfy, 'models'), { recursive: true })
  const loraDir = path.join(data, 'pc-loras')
  fs.mkdirSync(path.join(loraDir, 'Styles'), { recursive: true })
  fs.writeFileSync(path.join(loraDir, 'Styles', 'real.safetensors'), 'real-lora-bytes')
  const realVae = path.join(d.comfy, 'models', 'vae', 'keep-real.safetensors')
  fs.mkdirSync(path.dirname(realVae), { recursive: true })
  fs.writeFileSync(realVae, 'real-vae-bytes')

  const catalog = [
    { id: 'ref2va', required: true, root: 'diffusion_models', rel: 'Minimax H3/ref2va.safetensors' },
    { id: 'optional', required: false, root: 'vae', rel: 'optional.safetensors' }
  ]
  const first = d.syncModelMirror({ remoteFiles: ['diffusion_models/Minimax H3/ref2va.safetensors', 'vae/keep-real.safetensors', '../escape.safetensors'], catalog, localLoraDir: loraDir })
  assert.equal(first.created, 2, 'one remote stand-in + one local LoRA link; required catalog file already counted')
  assert.equal(first.mirrored, 2, 'only managed stand-ins and links are counted, never the pre-existing real VAE')
  const standIn = path.join(d.comfy, 'models', 'diffusion_models', 'Minimax H3', 'ref2va.safetensors')
  assert.equal(fs.statSync(standIn).size, 0)
  assert.equal(fs.readFileSync(realVae, 'utf8'), 'real-vae-bytes', 'a real local model is never overwritten')
  assert.equal(fs.readFileSync(path.join(d.comfy, 'models', 'loras', 'Styles', 'real.safetensors'), 'utf8'), 'real-lora-bytes')
  assert.equal(fs.existsSync(path.join(d.comfy, 'models', 'vae', 'optional.safetensors')), false, 'optional catalog files are not mirrored unless RunPod has them')
  assert.equal(fs.existsSync(path.join(d.dir, 'escape.safetensors')), false)

  fs.rmSync(standIn)
  fs.writeFileSync(standIn, 'now-a-real-file')
  const second = d.syncModelMirror({ remoteFiles: [], catalog: [], localLoraDir: null })
  assert.equal(second.removed, 1, 'only the LoRA stand-in/link is removed')
  assert.equal(fs.readFileSync(standIn, 'utf8'), 'now-a-real-file', 'a stand-in replaced by a real file is never deleted')

  d.configure({ mirrorModels: false })
  d.syncModelMirror({ remoteFiles: ['diffusion_models/Minimax H3/ref2va.safetensors'] })
  assert.equal(fs.existsSync(standIn), true)
  const st = await d.status({ ports: [] })
  assert.equal(st.modelsMirrored, 0)
  fs.rmSync(data, { recursive: true, force: true })
})

await ok('an already-running child reports its real port, never 127.0.0.1:undefined', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-design-running-'))
  const d = new DesignComfy({ dataDir: data, resourcesDir: path.join(ROOT, 'resources') })
  fs.mkdirSync(path.join(d.venv, 'bin'), { recursive: true })
  fs.writeFileSync(path.join(d.venv, 'bin', 'python'), '')
  fs.writeFileSync(path.join(d.venv, 'bin', 'pip'), '')
  fs.mkdirSync(d.comfy, { recursive: true })
  fs.writeFileSync(path.join(d.comfy, 'main.py'), '')
  for (const pack of designPacks(manifest)) fs.mkdirSync(path.join(d.comfy, 'custom_nodes', pack.dir), { recursive: true })
  fs.writeFileSync(d.stampFile(), d.wantStamp())
  d.child = { spawnargs: ['python', 'main.py', '--port', '8234'] }
  assert.equal((await d.status()).url, 'http://127.0.0.1:8234')
  assert.equal((await d.ensure()).url, 'http://127.0.0.1:8234')
  d.port = 8235
  assert.equal(d.childUrl(), 'http://127.0.0.1:8235')
  fs.rmSync(data, { recursive: true, force: true })
})

await ok('Director presets use the CPU canvas and save through its local route', () => {
  const service = fs.readFileSync(path.join(ROOT, 'src/service/designcomfy.js'), 'utf8')
  const pack = fs.readFileSync(path.join(ROOT, 'resources/comfy-nodes/ComfyUI-IV-Studio/__init__.py'), 'utf8')
  const js = fs.readFileSync(path.join(ROOT, 'resources/comfy-nodes/ComfyUI-IV-Studio/js/iv_open_workflow.js'), 'utf8')
  assert.ok(service.includes("'--cpu'"))
  assert.ok(service.includes('IV_MUSE_DIR'))
  assert.ok(service.includes('manager.ensureUv()'))
  assert.ok(pack.includes('routes.get("/iv/muse-flow")'))
  assert.ok(pack.includes('routes.put("/iv/muse-flow")'))
  assert.ok(pack.includes('graph["iv_muse"] = old["iv_muse"]'))
  assert.ok(js.includes("url.includes('/iv/muse-flow?')"))
  const openNamedBody = js.slice(js.indexOf('async function openNamed'), js.indexOf('function watchAndSave'))
  assert.ok(openNamedBody.includes('app.loadGraphData('), 'openNamed paints the graph onto the canvas, not just the tab pointer')
  assert.ok(js.includes('whenTabsRestored()'), 'waits for ComfyUI’s startup session/tab restore before opening')
  assert.ok(js.includes('if (!sawNodes) return'), 'watchAndSave never overwrites a saved workflow with a never-loaded blank canvas')
  assert.ok(js.includes('workflowStore()?.activeWorkflow?.path !== workflowPath'), 'watchAndSave never writes another open tab into the saved workflow')
})

console.log(`\n${n} passed`)
process.exit(0)
