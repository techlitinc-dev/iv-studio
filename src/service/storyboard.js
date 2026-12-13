import fs from 'node:fs'
import path from 'node:path'
import { beatFingerprint, normalizeBeats, shotBeats, FPS } from './storyOperations.js'

const now = () => new Date().toISOString()

// The look every beat image is drawn in. Bump it when the style words change meaningfully: images made with an
// older style read as stale, so they are regenerated instead of quietly exported to Blender.
export const STORYBOARD_STYLE = 4

// Each cast member's mannequin colour, fixed by their place in the cast: the same person is the same colour in
// every beat of the film, and two people in one frame are never the same colour.
const MANNEQUIN_COLORS = ['red', 'blue', 'green', 'amber', 'purple', 'teal', 'pink', 'orange']

// The cast's mannequin colours as data: the reference images draw each person in their colour, and the Blender
// scene builder (Hermes) gives each placeholder the same colour, so the 3D scene and the images always agree.
export const mannequinColors = (film) => (film?.cast || []).map((c, i) => ({ name: c.as || c.characterId, color: MANNEQUIN_COLORS[i % MANNEQUIN_COLORS.length], outfit: c.outfit || null }))

// The beat's reference image, as it will sit in Blender's VSE for the animator: a low-poly 3D previz render of
// mannequins on a basic-shapes set, not a finished frame. Everything in it comes from the same story contract
// the generator wrote (action, camera, performance, secondary motion, cast and wardrobe), so the picture and
// the shots never disagree; the style words only say how to draw it. The 3D-render framing comes first and
// last: photo-tuned image models drift realistic unless the CGI look dominates.
export function storyboardPrompt(film, scene, shot, beat) {
  const location = (film.locations || []).find((l) => l.name === scene.location || scene.heading?.includes(l.name))
  const people = (film.cast || []).map((c, i) => {
    const color = MANNEQUIN_COLORS[i % MANNEQUIN_COLORS.length]
    return `${c.as || c.characterId}, a ${color} mannequin${c.outfit ? ` wearing ${c.outfit}` : ''}`
  })
  const secondary = beat.secondary_motion || shot.secondary_motion
  return [
    'A low-poly 3D animation previz frame: a Blender viewport playblast of a rough animatic scene. Everything is visibly computer-generated 3D built from basic shapes — a low-poly set of plain geometric blocks with flat matte colours, and wooden-mannequin style 3D figures with simple smooth heads and jointed limbs, solid viewport shading with soft ambient occlusion.',
    `${shot.camera || 'Medium shot'}${beat.camera && typeof beat.camera === 'string' && beat.camera ? `, ${beat.camera}` : ''}.`,
    `The setting is basic 3D blockout geometry: ${scene.heading || scene.location || 'the approved scene'}${location?.description ? ` (${location.description})` : ''}, made of plain untextured shapes.`,
    people.length
      ? `The people are low-poly mannequins, never real humans: ${people.join('; ')}. Each mannequin keeps its own colour and hair shape so they are always told apart, in this image and in every other.`
      : 'Any people are low-poly mannequins, never real humans.',
    beat.action || shot.action || 'The approved moment.',
    beat.expression || beat.performance || shot.intent?.emotion?.end || '',
    secondary ? `Physical response: ${Object.values(secondary).filter((v) => typeof v === 'string').join('; ')}.` : null,
    'This is a rough low-poly blockout an animator will copy the staging from: detailed enough to read who is who and what happens, but unmistakably a computer 3D render of mannequins and basic shapes. Not a photograph, not a painting: no realistic skin or hair, no skin pores, no photographic light, no real-world textures, no film grain, no depth-of-field blur. One clear moment, no panel borders, no labels, no text, no timestamps, no watermark.'
  ].filter(Boolean).join(' ')
}

