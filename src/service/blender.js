// Blender (its own sidebar page): a film leaves Techlit Studio as a bundle folder — film.json with every
// scene, shot, prompt, staging board and camera, the shot list, and the media (sketches, faces, places,
// voice lines, takes on request) — plus previz_build.py, the Blender script that turns it into a greybox
// previz: one timeline, a camera per shot on the markers, mannequins walking the blocking. The app runs
// Blender headless to render the shots (or opens the GUI to tweak them), then imports out/ back: every
// rendered clip becomes a run here, with its camera data, ready for the Library, an edit, or Create's
// reference mode. Blender itself is only ever a child process; no add-on is needed for this round trip.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { storyboardManifest } from './storyboard.js'
import { applySceneDesign } from './blenderDesign.js'

const run = promisify(execFile)

const exeName = (platform) => (platform === 'win32' ? 'blender.exe' : 'blender')

// Everywhere a Blender executable usually hides, plus PATH. exists/stat are injectable for tests.
export function candidates({ platform = process.platform, env = process.env, readdir = (d) => fs.readdirSync(d), exists = fs.existsSync } = {}) {
  const EXE = exeName(platform)
  const out = []
  const blenderDirs = (root) => {
    try {
      return readdir(root)
        .filter((d) => /^blender/i.test(d))
        .sort()
        .reverse()
        .map((d) => path.join(root, d, EXE))
    } catch {
      return []
    }
  }
  if (platform === 'win32') {
    for (const root of [env['ProgramFiles'], env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean)) out.push(...blenderDirs(path.join(root, 'Blender Foundation')))
    out.push(path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'steamapps', 'common', 'Blender', EXE))
  } else if (platform === 'darwin') {
    out.push('/Applications/Blender.app/Contents/MacOS/Blender', path.join(env.HOME || os.homedir(), 'Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender'))
  } else {
    out.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender', '/var/lib/flatpak/exports/bin/org.blender.Blender', path.join(env.HOME || os.homedir(), '.local', 'bin', 'blender'))
    // the blender.org tarball, extracted to /opt or the home folder (blender-4.2.x-linux-x64/blender)
    const home = env.HOME || os.homedir()
    for (const root of ['/opt', home, path.join(home, 'Downloads')]) out.push(...blenderDirs(root))
  }
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) out.push(path.join(dir, EXE))
  return [...new Set(out)].filter((p) => exists(p))
}

// "Blender 4.2.3" out of `blender --version`'s first line; null when it won't say.
export async function versionOf(exe, exec = run) {
  try {
    const { stdout } = await exec(exe, ['--version'], { timeout: 15000, windowsHide: true })
    return /Blender\s+([\d.]+)/i.exec(stdout)?.[1] || null
  } catch {
    return null
  }
}

const slug = (s) =>
  String(s || 'film')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'film'

