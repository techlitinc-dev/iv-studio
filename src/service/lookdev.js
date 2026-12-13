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
import path from 'node:path'
import { beatFingerprint, shotBeats } from './storyOperations.js'
import { jpegOf, localChat, localWriterModel } from './prompter.js'
import { harnessJson, isHarness } from './harness.js'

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
const HERMES_SYSTEM = `You are Hermes, the look-development prompt writer inside Techlit Studio. You turn a grey 3D Blender frame into the prompt for MiniMax H3 Image, a photorealistic image editor, so it repaints the frame as a finished film frame.

HOW TO WRITE
- Look at the pictures closely and write what you actually see: who is in them (face, hair, age, build, wardrobe), the place, the light and the colours. Don't invent details that contradict them.
- The first picture is a grey 3D previz frame: the prompt must keep its exact composition, camera angle, framing, character positions and staging, and must say not to copy its grey materials, flat light or viewport look. Call the pictures <Picture 1>, <Picture 2> in the order given.
- Every picture after the first is a reference: name what to take from it (a face, wardrobe, the place, materials, the colour palette).
- Describe the finished frame, not instructions: one clear focus; where things are; the light and mood; the realism cues that suit this scene (skin texture, fabric weave, natural imperfections, depth of field, film grain, practical light sources).
- When LoRAs are listed as attached to the repaint, keep their trigger words in the prompt: a listed LoRA supplies its style, so don't describe what it already supplies and never contradict it — set the scene, faces, light and palette around it.
- Write in English, under 220 words. No negative prompts, no render settings, no text or labels in the picture, no real people's names, no named artists or franchises.
Answer with JSON only: {"prompt": "..."}`
const REFINE_SCHEMA = { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] }

// The beat's starting prompt: the viewport frame owns composition, the words own the look. The user edits and
// refines it from here; it is saved per beat, so their version always wins over this default.
export function lookdevPrompt(film, scene, shot, beat) {
  const camera = typeof beat.camera === 'string' && beat.camera ? beat.camera : shot.camera || ''
  const secondary = beat.secondary_motion || shot.secondary_motion
  const look = [film.look?.notes, film.look?.lookbook?.words].filter(Boolean).join(' ')
  return [
    '<Picture 1> is a grey 3D previz frame rendered in Blender: keep its exact composition, camera angle, framing, character positions and staging. Do not copy its grey materials or viewport appearance.',
    `Repaint it as one photorealistic film frame${look ? ` — ${look}` : ''}.`,
    `${scene.heading || scene.location || 'The scene'}.`,
    beat.action || shot.action || 'The approved moment.',
    camera ? `Camera: ${camera}.` : null,
    beat.expression || beat.performance || shot.intent?.emotion?.end || '',
    secondary ? `Physical response: ${Object.values(secondary).filter((v) => typeof v === 'string').join('; ')}.` : null,
    'Final character faces, wardrobe, environment materials, lighting and colour palette. No text, no labels, no markers, no watermark.'
  ].filter(Boolean).join(' ')
}

export class LookDev {
  constructor({ films, images, onChange = () => {}, pollMs = 1000, writer = null, dataDir = null, harness = null }) {
    this.films = films
    this.images = images
    this.onChange = onChange
    this.pollMs = pollMs
    this.writer = writer || { jpegOf, localChat, localWriterModel }
    this.harness = harness || { isHarness, harnessJson }
    this.dataDir = dataDir
    this.running = new Map() // filmId -> { beatId, cancel, currentImageId }
  }

  // MiniMax H3 Image only: its checkpoints, readiness and limits, for the page's header.
  async status() {
    const st = await this.images().status()
    const fam = (st.families || []).find((f) => f.id === 'h3image')
    if (!fam) return { ready: false, missing: ['MiniMax H3 Image (this ComfyUI doesn’t list it)'], models: [], sizes: [4, 8, 16], maxRefs: 16 }
    return { ready: !!fam.ready && !!fam.edit, missing: fam.missing || [], models: fam.models || [], sizes: fam.sizes || [4, 8, 16], defaultMp: fam.defaultMp || 4, maxRefs: fam.maxRefs || 16, editNote: fam.edit ? null : fam.editNote, tips: fam.tips || null }
  }

  record(film, beatId) {
    return film.lookdev?.beats?.[beatId] || null
  }

