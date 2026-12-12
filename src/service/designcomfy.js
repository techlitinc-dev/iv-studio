// Design mode: a local, CPU-only ComfyUI for building and editing workflows without a graphics card and
// without cloud credits. It lives in the app's data folder (<data>/design-comfy), runs the same ComfyUI
// version and the same node packs as the cloud pods (resources/models.json + cloud.json), and mirrors the
// pod's model list as 0-byte stand-in files so every loader shows what RunPod has without downloading weights.
// Nothing renders there (CPU only); the canvas, node palette and saving/loading workflows all work, and a Muse
// Director workflow edited here saves back to <data>/muse and is reused on RunPod.
//
// Install layout, all inside the data folder:
//   design-comfy/venv            the Python that runs it (python3 -m venv; torch CPU wheel, ~200 MB)
//   design-comfy/comfy           a ComfyUI checkout at cloud.json's pinned tag
//   design-comfy/comfy/custom_nodes  the app packs (nodepacks.js installPacks, the cloud's own list)
//   design-comfy/comfy/models    0-byte stand-ins mirroring the pod's model list (+ symlinks to this PC's LoRAs)
//   design-comfy/config.json     { port, mirrorModels }
//   design-comfy/placeholders.json  the stand-in files this service made (the only ones it ever removes)
//   design-comfy/stamp           what must reinstall: the ComfyUI tag and the pack pins (like the pod's stamp)
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { comfyState, waitUp } from './comfylauncher.js'
import { Cloud } from './cloud.js'
import { findPython, installPacks, requirementsFor } from './nodepacks.js'

export const DESIGN_PORTS = [8199, 8200, 8201, 8202, 8299, 8298, 8297]
const MIRROR_EXT = /\.(safetensors|gguf|sft|pth|pt|ckpt|bin)$/i

// The packs the local editor gets: the exact list a RunPod pod installs (ivcloud.cloud_packs) — no cloud-only,
// PC-only ("cloud": false) or other-OS entries.
export function designPacks(manifest, { linux = process.platform !== 'win32' } = {}) {
  return manifest.node_packs.filter((p) => !p.cloudOnly && p.cloud !== false && !(linux && p.windowsOnly) && !(!linux && p.linuxOnly))
}

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

// A model path relative to models/ ("diffusion_models/Minimax H3/x.safetensors"), or null if it climbs out.
export function safeModelRel(value) {
  const rel = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!rel || rel.split('/').some((part) => !part || part === '.' || part === '..')) return null
  return rel
}

// Removes a file only if it is one of our stand-ins: a symlink we made (the target stays untouched) or a 0-byte file.
function removeStandIn(full) {
  try {
    const st = fs.lstatSync(full)
    if (st.isSymbolicLink() || (st.isFile() && st.size === 0)) {
      fs.rmSync(full)
      return true
    }
  } catch {}
  return false
}

function walkModels(dir, base = dir) {
  const out = []
  for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walkModels(full, base))
    else if (MIRROR_EXT.test(e.name)) out.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return out
}

// What the stamp file holds: the ComfyUI tag plus each pack's pin, so an app update that changes either
// re-runs the install (packs are wiped and reinstalled; the venv and the ComfyUI clone stay).
export function designStamp(tag, packs) {
  const pins = packs.map((p) => [p.dir, p.commit || p.registry || (p.bundled ? `${p.bundled}@${p.version || 0}` : '')]).sort((a, b) => a[0].localeCompare(b[0]))
  return createHash('sha256').update(tag + JSON.stringify(pins)).digest('hex').slice(0, 16)
}

const run = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts })
    let tail = ''
    p.stdout?.on('data', (d) => (tail = (tail + d).slice(-1200)))
    p.stderr?.on('data', (d) => (tail = (tail + d).slice(-1200)))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(tail) : reject(Object.assign(new Error(tail.trim().split('\n').slice(-4).join('\n') || `exit ${code}`), { code }))))
  })

