// Director: launch Topview 3D Builder (topview-3d-cli) for one film shot and bring the previz home.
// The CLI's Studio opens in the person's browser (127.0.0.1:3002), where they — or the Studio's own
// agent — block the scene, set the camera and export a previz video. This service watches the project
// and Studio draft folders for that new video and attaches it as the shot's guidance, so Film it sends
// it to MiniMax H3 as <Video 1> with no further clicks. The CLI installs once per machine into its
// shared venv (~/.local/share/topview-3d-cli), never into the app's data (topview-3d-cli 0.1.8 contract).
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { onPath } from './harness.js'
import { cameraAtTime, seedDoc } from './scenebuilder.js'

const run = promisify(execFile)
export const CLI_VERSION = '0.1.8'
const VIDEO = /\.(mp4|webm|mov)$/i

// No shell in the MCP server process: open the Studio URL with the platform's own opener.
function openInBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref()
  } catch {}
}

export function cliPath(env = process.env, home = os.homedir()) {
  const shared = path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'topview-3d-cli', 'venv', 'bin', 'topview-3d-cli')
  if (fs.existsSync(shared)) return shared
  return onPath('topview-3d-cli', env, home) || null
}

// Every video under the watched roots, path -> "mtime:size" (a cheap change fingerprint).
export function scanVideos(roots) {
  const found = new Map()
  const walk = (dir, depth) => {
    if (depth > 6) return
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full, depth + 1)
      else if (VIDEO.test(entry.name)) {
        try {
          const stat = fs.statSync(full)
          found.set(full, `${Math.round(stat.mtimeMs)}:${stat.size}`)
        } catch {}
      }
    }
  }
  for (const root of roots) walk(root, 0)
  return found
}

// What appeared since the baseline, newest first.
export function newVideos(baseline, current) {
  return [...current.entries()].filter(([file, mark]) => baseline.get(file) !== mark).sort((a, b) => Number(b[1].split(':')[0]) - Number(a[1].split(':')[0])).map(([file]) => file)
}

export class Director {
  constructor({ dataDir, resourcesDir, films, open, onChange = () => {}, home = os.homedir(), env = process.env }) {
    this.dir = path.join(dataDir, 'director')
    this.assetsDir = path.join(resourcesDir, 'characters', 'scene3d')
    this.films = films
    this.open = open || openInBrowser
    this.onChange = onChange
    this.home = home
    this.env = env
    this.sessions = new Map() // shotId -> { filmId, sceneId, projectDir, url, baseline, timer }
    fs.mkdirSync(this.dir, { recursive: true })
  }

