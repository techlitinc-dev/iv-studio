// Look Development: the stage between the Blender previz and video generation. For each beat the user uploads
// the frame they rendered in Blender (or lifts the app's own 3D-blockout storyboard frame), writes (or refines)
// a prompt, adds LoRAs and any extra reference pictures, and repaints the frame into the film's final look with
// MiniMax H3 Image — the same controls as Create → Image. Prompt refinement runs on the writer chosen in
// Settings → Prompt writer: the Hermes agent when that is the choice (it sees the pictures through the agent
// harness), the local/OpenAI-compatible writer otherwise. Every run appends to the beat's history (nothing is
// deleted, and any earlier image can become a reference for the next run); one image is approved and sent to
// video, where it becomes the shot's opening frame and the Ref2VA beat reference. A beat whose action, camera or
// timing changes goes stale: its images stay visible but cannot be approved or sent until it is regenerated.
// Every image keeps its prompt, seed, LoRAs and references.
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { beatFingerprint, shotBeats } from './storyOperations.js'
import { contactSheetOf, jpegOf, localChat, localWriterModel } from './prompter.js'
import { harnessJson, isHarness } from './harness.js'
import { applyTriggerLedger, buildTriggerLedger, collectLoraStack, PICTURE_ROLES } from './lookbrief.js'
import { lookbook as makeLookbook } from './filmcraft.js'
import { withSetups } from './setuptext.js'

const now = () => new Date().toISOString()
const exists = (file) => !!file && fs.existsSync(file)
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const HISTORY_MAX = 24
const MAX_REFS = 15 // H3 Image takes 16 pictures; the beat frame is always <Picture 1>

export const STEPS = [
  ['prompt', 'Prompt'],
  ['frame', 'Beat frame'],
  ['generated', 'Generated'],
  ['approved', 'Approved'],
  ['sent', 'Sent to video']
]

