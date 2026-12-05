import { normalizeFraming } from './camera.js'

export const FPS = 24
export const BEAT_FIELDS = ['camera', 'action', 'dialogue', 'expression', 'lighting', 'sound', 'framing', 'eyeline', 'motion_principles', 'secondary_motion']

export function normalizeBeats(shot, { fps = FPS } = {}) {
  const frames = Math.max(1, Math.round((Number(shot?.seconds) || 5) * fps))
  const source = Array.isArray(shot?.beats) && shot.beats.length ? shot.beats : [{ from: 0, to: Number(shot?.seconds) || 5, action: shot?.action || '', camera: shot?.camera || '' }]
  let cursor = 0
  return source.slice(0, 5).map((beat, i) => {
    const from = Math.max(cursor, Math.min(frames - 1, Math.round((Number(beat?.from) || 0) * fps)))
    const to = Math.max(from + 1, Math.min(frames, Math.round((Number(beat?.to) || frames / fps) * fps)))
    cursor = to
    return { ...beat, id: beat.id || `beat_${shot.id}_${i + 1}`, fromFrame: from, toFrame: to }
  })
}

export function beatSeconds(beat, fps = FPS) {
  return { from: beat.fromFrame / fps, to: beat.toFrame / fps }
}

export function beatFingerprint(shot, beat) {
  const value = {
    shot: Object.fromEntries(['action', 'camera', 'seconds', 'characters', 'speaker', 'line', 'stage', 'intent', 'locks', 'motion_style'].map((k) => [k, shot?.[k] ?? null])),
    beat: Object.fromEntries(['fromFrame', 'toFrame', ...BEAT_FIELDS].map((k) => [k, beat?.[k] ?? null]))
  }
  const text = JSON.stringify(value)
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b ^ text.charCodeAt(i), 2246822519)
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`
}

export function shotBeats(film, { fps = FPS } = {}) {
  let cursor = 0
  const rows = []
  for (const scene of film.scenes || []) {
    for (const shot of scene.shots || []) {
      const frames = Math.max(1, Math.round((Number(shot.seconds) || 5) * fps))
      for (const beat of normalizeBeats(shot, { fps })) rows.push({ scene, shot, beat, shotStart: cursor, fromFrame: cursor + beat.fromFrame, toFrame: cursor + beat.toFrame })
      cursor += frames + 1
    }
  }
  return rows
}

function editBeat(shot, beatId, fn) {
  const beats = normalizeBeats(shot).map((beat) => ({ ...beat, ...beatSeconds(beat) }))
  const index = beats.findIndex((beat) => beat.id === beatId)
  if (index < 0) throw new Error(`No beat ${beatId}.`)
  const next = fn(beats, index)
  return next.map(({ fromFrame, toFrame, ...beat }) => beat)
}

export function applyStoryOperation(film, operation) {
  const op = operation || {}
  if (op.type === 'update_shot') {
    const scene = film.scenes.find((sc) => sc.id === op.sceneId)
    const shot = scene?.shots.find((sh) => sh.id === op.shotId)
    if (!shot) throw new Error(`No shot ${op.shotId}.`)
    const allowed = ['action', 'staging', 'camera', 'ends', 'characters', 'speaker', 'line', 'seconds', 'prompt', 'character', 'intent', 'locks', 'motion_style', 'beats']
    const looks = ['action', 'staging', 'camera'].some((key) => op.patch?.[key] !== undefined && JSON.stringify(op.patch[key]) !== JSON.stringify(shot[key] ?? null))
    if (looks && (shot.sketch || shot.sketchSet)) shot.sketchStale = true
    if (op.patch?.prompt !== undefined && op.patch.prompt !== shot.prompt) shot.history = [{ prompt: shot.prompt || '', why: 'edited', at: new Date().toISOString() }, ...(shot.history || [])].filter((item) => item.prompt).slice(0, 20)
    for (const key of allowed) if (op.patch?.[key] !== undefined) shot[key] = op.patch[key]
    if (op.patch?.line !== undefined || op.patch?.character !== undefined) shot.voiceLine = null
    shot.seconds = Math.min(15, Math.max(1, Number(shot.seconds) || 5))
    return film
  }
  if (op.type === 'duration') {
    const scene = film.scenes.find((sc) => sc.id === op.sceneId)
    const shot = scene?.shots.find((sh) => sh.id === op.shotId)
    if (!shot) throw new Error(`No shot ${op.shotId}.`)
    const seconds = Math.min(15, Math.max(1, Number(op.seconds) || shot.seconds || 5))
    const old = Number(shot.seconds) || 5
    const policy = op.policy || 'keep'
    const beats = normalizeBeats(shot).map((beat) => ({ ...beat, ...beatSeconds(beat) }))
    if (policy === 'scale') {
      const ratio = seconds / old
      shot.beats = beats.map((beat) => ({ ...beat, from: +(beat.from * ratio).toFixed(3), to: +(beat.to * ratio).toFixed(3) }))
    } else if (policy === 'ripple') {
      const boundary = Number(op.boundary)
      if (!Number.isFinite(boundary) || boundary < 0 || boundary > old) throw new Error('The ripple boundary is outside the shot.')
      const delta = seconds - old
      shot.beats = beats.map((beat) => ({ ...beat, from: beat.from >= boundary ? Math.max(0, beat.from + delta) : beat.from, to: beat.to >= boundary ? Math.max(0, beat.to + delta) : beat.to }))
    } else if (policy === 'keep') {
      shot.beats = beats.map((beat) => ({ ...beat, to: Math.min(seconds, beat.to), from: Math.min(seconds, beat.from) })).filter((beat) => beat.to > beat.from)
    } else if (policy === 'end') {
      shot.beats = beats.map((beat, index) => index === beats.length - 1 ? { ...beat, to: seconds } : beat)
    } else throw new Error('Duration policy is keep, ripple, scale, end, or split.')
    shot.seconds = seconds
    return film
  }
  const scene = film.scenes.find((sc) => sc.id === op.sceneId)
  const shot = scene?.shots.find((sh) => sh.id === op.shotId)
  if (!shot) throw new Error(`No shot ${op.shotId}.`)
  if (op.type === 'update_beat') {
    shot.beats = editBeat(shot, op.beatId, (beats, index) => {
      for (const key of BEAT_FIELDS) if (op.patch?.[key] !== undefined) {
        if (key === 'framing') {
          const framing = normalizeFraming(op.patch[key])
          if (framing) beats[index].framing = framing
          else if (!String(op.patch[key] ?? '').trim()) delete beats[index].framing
          else beats[index].framing = op.patch[key]
        } else {
          beats[index][key] = op.patch[key]
        }
      }
      return beats
    })
    return film
  }
  if (op.type === 'move_beat') {
    shot.beats = editBeat(shot, op.beatId, (beats, index) => {
      const to = Math.max(0, Math.min(beats.length - 1, index + Math.sign(op.direction || 0)))
      if (to !== index) {
        const current = beats[index]
        const other = beats[to]
        ;[current.from, other.from] = [other.from, current.from]
        ;[current.to, other.to] = [other.to, current.to]
      }
      return beats
    })
    return film
  }
  if (op.type === 'duplicate_beat') {
    shot.beats = editBeat(shot, op.beatId, (beats, index) => {
      if (beats.length >= 5) throw new Error('A shot takes up to 5 beats.')
      const source = beats[index]
      const copy = { ...source, id: `${source.id}_copy_${Date.now().toString(36)}` }
      const middle = (source.from + source.to) / 2
      if (middle <= source.from || middle >= source.to) throw new Error('This beat is too short to duplicate.')
      source.to = middle
      copy.from = middle
      beats.splice(index + 1, 0, copy)
      return beats
    })
    return film
  }
  if (op.type === 'split_beat') {
    shot.beats = editBeat(shot, op.beatId, (beats, index) => {
      if (beats.length >= 5) throw new Error('A shot takes up to 5 beats.')
      const source = beats[index]
      const at = Number(op.at) || (source.from + source.to) / 2
      if (at <= source.from || at >= source.to) throw new Error('Split inside the beat.')
      beats.splice(index, 1, { ...source, to: at }, { ...source, id: `${source.id}_split_${Date.now().toString(36)}`, from: at })
      return beats
    })
    return film
  }
  if (op.type === 'remove_beat') {
    shot.beats = editBeat(shot, op.beatId, (beats, index) => beats.filter((_, i) => i !== index))
    return film
  }
  if (op.type === 'add_beat') {
    const beats = normalizeBeats(shot).map((beat) => ({ ...beat, ...beatSeconds(beat) }))
    if (beats.length >= 5) throw new Error('A shot takes up to 5 beats.')
    const from = beats.at(-1)?.to || 0
    const to = Math.min(Number(shot.seconds) || 5, from + 2)
    if (to <= from) throw new Error('There is no room after the last beat. Make the shot longer first.')
    shot.beats = [...beats, { id: `beat_${shot.id}_${Date.now().toString(36)}`, from, to, action: '', camera: '' }]
    return film
  }
  throw new Error(`Unknown story operation ${op.type}.`)
}