export function storyboardManifest(film, put = (file) => file, { local = false } = {}) {
  const board = film.storyboard || {}
  const records = board.images || {}
  const batches = [...new Set(Object.values(records).map((r) => r.model).filter(Boolean))]
  const manifest = {
    schemaVersion: 1,
    storyboardRevision: board.revision || 1,
    sourceStoryRevision: board.sourceStoryRevision || film.revision || 1,
    fps: 24,
    fpsBase: 1,
    aspect: film.aspect || '16:9',
    modelBatches: batches.map((model) => ({ model, preset: 'reference-draft' })),
    shots: shotBeats(film).reduce((shots, row) => {
      let shot = shots.find((s) => s.shotId === row.shot.id)
      if (!shot) {
        shot = { sceneId: row.scene.id, shotId: row.shot.id, startFrame: row.shotStart, endFrame: row.shotStart + Math.round(row.shot.seconds * 24), beats: [] }
        shots.push(shot)
      }
      const record = records[row.beat.id]
      const current = record && record.sourceFingerprint === beatFingerprint(row.shot, row.beat) && (record.style || 1) === STORYBOARD_STYLE
      // every current beat image travels to Blender — the VSE reference is exactly where drafts are judged.
      // Approval is carried as the status (approved / draft), not used as a gate.
      const hasImage = current && record.file && fs.existsSync(record.file)
      const approved = hasImage && (record.approved || board.approved)
      shot.beats.push({
        beatId: row.beat.id,
        fromFrame: row.fromFrame,
        toFrame: row.toFrame,
        image: hasImage ? put(record.file) : null,
        status: hasImage ? (approved ? 'approved' : 'draft') : record?.status === 'generating' ? 'generating' : 'stale',
        sha256: hasImage ? record.sha256 || null : null,
        imageRevision: record?.revision || 1,
        sourceFingerprint: beatFingerprint(row.shot, row.beat),
        action: row.beat.action || row.shot.action || '',
        camera: row.beat.camera || row.shot.camera || '',
        secondaryMotion: row.beat.secondary_motion || row.shot.secondary_motion || null,
        prompt: record?.prompt || storyboardPrompt(film, row.scene, row.shot, row.beat)
      })
      return shots
    }, [])
  }
  if (local) {
    let cursor = 0
    for (const shot of manifest.shots) {
      const first = shot.startFrame
      const duration = shot.endFrame - first
      for (const beat of shot.beats) {
        const from = beat.fromFrame - first
        const to = beat.toFrame - first
        beat.fromFrame = cursor + from
        beat.toFrame = cursor + to
      }
      shot.startFrame = cursor
      shot.endFrame = cursor + duration
      cursor += duration + 1
    }
  }
  return manifest
}

// A beat animatic's timing: every beat holds its image for exactly its own length (its frames at 24 fps), in
// story order, optionally scoped to one act, scene or shot. The image is the beat's current approved-style
// storyboard picture, else the shot's sketch, else nothing (a dark card carries the action's words).
export function beatAnimaticPlan(film, { actId = null, sceneId = null, shotId = null } = {}) {
  const records = film.storyboard?.images || {}
  let at = 0
  const rows = []
  for (const scene of film.scenes || []) {
    if (actId && scene.actId !== actId) continue
    if (sceneId && scene.id !== sceneId) continue
    for (const [i, shot] of (scene.shots || []).entries()) {
      if (shotId && shot.id !== shotId) continue
      for (const [j, beat] of normalizeBeats(shot).entries()) {
        const seconds = +(((beat.toFrame - beat.fromFrame) / FPS)).toFixed(2)
        const record = records[beat.id]
        const fresh = record && record.sourceFingerprint === beatFingerprint(shot, beat) && (record.style || 1) === STORYBOARD_STYLE
        const image = fresh && record.file && fs.existsSync(record.file) ? record.file : shot.sketch && !shot.sketchStale && fs.existsSync(shot.sketch) ? shot.sketch : null
        rows.push({
          beatId: beat.id,
          shotId: shot.id,
          sceneId: scene.id,
          scene: scene.heading || scene.location || scene.id,
          n: i + 1,
          beat: j + 1,
          at: +at.toFixed(2),
          seconds,
          image,
          line: shot.line ? `${shot.speaker ? `${String(shot.speaker).trim()}: ` : ''}${shot.line}` : '',
          action: beat.action || shot.action || ''
        })
        at += seconds
      }
    }
  }
  return rows
}