const firstFree = async (ports) => {
  for (const port of ports) {
    const free = await new Promise((resolve) => {
      const s = net.createServer()
      s.once('error', () => resolve(false))
      s.once('listening', () => s.close(() => resolve(true)))
      s.listen(port, '127.0.0.1')
    })
    if (free) return port
  }
  return null
}

export class DesignComfy {
  // dataDir: the app's data folder. resourcesDir: the app's resources (models.json, the bundled pack, cloud.json).
  // onProgress: ({ state, detail }) as the install and the start move.
  constructor({ dataDir, resourcesDir, onProgress = () => {} }) {
    this.dir = path.join(dataDir, 'design-comfy')
    this.dataDir = dataDir
    this.venv = path.join(this.dir, 'venv')
    this.comfy = path.join(this.dir, 'comfy')
    this.resourcesDir = resourcesDir
    this.onProgress = onProgress
    this.child = null
  }

  // A usable venv has both its Python and pip. (Debian/Ubuntu split ensurepip into python3-venv: a
  // `python3 -m venv` there leaves a half-made venv behind and fails — a venv without pip must never
  // count as installed, or the next attempt would skip making it and every pip step would fail.)
  py = () => {
    const py = findPython(this.dir)
    if (!py) return null
    const pip = path.join(path.dirname(py), process.platform === 'win32' ? 'pip.exe' : 'pip')
    return fs.existsSync(pip) ? py : null
  }
  stampFile = () => path.join(this.dir, 'stamp')
  logFile = () => path.join(this.dir, 'comfy.log')
  configFile = () => path.join(this.dir, 'config.json')
  placeholdersFile = () => path.join(this.dir, 'placeholders.json')
  modelsDir = () => path.join(this.comfy, 'models')

  config() {
    const saved = readJson(this.configFile(), {})
    return { port: Number(saved.port) > 0 ? Number(saved.port) : null, mirrorModels: saved.mirrorModels !== false }
  }

  configure(patch = {}) {
    const next = { ...this.config() }
    if ('port' in patch) {
      const port = patch.port === null || patch.port === '' ? null : Number(patch.port)
      if (port !== null && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw new Error('Port must be a whole number between 1024 and 65535 (or empty for automatic).')
      next.port = port
    }
    if ('mirrorModels' in patch) next.mirrorModels = !!patch.mirrorModels
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.configFile(), JSON.stringify(next, null, 2))
    return next
  }

  say(state, detail = '', extra = {}) {
    this.onProgress({ state, detail, ...extra, config: this.config() })
  }

  manifest() {
    return JSON.parse(fs.readFileSync(path.join(this.resourcesDir, 'models.json'), 'utf8'))
  }

  cloud() {
    return JSON.parse(fs.readFileSync(path.join(this.resourcesDir, 'cloud', 'cloud.json'), 'utf8'))
  }

