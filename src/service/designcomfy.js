// Design mode: a local, CPU-only ComfyUI for building and editing workflows without a graphics card and
// without cloud credits. It lives in the app's data folder (<data>/design-comfy), runs the same ComfyUI
// version and the same node packs as the cloud pods (resources/models.json), downloads no models, and
// starts on its own port. Nothing renders there (there is deliberately no GPU and no checkpoint); the
// canvas, the node palette and saving/loading workflows all work, and the finished workflow JSON runs
// unchanged on the pod (or any ComfyUI with the same packs).
//
// Install layout, all inside the data folder:
//   design-comfy/venv            the Python that runs it (python3 -m venv; torch CPU wheel, ~200 MB)
//   design-comfy/comfy           a ComfyUI checkout at cloud.json's pinned tag
//   design-comfy/comfy/custom_nodes  the app packs (nodepacks.js installPacks, the cloud's own list)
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

// The packs the design canvas gets: the same list a PC render install would, without the cloud-only and
// other-OS entries. (The canvas wants every node's widgets, so it takes all of them, not only missing ones.)
export function designPacks(manifest, { linux = process.platform !== 'win32' } = {}) {
  return manifest.node_packs.filter((p) => !p.cloudOnly && !(linux && p.windowsOnly) && !(!linux && p.linuxOnly))
}

// What the stamp file holds: the ComfyUI tag plus each pack's pin, so an app update that changes either
// re-runs the install (packs are wiped and reinstalled; the venv and the ComfyUI clone stay).
export function designStamp(tag, packs) {
  const pins = packs.map((p) => [p.dir, p.commit || p.registry || p.bundled || '']).sort((a, b) => a[0].localeCompare(b[0]))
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

  say(state, detail = '', extra = {}) {
    this.onProgress({ state, detail, ...extra })
  }

  manifest() {
    return JSON.parse(fs.readFileSync(path.join(this.resourcesDir, 'models.json'), 'utf8'))
  }

  cloud() {
    return JSON.parse(fs.readFileSync(path.join(this.resourcesDir, 'cloud', 'cloud.json'), 'utf8'))
  }

  // Cheap: what's there right now. Never installs or starts anything.
  async status({ ports = DESIGN_PORTS } = {}) {
    const packsReady = designPacks(this.manifest()).every((pack) => fs.existsSync(path.join(this.comfy, 'custom_nodes', pack.dir)))
    const installed = fs.existsSync(this.py() || '') && fs.existsSync(path.join(this.comfy, 'main.py')) && packsReady
    if (!installed) return { state: 'missing' }
    const running = this.child || (await runningDesignUrl(ports))
    if (running) return { state: 'ready', url: running.url ?? `http://127.0.0.1:${running.port}` }
    return { state: 'installed' }
  }

  // The whole flow: install when missing or stale, start when not running, wait until the canvas answers.
  async ensure() {
    if (this.busy) return this.busy
    this.busy = this._ensure().finally(() => (this.busy = null))
    return this.busy
  }

  async _ensure() {
    const s = await this.status()
    if (s.state === 'ready') return s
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

  async install() {
    this.say('installing', 'Preparing the design ComfyUI…')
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
    this.say('installed', 'The design ComfyUI is installed.')
  }

  async start() {
    if (this.child) return this.ready()
    const port = await firstFree(DESIGN_PORTS)
    if (!port) throw new Error(`None of the ports ${DESIGN_PORTS.join(', ')} is free — close whatever uses them and try again.`)
    const py = this.py()
    if (!py) throw new Error('The design ComfyUI isn’t installed.')
    this.say('starting', `Starting the design canvas on port ${port}…`)
    const log = fs.openSync(this.logFile(), 'a')
    this.child = spawn(py, [path.join(this.comfy, 'main.py'), '--cpu', '--listen', '127.0.0.1', '--port', String(port)], { cwd: this.comfy, detached: true, stdio: ['ignore', log, log], env: { ...process.env, IV_MUSE_DIR: path.join(this.dataDir, 'muse') } })
    fs.closeSync(log)
    const url = `http://127.0.0.1:${port}`
    this.child.on('exit', () => (this.child = null))
    this.child.unref()
    try {
      await waitUp(url, { timeoutMs: 6 * 60000 })
    } catch (err) {
      this.stop()
      throw new Error(`${err.message} The end of its log:\n${fs.readFileSync(this.logFile(), 'utf8').split('\n').slice(-5).join('\n')}`)
    }
    return this.ready()
  }

  async ready() {
    const port = this.child ? portOf(this.child.spawnargs) : null
    const url = `http://127.0.0.1:${port || DESIGN_PORTS[0]}`
    this.say('ready', 'The design canvas is open in your browser.', { url })
    return { state: 'ready', url }
  }

  stop() {
    if (!this.child) return false
    try {
      process.kill(this.child.pid, 'SIGTERM')
    } catch {}
    this.child = null
    this.say('installed', 'The design canvas stopped.')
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