// The bundle's film.json: the film view with every local file it mentions moved into media/ (relative
// paths, so the bundle travels). files lists what to copy: { src, rel }. takes: also the shots' rendered
// takes (final and picked preview), which can be big. Pure: no fs.
export function bundleFilm(film, characters = [], { takes = false, localStoryboard = false } = {}) {
  const files = []
  const used = new Set()
  const bySrc = new Map()
  const put = (src) => {
    if (!src || typeof src !== 'string' || /^https?:\/\//.test(src)) return src || null
    if (bySrc.has(src)) return bySrc.get(src)
    let rel = `media/${path.basename(src)}`
    for (let i = 2; used.has(rel); i++) rel = `media/${i}_${path.basename(src)}`
    used.add(rel)
    bySrc.set(src, rel)
    files.push({ src, rel })
    return rel
  }
  const json = JSON.parse(JSON.stringify(film))
  for (const sc of json.scenes || []) {
    for (const audio of sc.compose?.audio || []) if (audio.file) audio.file = put(audio.file)
    for (const sh of sc.shots || []) {
      if (sh.sketch) sh.sketch = put(sh.sketch)
      if (sh.voiceLine?.file) sh.voiceLine = { ...sh.voiceLine, file: put(sh.voiceLine.file) }
      const state = sh.state || {}
      if (state.final?.path) state.final = { ...state.final, path: takes ? put(state.final.path) : null, leftBehind: takes ? undefined : true }
      if (takes && Array.isArray(state.candidates)) state.candidates = state.candidates.map((c) => (c?.path ? { ...c, path: put(c.path) } : c))
      else if (Array.isArray(state.candidates)) state.candidates = state.candidates.map((c) => (c?.path ? { ...c, path: null, leftBehind: true } : c))
    }
  }
  const presetById = new Map((characters || []).map((c) => [c.id, c]))
  const usedPresets = new Set()
  for (const member of json.cast || []) {
    if (member.face) member.face = put(member.face)
    if (member.characterId && presetById.has(member.characterId)) usedPresets.add(member.characterId)
  }
  for (const loc of json.locations || []) loc.pictures = (loc.pictures || []).map(put)
  for (const prop of json.props || []) prop.pictures = (prop.pictures || []).map(put)
  json.characters = [...usedPresets].map((id) => {
    const c = presetById.get(id)
    const pics = (c.pictures || []).filter((p) => typeof p === 'string')
    return { id: c.id, name: c.name, trigger: c.trigger || '', pictures: pics.slice(0, 1).map(put) }
  })
  const storyboard = storyboardManifest(json, put, { local: localStoryboard })
  return { film: json, files, storyboard }
}

// One progress line out of Blender's stdout: "IVS BUILD scene 1/3 Kitchen", "IVS SHOT 2/8 1.2 (48 frames)",
// "IVS DONE 8 shots -> ...", "IVS WARN ...". Null for anything else.
export function parseProgress(line) {
  const m = /^IVS\s+(\w+)\s*(.*)$/.exec(String(line || '').trim())
  if (!m) return null
  const [, word, rest] = m
  if (word === 'BUILD' || word === 'SHOT') {
    const n = /(\d+)\/(\d+)\s*(.*)$/.exec(rest)
    return { kind: word.toLowerCase(), i: n ? +n[1] : null, total: n ? +n[2] : null, label: (n ? n[3] : rest).trim() }
  }
  if (word === 'DONE') return { kind: 'done', label: rest.trim() }
  if (word === 'WARN') return { kind: 'warn', label: rest.trim() }
  return { kind: 'info', label: `${word} ${rest}`.trim() }
}

export class Blender {
  // films: () => Productions; characters: () => the character presets; getExe/saveExe: the chosen Blender
  // path in Settings; version: the app's. Resources hold previz_build.py.
  constructor({ dataDir, resourcesDir, films, characters, getExe, saveExe, version = '', exec = run, spawnImpl = spawn, candidatesFn = candidates, exportsDir = null }) {
    this.dir = path.join(dataDir, 'blender')
    this.exportsDir = exportsDir || path.join(this.dir, 'exports')
    this.importsDir = path.join(this.dir, 'imports')
    this.script = path.join(resourcesDir, 'blender', 'previz_build.py')
    this.films = films
    this.characters = characters || (() => [])
    this.getExe = getExe || (() => null)
    this.saveExe = saveExe || (() => {})
    this.version = version
    this.exec = exec
    this.spawn = spawnImpl
    this.candidates = candidatesFn
    this.versions = new Map()
    this.building = null
  }

  runsFile = () => path.join(this.dir, 'runs.json')
  runs() {
    let runs = []
    try {
      runs = JSON.parse(fs.readFileSync(this.runsFile(), 'utf8'))
    } catch {
      return []
    }
    return runs.map((r) => ({ ...r, missing: !r.file || !fs.existsSync(r.file) }))
  }
  record(r) {
    fs.mkdirSync(this.dir, { recursive: true })
    const clean = ({ missing, ...rest }) => rest
    fs.writeFileSync(this.runsFile(), JSON.stringify([clean(r), ...this.runs().filter((x) => x.id !== r.id).map(clean)].slice(0, 500), null, 1))
  }

  // The Blender to drive: the one chosen in Settings when it still exists, else the first found.
  async exe() {
    const chosen = this.getExe()
    if (chosen && fs.existsSync(chosen)) return chosen
    return this.candidates()[0] || null
  }
  async status() {
    const exe = await this.exe()
    let version = null
    if (exe) {
      if (!this.versions.has(exe)) this.versions.set(exe, await versionOf(exe, this.exec))
      version = this.versions.get(exe)
    }
    return { exe, version, script: fs.existsSync(this.script), exports: this.exports(), building: this.building }
  }
  chooseExe(p) {
    if (!p || !fs.existsSync(p)) throw new Error('That file isn’t there.')
    this.saveExe(p)
    this.versions.delete(p)
    return this.status()
  }

  exports() {
    let dirs = []
    try {
      dirs = fs.readdirSync(this.exportsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch {
      return []
    }
    const out = []
    for (const d of dirs) {
      const dir = path.join(this.exportsDir, d.name)
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8'))
        const outDir = path.join(dir, 'out')
        const rendered = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4')).length : 0
        const scenesDir = path.join(dir, 'scenes')
        const blendFiles = fs.existsSync(scenesDir) ? fs.readdirSync(scenesDir).filter((f) => f.endsWith('.blend')).sort().map((f) => path.join(scenesDir, f)) : []
        out.push({ dir, name: meta.name, filmId: meta.filmId, createdAt: meta.createdAt, scenes: meta.scenes, shots: meta.shots, takes: !!meta.takes, split: !!meta.split, sceneFiles: blendFiles.length, blendFiles, rendered })
      } catch {
        /* a folder without bundle.json isn't ours */
      }
    }
    return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  // Export everything Blender needs into a new bundle folder. scenes/shots: only these ids (default all).
  // split: build one .blend per scene (scenes/Scene_XX.blend) instead of one timeline. Shot labels always
  // keep the film's own numbering (scene 3's shot 4 stays 3.4 when other shots stay home), so clips
  // rendered from any subset still attach to their exact shots. Returns its summary.
  async exportFilm(filmId, { takes = false, scenes = null, shots: shotIds = null, split = false, storyboard: includeStoryboard = true, designs = null, revisions = null, productionNotes = null } = {}) {
    if (!fs.existsSync(this.script)) throw new Error('The Blender script (resources/blender/previz_build.py) is missing from this install.')
    const films = this.films()
    const film = await films.view(filmId)
    let sceneList = (film.scenes || []).map((sc, i) => ({ ...sc, sceneNumber: i + 1, shots: (sc.shots || []).map((sh, j) => ({ ...sh, shotNumber: j + 1 })) }))
    if (Array.isArray(scenes) && scenes.length) sceneList = sceneList.filter((sc) => scenes.includes(sc.id))
    if (Array.isArray(shotIds)) {
      const picked = new Set(shotIds)
      sceneList = sceneList.map((sc) => ({ ...sc, shots: sc.shots.filter((sh) => picked.has(sh.id)) })).filter((sc) => sc.shots.length)
    }
    if (designs) sceneList = sceneList.map((scene) => applySceneDesign(scene, designs[scene.id]))
    if (revisions) sceneList = sceneList.map((scene) => revisions[scene.id] ? { ...scene, ...revisions[scene.id] } : scene)
    const shots = sceneList.reduce((n, sc) => n + (sc.shots || []).length, 0)
    if (!shots) throw new Error('Nothing to export: pick at least one scene with shots.')
    const { film: json, files, storyboard } = bundleFilm({ ...film, scenes: sceneList, productionNotes: productionNotes || film.productionNotes }, this.characters(), { takes, localStoryboard: sceneList.length === 1 })
    const dir = path.join(this.exportsDir, `${slug(film.name)}_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`)
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true })
    let copied = 0
    for (const f of files) {
      if (!fs.existsSync(f.src)) continue
      fs.copyFileSync(f.src, path.join(dir, f.rel))
      copied++
    }
    fs.writeFileSync(path.join(dir, 'film.json'), JSON.stringify(json, null, 1))
    if (includeStoryboard) fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(storyboard, null, 1))
    fs.copyFileSync(this.script, path.join(dir, 'previz_build.py'))
    let shotlist = ''
    try {
      shotlist = films.shotList(filmId, 'md')
    } catch {}
    if (shotlist) fs.writeFileSync(path.join(dir, 'shotlist.md'), shotlist)
    // label → shot id, so clips rendered in Blender attach back to their exact shot as guidance videos
    const shotMap = []
    sceneList.forEach((sc) => (sc.shots || []).forEach((sh, j) => shotMap.push({ id: sh.id, label: `${sc.sceneNumber}.${sh.shotNumber || j + 1}`, scene: sc.heading || `Scene ${sc.sceneNumber}` })))
    const meta = { app: 'iv-studio', version: this.version, kind: 'film', filmId, name: film.name, createdAt: new Date().toISOString(), scenes: sceneList.length, shots, takes, split, media: copied, shotMap }
    fs.writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify(meta, null, 1))
    return { dir, ...meta }
  }

  // A direct, ready-to-open deliverable: export the portable bundle, then ask Blender to save one
  // .blend per film scene without rendering. The bundle stays alongside them for the render round trip.
  async exportBlend(filmId, { onProgress = () => {}, ...opts } = {}) {
    if (!(await this.exe())) throw new Error('Blender is required to write .blend files. Install it from blender.org, or choose its executable below.')
    const exp = await this.exportFilm(filmId, { ...opts, split: true })
    const built = await this.build(exp.dir, { gui: true, onProgress })
    if ((built.blends || []).length !== exp.scenes) throw new Error(`Blender finished without writing all scene files (${built.blends?.length || 0}/${exp.scenes}). Check the Blender console for the script error.`)
    return { ...exp, blends: built.blends }
  }

  // Import from Blender: every clip in the bundle's out/ becomes its shot's guidance video (Film it then
  // sends it as <Video 1>). Matching: the manifest's shot id, else the label from the filename against the
  // bundle's shotMap. file: attach just that one clip. Returns { attached, missed }.
  attachGuidance(filmId, dir, { file = null } = {}) {
    let meta = {}
    try {
      meta = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8'))
    } catch {}
    const byLabel = new Map((meta.shotMap || []).map((s) => [s.label, s.id]))
    const outDir = path.join(dir, 'out')
    if (!fs.existsSync(outDir)) throw new Error('No out folder in that bundle — render the previz in Blender first.')
    let manifest = null
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'previz.json'), 'utf8'))
    } catch {}
    const byFile = new Map((manifest?.shots || []).map((s) => [s.file, s]))
    const names = file ? [path.basename(file)] : fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4') && !f.startsWith('previz_scene_'))
    const attached = []
    const missed = []
    for (const name of names) {
      const full = file ? path.resolve(file) : path.join(outDir, name)
      if (!fs.existsSync(full)) {
        missed.push(name)
        continue
      }
      const m = byFile.get(name)
      const label = m?.label || (/^shot_(\d+)_(\d+)\.mp4$/.exec(name) || []).slice(1).join('.')
      const shotId = m?.id || byLabel.get(label)
      if (!shotId) {
        missed.push(name)
        continue
      }
      this.films().setShotGuidance(filmId, shotId, full)
      attached.push({ shotId, label, file: full })
    }
    return { attached, missed }
  }

  // Run Blender on a bundle. gui: open Blender with the scene built and leave it to the person.
  // Headless: render every shot, following the IVS lines for progress; then import what came out.
  async build(dir, { gui = false, onProgress = () => {} } = {}) {
    const exe = await this.exe()
    if (!exe) throw new Error('Blender isn’t on this PC (or Techlit Studio can’t find it). Install it from blender.org, or choose its folder below.')
    if (!fs.existsSync(path.join(dir, 'film.json'))) throw new Error('That export folder has no film.json — export the film again.')
    const script = fs.existsSync(path.join(dir, 'previz_build.py')) ? path.join(dir, 'previz_build.py') : this.script
    let split = false
    let expectedScenes = 0
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8'))
      split = !!meta.split
      expectedScenes = Number(meta.scenes) || 0
    } catch {}
    if (gui && !split) {
      const child = this.spawn(exe, ['--python', script, '--', dir, '--gui'], { detached: true, stdio: 'ignore', windowsHide: false })
      child.unref()
      return { opened: true }
    }
    if (this.building) throw new Error('Blender is already building a previz.')
    this.building = { dir, startedAt: new Date().toISOString() }
    const tail = []
    let err = ''
    try {
      await new Promise((resolve, reject) => {
        // split + gui: write the scene files only (headless, no render); split alone: files and render
        const args = ['-b', '--factory-startup', '--python', script, '--', dir, ...(split ? ['--split'] : []), ...(gui ? ['--gui'] : [])]
        const child = this.spawn(exe, args, { windowsHide: true })
        this.building.child = child
        child.stdout.on('data', (d) => {
          for (const line of String(d).split(/\r?\n/)) {
            const p = parseProgress(line)
            if (p) onProgress(p)
            if (line.trim()) {
              tail.push(line)
              if (tail.length > 30) tail.shift()
            }
          }
        })
        child.stderr.on('data', (d) => {
          err = `${err}${d}`.slice(-4000)
        })
        child.on('error', reject)
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Blender stopped with code ${code}.${err ? `\n${err.split('\n').slice(-6).join('\n')}` : ''}${tail.length ? `\n${tail.slice(-6).join('\n')}` : ''}`))))
      })
      const added = this.sync()
      const scenesDir = path.join(dir, 'scenes')
      const blends = split && gui && fs.existsSync(scenesDir) ? fs.readdirSync(scenesDir).filter((f) => f.endsWith('.blend')).sort().map((f) => path.join(scenesDir, f)) : []
      if (split && gui && blends.length !== expectedScenes) {
        const detail = err.trim() || tail.slice(-8).join('\n')
        throw new Error(`Blender wrote ${blends.length} of ${expectedScenes} scene files.${detail ? `\n${detail}` : '\nOpen the bundle log for the scene that failed.'}`)
      }
      return { rendered: added.filter((r) => r.bundle === dir).length, added, blends }
    } finally {
      this.building = null
    }
  }

  async inspectBlend(file, { textBlock = null, previews = null, frames = null } = {}) {
    const exe = await this.exe()
    if (!exe) throw new Error('Blender is required to inspect generated scene files.')
    const script = path.join(path.dirname(this.script), 'validate_blend.py')
    if (!fs.existsSync(script)) throw new Error('The Blender validation script is missing from this install.')
    const args = ['-b', '--factory-startup', '--python', script, '--', file]
    if (textBlock) args.push('--text', textBlock)
    if (previews) args.push('--previews', previews)
    if (frames?.length) args.push('--frames', frames.join(','))
    const { stdout, stderr } = await this.exec(exe, args, { timeout: 300000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
    const match = /^IVS_VALIDATION\s+(\{.*\})\s*$/m.exec(String(stdout || ''))
    if (!match) throw new Error(`Blender did not return scene validation data.${stderr ? `\n${String(stderr).slice(-1000)}` : ''}`)
    const result = JSON.parse(match[1])
    const number = /Scene_(\d+)/.exec(path.basename(file))?.[1] || '01'
    const proof = path.join(path.dirname(file), '..', 'out', `preview_scene_${number}.png`)
    const proofs = ['', '_middle', '_end'].map((suffix) => path.join(path.dirname(file), '..', 'out', `preview_scene_${number}${suffix}.png`)).filter((candidate) => fs.existsSync(candidate))
    return { ...result, proof: fs.existsSync(proof) ? proof : null, proofs }
  }

  // A generated world (worlds.js: a GLB, or WorldMirror's gaussian-splat PLY) into an empty Blender scene,
  // grounded (import_world.py): lowest Z on 0, XY centred at the origin. saveAs also writes the grounded scene
  // as a .blend. Returns the script's report.
  async importWorld(file, { saveAs = null } = {}) {
    const exe = await this.exe()
    if (!exe) throw new Error('Blender is required to import a world.')
    if (!fs.existsSync(file)) throw new Error(`That world file isn’t on this PC: ${file}`)
    const script = path.join(path.dirname(this.script), 'import_world.py')
    if (!fs.existsSync(script)) throw new Error('The Blender world-import script is missing from this install.')
    const args = ['-b', '--factory-startup', '--python', script, '--', file]
    if (saveAs) args.push('--save', saveAs)
    const { stdout, stderr } = await this.exec(exe, args, { timeout: 600000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
    const match = /^IVS_WORLD\s+(\{.*\})\s*$/m.exec(String(stdout || ''))
    if (!match) throw new Error(`Blender did not return a world report.${stderr ? `\n${String(stderr).slice(-1000)}` : ''}`)
    return JSON.parse(match[1])
  }

  cancelBuild() {
    if (!this.building) return false
    this.building.child?.kill()
    return true
  }

  // Every rendered clip in every bundle's out/ that isn't a run yet becomes one (the manifest's camera
  // data comes along when it's there; a GUI render without one is one run for the file).
  sync() {
    const known = new Set(this.runs().map((r) => r.file))
    const added = []
    for (const b of this.exports()) {
      const outDir = path.join(b.dir, 'out')
      if (!fs.existsSync(outDir)) continue
      let manifest = null
      try {
        manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'previz.json'), 'utf8'))
      } catch {}
      const byFile = new Map((manifest?.shots || []).map((s) => [s.file, s]))
      for (const f of fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4'))) {
        const file = path.join(outDir, f)
        if (known.has(file)) continue
        const m = byFile.get(f)
        const at = fs.statSync(file).mtime.toISOString()
        const r = {
          id: `blender_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: m ? `${b.name} ${m.label}` : `${b.name} · ${f.replace(/\.mp4$/, '')}`,
          file,
          bundle: b.dir,
          bundleName: b.name,
          scene: m?.scene || null,
          label: m?.label || null,
          seconds: m?.seconds || null,
          camera: m?.camera || null,
          people: m?.people || [],
          action: m?.action || '',
          prompt: m?.prompt || '',
          source: 'blender',
          status: 'success',
          createdAt: at
        }
        this.record(r)
        added.push(r)
      }
    }
    return added
  }

  // A previz made anywhere else (a .blend rendered by hand, another machine): copy it in as a run.
  // filmId + shotId also make it that shot's guidance video, so a manual render needs no bundle or filename convention.
  importFile(file, label = '', { filmId = null, shotId = null } = {}) {
    if (!file || !fs.existsSync(file)) throw new Error('That file isn’t there.')
    let target = null
    if (filmId || shotId) {
      if (!filmId || !shotId) throw new Error('Pick both a film and a shot for the upload.')
      const film = this.films().get(filmId)
      const { sc, sh } = this.films().find(film, shotId)
      const sceneNumber = film.scenes.indexOf(sc) + 1
      const shotNumber = sc.shots.indexOf(sh) + 1
      target = { filmId, shotId, filmName: film.name, scene: sc.heading || `Scene ${sceneNumber}`, label: `${sceneNumber}.${shotNumber}`, action: sh.action || '', prompt: sh.prompt || '', camera: sh.stage?.camera || null, cameraNote: sh.camera || '' }
    }
    fs.mkdirSync(this.importsDir, { recursive: true })
    const dest = path.join(this.importsDir, `${Date.now().toString(36)}_${path.basename(file)}`)
    fs.copyFileSync(file, dest)
    try {
      if (target) this.films().setShotGuidance(filmId, shotId, dest)
    } catch (err) {
      fs.rmSync(dest, { force: true })
      throw err
    }
    const r = {
      id: `blender_${Date.now().toString(36)}_imp`,
      title: label || (target ? `${target.filmName} ${target.label}` : path.basename(file).replace(/\.[^.]+$/, '')),
      file: dest,
      bundle: null,
      bundleName: null,
      source: 'import',
      status: 'success',
      people: [],
      createdAt: new Date().toISOString(),
      ...(target || {})
    }
    this.record(r)
    return r
  }

  deleteRun(id) {
    const r = this.runs().find((x) => x.id === id)
    if (!r) throw new Error(`No run ${id}.`)
    if (r.file && r.file.startsWith(this.dir)) fs.rmSync(r.file, { force: true })
    fs.writeFileSync(this.runsFile(), JSON.stringify(this.runs().filter((x) => x.id !== id).map(({ missing: _m, ...keep }) => keep), null, 1))
    return { deleted: id }
  }

  // Watch the exports folders, so the simple Blender link add-on needs no connection at all: it renders
  // into a bundle's out/ and drops an attach.json flag there; we notice, import the clips as runs, and
  // attach them to their shots as guidance videos. onEvent gets { type: 'attached' | 'runs', dir, ... }.
  watchExports(onEvent = () => {}) {
    this.stopWatch()
    this._watchers = []
    const timers = new Map()
    const fire = (dir) => {
      clearTimeout(timers.get(dir))
      timers.set(dir, setTimeout(() => this.scanBundle(dir, onEvent).catch(() => {}), 600))
    }
    const watch = (dir, cb) => {
      try {
        const w = fs.watch(dir, { persistent: false }, cb)
        w.on('error', () => {})
        w._ivPath = dir
        this._watchers.push(w)
        return w
      } catch {
        return null
      }
    }
    const watchBundle = (dir) => {
      if (this._watchers.some((w) => w._ivPath === dir)) return
      watch(dir, () => {
        // out/ may have just appeared
        const outDir = path.join(dir, 'out')
        if (fs.existsSync(outDir)) watch(outDir, () => fire(dir))
        fire(dir)
      })
      const outDir = path.join(dir, 'out')
      if (fs.existsSync(outDir)) watch(outDir, () => fire(dir))
    }
    fs.mkdirSync(this.exportsDir, { recursive: true })
    for (const d of fs.readdirSync(this.exportsDir, { withFileTypes: true })) if (d.isDirectory()) watchBundle(path.join(this.exportsDir, d.name))
    // bundles exported before a script fix keep their own previz_build.py copy: refresh it, so an old
    // bundle builds on new Blender versions too (the link add-on runs the bundle's copy)
    for (const d of fs.readdirSync(this.exportsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const copy = path.join(this.exportsDir, d.name, 'previz_build.py')
      try {
        if (fs.existsSync(copy) && fs.readFileSync(copy, 'utf8') !== fs.readFileSync(this.script, 'utf8')) fs.copyFileSync(this.script, copy)
      } catch {}
    }
    watch(this.exportsDir, () => {
      try {
        for (const d of fs.readdirSync(this.exportsDir, { withFileTypes: true })) if (d.isDirectory()) watchBundle(path.join(this.exportsDir, d.name))
      } catch {}
    })
    // anything waiting from before the app started (the link add-on's flag outlives us)
    for (const d of fs.readdirSync(this.exportsDir, { withFileTypes: true })) if (d.isDirectory()) fire(path.join(this.exportsDir, d.name))
  }

  stopWatch() {
    for (const w of this._watchers || []) w?.close?.()
    this._watchers = []
  }

  // One bundle changed: import new clips as runs; when the link add-on's attach.json flag is there,
  // attach the clips to their shots as guidance videos and clear the flag.
  async scanBundle(dir, onEvent = () => {}) {
    const added = this.sync()
    const flag = path.join(dir, 'out', 'attach.json')
    if (fs.existsSync(flag)) {
      let filmId = null
      try {
        filmId = JSON.parse(fs.readFileSync(flag, 'utf8')).filmId
      } catch {}
      try {
        filmId = filmId || JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).filmId
      } catch {}
      fs.rmSync(flag, { force: true })
      if (filmId) {
        const r = this.attachGuidance(filmId, dir)
        onEvent({ type: 'attached', dir, ...r })
        return r
      }
    }
    if (added.length) onEvent({ type: 'runs', dir, added })
    return { added }
  }
}