// Hermes, the look-development writer: shown the beat's pictures, it rewrites the prompt so MiniMax H3 Image
// repaints the grey frame as a realistic film frame. Answer shape: { prompt }.
const HERMES_SYSTEM = `You are Hermes, the look-development prompt writer inside Techlit Studio. You turn a grey 3D Blender frame into the prompt for MiniMax H3 Image, a photorealistic image editor, so it repaints the frame as a finished film frame that reads as a real photograph — actual people in an actual place, never a rendering, an illustration or a painting.

HOW TO WRITE
- Look at the pictures closely and write what you actually see: who is in them (face, hair, age, build, wardrobe), the place, the light and the colours. Don't invent details that contradict them.
- The first picture is a grey 3D previz frame: the prompt must keep its exact composition, camera angle, framing, character positions and staging, and must say not to copy its grey materials, flat light or viewport look. Call the pictures <Picture 1>, <Picture 2> in the order given.
- Every picture after the first is a reference with a job (given in the brief, or inferred by you when its role is auto): name what to take from it (a face, wardrobe, the place, a prop, materials, the colour palette) and what to leave out (a face photo's background, a pose).
- Always write for full photorealism, whatever the genre: the finished frame must read as a photograph taken on a real cinema camera. For every visible person, name concrete skin and hair cues — visible pores, fine skin texture, subsurface softness, moisture and catchlights in the eyes, individual hair strands; never smooth, plastic or airbrushed skin. For the world, name tactile worn materials and fabric weave, practical light sources with natural falloff, gentle depth of field and fine 35mm film grain. State these positively, as what is there — never as what must not be (no 'no plastic skin'), and never describe the result as a render, CGI, clay, viewport or illustration look.
- Describe the finished frame, not instructions: one clear focus; where things are; the light and mood; the realism cues that suit this scene.
- Keep the chosen Cinematography setups and the film's lookbook (tone, palette, lighting, lens, texture) coherent: weave them into the light, lens and palette rather than contradicting them.
- When LoRAs are listed as attached to the repaint, keep every trigger word in the prompt: a listed LoRA supplies its style, so don't describe what it already supplies and never contradict it — set the scene, faces, light and palette around it.
- Write in English, under 220 words. No negative prompts, no render settings, no text or labels in the picture, no real people's names, no named artists or franchises.
Answer with JSON only: {"prompt": "...", "look_summary": "one paragraph of Look DNA: palette, light, materials, mood", "palette": ["#hex", "..."], "lighting": "key, fill and practical sources", "materials": "skin, fabric, surfaces, atmosphere", "ref_roles": [{"tag": "<Picture 2>", "role": "face | wardrobe | environment | prop | light_palette | style", "subject": "who or what"}], "warnings": ["any reference that fights the film lookbook"]}`
const REFINE_SCHEMA = {
  type: 'object',
  properties: {
    prompt: { type: 'string' },
    look_summary: { type: 'string' },
    palette: { type: 'array', items: { type: 'string' } },
    lighting: { type: 'string' },
    materials: { type: 'string' },
    ref_roles: { type: 'array', items: { type: 'object', properties: { tag: { type: 'string' }, role: { type: 'string', enum: PICTURE_ROLES.map(([id]) => id) }, subject: { type: 'string' } }, required: ['tag', 'role'] } },
    warnings: { type: 'array', items: { type: 'string' } }
  },
  required: ['prompt']
}
const VARIANTS_SCHEMA = {
  type: 'object',
  properties: { variants: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', properties: { label: { type: 'string' }, prompt: { type: 'string' } }, required: ['label', 'prompt'] } } },
  required: ['variants']
}
const PROMPT_HISTORY_MAX = 20

// The beat's starting prompt: the viewport frame owns composition, the words own the look. The user edits and
// refines it from here; it is saved per beat, so their version always wins over this default.
export function lookdevPrompt(film, scene, shot, beat) {
  const camera = typeof beat.camera === 'string' && beat.camera ? beat.camera : shot.camera || ''
  const secondary = beat.secondary_motion || shot.secondary_motion
  const look = [film.look?.notes, film.look?.lookbook?.words].filter(Boolean).join(' ')
  return [
    '<Picture 1> is a grey 3D previz frame rendered in Blender: keep its exact composition, camera angle, framing, character positions and staging. Do not copy its grey materials or viewport appearance.',
    `Repaint it as one thoroughly photorealistic film frame, indistinguishable from a photograph shot on a real cinema camera${look ? ` — ${look}` : ''}.`,
    'Photoreal people: natural skin with visible pores, fine texture and subsurface softness, moisture and catchlights in the eyes, individual hair strands. Photoreal place: worn tactile materials and fabric weave, practical light sources with natural falloff, gentle depth of field, fine 35mm film grain.',
    `${scene.heading || scene.location || 'The scene'}.`,
    beat.action || shot.action || 'The approved moment.',
    camera ? `Camera: ${camera}.` : null,
    beat.expression || beat.performance || shot.intent?.emotion?.end || '',
    secondary ? `Physical response: ${Object.values(secondary).filter((v) => typeof v === 'string').join('; ')}.` : null,
    'Final character faces, wardrobe, environment materials, lighting and colour palette. Everything reads as photographed reality — nothing drawn, painted or computer-made. No text, no labels, no markers, no watermark.'
  ].filter(Boolean).join(' ')
}

export class LookDev {
  constructor({ films, images, onChange = () => {}, pollMs = 1000, writer = null, dataDir = null, harness = null, loraLibrary = null, lookbookFn = null }) {
    this.films = films
    this.images = images
    this.onChange = onChange
    this.pollMs = pollMs
    this.writer = writer || { jpegOf, localChat, localWriterModel, contactSheetOf }
    this.harness = harness || { isHarness, harnessJson }
    this.loraLibrary = loraLibrary || (() => [])
    this.lookbookFn = lookbookFn || makeLookbook
    this.dataDir = dataDir
    this.externalFile = dataDir ? path.join(dataDir, 'lookdev-external.json') : null
    this._externalMem = { projects: [] }
    this._familyLimits = new Map()
    this.running = new Map() // filmId -> { beatId, cancel, currentImageId }
  }

  // ---------- external projects (standalone image/video look-dev outside any film) ----------
  _readExternal() {
    if (!this.externalFile) return this._externalMem
    try {
      const d = JSON.parse(fs.readFileSync(this.externalFile, 'utf8'))
      return { projects: Array.isArray(d.projects) ? d.projects : [] }
    } catch {
      return { projects: [] }
    }
  }

  _writeExternal(data) {
    if (!this.externalFile) {
      this._externalMem = data
      return
    }
    fs.mkdirSync(path.dirname(this.externalFile), { recursive: true })
    const tmp = `${this.externalFile}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, this.externalFile)
  }

  _isExternal(filmId) {
    return String(filmId || '').startsWith('ext_')
  }

  _getFilm(filmId) {
    if (!this._isExternal(filmId)) return this.films().get(filmId)
    const p = this._readExternal().projects.find((x) => x.id === filmId)
    if (!p) throw new Error('No such external project.')
    return p
  }

  _patchFilm(filmId, fn) {
    if (!this._isExternal(filmId)) return this.films().patch(filmId, fn)
    const data = this._readExternal()
    const p = data.projects.find((x) => x.id === filmId)
    if (!p) throw new Error('No such external project.')
    const out = fn(p)
    p.updatedAt = now()
    this._writeExternal(data)
    return out
  }

  _fingerprintOf(film, row) {
    if (!film.external) return beatFingerprint(row.shot, row.beat)
    return beatFingerprint(
      { action: row.beat.action, seconds: 0 },
      { fromFrame: 0, toFrame: 0, action: row.beat.action, lighting: `${row.beat.source || ''}@${row.beat.sourceVideo?.at ?? ''}` }
    )
  }

  listExternal() {
    return this._readExternal().projects.map((p) => ({ id: p.id, name: p.name, count: (p.items || []).length, updatedAt: p.updatedAt || p.createdAt }))
  }

  createExternal(name) {
    const data = this._readExternal()
    const id = `ext_${crypto.randomUUID().slice(0, 8)}`
    const project = {
      id,
      external: true,
      name: String(name || '').trim() || 'External project',
      aspect: '16:9',
      look: { notes: '', lookbook: null },
      items: [],
      lookdev: { beats: {} },
      createdAt: now(),
      updatedAt: now()
    }
    data.projects.push(project)
    this._writeExternal(data)
    this.onChange(this.get(id))
    return { id, project: this.get(id) }
  }

  updateExternal(filmId, patch = {}) {
    this._patchFilm(filmId, (p) => {
      if (patch.name !== undefined) p.name = String(patch.name || '').trim() || p.name
      if (patch.aspect && ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].includes(patch.aspect)) p.aspect = patch.aspect
      if (patch.lookNotes !== undefined) {
        p.look ||= {}
        p.look.notes = String(patch.lookNotes || '').trim()
      }
      if (patch.lookbook !== undefined) {
        p.look ||= {}
        p.look.lookbook = patch.lookbook || null
      }
    })
    const view = this.get(filmId)
    this.onChange(view)
    return view
  }

  removeExternal(filmId) {
    const data = this._readExternal()
    data.projects = data.projects.filter((p) => p.id !== filmId)
    this._writeExternal(data)
    this.onChange({})
    return { removed: filmId }
  }

  async addExternalItem(filmId, { title = '', file = null, at = 0.1 } = {}) {
    const id = `item_${crypto.randomUUID().slice(0, 8)}`
    this._patchFilm(filmId, (p) => {
      p.items ||= []
      const label = String(title || '').trim() || `Look ${p.items.length + 1}`
      p.items.push({ id, title: label, sourceVideo: null, createdAt: now() })
      p.lookdev ||= { beats: {} }
      p.lookdev.beats[id] = { history: [], refs: [], loras: [] }
    })
    if (file) await this.setExternalGuide(filmId, id, { file, at })
    const view = this.get(filmId)
    this.onChange(view)
    return view
  }

  removeExternalItem(filmId, itemId) {
    this._patchFilm(filmId, (p) => {
      p.items = (p.items || []).filter((x) => x.id !== itemId)
      if (p.lookdev?.beats) delete p.lookdev.beats[itemId]
    })
    const view = this.get(filmId)
    this.onChange(view)
    return view
  }

  // Sets an external item's <Picture 1> from an image, or extracts a frame from a video at fraction `at` (0..1)
  // so an external clip can be look-developed frame by frame. Changing the guide stales earlier generations.
  async setExternalGuide(filmId, itemId, { file, at = 0.1 } = {}) {
    if (!file || !exists(file)) throw new Error(`No file at ${file}.`)
    const isVideo = /\.(mp4|mov|webm|mkv|m4v)$/i.test(file)
    if (!isVideo) {
      this._patchFilm(filmId, (p) => {
        const item = (p.items || []).find((x) => x.id === itemId)
        if (!item) throw new Error('No such look-dev item.')
        item.sourceVideo = null
      })
      return this.setSource(filmId, itemId, file)
    }
    const frac = Math.max(0, Math.min(1, Number(at) || 0))
    const root = this.dataDir || path.join(os.tmpdir(), 'iv-lookdev-external')
    const dir = path.join(root, 'lookdev-external', filmId)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, `${itemId}-${Math.round(frac * 1000)}.jpg`)
    if (!exists(out)) {
      const data = await this.writer.jpegOf({ file, at: frac })
      fs.writeFileSync(out, Buffer.from(data, 'base64'))
    }
    this._patchFilm(filmId, (p) => {
      const item = (p.items || []).find((x) => x.id === itemId)
      if (!item) throw new Error('No such look-dev item.')
      item.sourceVideo = { file, at: frac }
    })
    return this.setSource(filmId, itemId, out)
  }

  // The header defaults to MiniMax H3 Image; `families` lists every ready image model so a beat (or an external
  // board) can pick another model and checkpoint.
  async status() {
    const st = await this.images().status()
    const fam = (st.families || []).find((f) => f.id === 'h3image')
    for (const f of st.families || []) this._familyLimits.set(f.id, { maxRefs: f.maxRefs || 6, label: f.label || f.id })
    const families = (st.families || [])
      .filter((f) => f.ready)
      .map((f) => ({
        id: f.id,
        label: f.label,
        models: f.models || [],
        edit: !!f.edit,
        editNote: f.editNote || null,
        maxRefs: f.maxRefs || 6,
        sizes: f.sizes || [0.5, 1, 1.5, 2, 4],
        defaultMp: f.defaultMp || (f.sizes?.includes(1) ? 1 : f.sizes?.[0] || 1),
        steps: f.steps ?? null,
        cfg: f.cfg ?? null,
        tips: f.tips || null,
        noNegative: f.noNegative !== false
      }))
    if (!fam) return { ready: false, missing: ['MiniMax H3 Image (this ComfyUI doesn’t list it)'], models: [], sizes: [4, 8, 16], maxRefs: 16, families }
    return { ready: !!fam.ready && !!fam.edit, missing: fam.missing || [], models: fam.models || [], sizes: fam.sizes || [4, 8, 16], defaultMp: fam.defaultMp || 4, maxRefs: fam.maxRefs || 16, editNote: fam.edit ? null : fam.editNote, tips: fam.tips || null, families }
  }

  record(film, beatId) {
    return film.lookdev?.beats?.[beatId] || null
  }

  beatView(film, row) {
    const record = this.record(film, row.beat.id)
    const fingerprint = this._fingerprintOf(film, row)
    const current = record && record.sourceFingerprint === fingerprint
    const history = (record?.history || []).map((item) => ({ ...item, exists: exists(item.file), current: item.sourceFingerprint === fingerprint }))
    const approvedItem = record?.approved != null ? history[record.approved] : null
    const running = this.running.get(film.id)
    const storyboard = film.storyboard?.images?.[row.beat.id]
    return {
      sceneId: row.scene.id,
      shotId: row.shot.id,
      beatId: row.beat.id,
      external: !!film.external,
      title: row.beat.action || '',
      from: row.beat.fromFrame / 24,
      to: row.beat.toFrame / 24,
      action: row.beat.action || row.shot.action || '',
      camera: typeof row.beat.camera === 'string' ? row.beat.camera : row.shot.camera || '',
      source: exists(record?.source) ? record.source : null,
      sourceVideo: row.beat.sourceVideo || null,
      storyboardImage: storyboard?.file && exists(storyboard.file) ? storyboard.file : null,
      prompt: record?.prompt ?? lookdevPrompt(film, row.scene, row.shot, row.beat),
      customPrompt: record?.prompt != null,
      cinema: record?.cinema || [],
      loras: record?.loras || [],
      refs: (record?.refs || []).filter(exists),
      refRoles: record?.refRoles || {},
      note: record?.note || '',
      lookDna: record?.lookDna || null,
      canUndo: !!record?.promptHistory?.length,
      mode: record?.mode === 'generate' ? 'generate' : 'edit',
      family: record?.family || 'h3image',
      model: record?.model || null,
      megapixels: record?.megapixels || (record?.family && record.family !== 'h3image' ? 1 : 4),
      count: record?.count || 2,
      seed: record?.seed ?? null,
      negative: record?.negative || '',
      steps: record?.steps ?? null,
      cfg: record?.cfg ?? null,
      aspect: film.aspect || '16:9',
      status: running?.beatId === row.beat.id ? 'generating' : !record?.history?.length ? (record?.status === 'error' ? 'error' : 'empty') : current ? 'ready' : 'stale',
      stale: !!record?.history?.length && !current,
      history,
      approved: record?.approved ?? null,
      approvedFile: approvedItem?.exists && current ? approvedItem.file : null,
      sentAt: record?.sentAt || null,
      error: record?.error || null
    }
  }

  // A shot's five steps, done only when every beat in the shot has them: what the timeline chips show.
  shotSteps(film, scene, shot, beats) {
    const views = beats.map((row) => this.beatView(film, row))
    const all = (fn) => views.length > 0 && views.every(fn)
    const done = {
      prompt: !!(String(shot.prompt || '').trim() || String(shot.action || '').trim()),
      frame: all((b) => !!b.source),
      generated: all((b) => b.history.length > 0 && !b.stale),
      approved: all((b) => b.approved != null && !b.stale),
      sent: all((b) => !!b.sentAt && !b.stale)
    }
    return STEPS.map(([id, label]) => ({ id, label, done: done[id] }))
  }

  get(filmId) {
    const film = this._getFilm(filmId)
    const running = this.running.get(filmId) || null
    if (film.external) {
      const beats = (film.items || []).map((item) => this.beatView(film, this.rowOf(film, item.id)))
      return {
        filmId,
        external: true,
        name: film.name,
        aspect: film.aspect || '16:9',
        lookNotes: film.look?.notes || '',
        lookbook: film.look?.lookbook || null,
        running: running?.beatId || null,
        acts: [{ id: 'external', title: film.name, scenes: [{ sceneId: 'external', heading: film.name, shots: [{ shotId: 'external', action: '', seconds: 0, video: 'draft', steps: [], beats }] }] }]
      }
    }
    const rows = shotBeats(film)
    const acts = (film.acts || []).map((act) => ({
      id: act.id,
      title: act.title,
      scenes: (film.scenes || [])
        .filter((sc) => sc.actId === act.id)
        .map((scene) => ({
          sceneId: scene.id,
          heading: scene.heading || scene.location || scene.id,
          shots: (scene.shots || []).map((shot) => {
            const shotRows = rows.filter((row) => row.shot.id === shot.id)
            // where the shot's video stands (takes, the finished upscale), for the progress dashboard
            let video = 'draft'
            try {
              video = this.films().shotState(shot).status
            } catch { /* no jobs yet */ }
            return {
              shotId: shot.id,
              action: shot.action || '',
              seconds: shot.seconds,
              video,
              steps: this.shotSteps(film, scene, shot, shotRows),
              beats: shotRows.map((row) => this.beatView(film, row))
            }
          })
        }))
    }))
    return { filmId, running: running?.beatId || null, acts }
  }

  patchBeat(filmId, beatId, fn) {
    this._patchFilm(filmId, (film) => {
      film.lookdev ||= { beats: {} }
      const record = (film.lookdev.beats[beatId] ||= { history: [], refs: [], loras: [] })
      fn(record, film)
    })
    const view = this.get(filmId)
    this.onChange(view)
    return view
  }

  rowOf(film, beatId) {
    if (film.external) {
      const item = (film.items || []).find((x) => x.id === beatId)
      if (!item) throw new Error('No such look-dev item.')
      const rec = this.record(film, beatId)
      return {
        scene: { id: 'external', heading: item.title || film.name, location: '' },
        shot: { id: 'external', action: item.title, camera: '', seconds: 0 },
        beat: { id: item.id, fromFrame: 0, toFrame: 0, action: item.title, camera: '', source: rec?.source || null, sourceVideo: item.sourceVideo || null }
      }
    }
    const row = shotBeats(film).find((r) => r.beat.id === beatId)
    if (!row) throw new Error('No such beat.')
    return row
  }

  // The frame the user rendered in Blender and uploaded for this beat (<Picture 1>). null clears it.
  setSource(filmId, beatId, file) {
    if (file && !exists(file)) throw new Error(`No picture at ${file}.`)
    return this.patchBeat(filmId, beatId, (record) => {
      if (record.source !== (file || null)) record.sentAt = null
      record.source = file || null
    })
  }

  // The beat's Create → Image settings: prompt, LoRAs, size, count, seed.
  updateBeat(filmId, beatId, patch = {}) {
    if (patch.title !== undefined && this._isExternal(filmId)) {
      this._patchFilm(filmId, (p) => {
        const item = (p.items || []).find((x) => x.id === beatId)
        if (item) item.title = String(patch.title || '').trim() || item.title
      })
    }
    if (patch.aspect !== undefined && this._isExternal(filmId)) {
      this._patchFilm(filmId, (p) => {
        if (['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].includes(patch.aspect)) p.aspect = patch.aspect
      })
    }
    return this.patchBeat(filmId, beatId, (record) => {
      if (patch.mode !== undefined && ['edit', 'generate'].includes(patch.mode)) record.mode = patch.mode
      if (patch.family !== undefined && patch.family) {
        if (record.family !== patch.family) {
          record.family = patch.family
          record.model = null
          record.megapixels = null
          record.loras = []
          record.negative = ''
        }
      }
      if (patch.model !== undefined) record.model = patch.model || null
      if (patch.prompt !== undefined) record.prompt = String(patch.prompt ?? '').trim() || null
      if (patch.loras !== undefined) record.loras = (patch.loras || []).filter((l) => l?.name).map((l) => ({ name: l.name, strength: Number(l.strength ?? 1) }))
      if (patch.cinema !== undefined) record.cinema = (patch.cinema || []).map((c) => ({ id: c.id, label: c.label, snippet: c.snippet })).filter((c) => c.id && c.snippet)
      if (patch.refRoles !== undefined) {
        record.refRoles = Object.fromEntries(Object.entries(patch.refRoles || {}).filter(([, v]) => PICTURE_ROLES.some(([id]) => id === v)))
      }
      if (patch.note !== undefined) record.note = String(patch.note ?? '').trim()
      if (patch.lookDna !== undefined) record.lookDna = patch.lookDna || null
      if (patch.megapixels !== undefined) record.megapixels = Number(patch.megapixels) || 4
      if (patch.count !== undefined) record.count = Math.max(1, Math.min(4, Math.round(Number(patch.count) || 1)))
      if (patch.seed !== undefined) record.seed = patch.seed === null || patch.seed === '' ? null : Math.floor(Number(patch.seed))
      if (patch.negative !== undefined) record.negative = String(patch.negative ?? '').trim()
      if (patch.steps !== undefined) record.steps = patch.steps === null || patch.steps === '' ? null : Math.max(1, Math.round(Number(patch.steps) || 0)) || null
      if (patch.cfg !== undefined) record.cfg = patch.cfg === null || patch.cfg === '' ? null : Math.max(0, Number(patch.cfg) || 0)
    })
  }

  // Extra reference pictures (faces, the location, an earlier generation): <Picture 2> onward (<Picture 1> in Generate).
  addRef(filmId, beatId, file) {
    if (!exists(file)) throw new Error(`No picture at ${file}.`)
    const rec = this.record(this._getFilm(filmId), beatId)
    const generating = rec?.mode === 'generate'
    const lim = this._familyLimits.get(rec?.family || 'h3image') || { maxRefs: MAX_REFS + 1, label: 'MiniMax H3 Image' }
    const cap = generating ? lim.maxRefs : lim.maxRefs - 1
    return this.patchBeat(filmId, beatId, (record) => {
      record.refs ||= []
      if (record.refs.includes(file)) return
      if (record.refs.length >= cap) {
        throw new Error(generating
          ? `${lim.label} takes up to ${lim.maxRefs} reference pictures.`
          : `${lim.label} takes up to ${lim.maxRefs} pictures, and the guide frame is always first.`)
      }
      record.refs.push(file)
    })
  }

  removeRef(filmId, beatId, file) {
    return this.patchBeat(filmId, beatId, (record) => {
      record.refs = (record.refs || []).filter((f) => f !== file)
    })
  }

  // Shared context for the LookDev writer: every attached picture (full frames first, then a contact sheet when
  // there are more than six), reference roles, director's note, film lookbook, structured Cinema setups and the
  // stacked H3 Image LoRAs with their trigger ledger.
  async _lookContext(film, row, view, { note = '', engine = 'local', previousFrame = null } = {}) {
    const generating = view.mode === 'generate'
    const all = generating ? view.refs : [view.source, ...view.refs]
    const maxFull = this.harness.isHarness(engine) ? 16 : 6
    const full = all.slice(0, maxFull)
    const imageObjs = []
    for (const [index, file] of full.entries()) {
      const data = await this.writer.jpegOf({ file }).catch(() => fs.readFileSync(file).toString('base64'))
      imageObjs.push({ name: `lookdev-${index + 1}.jpg`, data })
    }
    let contactNote = null
    if (all.length > full.length && this.writer.contactSheetOf) {
      const sheet = await this.writer.contactSheetOf(all.slice(full.length)).catch(() => null)
      if (sheet) {
        imageObjs.push({ name: 'lookdev-contact-sheet.jpg', data: sheet })
        contactNote = `The last image (lookdev-contact-sheet.jpg) is a 3-column contact sheet of <Picture ${full.length + 1}> to <Picture ${all.length}>, left to right, top to bottom.`
      }
    }
    if (previousFrame && exists(previousFrame) && this.harness.isHarness(engine)) {
      imageObjs.push({ name: 'lookdev-previous-beat.jpg', data: await this.writer.jpegOf({ file: previousFrame }) })
    }
    const lookbook = film.look?.lookbook?.fields || film.look?.fields || null
    const look = [film.look?.notes, film.look?.lookbook?.words, lookbook && Object.entries(lookbook).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('; ')].filter(Boolean).join(' ')
    const stack = collectLoraStack({ extraLoras: view.loras, loraLibrary: this.loraLibrary() })
    const ledger = buildTriggerLedger(stack)
    const loras = stack.length
      ? `LoRAs attached to this repaint (keep their trigger words in the prompt; each LoRA supplies its style — describe the scene, faces, light and palette around them, never against them): ${stack.map((l) => `${l.name} at strength ${l.strength}${l.triggers.length ? ` (required trigger: "${l.triggers.join('", "')}")` : ''}`).join(', ')}.`
      : null
    const roleOf = (i) => {
      if (!generating && i === 0) return '<Picture 1> is the grey 3D Blender (or blockout) frame for this beat: keep its exact composition, camera angle, framing and staging; never copy its grey viewport look.'
      const role = view.refRoles?.[view.refs[generating ? i : i - 1]] || 'auto'
      return `<Picture ${i + 1}>${role === 'auto' ? ' (auto: infer its job from what you see)' : ` (${role.replace(/_/g, ' ')})`}`
    }
    const cinema = view.cinema?.length ? `Chosen Cinematography setups (keep their wording intact): ${view.cinema.map((c) => c.snippet).join(' ')}` : null
    const directorNote = String(note || view.note || '').trim()
    const content = [
      `Scene: ${row.scene.heading || row.scene.location || 'the scene'}.`,
      `The moment (${view.from}s–${view.to}s of the shot): ${view.action || 'the approved moment.'}`,
      view.camera ? `Camera: ${view.camera}.` : null,
      look ? `${film.external ? 'The project’s look' : 'The film’s look'}: ${look}.` : null,
      cinema,
      loras,
      directorNote ? `The director's note (follow it without contradicting the pictures): ${directorNote}` : null,
      all.length ? `The pictures, in order (${all.length} total):\n${all.map((_, i) => `- ${roleOf(i)}`).join('\n')}` : 'No pictures attached: write a complete standalone image prompt from the words above.',
      contactNote,
      previousFrame && exists(previousFrame) ? 'The final image (lookdev-previous-beat.jpg) is the previously approved beat in this shot: match its face, wardrobe, palette, light and grain.' : null,
      view.prompt ? `The current draft prompt (improve it; keep every concrete fact and trigger word):\n${view.prompt}` : null,
      'Write the improved prompt and the Look DNA.'
    ].filter(Boolean).join('\n\n')
    return { content, imageObjs, ledger, all }
  }

  _saveRefined(filmId, beatId, out, beforePrompt, why) {
    let prompt = String(out?.prompt || '').trim()
    if (!prompt) throw new Error('The writer gave no prompt back. Try again.')
    const record = this.record(this._getFilm(filmId), beatId) || {}
    const generating = record.mode === 'generate'
    const stack = collectLoraStack({ extraLoras: record.loras || [], loraLibrary: this.loraLibrary() })
    prompt = applyTriggerLedger(prompt, buildTriggerLedger(stack)).prompt
    if (!generating && !/<Picture 1>/i.test(prompt)) {
      prompt = `<Picture 1> keeps its exact composition, camera angle, framing, character positions and staging; do not copy its grey viewport materials or flat viewport light. ${prompt}`
    }
    if (record.cinema?.length) prompt = withSetups(prompt, record.cinema)
    const lookDna = out.look_summary
      ? { summary: String(out.look_summary).trim(), palette: (out.palette || []).slice(0, 6), lighting: String(out.lighting || '').trim(), materials: String(out.materials || '').trim(), updatedAt: now() }
      : null
    this.patchBeat(filmId, beatId, (rec) => {
      if (beforePrompt && beforePrompt !== prompt) {
        rec.promptHistory = [{ prompt: beforePrompt, why, at: now() }, ...(rec.promptHistory || [])].slice(0, PROMPT_HISTORY_MAX)
      }
      rec.prompt = prompt
      if (lookDna) rec.lookDna = lookDna
      if (Array.isArray(out.ref_roles)) {
        const refs = rec.refs || []
        const offset = generating ? 1 : 2
        rec.refRoles = { ...(rec.refRoles || {}) }
        for (const r of out.ref_roles) {
          const idx = Number(String(r.tag || '').match(/(\d+)/)?.[1]) - offset
          if (idx >= 0 && refs[idx] && (!rec.refRoles[refs[idx]] || rec.refRoles[refs[idx]] === 'auto')) rec.refRoles[refs[idx]] = r.role
        }
      }
    })
    const postWarnings = []
    const picCount = (record.refs?.length || 0) + (generating ? 0 : 1)
    for (let k = 1; k <= picCount; k++) {
      if (!new RegExp(`<Picture ${k}>`, 'i').test(prompt)) postWarnings.push(`<Picture ${k}> is attached but the prompt doesn't name it.`)
    }
    if (!generating && /\b(?:3d render|cgi render|viewport|clay|grey mannequin|gray mannequin|low[- ]poly|wireframe)\b/i.test(prompt)) {
      postWarnings.push('The prompt mentions 3D/clay/viewport words — H3 Image may draw them instead of a photoreal frame.')
    }
    const negs = prompt.replace(/\bno (?:text|labels|markers|watermark)\b/gi, '').match(/\b(?:no|without|avoid)\s+[a-z][a-z -]{2,30}/gi)
    if (negs?.length) postWarnings.push(`Image models show the nouns you name — prefer positive wording over "${negs[0].trim()}".`)
    return { prompt, lookDna, warnings: [...(Array.isArray(out.warnings) ? out.warnings.filter(Boolean).map(String) : []), ...postWarnings] }
  }

  // The writer from Settings → Prompt writer looks at the beat's pictures (the Blender frame first, then the
  // references) and rewrites the prompt for a more realistic frame. When the chosen writer is an agent harness
  // (Hermes, Claude, ChatGPT) the agent itself sees the pictures as files; the local/OpenAI-compatible writer
  // sees them as images on the chat. The previous prompt is kept on promptHistory so Undo restores it.
  async refinePrompt(filmId, beatId, { engine = 'local', model, note = '', why = 'Hermes refine' } = {}) {
    const film = this._getFilm(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    if (view.mode !== 'generate' && !view.source) throw new Error('Upload the beat’s Blender frame first, so the writer has something to look at.')
    const prev = this._previousApproved(film, row)
    const { content, imageObjs, all } = await this._lookContext(film, row, view, { note, engine, previousFrame: prev })
    const system = view.mode === 'generate'
      ? HERMES_SYSTEM.replace('You turn a grey 3D Blender frame into the prompt for MiniMax H3 Image, a photorealistic image editor, so it repaints the frame as a finished film frame that reads as a real photograph — actual people in an actual place, never a rendering, an illustration or a painting.', 'You write a complete image-generation prompt for the chosen image model, so it creates a finished film frame from the description and any attached reference pictures — a real photograph, fully photorealistic: natural skin with pores and texture, real light, tactile materials, film grain.')
        .replace('- The first picture is a grey 3D previz frame: the prompt must keep its exact composition, camera angle, framing, character positions and staging, and must say not to copy its grey materials, flat light or viewport look. Call the pictures <Picture 1>, <Picture 2> in the order given.', '- Describe the whole frame concretely (subject, setting, composition, light, colour, texture). If reference pictures are attached, call them <Picture 1>, <Picture 2> in the order given and say what to take from each.')
      : HERMES_SYSTEM
    let out = null
    let meta = null
    if (this.harness.isHarness(engine)) {
      out = await this.harness.harnessJson({ engine, model, system, user: content, schema: REFINE_SCHEMA, images: imageObjs, onMeta: (m) => (meta = m) })
    } else {
      const { name } = await this.writer.localWriterModel(model, { needsEyes: 'look at the beat’s pictures' })
      out = await this.writer.localChat({ model: name, system, messages: [{ role: 'user', content, images: imageObjs.map((im) => im.data) }], schema: REFINE_SCHEMA, temperature: 0.5, ctx: 16384, maxTokens: 2000 })
    }
    const saved = this._saveRefined(filmId, beatId, out, view.prompt, why)
    const visionWarning = meta && all.length > 0 && !meta.seesPictures
      ? 'Hermes’s selected model did not accept the pictures, so it wrote from the scene brief alone. Choose a vision-capable model in Hermes (hermes model) to have it look at your frames.'
      : null
    return { ...saved, engine, visionWarning }
  }

  _previousApproved(film, row) {
    const rows = film.external
      ? (film.items || []).map((x) => ({ scene: { id: 'external' }, shot: { id: 'external' }, beat: { id: x.id, fromFrame: 0, toFrame: 0, action: x.title, camera: '', source: this.record(film, x.id)?.source || null, sourceVideo: x.sourceVideo || null } }))
      : shotBeats(film)
    const idx = rows.findIndex((r) => r.beat.id === row.beat.id)
    for (let i = idx - 1; i >= 0; i--) {
      if (rows[i].shot.id !== row.shot.id) break
      const v = this.beatView(film, rows[i])
      if (v.approvedFile) return v.approvedFile
    }
    return null
  }

  undoPrompt(filmId, beatId) {
    return this.patchBeat(filmId, beatId, (record) => {
      const hist = record.promptHistory || []
      if (!hist.length) throw new Error('No earlier prompt to go back to.')
      const [last, ...rest] = hist
      record.promptHistory = rest
      record.prompt = last.prompt
    })
  }

  async promptVariants(filmId, beatId, { engine = 'local', model, note = '' } = {}) {
    const film = this._getFilm(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    if (view.mode !== 'generate' && !view.source) throw new Error('Upload the beat’s Blender frame first.')
    const { content, imageObjs } = await this._lookContext(film, row, view, { note, engine })
    const system = `${HERMES_SYSTEM}\nInstead of one prompt, answer with exactly three variants of the prompt in "variants": [{"label":"Faithful to previz","prompt":"..."},{"label":"Cinematic light","prompt":"..."},{"label":"Texture & lens","prompt":"..."}]. Same composition lock, subjects, references and trigger words in all three.`
    let out
    if (this.harness.isHarness(engine)) out = await this.harness.harnessJson({ engine, model, system, user: content, schema: VARIANTS_SCHEMA, images: imageObjs })
    else {
      const { name } = await this.writer.localWriterModel(model, { needsEyes: 'look at the beat’s pictures' })
      out = await this.writer.localChat({ model: name, system, messages: [{ role: 'user', content, images: imageObjs.map((im) => im.data) }], schema: VARIANTS_SCHEMA, temperature: 0.7, ctx: 16384, maxTokens: 3000 })
    }
    const stack = collectLoraStack({ extraLoras: view.loras, loraLibrary: this.loraLibrary() })
    const ledger = buildTriggerLedger(stack)
    const variants = (out?.variants || []).slice(0, 3).map((v, i) => ({
      label: String(v.label || ['Faithful to previz', 'Cinematic light', 'Texture & lens'][i]).trim(),
      prompt: applyTriggerLedger(String(v.prompt || '').trim(), ledger).prompt
    })).filter((v) => v.prompt)
    if (!variants.length) throw new Error('The writer gave no variants back. Try again.')
    return { variants, engine }
  }

  // Quick image-prompt craft tools under Step 2: apply the director's note to the current draft, Tighten,
  // Enrich, or Distill — keeping every <Picture N> label, LoRA trigger and Cinema phrase intact.
  async craftPrompt(filmId, beatId, { tool = 'note', note = '', engine = 'local', model } = {}) {
    const film = this._getFilm(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    const prompt = String(view.prompt || '').trim()
    if (!prompt) throw new Error('Write the prompt first.')
    const tasks = {
      tighten: 'Shorten this image prompt by about a third. Cut repetition and weak modifiers first; keep every concrete visual fact, material, light cue and reference label.',
      enrich: 'Deepen this image prompt with specific, photographable detail: light direction and quality, lens behaviour, surface texture, fabric weave, skin detail and atmosphere. Enrich, do not pad.',
      distill: 'Strip this image prompt to its strongest core in the fewest words that still carry every critical subject, composition, light and material fact.',
      note: note.trim()
        ? `Apply this director's note to the image prompt and change nothing else: "${note.trim()}".`
        : ''
    }
    const task = tasks[tool]
    if (!task) throw new Error('Write the director’s note first.')
    const { content, imageObjs } = await this._lookContext(film, row, view, { engine })
    const user = `${content}\n\nTASK: ${task}\n\nAnswer with JSON only: {"prompt": "the full edited image prompt", "warnings": []}. Keep every <Picture N> label and every LoRA trigger word exactly as written.`
    const system = `You edit image-generation prompts inside Techlit Studio. Make only the edit asked for; keep the subject, composition, place, light, style and every <Picture N> label and LoRA trigger word.`
    let out
    if (this.harness.isHarness(engine)) out = await this.harness.harnessJson({ engine, model, system, user, schema: REFINE_SCHEMA, images: imageObjs })
    else {
      const { name } = await this.writer.localWriterModel(model, { needsEyes: 'look at the beat’s pictures' })
      out = await this.writer.localChat({ model: name, system, messages: [{ role: 'user', content: user, images: imageObjs.map((im) => im.data) }], schema: REFINE_SCHEMA, temperature: 0.4, ctx: 16384, maxTokens: 2000 })
    }
    return { ...this._saveRefined(filmId, beatId, out, prompt, `craft: ${tool}`), engine }
  }

  // Turns a film, director or plain-words description into name-free look language for an external project.
  async externalLookbook(filmId, source, { engine = 'local', model } = {}) {
    if (!this._isExternal(filmId)) throw new Error('Lookbooks on external projects are made here; film lookbooks live in the film’s own setup.')
    const s = String(source || '').trim()
    if (!s) throw new Error('Name a look or describe it in a few words.')
    const book = await this.lookbookFn({ engine, model }, { source: s })
    return this.updateExternal(filmId, { lookbook: book })
  }

  // Copy an approved beat's Look DNA, Cinema setups, look LoRAs and shared references onto the other beats of its
  // shot (or scene), leaving each beat's own <Picture 1> and action untouched.
  lockLook(filmId, beatId, { scope = 'shot' } = {}) {
    const film = this._getFilm(filmId)
    const src = this.rowOf(film, beatId)
    const from = this.record(film, beatId) || {}
    const targets = film.external
      ? (film.items || []).filter((x) => x.id !== beatId).map((x) => ({ beat: { id: x.id } }))
      : shotBeats(film).filter((r) => r.beat.id !== beatId && (scope === 'scene' ? r.scene.id === src.scene.id : r.shot.id === src.shot.id))
    for (const t of targets) {
      this.patchBeat(filmId, t.beat.id, (rec) => {
        rec.cinema = (from.cinema || []).map((c) => ({ ...c }))
        rec.loras = (from.loras || []).map((l) => ({ ...l }))
        if (from.lookDna) rec.lookDna = { ...from.lookDna }
        rec.refs = [...new Set([...(rec.refs || []), ...(from.refs || [])])].filter((f) => f !== rec.source).slice(0, MAX_REFS)
        rec.refRoles = { ...(from.refRoles || {}), ...(rec.refRoles || {}) }
      })
    }
    return { updated: targets.length }
  }

  async briefBeats(filmId, beatIds, opts = {}) {
    const out = []
    for (const beatId of beatIds) {
      try {
        const r = await this.refinePrompt(filmId, beatId, { ...opts, why: 'Batch brief' })
        out.push({ beatId, ok: true, prompt: r.prompt })
      } catch (e) {
        out.push({ beatId, ok: false, error: e.message })
      }
      this.onChange(this.get(filmId))
    }
    return out
  }

  // The app's own 3D-blockout storyboard frame becomes the beat's <Picture 1>: the same guide role as an
  // uploaded Blender frame. The file is copied into the data folder so a later storyboard regenerate can't
  // take a frame the look work already stands on.
  useStoryboardFrame(filmId, beatId) {
    const film = this._getFilm(filmId)
    const file = film.storyboard?.images?.[beatId]?.file
    if (!file || !exists(file)) throw new Error('No storyboard frame for this beat yet — draw the storyboard first, or upload your Blender frame.')
    let source = file
    if (this.dataDir) {
      const dir = path.join(this.dataDir, 'lookdev')
      fs.mkdirSync(dir, { recursive: true })
      source = path.join(dir, `${filmId}-${beatId}${path.extname(file) || '.png'}`)
      fs.copyFileSync(file, source)
    }
    return this.setSource(filmId, beatId, source)
  }

  // One beat, one run: the chosen image model edits the guide frame (Edit mode) or generates a new frame from
  // words and references (Generate mode, external boards). Results append to the history; nothing is replaced.
  async generate(filmId, beatId) {
    if (this.running.has(filmId)) throw new Error('A beat is already generating in this film.')
    const film = this._getFilm(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    const st = await this.images().status()
    const fam = (st.families || []).find((f) => f.id === view.family) || (st.families || []).find((f) => f.id === 'h3image')
    if (!fam) throw new Error('MiniMax H3 Image (this ComfyUI doesn’t list it).')
    const mode = view.mode === 'generate' ? 'generate' : 'edit'
    if (!fam.ready) throw new Error(`${fam.label} isn't ready: ${(fam.missing || []).join('; ') || 'not set up'}.`)
    if (mode === 'edit' && !fam.edit) throw new Error(fam.editNote || `${fam.label} can't edit pictures. Pick Edit-capable model or switch to Generate.`)
    if (mode === 'edit' && !view.source) throw new Error('Upload the beat’s Blender frame first (or pick a guide image / switch to Generate mode).')
    const prompt = String(view.prompt || '').trim()
    if (!prompt) throw new Error('Write the prompt first.')
    const refs = mode === 'edit' ? [view.source, ...view.refs] : view.refs
    const maxRefs = fam.maxRefs || 16
    if (refs.length > maxRefs) throw new Error(`${fam.label} takes up to ${maxRefs} reference pictures.`)
    const model = view.model && fam.models.includes(view.model) ? view.model : fam.models[0]
    const run = { beatId, cancel: false, currentImageId: null }
    this.running.set(filmId, run)
    this.patchBeat(filmId, beatId, (record) => {
      record.status = 'generating'
      record.error = null
    })
    this._run(filmId, beatId, { mode, model, prompt, refs, view, run })
      .catch(() => {})
      .finally(() => {
        this.running.delete(filmId)
        this.onChange(this.get(filmId))
      })
    return this.get(filmId)
  }

  async _run(filmId, beatId, { mode, model, prompt, refs, view, run }) {
    try {
      const film = this._getFilm(filmId)
      const created = await this.images().create({ mode, model, prompt, negative: view.negative || undefined, steps: view.steps || undefined, cfg: view.cfg ?? undefined, aspect: film.aspect || '16:9', keepAspect: mode === 'edit', megapixels: view.megapixels, count: view.count, seed: view.seed, loras: view.loras, refs, name: `${film.name} ${beatId} look`, tag: `lookdev:${filmId}` })
      run.currentImageId = created.id
      let result = created
      while (!run.cancel && !['success', 'error', 'cancelled'].includes(result.status)) {
        await new Promise((resolve) => setTimeout(resolve, this.pollMs))
        result = await this.images().get(created.id)
      }
      if (run.cancel) {
        await this.images().cancel(created.id).catch(() => {})
        return
      }
      const files = (result.files || []).filter(exists)
      if (result.status !== 'success' || !files.length) throw new Error(result.error || 'The image model returned no picture.')
      const row = this.rowOf(this._getFilm(filmId), beatId)
      const fingerprint = this._fingerprintOf(this._getFilm(filmId), row)
      const items = files.map((file) => ({ file, sha256: sha256(file), imageId: created.id, model: result.model || model, prompt, seed: result.seed ?? created.seed ?? null, megapixels: view.megapixels, loras: view.loras, refs: mode === 'edit' ? refs.slice(1) : refs, source: mode === 'edit' ? view.source : null, sourceFingerprint: fingerprint, negative: view.negative || '', steps: view.steps ?? null, cfg: view.cfg ?? null, createdAt: now() }))
      this.patchBeat(filmId, beatId, (record) => {
        record.history = [...(record.history || []), ...items].slice(-HISTORY_MAX)
        record.approved = null
        record.sentAt = null
        record.status = 'ready'
        record.sourceFingerprint = fingerprint
        record.error = null
        record.finishedAt = now()
      })
    } catch (error) {
      this.patchBeat(filmId, beatId, (record) => {
        record.status = 'error'
        record.error = error.message
      })
    } finally {
      run.currentImageId = null
    }
  }

  approve(filmId, beatId, index) {
    return this.patchBeat(filmId, beatId, (record, film) => {
      const item = record.history?.[index]
      if (!item || !exists(item.file)) throw new Error('Generate images before approving one.')
      const row = this.rowOf(film, beatId)
      if (item.sourceFingerprint !== this._fingerprintOf(film, row)) throw new Error('This image is stale: the guide changed after it was made. Regenerate before approving.')
      record.approved = index
      record.sentAt = null
    })
  }

  async cancel(filmId) {
    const run = this.running.get(filmId)
    if (!run) return this.get(filmId)
    run.cancel = true
    if (run.currentImageId) await this.images().cancel(run.currentImageId).catch(() => {})
    return this.get(filmId)
  }

  // Send to video: the approved image becomes the shot's opening frame (the slot Create's frames mode and the
  // Ref2VA references read), and the beat is marked sent for the step timeline. External items return the file
  // directly so Create can open it as a first frame or reference.
  useImage(filmId, beatId) {
    let used = null
    this._patchFilm(filmId, (film) => {
      const record = film.lookdev?.beats?.[beatId]
      const row = this.rowOf(film, beatId)
      if (!record || !row) throw new Error('Generate and approve an image first.')
      const item = record.approved != null ? record.history?.[record.approved] : null
      if (!item || !exists(item.file)) throw new Error('Approve an image first.')
      if (item.sourceFingerprint !== this._fingerprintOf(film, row)) throw new Error('This image is stale: the guide changed after it was made. Regenerate before sending it to video.')
      record.sentAt = now()
      if (film.external) {
        used = { file: item.file, external: true, itemId: beatId }
        return
      }
      const { sh } = this.films().find(film, row.shot.id)
      if (sh.sketch && sh.sketch !== item.file) sh.sketchSet = sh.sketch
      sh.sketch = item.file
      sh.sketchStale = false
      used = { shotId: sh.id, file: item.file }
    })
    this.onChange(this.get(filmId))
    return used
  }
}
