// Scene Builder: a fast in-app 3D previz of one film scene — the stage, the cast as figures (or rigged GLBs),
// walk paths over the scene's beats, and a keyed camera per shot cut. The document lives here (one JSON per
// film scene); the Scene Builder page edits it live, the sb_* MCP tools (and so Hermes) edit the same file,
// and render() draws it with three.js (resources/scenebuilder) in the Edge or Chrome already on the PC,
// headless, joined with ffmpeg — the same way previs.js draws the staging board. An attached cut becomes the
// shot's guidance video, exactly like a Blender render.
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { devtools, waitFor } from './sitecapture.js'

const run = promisify(execFile)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary' }
const FPS = 24
const MAX_SECONDS = 120
export const CAST_COLORS = ['#e8734a', '#4a90e8', '#57b56a', '#c65bb0', '#d9a83c', '#5bc8c8', '#8a7ae8', '#b0596b']

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const rid = () => Math.random().toString(36).slice(2, 8)

// The page's files plus the doc's GLB models and any built-in pose JSONs on a private port
// (module scripts don't load from file://).
function serve(dir, glbs = [], posesDir = null) {
  return new Promise((resolve) => {
    const srv = http.createServer((q, s) => {
      const url = decodeURIComponent(q.url.split('?')[0])
      const glb = url.match(/^\/glb\/(\d+)$/)
      if (glb && glbs[Number(glb[1])] && fs.existsSync(glbs[Number(glb[1])])) {
        return s.writeHead(200, { 'content-type': 'model/gltf-binary' }).end(fs.readFileSync(glbs[Number(glb[1])]))
      }
      const pose = url.match(/^\/pose\/([\w-]+)$/)
      if (pose && posesDir) {
        const file = path.join(posesDir, `a3d_pose_${pose[1]}.json`)
        if (file.startsWith(posesDir) && fs.existsSync(file)) return s.writeHead(200, { 'content-type': 'application/json' }).end(fs.readFileSync(file))
        return s.writeHead(404).end()
      }
      const f = path.join(dir, url)
      if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return s.writeHead(404).end()
      s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f))
    })
    srv.listen(0, '127.0.0.1', () => resolve(srv))
  })
}

// A cut's camera from the shot's own words: close/wide, low/high, dolly/track arcs get two keys, the rest hold.
export function seedCamera(text = '', { from = 0, to = 5 } = {}) {
  const t = String(text).toLowerCase()
  const close = /close|tight|macro/.test(t)
  const wide = /wide|establishing|aerial|drone/.test(t)
  const low = /\blow\b|ground/.test(t)
  const high = /\bhigh\b|overhead|top|aerial|crane/.test(t)
  const r = close ? 3.2 : wide ? 11 : 6
  const y = low ? 0.7 : high ? 6 : 1.7
  const fov = close ? 34 : wide ? 55 : 42
  const start = { t: from, x: 0, y, z: r, lx: 0, ly: 1.1, lz: 0, fov }
  const keys = [start]
  if (/dolly|track|push|pull|follow|arc|orbit|truck/.test(t)) {
    const pull = /pull|away/.test(t)
    const arc = /arc|orbit/.test(t)
    keys.push(arc ? { ...start, t: to, x: r * 0.9, z: r * 0.45 } : { ...start, t: to, z: pull ? r * 1.5 : Math.max(1.6, r * 0.55) })
  }
  return { keys }
}

