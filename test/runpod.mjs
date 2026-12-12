// RunPod cloud (src/service/runpod.js, resources/cloud/gate.py, the ComfyUI client's waker), without RunPod:
// a mock of RunPod's REST API, and the real gate.py run locally in RunPod mode.
//   node test/runpod.mjs [python-with-aiohttp]
// The Python defaults to Techlit Studio's voice engine (%APPDATA%\Techlit Studio\voiceengine\venv), which has aiohttp.
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RunPod, GPUS, VOLUME_NAME } from '../src/service/runpod.js'
import { Comfy } from '../src/service/comfy.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const RES = path.join(ROOT, 'resources')
const PY = process.argv[2] || path.join(process.env.APPDATA || '', 'Techlit Studio', 'voiceengine', 'venv', 'Scripts', 'python.exe')
let pass = 0
let fail = 0
const ok = (cond, what) => (cond ? (pass++, console.log(`  ok   ${what}`)) : (fail++, console.log(`  FAIL ${what}`)))

// ---------- a mock RunPod API ----------
function mockApi() {
  const calls = []
  const state = { volumes: [], pods: [], noCapacity: new Set() }
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url)
    const route = u.pathname.replace(/^\/v2/, '')
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ method: init.method || 'GET', route, query: u.search, body, auth: init.headers?.Authorization })
    if (init.headers?.Authorization !== 'Bearer rpa_good') return json(401, { title: 'Unauthorized' })
    if (route === '/network-volumes' && (init.method || 'GET') === 'GET') return json(200, { networkVolumes: state.volumes })
    if (route === '/network-volumes') {
      const v = { id: 'vol123', ...body, type: 'STANDARD' }
      state.volumes.push(v)
      return json(201, v)
    }
    if (route === '/catalog/gpus') {
      return json(200, {
        gpus: [
          { id: 'NVIDIA L40S', name: 'L40S', memory: 48, availability: 'NONE', price: { secure: 1.09 } },
          { id: 'NVIDIA RTX 6000 Ada Generation', name: 'RTX 6000 Ada', memory: 48, availability: 'LOW', price: { secure: 0.99 }, dataCenters: [{ id: 'US-WA-1' }] },
          { id: 'NVIDIA A100-SXM4-80GB', name: 'A100 SXM', memory: 80, availability: 'HIGH', price: { secure: 1.99 }, dataCenters: [{ id: 'US-NC-1' }] },
          { id: 'NVIDIA GeForce RTX 4090', name: 'RTX 4090', memory: 24, availability: 'HIGH', price: { secure: 2.49 }, dataCenters: [{ id: 'US-MO-1' }] },
          { id: 'NVIDIA RTX PRO 6000 Blackwell Server Edition MIG 1g.24gb', name: 'RTX PRO 6000 Blackwell Server Edition MIG 1g.24gb', memory: 24, availability: 'HIGH', price: { secure: 0.69 }, dataCenters: [{ id: 'AP-IN-1' }] },
          { id: 'NVIDIA GeForce RTX 3080', name: 'RTX 3080', memory: 10, availability: 'HIGH', price: { secure: 0.17 } },
          { id: 'NVIDIA B200', name: 'B200', memory: 180, availability: 'NONE', price: {} }
        ]
      })
    }
    if (route === '/catalog/datacenters') {
      return json(200, {
        dataCenters: [
          { id: 'US-MO-1', networkVolumeTypes: [], gpuAvailability: [{ id: 'NVIDIA L40S', availability: 'HIGH' }] },
          { id: 'US-WA-1', networkVolumeTypes: ['STANDARD'], gpuAvailability: [{ id: 'NVIDIA RTX 6000 Ada Generation', availability: 'LOW' }] },
          { id: 'US-NC-1', networkVolumeTypes: ['STANDARD'], gpuAvailability: [{ id: 'NVIDIA L40S', availability: 'LOW' }, { id: 'NVIDIA A100 80GB PCIe', availability: 'LOW' }, { id: 'NVIDIA H200', availability: 'LOW' }] },
          { id: 'EUR-IS-1', networkVolumeTypes: ['STANDARD'], gpuAvailability: [{ id: 'NVIDIA A100-SXM4-80GB', availability: 'HIGH' }] }
        ]
      })
    }
    if (route === '/pods' && (init.method || 'GET') === 'GET') return json(200, state.pods)
    if (route === '/pods') {
      if (state.noCapacity.has(body.gpu.id)) return json(400, { title: 'Bad Request', detail: 'There are no instances currently available' })
      const p = { id: `pod${state.pods.length + 1}`, name: body.name, status: 'RUNNING', gpu: { id: body.gpu.id }, cost: 0.99, startedAt: '2026-11-03T09:00:00Z' }
      state.pods.push(p)
      return json(201, p)
    }
    const del = route.match(/^\/pods\/(\w+)$/)
    if (del && init.method === 'DELETE') {
      state.pods = state.pods.filter((p) => p.id !== del[1])
      return new Response(null, { status: 204 })
    }
    return json(404, { title: 'Not found' })
  }
  return { calls, state, fetchImpl }
}