  // Mirrors RunPod's model list into models/ as 0-byte stand-ins (plus symlinks to this PC's own LoRAs), so
  // every ComfyUI loader lists what the pod has without downloading weights. Only files recorded in
  // placeholders.json that are still 0-byte stand-ins are ever removed; real local models are never touched.
  syncModelMirror({ remoteFiles = [], catalog = [], localLoraDir = null } = {}) {
    if (!fs.existsSync(this.comfy)) return { enabled: this.config().mirrorModels, mirrored: 0, created: 0, removed: 0 }
    const recordFile = this.placeholdersFile()
    const previous = readJson(recordFile, {})
    if (!this.config().mirrorModels) {
      let removed = 0
      for (const rel of Object.keys(previous)) {
        if (removeStandIn(path.join(this.modelsDir(), ...rel.split('/')))) removed++
      }
      fs.writeFileSync(recordFile, '{}')
      return { enabled: false, mirrored: 0, created: 0, removed }
    }

    const want = new Map()
    for (const item of remoteFiles) {
      const rel = safeModelRel(Array.isArray(item) ? item[0] : item)
      if (rel && MIRROR_EXT.test(rel)) want.set(rel, {})
    }
    for (const e of catalog) {
      if (!e?.required || !e.root || !e.rel) continue
      const rel = safeModelRel(`${e.root}/${e.rel}`)
      if (rel && MIRROR_EXT.test(rel)) want.set(rel, {})
    }
    if (localLoraDir && fs.existsSync(localLoraDir)) {
      for (const rel of walkModels(localLoraDir)) {
        const safe = safeModelRel(`loras/${rel}`)
        if (safe) want.set(safe, { source: path.join(localLoraDir, ...rel.split('/')) })
      }
    }

    let removed = 0
    for (const rel of Object.keys(previous)) {
      if (want.has(rel)) continue
      if (removeStandIn(path.join(this.modelsDir(), ...rel.split('/')))) removed++
    }
    let created = 0
    const next = {}
    for (const [rel, info] of want) {
      const full = path.join(this.modelsDir(), ...rel.split('/'))
      if (!fs.existsSync(full)) {
        fs.mkdirSync(path.dirname(full), { recursive: true })
        if (info.source) {
          try {
            fs.symlinkSync(info.source, full)
          } catch {
            fs.writeFileSync(full, '')
          }
        } else {
          fs.writeFileSync(full, '')
        }
        created++
      }
      try {
        const st = fs.lstatSync(full)
        if (st.isSymbolicLink() || (st.isFile() && st.size === 0)) next[rel] = true
      } catch {}
    }
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(recordFile, JSON.stringify(next, null, 2))
    return { enabled: true, mirrored: Object.keys(next).length, created, removed }
  }

  childUrl = () => {
    if (!this.child) return null
    const port = this.port || portOf(this.child.spawnargs) || this.config().port || DESIGN_PORTS[0]
    return `http://127.0.0.1:${port}`
  }

  // Cheap: what's there right now. Never installs or starts anything.
  async status({ ports = DESIGN_PORTS } = {}) {
    const manifest = this.manifest()
    const packs = designPacks(manifest)
    const packsInstalled = packs.filter((pack) => fs.existsSync(path.join(this.comfy, 'custom_nodes', pack.dir))).length
    const installed = !!this.py() && fs.existsSync(path.join(this.comfy, 'main.py')) && packsInstalled === packs.length
    const cfg = this.config()
    const scanPorts = cfg.port ? [cfg.port, ...ports.filter((p) => p !== cfg.port)] : ports
    const runningUrl = installed ? this.childUrl() || (await runningDesignUrl(scanPorts))?.url || null : null
    const state = !installed ? 'missing' : runningUrl ? 'ready' : 'installed'
    return {
      state,
      ...(runningUrl ? { url: runningUrl } : {}),
      dir: this.dir,
      logFile: this.logFile(),
      comfyTag: this.cloud().comfyui.tag,
      packsTotal: packs.length,
      packsInstalled,
      modelsMirrored: Object.keys(readJson(this.placeholdersFile(), {})).length,
      stale: installed && this.stale(),
      config: cfg,
      ...(this.lastError ? { error: this.lastError } : {})
    }
  }

  // The whole flow: install when missing or stale, start when not running, wait until the canvas answers.
  async ensure() {
    if (this.busy) return this.busy
    this.busy = this._ensure().finally(() => (this.busy = null))
    return this.busy
  }

  async _ensure() {
    const s = await this.status()
    if (s.state === 'ready' && !this.stale()) return s
    const installed = s.state !== 'missing'
    if (!installed || this.stale()) await this.install()
    return this.start()
  }

  stale() {
    try {
      return fs.readFileSync(this.stampFile(), 'utf8').trim() !== this.wantStamp()
    } catch {
      return true
    }
  }

  wantStamp() {
    const comfy = this.cloud().comfyui
    return designStamp(comfy.tag, designPacks(this.manifest()))
  }

  async install({ force = false, mirror = null } = {}) {
    if (this.installing) return this.installing
    this.installing = this._install({ force, mirror }).finally(() => (this.installing = null))
    return this.installing
  }