// A new document from the film's scene: the cast in a row, one cut per shot with a camera seeded from its
// words, the stage a room or the outdoors from the heading.
export function seedDoc(film, scene) {
  const names = []
  for (const sh of scene.shots || []) for (const n of [...(sh.characters || []), sh.speaker].filter(Boolean)) if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n)
  for (const c of film.cast || []) if (names.length < 6 && c.as && !names.some((x) => x.toLowerCase() === c.as.toLowerCase()) && (scene.shots || []).some((sh) => `${sh.action} ${sh.staging} ${sh.line}`.toLowerCase().includes(c.as.toLowerCase()))) names.push(c.as)
  const cast = names.slice(0, 8).map((name, i) => ({ id: rid(), name, color: CAST_COLORS[i % CAST_COLORS.length], x: names.length === 1 ? 0 : -3 + (6 * i) / Math.max(1, names.length - 1), z: 0, facing: 0, glb: null }))
  let at = 0
  const cuts = (scene.shots || []).map((sh, i) => {
    const from = at
    at = Math.min(MAX_SECONDS, at + Math.max(1, Number(sh.seconds) || 5))
    return { shotId: sh.id, label: `S${i + 1}`, from, to: at, camera: seedCamera(`${sh.camera || ''} ${sh.action || ''}`, { from, to: at }) }
  })
  const outside = scene.inside === false || /^\s*EXT\b/i.test(scene.heading || '')
  return {
    id: `${film.id}_${scene.id}`,
    filmId: film.id,
    sceneId: scene.id,
    name: scene.heading || scene.location || 'Scene',
    revision: 1,
    updatedAt: new Date().toISOString(),
    stage: { kind: outside ? 'outdoor' : 'room', w: outside ? 34 : 14, d: outside ? 34 : 10, props: [] },
    cast,
    moves: [],
    cuts
  }
}

// Loose numbers clamped into range and every list present, so a hand- or agent-written document can't break
// the page or the renderer.
export function normalizeDoc(doc) {
  const d = { ...doc }
  d.stage = { kind: d.stage?.kind === 'outdoor' ? 'outdoor' : 'room', w: clamp(num(d.stage?.w, 14), 4, 200), d: clamp(num(d.stage?.d, 10), 4, 200), props: (Array.isArray(d.stage?.props) ? d.stage.props : []).slice(0, 60).map((p) => ({ id: p.id || rid(), name: String(p.name || 'prop').slice(0, 40), shape: p.shape === 'cylinder' ? 'cylinder' : 'box', x: num(p.x), z: num(p.z), w: clamp(num(p.w, 1), 0.1, 60), d: clamp(num(p.d, 1), 0.1, 60), h: clamp(num(p.h, 1), 0.1, 40), color: String(p.color || '#8a8f98').slice(0, 9) })) }
  d.cast = (Array.isArray(d.cast) ? d.cast : []).slice(0, 12).map((c, i) => ({ id: c.id || rid(), name: String(c.name || `Person ${i + 1}`).slice(0, 40), color: String(c.color || CAST_COLORS[i % CAST_COLORS.length]).slice(0, 9), x: num(c.x), z: num(c.z), facing: num(c.facing), glb: typeof c.glb === 'string' && c.glb ? c.glb : null, pose: typeof c.pose === 'string' && c.pose ? c.pose.slice(0, 60) : null }))
  const ids = new Set(d.cast.map((c) => c.id))
  const byName = new Map(d.cast.map((c) => [c.name.toLowerCase(), c.id]))
  d.moves = (Array.isArray(d.moves) ? d.moves : []).filter((m) => ids.has(m.who) || byName.has(String(m.who || '').toLowerCase())).slice(0, 24).map((m) => ({ who: ids.has(m.who) ? m.who : byName.get(String(m.who).toLowerCase()), keys: (Array.isArray(m.keys) ? m.keys : []).slice(0, 60).map((k) => ({ t: clamp(num(k.t), 0, MAX_SECONDS), x: num(k.x), z: num(k.z), ...(k.facing != null ? { facing: num(k.facing) } : {}) })).sort((a, b) => a.t - b.t) }))
  d.cuts = (Array.isArray(d.cuts) ? d.cuts : []).slice(0, 60).map((c, i) => ({ shotId: c.shotId || null, label: String(c.label || `S${i + 1}`).slice(0, 20), from: clamp(num(c.from), 0, MAX_SECONDS), to: clamp(num(c.to, num(c.from) + 5), 0, MAX_SECONDS), camera: { keys: (Array.isArray(c.camera?.keys) ? c.camera.keys : []).slice(0, 40).map((k) => ({ t: clamp(num(k.t), 0, MAX_SECONDS), x: num(k.x), y: clamp(num(k.y, 1.7), 0.1, 80), z: num(k.z, 6), lx: num(k.lx), ly: num(k.ly, 1.1), lz: num(k.lz), fov: clamp(num(k.fov, 42), 10, 110) })).sort((a, b) => a.t - b.t) } }))
  return d
}