async function serviceTests() {
  console.log('RunPod service (mock API)')
  const api = mockApi()
  const bad = new RunPod({ resourcesDir: RES, key: () => 'rpa_wrong', fetchImpl: api.fetchImpl })
  ok(await bad.check().then(() => false, (e) => /refused the API key/.test(e.message)), 'a wrong key is refused with a plain message')
  const rp = new RunPod({ resourcesDir: RES, key: () => 'rpa_good', fetchImpl: api.fetchImpl })
  ok((await rp.check()).volumes === 0, 'a good key reads the account')

  const cat = await rp.catalog()
  ok(cat.length === GPUS.length && cat[0].inStock === false && cat[1].inStock === true && cat[1].dataCenters[0] === 'US-WA-1', 'catalog: live stock and data centers for our GPUs')

  const all = await rp.allGpus()
  ok(all.map((g) => g.id).join('|') === 'NVIDIA RTX 6000 Ada Generation|NVIDIA L40S|NVIDIA A100-SXM4-80GB|NVIDIA GeForce RTX 4090', 'graphics-card list: every catalog GPU with room for H3, cheapest first; the 10 GB 3080, the MIG slice and the priceless B200 are out')
  ok(all[0].label === 'RTX 6000 Ada · 48 GB' && !!all[0].note && all[0].inStock === true, 'graphics-card list: a curated card keeps its label, note and stock')
  ok(all[1].inStock === true && all[1].dataCenters.join() === 'US-NC-1', 'graphics-card list: free where a storage data center lists it, even when the GPU list says NONE (the two disagree)')
  ok(all[2].label === 'A100 SXM · 80 GB' && all[2].vram === 80 && all[2].note === null && all[2].inStock === true && all[2].dataCenters[0] === 'EUR-IS-1', 'graphics-card list: any other card goes by RunPod’s name and memory, free where the data centers say')
  ok(all[3].inStock === false && all[3].dataCenters.length === 0, 'graphics-card list: "in stock" on the GPU list but in no data center with storage reads as busy (nowhere to put the volume)')

  ok((await rp.pickDataCenter('NVIDIA L40S')) === 'US-NC-1', 'data center: has the chosen GPU and network storage (not US-MO-1, which has no storage)')
  ok((await rp.pickDataCenter('NVIDIA H100 80GB HBM3')) === 'US-NC-1', 'data center: without the chosen GPU, the one with most of ours')
  ok((await rp.pickDataCenter('NVIDIA A100-SXM4-80GB')) === 'EUR-IS-1', 'data center: a chosen card outside the curated six still counts as “has it”')

  const vol = await rp.ensureVolume('US-NC-1')
  const create = api.calls.find((c) => c.method === 'POST' && c.route === '/network-volumes')
  ok(vol.id === 'vol123' && create.body.name === VOLUME_NAME && create.body.size === 100 && create.body.dataCenter === 'US-NC-1', 'volume: made once, 100 GB, in the chosen data center')
  await rp.ensureVolume('US-WA-1')
  ok(api.calls.filter((c) => c.method === 'POST' && c.route === '/network-volumes').length === 1, 'volume: reused after that')

  const body = rp.podBody({ gpu: 'NVIDIA L40S', volume: vol, token: 'tok', idleSeconds: 300 })
  ok(body.mounts.network[0].volumeId === 'vol123' && body.mounts.network[0].path === '/workspace' && body.dataCenterIds[0] === 'US-NC-1' && body.cloud === 'SECURE', 'pod: volume at /workspace, in its data center, Secure Cloud')
  ok(body.ports[0] === '8189/http' && body.env.IV_TOKEN === 'tok' && body.env.IV_IDLE_SECONDS === '300' && body.gpu.minCudaVersion === '12.8', 'pod: gate port, token, idle time, CUDA floor')
  ok(body.env.IV_BUNDLE.length < 100000 && JSON.stringify(body).length < 1024 * 1024, `pod: bundle ${Math.round(body.env.IV_BUNDLE.length / 1024)} KB (under Linux's 128 KB per variable and RunPod's 1 MiB body)`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rp-bundle-'))
  fs.writeFileSync(path.join(dir, 'b.tgz'), Buffer.from(body.env.IV_BUNDLE, 'base64'))
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  execFileSync(tar, ['-xzf', path.join(dir, 'b.tgz'), '-C', dir])
  const want = ['runpod_boot.py', 'gate.py', 'extra_model_paths.yaml', 'cloud.json', 'models.json', path.join('ComfyUI-IV-Studio', '__init__.py')]
  ok(want.every((f) => fs.existsSync(path.join(dir, f))), 'pod: the bundle unpacks to the boot script, gate, configs, models list and node pack')
  ok(fs.readFileSync(path.join(dir, 'gate.py'), 'utf8') === fs.readFileSync(path.join(RES, 'cloud', 'gate.py'), 'utf8'), 'pod: the bundled gate is this version’s')
  fs.rmSync(dir, { recursive: true, force: true })
  ok(body.cmd[0].includes('base64 -d | tar -xz -C /opt/iv') && body.cmd[0].includes('python3 /opt/iv/runpod_boot.py') && body.entrypoint.join(' ') === 'bash -c', 'pod: start command unpacks the bundle and runs the boot script')

  api.state.noCapacity.add('NVIDIA L40S')
  const logs = []
  rp.onLog = (l) => logs.push(l)
  const pod = await rp.createPod({ gpu: 'NVIDIA L40S', volume: vol, token: 'tok', idleSeconds: 300, ask: async () => true })
  ok(pod.gpu === GPUS[1].id && pod.url === 'https://pod1-8189.proxy.runpod.net' && logs.some((l) => /taken in US-NC-1/.test(l)), 'pod: chosen GPU out of capacity falls back to the next one, once the person says yes, and says so')

  // the fallback is price-capped: choosing a 4090 must never silently land on an H100 (GitHub: the person's report)
  const tried = () => api.calls.filter((c) => c.method === 'POST' && c.route === '/pods').map((c) => c.body.gpu.id)
  api.state.noCapacity = new Set(['NVIDIA GeForce RTX 4090', 'NVIDIA L40S'])
  const pod2 = await rp.createPod({ gpu: 'NVIDIA GeForce RTX 4090', volume: vol, token: 'tok', idleSeconds: 300, ask: async () => true })
  ok(pod2.gpu === 'NVIDIA RTX 6000 Ada Generation', 'pod: a 4090 falls back to the 6000 Ada (near its price)')
  ok(!tried().includes('NVIDIA H100 80GB HBM3') && !tried().includes('NVIDIA A100 80GB PCIe') && !tried().includes('NVIDIA GeForce RTX 5090'), 'pod: pricier cards (H100, A100, 5090) are never tried for a 4090')
  api.state.noCapacity.add('NVIDIA RTX 6000 Ada Generation')
  const before = tried().length
  await rp.createPod({ gpu: 'NVIDIA GeForce RTX 4090', volume: vol, token: 'tok', idleSeconds: 300, ask: async () => true }).then(
    () => ok(false, 'pod: nothing affordable left should fail, not substitute a pricey GPU'),
    (e) => ok(/within about \$0\.89\/h/.test(e.message), 'pod: the failure says what price range was looked for')
  )
  ok(tried().length === before + 3, 'pod: only the three near-price cards were tried in all')

  // a card from the full dropdown, outside the curated six: started when free; its own price caps the fallback
  api.state.noCapacity = new Set()
  const sxm = await rp.createPod({ gpu: 'NVIDIA A100-SXM4-80GB', perHour: 1.99, volume: vol, token: 'tok', idleSeconds: 300 })
  ok(sxm.gpu === 'NVIDIA A100-SXM4-80GB', 'pod: a catalog card outside the curated six is started when it is free')
  api.state.noCapacity = new Set(['NVIDIA A100-SXM4-80GB'])
  const before2 = tried().length
  await rp.createPod({ gpu: 'NVIDIA A100-SXM4-80GB', perHour: 0.7, volume: vol, token: 'tok', idleSeconds: 300, ask: async () => true }).then(
    () => ok(false, 'pod: an outside card with nothing near its price should fail, not substitute a pricier GPU'),
    (e) => ok(/within about \$0\.7\/h/.test(e.message), 'pod: an outside card’s own price caps its fallback')
  )
  ok(tried().length === before2 + 1 && tried().at(-1) === 'NVIDIA A100-SXM4-80GB', 'pod: nothing near the outside card’s price: only that card was tried')

  // the pod is the card picked in the app: without a yes (or with a no) no substitute is even tried
  api.state.noCapacity = new Set(['NVIDIA L40S'])
  const before3 = tried().length
  await rp.createPod({ gpu: 'NVIDIA L40S', volume: vol, token: 'tok', idleSeconds: 300 }).then(
    () => ok(false, 'pod: no ask callback should mean no substitute'),
    (e) => ok(/is taken in US-NC-1/.test(e.message) && /pick another GPU/.test(e.message), 'pod: without consent the failure says the picked card is taken')
  )
  ok(tried().length === before3 + 1 && tried().at(-1) === 'NVIDIA L40S', 'pod: without consent only the picked card was tried')
  const asked = []
  await rp.createPod({ gpu: 'NVIDIA L40S', volume: vol, token: 'tok', idleSeconds: 300, ask: async (q) => (asked.push(q), false) }).then(
    () => ok(false, 'pod: a declined substitute should fail'),
    (e) => ok(/is taken/.test(e.message), 'pod: a declined substitute fails plainly')
  )
  ok(asked.length === 1 && asked[0].wanted === 'L40S · 48 GB' && asked[0].label === GPUS[1].label && asked[0].dataCenter === 'US-NC-1', 'pod: the question names the picked card, the offered one and the data center')
  ok(tried().length === before3 + 2, 'pod: a declined substitute was never posted')

  api.state.pods = api.state.pods.filter((p) => p.id === 'pod1')
  api.state.noCapacity = new Set(['NVIDIA L40S'])
  api.state.pods.push({ id: 'other', name: 'my-own-pod', status: 'RUNNING' }, { id: 'old', name: 'iv-studio-x', status: 'EXITED' })
  const mine = await rp.pods()
  ok(mine.length === 1 && mine[0].id === 'pod1', 'pods: only Techlit Studio’s running pods (not the person’s other pods, not exited ones)')
  const every = await rp.myPods()
  ok(every.length === 3 && every.find((p) => p.id === 'pod1').ours === true && every.find((p) => p.id === 'other').ours === false && every.find((p) => p.id === 'old').status === 'EXITED', 'account pods: all of them, Techlit Studio’s marked')
  api.state.pods.push({ id: 'newpod', name: 'iv-studio-new', status: 'RUNNING' })
  ok((await rp.stopAll('newpod')).stopped === 1 && api.state.pods.some((p) => p.id === 'newpod') && !api.state.pods.some((p) => p.id === 'pod1'), 'setup shuts the older pods only, keeping the one it just made')
  ok((await rp.stopAll()).stopped === 1 && api.state.pods.some((p) => p.id === 'other'), 'Shut down GPU deletes Techlit Studio’s pod and leaves the person’s other pod alone')
}

// ---------- the real gate, locally, in RunPod mode ----------
async function gateTests() {
  console.log('gate.py in RunPod mode (local)')
  if (!fs.existsSync(PY)) return console.log(`  skip (no Python with aiohttp at ${PY})`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rp-gate-'))
  const status = path.join(tmp, 'status.json')
  const models = path.join(tmp, 'models')
  const port = 18000 + Math.floor(Math.random() * 1000)
  const url = `http://127.0.0.1:${port}`
  fs.writeFileSync(status, JSON.stringify({ stage: 'models', detail: 'H3 int8 (1 of 9), 40%', percent: 40 }))
  const upstream = http.createServer((req, res) => {
    if (req.url.startsWith('/system_stats')) {
      res.writeHead(503)
      res.end('starting')
      return
    }
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ method: req.method, url: req.url, body }))
    })
  })
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r))
  const gate = spawn(PY, [path.join(RES, 'cloud', 'gate.py')], { env: { ...process.env, IV_TOKEN: 'secret-token', IV_PLATFORM: 'runpod', IV_STATUS_FILE: status, IV_MODELS_DIR: models, IV_FLOWS_DIR: path.join(tmp, 'flows'), IV_GATE_PORT: String(port), IV_IDLE_SECONDS: '300', IV_UPSTREAM: `http://127.0.0.1:${upstream.address().port}` }, windowsHide: true })
  let err = ''
  gate.stderr.on('data', (d) => (err += d))
  try {
    const rp = new RunPod({ resourcesDir: RES, key: () => 'unused', chunk: 300 * 1024 })
    let h = null
    for (let i = 0; i < 50 && !h; i++) (h = await rp.health(url)) || (await new Promise((r) => setTimeout(r, 200)))
    ok(h?.gate === 'ok' && h.platform === 'runpod' && h.stage === 'models' && h.percent === 40, 'health: no token needed, reports the boot stage')
    ok(h.idleLimit === 300 && h.idleLeft > 0 && h.idleLeft <= 300, 'health: the idle countdown (the limit, and seconds left)')
    ok((await fetch(`${url}/system_stats`)).status === 401, 'anything else without the token: 401')
    ok((await fetch(`${url}/system_stats`, { headers: { Authorization: 'Bearer secret-token' } })).status === 503, 'with the token while ComfyUI is down: 503 (starting)')
    const ud = await fetch(`${url}/userdata/workflows%2FINT.%20BEDROOM%20%C2%B7%20shot.json?iv_token=secret-token&overwrite=true`, { method: 'POST', body: '{"nodes":[]}' })
    const udJson = await ud.json()
    ok(ud.ok && udJson.method === 'POST' && udJson.url === '/userdata/workflows%2FINT.%20BEDROOM%20%C2%B7%20shot.json?overwrite=true', 'proxy: %2F in /userdata/workflows%2F<name>.json stays encoded so ComfyUI saves named workflows (no 405)')

    const file = path.join(tmp, 'tess.safetensors')
    fs.writeFileSync(file, Buffer.from(Array.from({ length: 1000 * 1024 }, (_, i) => (i * 7) % 256)))
    const saved = await rp.uploadModel(url, 'secret-token', file, 'loras/MiniMax H3/tess/tess.safetensors')
    const sha = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    const landed = path.join(models, 'loras', 'MiniMax H3', 'tess', 'tess.safetensors')
    ok(saved.sha256 === sha && fs.existsSync(landed) && fs.readFileSync(landed).equals(fs.readFileSync(file)), 'upload: 1 MB in four 300 KB chunks lands byte for byte, checksum checked')
    ok(!fs.existsSync(landed + '.part'), 'upload: no .part left behind')

    const put = (q, body = 'x') => fetch(`${url}/iv/upload?${q}`, { method: 'PUT', headers: { Authorization: 'Bearer secret-token' }, body })
    ok((await put('path=../../etc/passwd.safetensors&offset=0')).status === 400, 'upload: a path that climbs out is refused')
    ok((await put('path=custom_nodes/evil.py&offset=0')).status === 400, 'upload: only loras/ and refmods/, only .safetensors')
    ok((await fetch(`${url}/iv/upload?path=loras/x.safetensors&offset=0`, { method: 'PUT', body: 'x' })).status === 401, 'upload: needs the token')
    await put('path=loras/bad.safetensors&offset=0', 'abc')
    ok((await put('path=loras/bad.safetensors&offset=10', 'def')).status === 409, 'upload: a chunk out of order is refused')
    const done = await fetch(`${url}/iv/upload?path=loras/bad.safetensors&sha256=${'0'.repeat(64)}`, { method: 'POST', headers: { Authorization: 'Bearer secret-token' } })
    ok(done.status === 422 && !fs.existsSync(path.join(models, 'loras', 'bad.safetensors')) && !fs.existsSync(path.join(models, 'loras', 'bad.safetensors.part')), 'upload: a checksum mismatch is removed, not kept')

    // the storage manager: a model file on the volume can be removed again, and only a model file
    const del = (q) => fetch(`${url}/iv/delete?${q}`, { method: 'DELETE', headers: { Authorization: 'Bearer secret-token' } })
    ok((await fetch(`${url}/iv/delete?path=loras/x.safetensors`, { method: 'DELETE' })).status === 401, 'delete: needs the token')
    ok((await del('path=../../etc/passwd')).status === 400 && (await del(`path=${encodeURIComponent('loras/../custom_nodes/x.py')}`)).status === 400, 'delete: a path that climbs out is refused')
    ok((await del('path=loras/MiniMax%20H3/tess/tess.safetensors')).status === 200 && !fs.existsSync(landed), 'delete: a model file comes off the volume')
    ok((await del('path=loras/MiniMax%20H3/tess/tess.safetensors')).status === 400, 'delete: what is already gone is refused, not an error')

    // per-scene Muse Director workflows: canvas saves bump the revision and stale tabs can't overwrite them
    const flowUrl = `${url}/iv/flow?name=film1-scene1.json`
    const auth = { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' }
    const flow = { revision: 1, iv_muse: { title: 'Room', localMedia: { 'muse/film1/scene1/a.png': '/pc/a.png' } }, nodes: [], links: [] }
    const seeded = await (await fetch(flowUrl, { method: 'PUT', headers: auth, body: JSON.stringify(flow) })).json()
    ok(seeded.revision === 1, 'flow: seeding from the app keeps the local revision')
    const edited = await fetch(flowUrl, { method: 'PUT', headers: { ...auth, 'iv-muse-revision': '1' }, body: JSON.stringify({ ...flow, revision: 1 }) })
    ok(edited.ok && (await edited.json()).revision === 2, 'flow: a canvas save bumps the revision')
    ok((await fetch(flowUrl, { method: 'PUT', headers: { ...auth, 'iv-muse-revision': '1' }, body: JSON.stringify(flow) })).status === 409, 'flow: a stale canvas save is refused with 409')
    const pushed = await (await fetch(flowUrl, { method: 'PUT', headers: auth, body: JSON.stringify({ ...flow, revision: 5 }) })).json()
    const storedFlow = await (await fetch(flowUrl, { headers: auth })).json()
    ok(pushed.revision === 5 && storedFlow.revision === 5 && storedFlow.iv_muse.localMedia['muse/film1/scene1/a.png'] === '/pc/a.png', 'flow: a newer app upload wins and keeps iv_muse bookkeeping')
  } finally {
    gate.kill()
    upstream.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  if (err.includes('Traceback')) ok(false, `gate printed a traceback:\n${err}`)
}

// ---------- the ComfyUI client wakes a new pod when the old one is gone ----------
async function wakerTests() {
  console.log('ComfyUI client waker')
  const serve = (handler) =>
    new Promise((resolve) => {
      const srv = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }))
    })
  const gone = await serve((req, res) => (res.writeHead(502), res.end('Bad Gateway')))
  const alive = await serve((req, res) => (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(JSON.stringify({ prompt_id: 'p1', auth: req.headers.authorization }))))
  try {
    const c = new Comfy(gone.url, 'test', 'tok')
    let woke = 0
    c.waker = async () => (woke++, await new Promise((r) => setTimeout(r, 50)), alive.url)
    const [a, b] = await Promise.all([c.req('/prompt', { method: 'POST', json: {} }), c.req('/queue')])
    ok(a.prompt_id === 'p1' && b.auth === 'Bearer tok' && c.url === alive.url, 'a 502 from a gone pod wakes a new one and retries there, with the token')
    ok(woke === 1, 'two requests at once start one pod, not two')
    const d = new Comfy(gone.url, 'test', 'tok')
    d.waker = async () => null
    ok(await d.req('/queue').then(() => false, (e) => e.status === 502), 'when the waker says the pod is fine, the original error stands')
    const e = new Comfy(gone.url, 'test', null)
    ok(await e.req('/queue').then(() => false, (er) => er.status === 502), 'a local ComfyUI (no waker) is unchanged')
  } finally {
    gone.srv.close()
    alive.srv.close()
  }
}

// ---------- the boot script and gate at least compile ----------
function compileTests() {
  console.log('Python files compile')
  if (!fs.existsSync(PY)) return console.log('  skip (no Python)')
  for (const f of ['runpod_boot.py', 'gate.py']) {
    try {
      execFileSync(PY, ['-c', `import ast,sys; ast.parse(open(sys.argv[1], encoding='utf-8').read())`, path.join(RES, 'cloud', f)])
      ok(true, f)
    } catch (e) {
      ok(false, `${f}: ${e.stderr}`)
    }
  }
}

await serviceTests()
await gateTests()
await wakerTests()
compileTests()
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