  async _install({ force = false, mirror = null } = {}) {
    this.lastError = null
    if (force) {
      this.stop()
      fs.rmSync(this.comfy, { recursive: true, force: true })
      fs.rmSync(this.stampFile(), { force: true })
    }
    try {
      await this._installSteps(mirror)
    } catch (err) {
      this.lastError = err.message
      this.say('error', err.message)
      throw err
    }
  }

  async _installSteps(mirror) {
    // A running ComfyUI keeps serving the old pack JS/Python from memory until restarted.
    if (this.child) this.stop()
    this.say('installing', 'Preparing the local ComfyUI…')
    fs.mkdirSync(this.dir, { recursive: true })
    const comfy = this.cloud().comfyui
    const py0 = process.platform === 'win32' ? 'python' : 'python3'
    // 1. the Python it runs on
    if (!this.py()) {
      this.say('installing', 'Making a Python environment (python3 -m venv)…')
      fs.rmSync(this.venv, { recursive: true, force: true }) // a half-made venv (no pip) isn't reusable
      try {
        await run(py0, ['-m', 'venv', this.venv])
      } catch (err) {
        fs.rmSync(this.venv, { recursive: true, force: true })
        this.say('installing', 'This PC has no Python venv module; using IV Studio’s own Python manager instead…')
        const manager = new Cloud({ dataDir: this.dataDir, resourcesDir: this.resourcesDir, onLog: (line) => this.say('installing', line) })
        const uv = await manager.ensureUv()
        await run(uv, ['venv', '--seed', this.venv, '--python', '3.12'], { env: { ...process.env, ...manager.uvEnv() }, timeout: 10 * 60000 })
      }
    }
    const py = this.py()
    const pip = ['-m', 'pip']
    // 2. torch, the CPU build — the only heavyweight download, about 200 MB, and all this PC will ever need
    if (!fs.existsSync(path.join(this.venv, '.torch'))) {
      this.say('installing', 'Installing CPU PyTorch (about 200 MB, once)…')
      await run(py, [...pip, 'install', '--disable-pip-version-check', 'torch', 'torchvision', 'torchaudio', '--index-url', 'https://download.pytorch.org/whl/cpu'], { timeout: 30 * 60000 })
      fs.writeFileSync(path.join(this.venv, '.torch'), 'cpu')
    }
    // 3. ComfyUI itself at the same pinned tag the cloud runs (git when there is it, else the release zip)
    if (!fs.existsSync(path.join(this.comfy, 'main.py'))) {
      this.say('installing', `Downloading ComfyUI ${comfy.tag}…`)
      fs.rmSync(this.comfy, { recursive: true, force: true })
      const git = await run('git', ['--version']).then(() => true, () => false)
      if (git) {
        await run('git', ['clone', '--depth', '1', '--branch', comfy.tag, comfy.repo, this.comfy], { timeout: 10 * 60000 })
      } else {
        const zip = path.join(os.tmpdir(), `iv-design-comfy-${comfy.tag}.zip`)
        const r = await fetch(`${comfy.repo}/archive/refs/tags/${comfy.tag}.zip`, { redirect: 'follow', signal: AbortSignal.timeout(600000) })
        if (!r.ok) throw new Error(`Downloading ComfyUI failed (${r.status}).`)
        fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()))
        const out = path.join(os.tmpdir(), `iv-design-comfy-${comfy.tag}`)
        fs.rmSync(out, { recursive: true, force: true })
        await run(py, ['-I', '-m', 'zipfile', '-e', zip, out])
        const root = fs.readdirSync(out).length === 1 ? path.join(out, fs.readdirSync(out)[0]) : out
        fs.cpSync(root, this.comfy, { recursive: true })
        fs.rmSync(zip, { force: true })
        fs.rmSync(out, { recursive: true, force: true })
      }
    }
    // 4. ComfyUI's own requirements, without the torch family (the CPU build above already provides it)
    const reqFile = path.join(this.comfy, 'requirements.txt')
    if (fs.existsSync(reqFile)) {
      const { kept } = requirementsFor(fs.readFileSync(reqFile, 'utf8'))
      if (kept.length) {
        this.say('installing', 'Installing ComfyUI’s requirements…')
        const list = path.join(os.tmpdir(), 'iv-design-req.txt')
        fs.writeFileSync(list, kept.join('\n'))
        await run(py, [...pip, 'install', '--disable-pip-version-check', '-r', list], { timeout: 20 * 60000 })
      }
    }
    // 5. the node packs: the cloud's own list, freshly, so the canvas always matches the pod
    this.say('installing', 'Installing the node packs (the cloud’s list)…')
    const packs = designPacks(this.manifest())
    fs.rmSync(path.join(this.comfy, 'custom_nodes'), { recursive: true, force: true })
    const results = await installPacks(packs, {
      customNodes: path.join(this.comfy, 'custom_nodes'),
      python: py,
      resourcesDir: this.resourcesDir,
      onProgress: ({ label, step }) => this.say('installing', `${label}: ${step}`)
    })
    const failed = results.filter((result) => result.status === 'failed')
    if (failed.length) throw new Error(`Some node packs did not install: ${failed.map((result) => `${result.label} (${result.detail || 'download failed'})`).join('; ')}`)
    fs.writeFileSync(this.stampFile(), this.wantStamp())
    if (mirror) {
      this.say('installing', 'Mirroring RunPod’s model list…')
      this.syncModelMirror(mirror)
    }
    this.say('installed', 'The local ComfyUI is installed.')
  }

  async start() {
    if (this.child) return this.ready()
    const cfg = this.config()
    const candidates = cfg.port ? [cfg.port, ...DESIGN_PORTS.filter((p) => p !== cfg.port)] : DESIGN_PORTS
    const port = await firstFree(candidates)
    if (!port) throw new Error(`No free port for the local ComfyUI (tried ${candidates.join(', ')}). Close whatever uses them or pick another port on the Local ComfyUI page.`)
    const py = this.py()
    if (!py) throw new Error('The local ComfyUI isn’t installed yet.')
    this.say('starting', `Starting the local ComfyUI on port ${port}…`)
    const log = fs.openSync(this.logFile(), 'a')
    this.port = port
    this.child = spawn(py, [path.join(this.comfy, 'main.py'), '--cpu', '--disable-auto-launch', '--listen', '127.0.0.1', '--port', String(port)], { cwd: this.comfy, detached: true, stdio: ['ignore', log, log], env: { ...process.env, IV_MUSE_DIR: path.join(this.dataDir, 'muse') } })
    fs.closeSync(log)
    const url = `http://127.0.0.1:${port}`
    this.child.on('exit', () => {
      this.child = null
      this.port = null
    })
    this.child.unref()
    try {
      await waitUp(url, { timeoutMs: 6 * 60000 })
    } catch (err) {
      this.stop()
      const detail = `${err.message} The end of its log:\n${fs.existsSync(this.logFile()) ? fs.readFileSync(this.logFile(), 'utf8').split('\n').slice(-5).join('\n') : ''}`
      this.lastError = detail
      this.say('error', detail)
      throw new Error(detail)
    }
    return this.ready()
  }

  async ready() {
    const url = this.childUrl() || `http://127.0.0.1:${this.config().port || DESIGN_PORTS[0]}`
    this.say('ready', 'The local ComfyUI is running.', { url })
    return { state: 'ready', url }
  }

  stop() {
    if (!this.child) return false
    try {
      process.kill(this.child.pid, 'SIGTERM')
    } catch {}
    this.child = null
    this.port = null
    this.say('installed', 'The local ComfyUI stopped.')
    return true
  }
}

const portOf = (args) => Number(args[args.indexOf('--port') + 1]) || null

// A design ComfyUI already answering on one of its ports (started earlier, this app or by hand): its url.
async function runningDesignUrl(ports) {
  for (const port of ports) {
    const at = `http://127.0.0.1:${port}`
    if ((await comfyState(at, 1500)) === 'up') return { port, url: at }
  }
  return null
}
