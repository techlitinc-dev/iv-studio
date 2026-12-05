// Structured cinematography (the Director Workspace's §4, prompt-level): shot size, angle, movement and
// pace picked in Create, compiled into the prompt as the camera sentence — the words a cinematographer
// would write, so every engine reads them. Per-beat camera stays the Timeline's own field; the one-take
// and continuity rules stay the beats compiler's ("no cuts, no angle reversals").

export const SHOT_SIZES = { 'extreme-wide': 'Extreme wide shot', wide: 'Wide shot', medium: 'Medium shot', close: 'Close-up', 'extreme-close': 'Extreme close-up' }
export const ANGLES = { 'eye-level': 'at eye level', high: 'from a high angle', low: 'from a low angle', overhead: 'from directly overhead', dutch: 'with a Dutch tilt', pov: 'as a point-of-view shot' }
export const MOVEMENTS = { static: 'static camera', pan: 'panning', tilt: 'tilting', dolly: 'dolly in', truck: 'trucking sideways', pedestal: 'pedestal move', orbit: 'orbiting the subject', arc: 'arcing around the subject', handheld: 'handheld', crane: 'crane move', zoom: 'zooming in', tracking: 'tracking the subject' }
export const PACES = { slow: 'slow', steady: 'steady', fast: 'fast' }

// Map canonical keys and common cinematography labels/phrases (e.g. "Wide establishing shot") to a SHOT_SIZES key.
export function normalizeFraming(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (SHOT_SIZES[lower]) return lower
  const norm = lower.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
  if (/\b(extreme close|extreme closeup|ecu|xcu|macro|insert|detail shot|tight detail)\b/.test(norm)) return 'extreme-close'
  if (/\b(extreme wide|extreme long|very wide|ews|els|xws|aerial|vista)\b/.test(norm)) return 'extreme-wide'
  if (/\b(medium close|mcu|close up|closeup|close|tight shot|portrait|cu)\b/.test(norm)) return 'close'
  if (/\b(medium|mid shot|mid|cowboy|two shot|three shot|over the shoulder|ots|ms|mls|mws)\b/.test(norm)) return 'medium'
  if (/\b(wide|establishing|long shot|full shot|full body|full figure|master shot|ws|ls|fs)\b/.test(norm)) return 'wide'
  return null
}

// The pick, tidied: known values only; pace means something only with a move that isn't static.
export function cleanCamera(cam) {
  const out = {}
  const size = normalizeFraming(cam?.size)
  if (size) out.size = size
  if (ANGLES[cam?.angle]) out.angle = cam.angle
  if (MOVEMENTS[cam?.movement]) out.movement = cam.movement
  if (out.movement && out.movement !== 'static' && PACES[cam?.pace]) out.pace = cam.pace
  return Object.keys(out).length ? out : null
}

// The camera sentence: "Wide shot, at eye level, slow dolly in". Null when nothing is picked.
export function cameraText(camera) {
  const c = cleanCamera(camera)
  if (!c) return null
  const move = c.movement ? [c.pace ? PACES[c.pace] : null, MOVEMENTS[c.movement]].filter(Boolean).join(' ') : null
  return [c.size ? SHOT_SIZES[c.size] : 'The shot', c.angle ? ANGLES[c.angle] : null, move].filter(Boolean).join(', ')
}

// The prompt the model reads, with the camera sentence in front (framing before the action).
// For 6-section Ref2VA prompts, place it inside detailed_description so subject_definitions stays first.
export const withCamera = (prompt, camera) => {
  const line = cameraText(camera)
  if (!line) return prompt
  const text = String(prompt || '').trim()
  if (/^subject_definitions\s*:/i.test(text) && /\ndetailed_description\s*:/i.test(text)) {
    return text.replace(/(\ndetailed_description\s*:\s*\n?)/i, `$1${line}.\n`)
  }
  return `${line}.\n${text}`
}