export class Storyboards {
  constructor({ films, images, edits = null, onChange = () => {}, pollMs = 1000 }) {
    this.films = films
    this.images = images
    this.edits = edits
    this.onChange = onChange
    this.pollMs = pollMs
    this.running = new Map()
  }

  models = () => this.images().status()

  get(filmId) {
    const film = this.films().get(filmId)
    const board = film.storyboard || { images: {}, approved: false }
    return {
      filmId,
      approved: !!board.approved,
      sourceStoryRevision: board.sourceStoryRevision || null,
      animatic: board.animatic || null,
      running: this.running.has(filmId),
      // the visual contract for the Blender scene builder: each character's placeholder colour (the same one
      // the reference images use), so the 3D scene and the storyboard always agree
      cast: mannequinColors(film),
      images: shotBeats(film).map((row) => {
        const record = board.images?.[row.beat.id] || null
        // current: the story didn't change AND the image was drawn in the current style; an older-style image
        // reads as stale so it is regenerated instead of exported to Blender as a realistic reference
        const current = record && record.sourceFingerprint === beatFingerprint(row.shot, row.beat) && (record.style || 1) === STORYBOARD_STYLE
        return {
          sceneId: row.scene.id,
          shotId: row.shot.id,
          beatId: row.beat.id,
          label: `${row.scene.heading || row.scene.id} · ${row.shot.action?.slice(0, 50) || row.shot.id} · beat ${row.beat.id}`,
          action: row.beat.action || row.shot.action || '',
          camera: row.beat.camera || row.shot.camera || '',
          fromFrame: row.fromFrame,
          toFrame: row.toFrame,
          from: row.beat.fromFrame / 24,
          to: row.beat.toFrame / 24,
          framing: row.beat.framing || null,
          secondaryMotion: row.beat.secondary_motion || row.shot.secondary_motion || null,
          // the prompt always comes from the current story and style; record.prompt stays on the record as
          // provenance of what a finished image was actually drawn with
          prompt: storyboardPrompt(film, row.scene, row.shot, row.beat),
          status: record?.status === 'generating' ? 'generating' : record?.file && current ? 'ready' : record?.status === 'error' && current ? 'error' : record ? 'stale' : 'missing',
          stale: !!record && !current,
          file: record?.file || null,
          model: record?.model || null,
          approved: !!record?.approved,
          error: record?.error || null
        }
      })
    }
  }

  finalize(filmId) {
    return this.films().patch(filmId, (film) => {
      film.storyboard = { ...(film.storyboard || {}), sourceStoryRevision: film.revision || 1, approved: false }
      return this.get(filmId)
    })
  }

  async generate(filmId, { model, beatIds = null, megapixels = 1, steps = null, via = null } = {}) {
    if (this.running.has(filmId)) throw new Error('Storyboard generation is already running for this film.')
    if (!model) throw new Error('Pick an image model first.')
    const view = this.get(filmId)
    const wanted = view.images.filter((item) => (!beatIds || beatIds.includes(item.beatId)) && (beatIds || ['missing', 'stale', 'error'].includes(item.status)))
    if (!wanted.length) return { started: false, ...view }
    const run = { cancel: false, currentImageId: null }
    this.running.set(filmId, run)
    this._run(filmId, wanted, { model, megapixels, steps, via, run }).catch(() => {}).finally(() => {
      this.running.delete(filmId)
      this.onChange(this.get(filmId))
    })
    return { started: true, count: wanted.length, ...this.get(filmId) }
  }