  beatView(film, row) {
    const record = this.record(film, row.beat.id)
    const fingerprint = beatFingerprint(row.shot, row.beat)
    const current = record && record.sourceFingerprint === fingerprint
    const history = (record?.history || []).map((item) => ({ ...item, exists: exists(item.file), current: item.sourceFingerprint === fingerprint }))
    const approvedItem = record?.approved != null ? history[record.approved] : null
    const running = this.running.get(film.id)
    const storyboard = film.storyboard?.images?.[row.beat.id]
    return {
      sceneId: row.scene.id,
      shotId: row.shot.id,
      beatId: row.beat.id,
      from: row.beat.fromFrame / 24,
      to: row.beat.toFrame / 24,
      action: row.beat.action || row.shot.action || '',
      camera: typeof row.beat.camera === 'string' ? row.beat.camera : row.shot.camera || '',
      source: exists(record?.source) ? record.source : null,
      storyboardImage: storyboard?.file && exists(storyboard.file) ? storyboard.file : null,
      prompt: record?.prompt ?? lookdevPrompt(film, row.scene, row.shot, row.beat),
      customPrompt: record?.prompt != null,
      cinema: record?.cinema || [],
      loras: record?.loras || [],
      refs: (record?.refs || []).filter(exists),
      megapixels: record?.megapixels || 4,
      count: record?.count || 2,
      seed: record?.seed ?? null,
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
    const film = this.films().get(filmId)
    const rows = shotBeats(film)
    const running = this.running.get(filmId) || null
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
    return this.films().patch(filmId, (film) => {
      film.lookdev ||= { beats: {} }
      const record = (film.lookdev.beats[beatId] ||= { history: [], refs: [], loras: [] })
      fn(record, film)
      return this.get(filmId)
    })
  }

  rowOf(film, beatId) {
    const row = shotBeats(film).find((r) => r.beat.id === beatId)
    if (!row) throw new Error('No such beat.')
    return row
  }

  // The frame the user rendered in Blender and uploaded for this beat (<Picture 1>). null clears it.
  setSource(filmId, beatId, file) {
    if (file && !exists(file)) throw new Error(`No picture at ${file}.`)
    return this.patchBeat(filmId, beatId, (record) => {
      record.source = file || null
    })
  }

  // The beat's Create → Image settings: prompt, LoRAs, size, count, seed.
  updateBeat(filmId, beatId, patch = {}) {
    return this.patchBeat(filmId, beatId, (record) => {
      if (patch.prompt !== undefined) record.prompt = String(patch.prompt ?? '').trim() || null
      if (patch.loras !== undefined) record.loras = (patch.loras || []).filter((l) => l?.name).map((l) => ({ name: l.name, strength: Number(l.strength ?? 1) }))
      if (patch.cinema !== undefined) record.cinema = (patch.cinema || []).map((c) => ({ id: c.id, label: c.label, snippet: c.snippet })).filter((c) => c.id && c.snippet)
      if (patch.megapixels !== undefined) record.megapixels = Number(patch.megapixels) || 4
      if (patch.count !== undefined) record.count = Math.max(1, Math.min(4, Math.round(Number(patch.count) || 1)))
      if (patch.seed !== undefined) record.seed = patch.seed === null || patch.seed === '' ? null : Math.floor(Number(patch.seed))
    })
  }

  // Extra reference pictures (faces, the location, an earlier generation): <Picture 2> onward.
  addRef(filmId, beatId, file) {
    if (!exists(file)) throw new Error(`No picture at ${file}.`)
    return this.patchBeat(filmId, beatId, (record) => {
      record.refs ||= []
      if (record.refs.includes(file)) return
      if (record.refs.length >= MAX_REFS) throw new Error(`MiniMax H3 Image takes up to ${MAX_REFS + 1} pictures, and the beat frame is always first.`)
      record.refs.push(file)
    })
  }

  removeRef(filmId, beatId, file) {
    return this.patchBeat(filmId, beatId, (record) => {
      record.refs = (record.refs || []).filter((f) => f !== file)
    })
  }

  // The writer from Settings → Prompt writer looks at the beat's pictures (the Blender frame first, then the
  // references) and rewrites the prompt for a more realistic frame. When the chosen writer is an agent harness
  // (Hermes, Claude, ChatGPT) the agent itself sees the pictures as files; the local/OpenAI-compatible writer
  // sees them as images on the chat. The rewritten prompt is saved on the beat; the person's own edits win from
  // there. LoRAs attached to the beat are named so the prompt keeps their trigger words and works with them.
  async refinePrompt(filmId, beatId, { engine = 'local', model } = {}) {
    const film = this.films().get(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    if (!view.source) throw new Error('Upload the beat’s Blender frame first, so the writer has something to look at.')
    const pictures = [view.source, ...view.refs].slice(0, 6)
    const imageObjs = []
    for (const [index, file] of pictures.entries()) imageObjs.push({ name: `lookdev-${index + 1}.jpg`, data: await this.writer.jpegOf({ file }) })
    const look = [film.look?.notes, film.look?.lookbook?.words].filter(Boolean).join(' ')
    const loras = view.loras?.length
      ? `LoRAs attached to this repaint (keep their trigger words in the prompt; each LoRA supplies its style — describe the scene, faces, light and palette around them, never against them): ${view.loras.map((l) => `${l.name} at strength ${l.strength}`).join(', ')}.`
      : null
    const content = [
      `Scene: ${row.scene.heading || row.scene.location || 'the scene'}.`,
      `The moment (${view.from}s–${view.to}s of the shot): ${view.action || 'the approved moment.'}`,
      view.camera ? `Camera: ${view.camera}.` : null,
      look ? `The film’s look: ${look}.` : null,
      loras,
      `The pictures, in order: <Picture 1> is the grey 3D Blender frame for this beat${pictures.length > 1 ? `; <Picture 2>${pictures.length > 2 ? ` to <Picture ${pictures.length}>` : ''} ${pictures.length > 2 ? 'are references' : 'is a reference'} (a face, wardrobe, the place or the style)` : ''}.`,
      view.prompt ? `The current draft prompt:\n${view.prompt}` : null,
      'Write the improved prompt.'
    ].filter(Boolean).join('\n')
    let out
    if (this.harness.isHarness(engine)) {
      out = await this.harness.harnessJson({ engine, model, system: HERMES_SYSTEM, user: content, schema: REFINE_SCHEMA, images: imageObjs })
    } else {
      const { name } = await this.writer.localWriterModel(model, { needsEyes: 'look at the beat’s pictures' })
      out = await this.writer.localChat({ model: name, system: HERMES_SYSTEM, messages: [{ role: 'user', content, images: imageObjs.map((im) => im.data) }], schema: REFINE_SCHEMA, temperature: 0.5, ctx: 16384, maxTokens: 2000 })
    }
    const prompt = String(out?.prompt || '').trim()
    if (!prompt) throw new Error('The writer gave no prompt back. Try again.')
    this.patchBeat(filmId, beatId, (record) => {
      record.prompt = prompt
    })
    return { prompt, engine }
  }

  // The app's own 3D-blockout storyboard frame becomes the beat's <Picture 1>: the same guide role as an
  // uploaded Blender frame. The file is copied into the data folder so a later storyboard regenerate can't
  // take a frame the look work already stands on.
  useStoryboardFrame(filmId, beatId) {
    const film = this.films().get(filmId)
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

  // One beat, one run: MiniMax H3 Image edits the uploaded frame with the beat's prompt, LoRAs and references.
  // The results append to the history; nothing earlier is replaced.
  async generate(filmId, beatId) {
    if (this.running.has(filmId)) throw new Error('A beat is already generating in this film.')
    const st = await this.status()
    if (!st.ready) throw new Error(`MiniMax H3 Image isn't ready: ${[...st.missing, st.editNote].filter(Boolean).join('; ')}.`)
    const film = this.films().get(filmId)
    const row = this.rowOf(film, beatId)
    const view = this.beatView(film, row)
    if (!view.source) throw new Error('Upload the beat’s Blender frame first.')
    const prompt = String(view.prompt || '').trim()
    if (!prompt) throw new Error('Write the prompt first.')
    const refs = [view.source, ...view.refs]
    const run = { beatId, cancel: false, currentImageId: null }
    this.running.set(filmId, run)
    this.patchBeat(filmId, beatId, (record) => {
      record.status = 'generating'
      record.error = null
    })
    this.onChange(this.get(filmId))
    this._run(filmId, beatId, { model: st.models[0], prompt, refs, view, run })
      .catch(() => {})
      .finally(() => {
        this.running.delete(filmId)
        this.onChange(this.get(filmId))
      })
    return this.get(filmId)
  }

  async _run(filmId, beatId, { model, prompt, refs, view, run }) {
    try {
      const film = this.films().get(filmId)
      const created = await this.images().create({ mode: 'edit', model, prompt, aspect: film.aspect || '16:9', keepAspect: true, megapixels: view.megapixels, count: view.count, seed: view.seed, loras: view.loras, refs, name: `${film.name} ${beatId} look`, tag: `lookdev:${filmId}` })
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
      const row = this.rowOf(this.films().get(filmId), beatId)
      const fingerprint = beatFingerprint(row.shot, row.beat)
      const items = files.map((file) => ({ file, sha256: sha256(file), imageId: created.id, model: result.model || model, prompt, seed: result.seed ?? created.seed ?? null, megapixels: view.megapixels, loras: view.loras, refs: refs.slice(1), source: view.source, sourceFingerprint: fingerprint, createdAt: now() }))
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
      if (item.sourceFingerprint !== beatFingerprint(row.shot, row.beat)) throw new Error('This image is stale: the beat changed after it was made. Regenerate before approving.')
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
  // Ref2VA references read), and the beat is marked sent for the step timeline.
  useImage(filmId, beatId) {
    let used = null
    this.films().patch(filmId, (film) => {
      const record = film.lookdev?.beats?.[beatId]
      const row = shotBeats(film).find((r) => r.beat.id === beatId)
      if (!record || !row) throw new Error('Generate and approve an image first.')
      const item = record.approved != null ? record.history?.[record.approved] : null
      if (!item || !exists(item.file)) throw new Error('Approve an image first.')
      if (item.sourceFingerprint !== beatFingerprint(row.shot, row.beat)) throw new Error('This image is stale: the beat changed after it was made. Regenerate before sending it to video.')
      const { sh } = this.films().find(film, row.shot.id)
      if (sh.sketch && sh.sketch !== item.file) sh.sketchSet = sh.sketch
      sh.sketch = item.file
      sh.sketchStale = false
      record.sentAt = now()
      used = { shotId: sh.id, file: item.file }
    })
    this.onChange(this.get(filmId))
    return used
  }
}