export const docSeconds = (doc) => Math.max(1, ...(doc.cuts || []).map((c) => c.to), ...(doc.moves || []).flatMap((m) => m.keys.map((k) => k.t)))

// ---------- builder_check: the scene measured before anything renders ----------
// Pure geometry on the document — no renderer. Idea adapted from Topview 3D Builder's auto-check
// (Apache 2.0): grounding, clipping, spacing, facing, framing and walk speed, each with a concrete fix.
const FIGURE_RADIUS = 0.3 // a person's shoulder footprint on the stage
const FIGURE_HEIGHT = 1.7
const deg = (rad) => (rad * 180) / Math.PI
const rad = (d) => (d * Math.PI) / 180
const norm180 = (a) => ((a + 540) % 360) - 180

// A camera key interpolated at time t (linear between keys, clamped at the ends).
export function cameraAtTime(keys, t) {
  if (!keys?.length) return { x: 0, y: 1.7, z: 6, lx: 0, ly: 1.1, lz: 0, fov: 42 }
  const sorted = [...keys].sort((a, b) => a.t - b.t)
  if (t <= sorted[0].t) return sorted[0]
  if (t >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1]
  const b = sorted.find((k) => k.t >= t)
  const a = sorted[sorted.indexOf(b) - 1]
  const f = (t - a.t) / Math.max(0.0001, b.t - a.t)
  const mix = (u, v) => u + (v - u) * f
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), lx: mix(a.lx, b.lx), ly: mix(a.ly, b.ly), lz: mix(a.lz, b.lz), fov: mix(a.fov, b.fov) }
}

// Where a world point lands for a camera: in-frame and how much of the frame height a person fills.
export function frameCheck(cam, point, { aspect = 16 / 9, height = FIGURE_HEIGHT } = {}) {
  const f = [cam.lx - cam.x, cam.ly - cam.y, cam.lz - cam.z]
  const fl = Math.hypot(...f) || 1
  const fwd = f.map((v) => v / fl)
  const right = [fwd[2], 0, -fwd[0]] // forward × up, flattened: stage cameras stay near level
  const rl = Math.hypot(...right) || 1
  const r = right.map((v) => v / rl)
  const up = [r[1] * fwd[2] - r[2] * fwd[1], r[2] * fwd[0] - r[0] * fwd[2], r[0] * fwd[1] - r[1] * fwd[0]]
  const v = [point[0] - cam.x, point[1] - cam.y, point[2] - cam.z]
  const z = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2]
  const x = v[0] * r[0] + v[1] * r[1] + v[2] * r[2]
  const y = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]
  const vHalf = rad(cam.fov / 2)
  const hHalf = Math.atan(Math.tan(vHalf) * aspect)
  const inFrame = z > 0.15 && Math.abs(Math.atan2(x, z)) <= hHalf && Math.abs(Math.atan2(y, z)) <= vHalf
  const fill = z > 0.15 ? Math.round((height / (2 * z * Math.tan(vHalf))) * 100) : 0
  return { inFrame, fill: Math.max(0, fill), distance: Math.round(Math.hypot(...v) * 10) / 10 }
}