  async _run(filmId, wanted, { model, megapixels, steps, via, run }) {
    // via: 'runpod-h3' (the Story Builder's MiniMax H3 Image · RunPod pick) draws on the RunPod cloud; uncensored
    // mode routes there inside Images itself. Everything one run makes goes to the same place.
    const imgs = this.images().pick ? this.images().pick({ via }) : this.images()
    this.films().patch(filmId, (film) => {
      film.storyboard = { ...(film.storyboard || {}), approved: false, sourceStoryRevision: film.storyboard?.sourceStoryRevision || film.revision || 1 }
      for (const item of wanted) {
        film.storyboard.images ||= {}
        const old = film.storyboard.images[item.beatId] || {}
        film.storyboard.images[item.beatId] = { ...old, status: 'generating', model, prompt: item.prompt, error: null, approved: false, revision: (old.revision || 0) + 1 }
      }
    })
    this.onChange(this.get(filmId))
    for (const item of wanted) {
      if (run.cancel) break
      try {
        const film = this.films().get(filmId)
        const row = shotBeats(film).find((r) => r.beat.id === item.beatId)
        if (!row) continue
        const fingerprint = beatFingerprint(row.shot, row.beat)
        // the prompt is computed here, at the moment of drawing, from the current story and the current style
        // words — never taken from anything stored earlier
        const prompt = storyboardPrompt(film, row.scene, row.shot, row.beat)
        const created = await imgs.create({ model, prompt, aspect: film.aspect || '16:9', megapixels, steps, count: 1, name: `${film.name} ${row.shot.id} ${item.beatId}`, tag: `storyboard:${filmId}` })
        run.currentImageId = created.id
        let result = created
        while (!run.cancel && !['success', 'error', 'cancelled'].includes(result.status)) {
          await new Promise((resolve) => setTimeout(resolve, this.pollMs))
          result = await imgs.get(created.id)
        }
        if (run.cancel) {
          await imgs.cancel(created.id).catch(() => {})
          break
        }
        const file = result.files?.[0]
        if (result.status !== 'success' || !file) throw new Error(result.error || 'The image model returned no picture.')
        const sha256 = await import('node:crypto').then((crypto) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'))
        this.films().patch(filmId, (current) => {
          current.storyboard.images[item.beatId] = { ...current.storyboard.images[item.beatId], status: 'ready', file, imageId: created.id, model: result.model || model, prompt, style: STORYBOARD_STYLE, sourceFingerprint: fingerprint, sha256, approved: false, error: null, finishedAt: now() }
        })
      } catch (error) {
        this.films().patch(filmId, (current) => {
          current.storyboard.images[item.beatId] = { ...current.storyboard.images[item.beatId], status: 'error', error: error.message }
        })
      } finally {
        run.currentImageId = null
        this.onChange(this.get(filmId))
      }
    }
  }

  async cancel(filmId) {
    const run = this.running.get(filmId)
    if (!run) return this.get(filmId)
    run.cancel = true
    if (run.currentImageId) await this.images().cancel(run.currentImageId).catch(() => {})
    return this.get(filmId)
  }

  approve(filmId, { beatId = null, final = false } = {}) {
    return this.films().patch(filmId, (film) => {
      const board = film.storyboard || (film.storyboard = { images: {} })
      if (beatId) {
        const record = board.images?.[beatId]
        if (!record?.file || record.status !== 'ready') throw new Error('Generate this image before approving it.')
        const row = shotBeats(film).find((r) => r.beat.id === beatId)
        if (!row || record.sourceFingerprint !== beatFingerprint(row.shot, row.beat) || (record.style || 1) !== STORYBOARD_STYLE) throw new Error('This image is stale. Regenerate it before approving it.')
        record.approved = true
      }
      if (final) {
        const ready = this.get(filmId).images.filter((item) => item.status === 'ready')
        if (!ready.length) throw new Error('Generate at least one storyboard image before approving the storyboard.')
        for (const item of ready) board.images[item.beatId].approved = true
        board.approved = true
        board.revision = (board.revision || 0) + 1
      }
    })
  }

  useImage(filmId, beatId) {
    this.approve(filmId, { beatId })
    let used = null
    this.films().patch(filmId, (film) => {
      const { sh } = this.films().find(film, this.get(filmId).images.find((item) => item.beatId === beatId)?.shotId)
      const file = film.storyboard.images[beatId].file
      if (sh.sketch && sh.sketch !== file) sh.sketchSet = sh.sketch
      sh.sketch = file
      sh.sketchStale = false
      used = { shotId: sh.id, file }
    })
    return used
  }

  // The storyboard played as a film, beat by beat: every beat image held for exactly its own beat length, the
  // shot's line under it, a small shot.beat label in the corner. Scoped to a shot, scene, act or the whole
  // film. Saved as an MP4 in the app data's productions\animatics and kept on the board for the page to play.
  async animatic(filmId, scope = {}) {
    if (!this.edits?.ffmpeg) throw new Error('The animatic needs Techlit Studio on this PC.')
    const film = this.films().get(filmId)
    const plan = beatAnimaticPlan(film, scope)
    if (!plan.length) throw new Error('Nothing to play in this scope.')
    const [w, h] = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960] }[film.aspect] || [1280, 720]
    const dir = path.join(this.films().dir, 'animatics', `${filmId}-beats`)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    const font = String(this.edits.fontFile || '').replace(/\\/g, '/').replace(/:/g, '\\:')
    const esc = (file) => String(file).replace(/\\/g, '/').replace(/:/g, '\\:')
    const parts = []
    for (const [k, s] of plan.entries()) {
      const out = path.join(dir, `${String(k).padStart(3, '0')}.mp4`)
      // words on screen go through text files, so quotes and colons need no escaping
      const words = path.join(dir, `${k}.txt`)
      fs.writeFileSync(words, wrap(s.line || (s.image ? '' : s.action), Math.round(w / 26)))
      const label = path.join(dir, `${k}l.txt`)
      fs.writeFileSync(label, `${s.n}.${s.beat}`)
      const text = (file, size, y, box) => `drawtext=fontfile='${font}':textfile='${esc(file)}':fontsize=${size}:fontcolor=white:x=(w-text_w)/2:y=${y}:line_spacing=6${box ? ':box=1:boxcolor=black@0.55:boxborderw=14' : ''}`
      const picture = s.image ? ['-loop', '1', '-i', s.image] : ['-f', 'lavfi', '-i', `color=c=0x15171c:s=${w}x${h}:r=24`]
      const sound = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
      const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x15171c,${text(label, Math.round(h / 26), 'h/30', true).replace(':x=(w-text_w)/2', ':x=w/40')},${text(words, Math.round(h / (s.image ? 22 : 16)), s.image ? 'h-text_h-h/14' : '(h-text_h)/2', !!s.image)},format=yuv420p`
      await this.edits.run(['-y', ...picture, ...sound, '-filter_complex', `[0:v]${vf}[v];[1:a]aresample=48000,apad[a]`, '-map', '[v]', '-map', '[a]', '-t', String(s.seconds), '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ac', '2', '-ar', '48000', out])
      parts.push(out)
    }
    const list = path.join(dir, 'parts.txt')
    fs.writeFileSync(list, parts.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'))
    const file = path.join(this.films().dir, 'animatics', `${filmId}-beats.mp4`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    await this.edits.run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', file])
    fs.rmSync(dir, { recursive: true, force: true })
    const animatic = { file, seconds: +plan.reduce((n, s) => n + s.seconds, 0).toFixed(2), beats: plan.length, images: plan.filter((s) => s.image).length, scope: scope.shotId ? 'shot' : scope.sceneId ? 'scene' : scope.actId ? 'act' : 'film', at: now() }
    this.films().patch(filmId, (q) => {
      q.storyboard = { ...(q.storyboard || {}), animatic }
    })
    this.onChange(this.get(filmId))
    return animatic
  }
}

// Words broken into lines of about n characters, for text drawn on the animatic.
function wrap(text, n) {
  const lines = []
  let line = ''
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > n) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines.join('\n')
}
