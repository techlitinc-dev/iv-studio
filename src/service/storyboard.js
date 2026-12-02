import fs from 'node:fs'
import path from 'node:path'
import { beatFingerprint, normalizeBeats, shotBeats } from './storyOperations.js'

const now = () => new Date().toISOString()
const lookWords = (look = {}) => [look.notes, look.lookbook?.words, ...(look.setups || []).map((s) => s.snippet)].filter(Boolean).join(' ')

export function storyboardPrompt(film, scene, shot, beat) {
  const location = (film.locations || []).find((l) => l.name === scene.location || scene.heading?.includes(l.name))
  const secondary = beat.secondary_motion || shot.secondary_motion
  return [
    `A ${lookWords(film.look) || 'cinematic, naturalistic'} storyboard reference image.`,
    `${shot.camera || 'Medium shot'}, ${beat.camera && typeof beat.camera === 'string' ? beat.camera : ''}`.replace(/,\s*$/, '.'),
    `${scene.heading || scene.location || 'The approved scene'}${location?.description ? `: ${location.description}` : ''}.`,
    beat.action || shot.action || 'The approved moment.',
    beat.expression || beat.performance || shot.intent?.emotion?.end || '',
    secondary ? `Physical response: ${Object.values(secondary).filter((v) => typeof v === 'string').join('; ')}.` : '',
    'Preserve approved character identity, wardrobe, props, and spatial relationships. One clear moment, no panel borders, no labels, no text, no timestamps, no watermark.'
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
      const current = record && record.sourceFingerprint === beatFingerprint(row.shot, row.beat)
      const usable = current && record.file && fs.existsSync(record.file) && (record.approved || board.approved)
      shot.beats.push({
        beatId: row.beat.id,
        fromFrame: row.fromFrame,
        toFrame: row.toFrame,
        image: usable ? put(record.file) : null,
        status: usable ? 'approved' : current && record.file ? 'unapproved' : record?.status === 'generating' ? 'generating' : 'stale',
        sha256: usable ? record.sha256 || null : null,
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

export class Storyboards {
  constructor({ films, images, onChange = () => {}, pollMs = 1000 }) {
    this.films = films
    this.images = images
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
      running: this.running.has(filmId),
      images: shotBeats(film).map((row) => {
        const record = board.images?.[row.beat.id] || null
        const current = record && record.sourceFingerprint === beatFingerprint(row.shot, row.beat)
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
          prompt: record?.prompt || storyboardPrompt(film, row.scene, row.shot, row.beat),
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

  async generate(filmId, { model, beatIds = null, megapixels = 1, steps = null } = {}) {
    if (this.running.has(filmId)) throw new Error('Storyboard generation is already running for this film.')
    if (!model) throw new Error('Pick an image model first.')
    const view = this.get(filmId)
    const wanted = view.images.filter((item) => (!beatIds || beatIds.includes(item.beatId)) && (beatIds || ['missing', 'stale', 'error'].includes(item.status)))
    if (!wanted.length) return { started: false, ...view }
    const run = { cancel: false, currentImageId: null }
    this.running.set(filmId, run)
    this._run(filmId, wanted, { model, megapixels, steps, run }).catch(() => {}).finally(() => {
      this.running.delete(filmId)
      this.onChange(this.get(filmId))
    })
    return { started: true, count: wanted.length, ...this.get(filmId) }
  }

  async _run(filmId, wanted, { model, megapixels, steps, run }) {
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
        const created = await this.images().create({ model, prompt: item.prompt, aspect: film.aspect || '16:9', megapixels, steps, count: 1, name: `${film.name} ${row.shot.id} ${item.beatId}`, tag: `storyboard:${filmId}` })
        run.currentImageId = created.id
        let result = created
        while (!run.cancel && !['success', 'error', 'cancelled'].includes(result.status)) {
          await new Promise((resolve) => setTimeout(resolve, this.pollMs))
          result = await this.images().get(created.id)
        }
        if (run.cancel) {
          await this.images().cancel(created.id).catch(() => {})
          break
        }
        const file = result.files?.[0]
        if (result.status !== 'success' || !file) throw new Error(result.error || 'The image model returned no picture.')
        const sha256 = await import('node:crypto').then((crypto) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'))
        this.films().patch(filmId, (current) => {
          current.storyboard.images[item.beatId] = { ...current.storyboard.images[item.beatId], status: 'ready', file, imageId: created.id, model: result.model || model, sourceFingerprint: fingerprint, sha256, approved: false, error: null, finishedAt: now() }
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
        if (!row || record.sourceFingerprint !== beatFingerprint(row.shot, row.beat)) throw new Error('This image is stale. Regenerate it before approving it.')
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
}