  // The bundled characters double as the CLI's built-in library (same a3d_char ids).
  characters() {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(this.assetsDir, 'manifest.json'), 'utf8'))
      return (manifest.assets || []).filter((a) => a.kind === 'character').map((a) => ({ id: a.id, name: a.name }))
    } catch {
      return []
    }
  }

  // The shot's staging as one topview-3d-cli node batch: the cast as named built-in characters in
  // their seeded spots, one story camera per shot cut, and the bird's-eye layout camera.
  buildSpec(doc) {
    const library = this.characters()
    const changes = []
    doc.cast.forEach((cast, i) => {
      const model = library[i % Math.max(1, library.length)]
      if (!model) return
      changes.push({ action: 'add_library', kind: 'characters', nodeId: `char_${cast.id}`, libraryId: model.id, name: cast.name, position: { x: cast.x, z: cast.z }, rotation: { y: cast.facing || 0 } })
    })
    for (const cut of doc.cuts) {
      const cam = cameraAtTime(cut.camera?.keys, cut.from)
      const presetId = cam.fov <= 36 ? 'front-close' : cam.fov >= 50 ? 'front-wide' : 'front-medium'
      changes.push({ action: 'add_camera', nodeId: `cam_${cut.label || changes.length}`, name: `${cut.label || 'Shot'} story camera`, presetId, view: { mode: 'world', position: { x: cam.x, y: cam.y, z: cam.z }, target: { x: cam.lx, y: cam.ly, z: cam.lz } }, fov: cam.fov })
    }
    changes.push({ action: 'add_camera', nodeId: 'cam_layout', name: "Layout check · bird's eye", presetId: 'bird-eye', view: { mode: 'world', position: { x: 0, y: 16, z: 0.01 }, target: { x: 0, y: 0, z: 0 } } })
    return { changes, characters: doc.cast.length, cameras: doc.cuts.length }
  }

  // Build the seeded scene into a fresh project: one node batch (chunked at the CLI's 64-change
  // limit), then a relaxed standing pose per character. Pose failures never block the Studio.
  async buildScene(dir, doc) {
    const spec = this.buildSpec(doc)
    for (let at = 0; at < spec.changes.length; at += 64) {
      const file = path.join(dir, `.ivs-batch-${at}.json`)
      fs.writeFileSync(file, JSON.stringify({ changes: spec.changes.slice(at, at + 64) }))
      try {
        await this.cli(['node', 'batch', dir, file])
      } finally {
        fs.rmSync(file, { force: true })
      }
    }
    if (spec.characters) {
      const poses = path.join(dir, '.ivs-poses.json')
      fs.writeFileSync(poses, JSON.stringify({ items: doc.cast.map((cast) => ({ nodeId: `char_${cast.id}`, poseId: 'a3d_pose_stand-look-fwd' })) }))
      try {
        await this.cli(['pose', 'batch', dir, poses], { timeout: 300000 })
      } catch {}
      fs.rmSync(poses, { force: true })
    }
    return { characters: spec.characters, cameras: spec.cameras }
  }

  // Studio's own export drafts live in the CLI's user cache (TOPVIEW3D_DRAFTS_DIR).
  draftsDir() {
    return path.join(this.env.XDG_CACHE_HOME || path.join(this.home, '.cache'), 'topview-3d-cli', 'studio', 'drafts')
  }

  async cli(args, { timeout = 60000 } = {}) {
    const bin = cliPath(this.env, this.home)
    if (!bin) throw new Error('topview-3d-cli is not installed yet.')
    try {
      const { stdout } = await run(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 })
      return JSON.parse(stdout)
    } catch (err) {
      let detail = null
      try {
        detail = JSON.parse(String(err.stderr || '').trim().split('\n').pop())
      } catch {}
      throw new Error(detail?.error || String(err.message || err).slice(0, 300))
    }
  }

  async status() {
    const bin = cliPath(this.env, this.home)
    const node = onPath('node', this.env, this.home)
    let version = null
    if (bin) {
      try {
        version = String((await run(bin, ['--version'], { timeout: 20000 })).stdout).trim()
      } catch {}
    }
    const sessions = [...this.sessions.entries()].map(([shotId, s]) => ({ shotId, filmId: s.filmId, sceneId: s.sceneId, url: s.url }))
    return { installed: !!bin, version, node: !!node, sessions }
  }

  // One shared install per machine, in the CLI's own venv — never inside the app's data folder.
  // Runs by itself at app start when the CLI is missing; the Director page shows the steps.
  async install() {
    if (cliPath(this.env, this.home)) return this.status()
    if (this.installing) return this.installing
    this.installing = this.doInstall().finally(() => (this.installing = null))
    return this.installing
  }

  async doInstall() {
    const python = onPath('python3', this.env, this.home) || onPath('python', this.env, this.home)
    if (!python) throw new Error('Python 3.11+ is needed to install Topview 3D Builder. Install python3, then try again.')
    const venv = path.join(this.env.XDG_DATA_HOME || path.join(this.home, '.local', 'share'), 'topview-3d-cli', 'venv')
    this.onChange({ kind: 'install', step: 'Creating the Topview 3D Builder environment…' })
    try {
      await run(python, ['-m', 'venv', venv], { timeout: 120000 })
    } catch {
      // Debian/Ubuntu without python3-venv: no ensurepip — bootstrap pip into a bare venv instead
      await run(python, ['-m', 'venv', '--without-pip', venv], { timeout: 120000 })
      const getPip = path.join(os.tmpdir(), `ivs-get-pip-${Date.now()}.py`)
      const response = await fetch('https://bootstrap.pypa.io/get-pip.py')
      if (!response.ok) throw new Error(`Could not download pip's installer (${response.status}).`)
      fs.writeFileSync(getPip, Buffer.from(await response.arrayBuffer()))
      await run(path.join(venv, 'bin', 'python'), [getPip, '--quiet'], { timeout: 300000 })
      fs.rmSync(getPip, { force: true })
    }
    this.onChange({ kind: 'install', step: `Installing topview-3d-cli ${CLI_VERSION}…` })
    await run(path.join(venv, 'bin', 'pip'), ['install', `topview-3d-cli==${CLI_VERSION}`], { timeout: 600000, maxBuffer: 8 * 1024 * 1024 })
    this.onChange({ kind: 'install', step: 'Getting its render browser (one time, about 150 MB)…' })
    try {
      await run(path.join(venv, 'bin', 'topview-3d-cli'), ['browser', 'ensure'], { timeout: 900000 })
    } catch {} // the Studio flow works without it; only the CLI's own PNG renders need it
    this.onChange({ kind: 'install', step: 'done' })
    return this.status()
  }

  projectDir(filmId, sceneId) {
    return path.join(this.dir, `${filmId}_${sceneId}`)
  }

  // Open Topview Studio in the browser for this scene, and start watching for the previz video
  // that will become this shot's guidance.
  async direct(filmId, sceneId, shotId) {
    const bin = cliPath(this.env, this.home)
    if (!bin) throw new Error('Install Topview 3D Builder first (the button above).')
    if (!onPath('node', this.env, this.home)) throw new Error('Topview Studio needs Node.js 20.6+ on PATH. Install Node.js, then try again.')
    const { dir, built } = await this.ensureProject(filmId, sceneId)
    const opened = await this.cli(['studio', 'open', dir], { timeout: 180000 })
    const url = opened.url || 'http://127.0.0.1:3002/'
    this.stopWatching(shotId)
    const session = {
      filmId,
      sceneId,
      projectDir: dir,
      url,
      baseline: scanVideos([dir, this.draftsDir()]),
      timer: setInterval(() => this.check(shotId).catch(() => {}), 3000)
    }
    this.sessions.set(shotId, session)
    await this.open(url)
    this.onChange({ kind: 'session', shotId, filmId, sceneId, url, built })
    return { url, projectDir: dir, built }
  }

  async check(shotId) {
    const session = this.sessions.get(shotId)
    if (!session) return
    const fresh = newVideos(session.baseline, scanVideos([session.projectDir, this.draftsDir()]))
    if (!fresh.length) return
    session.baseline = scanVideos([session.projectDir, this.draftsDir()])
    await this.attach(session.filmId, shotId, fresh[0])
  }

  // The rendered previz becomes the shot's guidance video: Film it sends it to H3 as <Video 1>.
  async attach(filmId, shotId, file) {
    if (!fs.existsSync(file)) throw new Error(`That video is not on this PC: ${file}`)
    this.films().setShotGuidance(filmId, shotId, file)
    this.onChange({ kind: 'attached', filmId, shotId, file })
    return { attached: shotId, file }
  }

  stopWatching(shotId) {
    const session = this.sessions.get(shotId)
    if (session?.timer) clearInterval(session.timer)
    this.sessions.delete(shotId)
  }

  // ---------- the agent surface: the 3D Builder's local JSON contract as tools ----------
  // Hermes (or any MCP client) designs the scene with these; Studio shows it, the export attaches.

  // The project must exist before edits: seed it from the shots on first touch, like direct().
  async ensureProject(filmId, sceneId) {
    const dir = this.projectDir(filmId, sceneId)
    fs.mkdirSync(dir, { recursive: true })
    if (fs.existsSync(path.join(dir, '.topview-3d'))) return { dir, built: null }
    await this.cli(['project', 'init', dir])
    let built = null
    try {
      const film = this.films().get(filmId)
      const scene = (film.scenes || []).find((s) => s.id === sceneId)
      if (scene) built = await this.buildScene(dir, seedDoc(film, scene))
    } catch (err) {
      this.onChange({ kind: 'build-error', filmId, sceneId, error: String(err?.message || err) })
    }
    return { dir, built }
  }

  async withSpec(dir, name, spec, fn) {
    const file = path.join(dir, `.ivs-${name}-${Date.now()}.json`)
    fs.writeFileSync(file, JSON.stringify(spec))
    try {
      return await fn(file)
    } finally {
      fs.rmSync(file, { force: true })
    }
  }

  // The scene as a compact outline: nodes (id, kind, name), cameras, sequence.
  async document(filmId, sceneId) {
    const { dir } = await this.ensureProject(filmId, sceneId)
    return this.cli(['document', 'get', dir, '--summary'])
  }

  // Raw node batch in the CLI's documented JSON format: add_library / add_primitive / add_camera /
  // update / delete / repeat_primitive changes, 1..64 per call.
  async nodeBatch(filmId, sceneId, changes) {
    if (!Array.isArray(changes) || !changes.length || changes.length > 64) throw new Error('changes must be 1-64 items in the node batch JSON format.')
    const { dir } = await this.ensureProject(filmId, sceneId)
    return this.withSpec(dir, 'batch', { changes }, (file) => this.cli(['node', 'batch', dir, file]))
  }

  async poseApply(filmId, sceneId, nodeId, poseId) {
    const { dir } = await this.ensureProject(filmId, sceneId)
    return this.withSpec(dir, 'pose', { items: [{ nodeId, poseId: String(poseId).startsWith('a3d_pose_') ? poseId : `a3d_pose_${poseId}` }] }, (file) => this.cli(['pose', 'batch', dir, file], { timeout: 300000 }))
  }

  // Numerical checks (framing, grounding, penetration) of the stored scene, or of staged changes.
  async evaluate(filmId, sceneId, { changes = null, frames = null, camera = null } = {}) {
    const { dir } = await this.ensureProject(filmId, sceneId)
    const args = ['evaluate', dir]
    if (frames?.length) args.push('--frames', frames.join(','))
    if (camera) args.push('--camera', camera)
    if (changes?.length) return this.withSpec(dir, 'plan', { changes }, (file) => this.cli([...args, file]))
    return this.cli(args)
  }

  // PNG frames of the scene through a camera: the contact sheet path is viewable with grab_frame.
  async renderFrames(filmId, sceneId, { cameraNodeId = null, frames = [0], width = 960, height = 540 } = {}) {
    const { dir } = await this.ensureProject(filmId, sceneId)
    const payload = { frames, width, height, ...(cameraNodeId ? { cameraNodeId } : {}) }
    const out = await this.withSpec(dir, 'render', payload, (file) => this.cli(['render', dir, file], { timeout: 300000 }))
    const sheet = path.join(dir, '.topview-3d', 'renders', out.runId, 'contact-sheet.png')
    return { ...out, contactSheet: fs.existsSync(sheet) ? sheet : null }
  }

  cameraPresets() {
    return this.cli(['camera', 'presets'])
  }

  // The bundled pose ids by category (same assets the CLI ships).
  poses() {
    const dir = path.join(this.assetsDir, 'poses')
    let ids = []
    try {
      ids = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''))
    } catch {}
    const byCategory = {}
    for (const id of ids) {
      const category = (id.replace(/^a3d_pose_/, '').split('-')[0]) || 'more'
      ;(byCategory[category] ||= []).push(id)
    }
    return { total: ids.length, byCategory }
  }

  dispose() {
    for (const shotId of [...this.sessions.keys()]) this.stopWatching(shotId)
  }
}