export function checkDoc(doc, { aspect = 16 / 9 } = {}) {
  const findings = []
  const add = (level, what, fix) => findings.push({ level, what, fix })
  const stage = doc.stage || { w: 14, d: 10, props: [] }
  const cast = doc.cast || []
  const off = (x, z, margin = 0) => Math.abs(x) > stage.w / 2 + margin || Math.abs(z) > stage.d / 2 + margin

  for (const c of cast) if (off(c.x, c.z)) add('error', `${c.name} stands off the stage (x ${c.x}, z ${c.z}; stage ${stage.w}×${stage.d}).`, `Move ${c.name} inside ±${stage.w / 2} × ±${stage.d / 2}, or widen the stage with builder_set_stage.`)
  for (const p of stage.props || []) if (off(p.x, p.z, Math.max(p.w, p.d) / 2)) add('warn', `Prop "${p.name}" sticks out past the stage edge.`, 'Move it in with builder_add_prop (re-add) or shrink the stage bounds.')

  // clipping: prop footprints against each other and against people
  const props = stage.props || []
  for (let i = 0; i < props.length; i++) {
    for (let j = i + 1; j < props.length; j++) {
      const a = props[i]
      const b = props[j]
      const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)
      const oz = Math.min(a.z + a.d / 2, b.z + b.d / 2) - Math.max(a.z - a.d / 2, b.z - b.d / 2)
      if (ox > 0.05 && oz > 0.05) add('warn', `Props "${a.name}" and "${b.name}" overlap by ${Math.round(Math.min(ox, oz) * 100)} cm.`, 'Move one of them so the footprints just touch.')
    }
  }
  for (const c of cast) {
    for (const p of props) {
      const ox = Math.min(c.x + FIGURE_RADIUS, p.x + p.w / 2) - Math.max(c.x - FIGURE_RADIUS, p.x - p.w / 2)
      const oz = Math.min(c.z + FIGURE_RADIUS, p.z + p.d / 2) - Math.max(c.z - FIGURE_RADIUS, p.z - p.d / 2)
      if (ox > 0 && oz > 0 && p.h > 0.3) add('warn', `${c.name} stands inside prop "${p.name}".`, `Unless ${c.name} is meant to sit or stand on it, move them to x ${Math.round((p.x + (c.x >= p.x ? 1 : -1) * (p.w / 2 + FIGURE_RADIUS + 0.1)) * 10) / 10}.`)
    }
  }
  for (let i = 0; i < cast.length; i++) {
    for (let j = i + 1; j < cast.length; j++) {
      const a = cast[i]
      const b = cast[j]
      const dist = Math.hypot(a.x - b.x, a.z - b.z)
      if (dist < FIGURE_RADIUS * 2) add('error', `${a.name} and ${b.name} stand in the same spot (${Math.round(dist * 100)} cm apart).`, 'Keep at least 0.6 m between people unless they embrace.')
      else if (dist < 4) {
        // close pair: are they facing each other? facing 0 looks toward +z
        const toB = deg(Math.atan2(b.x - a.x, b.z - a.z))
        const toA = deg(Math.atan2(a.x - b.x, a.z - b.z))
        if (Math.abs(norm180(a.facing - toB)) > 100 && Math.abs(norm180(b.facing - toA)) > 100) add('warn', `${a.name} and ${b.name} are ${Math.round(dist * 10) / 10} m apart but neither faces the other.`, `If they talk, set facing ≈ ${Math.round(toB)} for ${a.name} and ≈ ${Math.round(toA)} for ${b.name}.`)
      }
    }
  }

  // walk paths: on stage and at a human speed
  const byId = new Map(cast.map((c) => [c.id, c]))
  for (const m of doc.moves || []) {
    const who = byId.get(m.who)
    const name = who?.name || 'A figure'
    for (const k of m.keys) if (off(k.x, k.z)) add('error', `${name}'s walk path leaves the stage at t=${k.t}s.`, 'Keep path keys inside the stage bounds.')
    for (let i = 1; i < m.keys.length; i++) {
      const a = m.keys[i - 1]
      const b = m.keys[i]
      const speed = Math.hypot(b.x - a.x, b.z - a.z) / Math.max(0.01, b.t - a.t)
      if (speed > 2.2) add('warn', `${name} would slide ${Math.round(speed * 10) / 10} m/s between t=${a.t}s and t=${b.t}s (walking is about 1.2 m/s).`, 'Add time or bring the keys closer.')
    }
  }

  // cuts: gaps, overlaps, and framing at each cut's start
  const cuts = [...(doc.cuts || [])].sort((a, b) => a.from - b.from)
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i].from < cuts[i - 1].to - 0.01) add('warn', `Cuts ${cuts[i - 1].label} and ${cuts[i].label} overlap.`, 'Cut ranges should run end to end without overlap.')
  }
  const framing = []
  for (const cut of cuts) {
    const cam = cameraAtTime(cut.camera?.keys, cut.from)
    const seen = []
    for (const c of cast) {
      const r = frameCheck(cam, [c.x, 1.2, c.z], { aspect })
      if (r.inFrame) seen.push(`${c.name} ${r.fill}%`)
      else if (cast.length === 1 || (doc.moves || []).some((m) => m.who === c.id && m.keys.some((k) => k.t >= cut.from && k.t <= cut.to))) add('warn', `${c.name} is out of frame for cut ${cut.label}.`, `Aim the camera at them (look-at near x ${c.x}, z ${c.z}) or move them into the shot.`)
    }
    framing.push({ cut: cut.label, from: cut.from, to: cut.to, inFrame: seen })
    if (cast.length && !seen.length) add('warn', `Cut ${cut.label} frames none of the cast.`, 'Check the camera position and look-at, or the cast positions.')
  }
  return { ok: !findings.some((f) => f.level === 'error'), findings, framing, cast: cast.length, props: props.length, cuts: cuts.length }
}

export class SceneBuilder {
  // films: () => Productions (reads scenes, sets guidance); browser: () => Edge/Chrome; ffmpeg: the bundled one
  constructor({ dataDir, resourcesDir, films, browser, ffmpeg, onChange = () => {} }) {
    this.dir = path.join(dataDir, 'scene-builder')
    this.page = path.join(resourcesDir, 'scenebuilder')
    this.assetsDir = path.join(resourcesDir, 'characters', 'scene3d')
    this.films = films
    this.browser = browser
    this.ffmpeg = ffmpeg
    this.onChange = onChange
    fs.mkdirSync(this.dir, { recursive: true })
  }

  // The bundled scene assets (Scene3D built-in assets © Topview, CC BY 4.0): rigged characters as
  // ready glb paths for builder_place_character, and the pose ids a rigged body can hold.
  assets() {
    let characters = []
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(this.assetsDir, 'manifest.json'), 'utf8'))
      characters = (manifest.assets || []).filter((a) => a.kind === 'character').map((a) => ({ id: a.id, name: a.name, glb: path.join(this.assetsDir, 'characters', path.basename(a.file || `${a.id}.glb`)) })).filter((c) => fs.existsSync(c.glb))
    } catch {}
    let poses = []
    try {
      poses = fs.readdirSync(path.join(this.assetsDir, 'poses')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/^a3d_pose_/, '').replace(/\.json$/, '')).sort()
    } catch {}
    return { characters, poses }
  }

  poseFile(poseId) {
    if (!/^[\w-]+$/.test(String(poseId || ''))) return null
    const file = path.join(this.assetsDir, 'poses', `a3d_pose_${poseId}.json`)
    return fs.existsSync(file) ? file : null
  }

  file(filmId, sceneId) {
    return path.join(this.dir, `${filmId}_${sceneId}.json`)
  }

  sceneOf(filmId, sceneId) {
    const film = this.films().get(filmId)
    const scene = (film.scenes || []).find((s) => s.id === sceneId)
    if (!scene) throw new Error('No such scene in this film.')
    return { film, scene }
  }

  // The saved document, or a fresh seed from the film's scene (not written until something changes it).
  get(filmId, sceneId) {
    const { film, scene } = this.sceneOf(filmId, sceneId)
    try {
      const doc = JSON.parse(fs.readFileSync(this.file(filmId, sceneId), 'utf8'))
      return { ...doc, saved: true }
    } catch {
      return { ...seedDoc(film, scene), saved: false }
    }
  }

  save(filmId, sceneId, doc) {
    this.sceneOf(filmId, sceneId)
    const clean = normalizeDoc({ ...doc, id: `${filmId}_${sceneId}`, filmId, sceneId })
    clean.revision = (Number(doc?.revision) || 0) + 1
    clean.updatedAt = new Date().toISOString()
    const tmp = `${this.file(filmId, sceneId)}.${rid()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 1))
    fs.renameSync(tmp, this.file(filmId, sceneId))
    this.onChange({ filmId, sceneId, revision: clean.revision })
    return { ...clean, saved: true }
  }

  // edit(filmId, sceneId, fn): fn gets the current doc (seeded if unsaved) and returns the changed one.
  edit(filmId, sceneId, fn) {
    const doc = this.get(filmId, sceneId)
    return this.save(filmId, sceneId, fn(JSON.parse(JSON.stringify(doc))) || doc)
  }

  reset(filmId, sceneId) {
    fs.rmSync(this.file(filmId, sceneId), { force: true })
    this.onChange({ filmId, sceneId, revision: 0 })
    return this.get(filmId, sceneId)
  }

  // ---------- the sb_* edits (the page's buttons and the MCP tools share these) ----------
  setStage(filmId, sceneId, stage) {
    return this.edit(filmId, sceneId, (d) => ((d.stage = { ...d.stage, ...stage, props: stage.props !== undefined ? stage.props : d.stage.props }), d))
  }

  addProp(filmId, sceneId, prop) {
    return this.edit(filmId, sceneId, (d) => (d.stage.props.push({ id: rid(), name: prop.name || 'prop', shape: prop.shape, x: num(prop.x), z: num(prop.z), w: num(prop.w, 1), d: num(prop.d, 1), h: num(prop.h, 1), color: prop.color }), d))
  }

  // Upsert by name: an existing figure moves, a new name joins the cast.
  placeCharacter(filmId, sceneId, { name, x = 0, z = 0, facing = 0, color = null, glb = null, pose = null }) {
    if (!String(name || '').trim()) throw new Error('A character needs a name.')
    return this.edit(filmId, sceneId, (d) => {
      const found = d.cast.find((c) => c.name.toLowerCase() === name.toLowerCase())
      if (found) Object.assign(found, { x: num(x), z: num(z), facing: num(facing), ...(color ? { color } : {}), ...(glb !== null ? { glb } : {}), ...(pose !== null ? { pose } : {}) })
      else d.cast.push({ id: rid(), name: String(name).trim(), color: color || CAST_COLORS[d.cast.length % CAST_COLORS.length], x: num(x), z: num(z), facing: num(facing), glb: glb || null, pose: pose || null })
      return d
    })
  }

  setPath(filmId, sceneId, { name, keys }) {
    return this.edit(filmId, sceneId, (d) => {
      const who = d.cast.find((c) => c.name.toLowerCase() === String(name || '').toLowerCase())
      if (!who) throw new Error(`No ${name} on the stage — place them first.`)
      d.moves = d.moves.filter((m) => m.who !== who.id)
      if (keys?.length) d.moves.push({ who: who.id, keys })
      return d
    })
  }

  setCamera(filmId, sceneId, { shotId = null, cut = null, keys }) {
    return this.edit(filmId, sceneId, (d) => {
      const c = d.cuts.find((x) => (shotId && x.shotId === shotId) || (cut != null && d.cuts.indexOf(x) === cut))
      if (!c) throw new Error('No such cut: pass a shotId from the document or a cut index.')
      c.camera.keys = keys
      return d
    })
  }

  setCuts(filmId, sceneId, cuts) {
    return this.edit(filmId, sceneId, (d) => ((d.cuts = cuts), d))
  }

  // The scene measured before anything renders: grounding, clipping, spacing, facing, framing, walk speed.
  check(filmId, sceneId) {
    return checkDoc(this.get(filmId, sceneId))
  }

  // ---------- render: the document drawn headless, joined with ffmpeg ----------
  // shotId: render only that cut (for its guidance video); null: the whole timeline. naturalMotion: figures
  // become soft dark silhouettes so the video model reads blocking and camera but invents the body motion.
  async render(filmId, sceneId, { shotId = null, naturalMotion = true, aspect = '16:9', name = null, onProgress = () => {} } = {}) {
    const doc = this.get(filmId, sceneId)
    const cut = shotId ? doc.cuts.find((c) => c.shotId === shotId) : null
    if (shotId && !cut) throw new Error('That shot has no cut on the Scene Builder timeline.')
    const from = cut ? cut.from : 0
    const seconds = Math.min(MAX_SECONDS, cut ? Math.max(1, cut.to - cut.from) : docSeconds(doc))
    const browser = this.browser()
    if (!browser) throw new Error('The Scene Builder render is drawn in Microsoft Edge, Google Chrome or Chromium; none is on this PC.')
    const { width, height } = aspect === '9:16' ? { width: 720, height: 1280 } : { width: 1280, height: 720 }
    const frames = Math.max(1, Math.round(seconds * FPS))
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-scenebuilder-'))
    const glbs = doc.cast.map((c) => c.glb)
    const srv = await serve(this.page, glbs, path.join(this.assetsDir, 'poses'))
    const drawFrames = async (software) => {
      const profile = path.join(work, software ? 'profile-software' : 'profile')
      const flags = software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []
      const proc = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--ignore-gpu-blocklist', '--enable-webgl', ...flags, `--window-size=${width},${height}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      // the DevTools port: the profile's DevToolsActivePort file, or the "DevTools listening on ws://…" line —
      // snap Chromium keeps its /tmp (and so the profile) private, where the file can't be seen
      let said = ''
      proc.stderr.on('data', (d) => (said = (said + d).slice(-4000)))
      let cdp
      try {
        const port = await waitFor(async () => {
          try {
            return fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim()
          } catch {}
          return said.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1] || null
        }, 25000, 'start')
        const page = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'), 10000, 'open a page')
        cdp = await devtools(page.webSocketDebuggerUrl)
        const evaluate = async (expression) => {
          const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'The Scene Builder page failed.')
          return r.result?.value
        }
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html` })
        await waitFor(() => evaluate('window.ready === true'), 15000, 'load the Scene Builder page')
        await evaluate(`window.setup(${JSON.stringify({ doc, from, width, height, naturalMotion })})`)
        for (let i = 0; i < frames; i++) {
          const data = await evaluate(`window.draw(${(i / FPS).toFixed(4)})`)
          fs.writeFileSync(path.join(work, `f${String(i).padStart(4, '0')}.png`), Buffer.from(data.split(',')[1], 'base64'))
          if (i % FPS === 0) onProgress({ kind: 'rendering', i: i + 1, total: frames, label: `frame ${i + 1}/${frames}` })
        }
      } finally {
        cdp?.close()
        proc.kill()
      }
    }
    try {
      try {
        await drawFrames(false)
      } catch (error) {
        if (!/webgl context/i.test(error.message)) throw error
        await drawFrames(true)
      }
    } catch (error) {
      if (/webgl context/i.test(error.message)) throw new Error(`Scene Builder could not create a WebGL context in ${path.basename(browser)}, including its software-rendering fallback. Update the browser or use a Chrome, Chromium or Edge installation with SwiftShader available.`)
      throw error
    } finally {
      srv.close()
    }
    fs.mkdirSync(this.dir, { recursive: true })
    const safe = String(name || `${doc.name}${cut ? ` ${cut.label}` : ''}`).replace(/[^\w-]+/g, '_').slice(0, 40) || 'scene'
    const file = path.join(this.dir, `${safe}_${Date.now().toString(36)}.mp4`)
    await run(this.ffmpeg, ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(work, 'f%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', file])
    fs.rmSync(work, { recursive: true, force: true })
    return { file, duration: frames / FPS, width, height, shotId: cut?.shotId || null }
  }

  // Render one shot's cut and make it the shot's guidance video: Open in Create and Film it send it as
  // <Video 1>, exactly like a Blender render.
  async attach(filmId, sceneId, shotId, opts = {}) {
    const out = await this.render(filmId, sceneId, { ...opts, shotId })
    this.films().setShotGuidance(filmId, shotId, out.file)
    return { ...out, attached: shotId }
  }
}
