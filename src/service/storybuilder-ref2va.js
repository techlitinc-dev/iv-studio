// StoryBuilder-imported productions -> MiniMax H3 Ref2VA (Omni-Reference) request builder.
// Collects all available production/shot references (sketch, beat storyboard images, location,
// cast faces, props, guidance/previs video, voice audio) within H3 Ref2VA limits (12 total:
// max 9 pictures, 3 videos, 3 audio), preserves timed beats for Create's Timeline, and builds
// a detailed six-section Ref2VA prompt focused on natural body movements.
import fs from 'node:fs'
import { MOVEMENTS, PACES, SHOT_SIZES, cameraText, normalizeFraming } from './camera.js'
import { cleanIntent, cleanLocks, cleanMotionStyle, DEFAULT_MOTION_STYLE, motionPhrase } from './contract.js'
import { isPrevis, previsWords } from './staging.js'
import { beatFingerprint, normalizeBeats } from './storyOperations.js'

export const REF2VA_LIMITS = { total: 12, picture: 9, video: 3, audio: 3 }

const exists = (file) => typeof file === 'string' && file.trim().length > 0 && fs.existsSync(file)
const first = (name) => String(name || '').trim().split(/\s+/)[0].toLowerCase()
const trimDot = (value) => String(value || '').trim().replace(/[.\s]+$/, '')
const sentence = (value) => {
  const s = String(value || '').trim()
  return s ? (/[.!?]$/.test(s) ? s : `${s}.`) : ''
}
const fmtSec = (value) => {
  const n = Math.round(Number(value) * 10) / 10
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
const atClock = (sec) => {
  const ms = Math.max(0, Math.round(Number(sec) * 1000))
  const s = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0')
  return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${s}`
}

export const isStoryBuilderFilm = (film) => Boolean(film?.preproduction)

function sectionMap(prompt) {
  const text = String(prompt || '').trim()
  if (!text) return {}
  const out = {}
  const re = /(^|\n)\s*(integrated_multimodal_description|detailed_description|overall_soundscape|non_diegetic_music|subject_definitions|summary|retention_analysis)\s*:/g
  const marks = []
  let m
  while ((m = re.exec(text))) marks.push({ name: m[2], start: m.index + m[0].length, at: m.index })
  marks.forEach((mk, i) => {
    out[mk.name] = text.slice(mk.start, i + 1 < marks.length ? marks[i + 1].at : text.length).trim()
  })
  out._head = marks.length ? text.slice(0, marks[0].at).trim() : text
  return out
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findLocation(film, scene) {
  const byName = (film.locations || []).find((l) => l.name && scene?.location && l.name.toLowerCase() === scene.location.toLowerCase())
  if (byName) return byName
  const origScene = (film.preproduction?.original?.scenes || []).find((s) => film.preproduction?.externalIds?.scenes?.[scene?.id] === s.id)
  if (origScene?.locationId) {
    const internalId = Object.entries(film.preproduction?.externalIds?.locations || {}).find(([, ext]) => ext === origScene.locationId)?.[0]
    if (internalId) return (film.locations || []).find((l) => l.id === internalId) || null
  }
  return null
}

function originalCastMap(film) {
  const map = new Map()
  for (const person of film?.preproduction?.original?.cast || []) {
    if (person?.as) map.set(first(person.as), person)
  }
  return map
}

function findMatchedProps(film, scene, shot, beats) {
  const props = (film.props || []).filter((prop) => Array.isArray(prop?.pictures) && prop.pictures.some(exists))
  if (!props.length) return []
  const extProps = film.preproduction?.externalIds?.props || {}
  const explicitIds = new Set([...(shot.props || []), ...beats.flatMap((b) => b.props || [])].map(String))
  const haystack = [
    shot.action,
    shot.staging,
    shot.ends,
    shot.line,
    shot.prompt,
    ...beats.flatMap((b) => [b.action, b.dialogue, b.eyeline, b.sound, b.expression]),
    ...(scene?.elements || []).map((e) => e?.text)
  ].filter(Boolean).join(' ')
  return props.filter((prop) => {
    const extId = extProps[prop.id]
    if (explicitIds.has(prop.id) || (extId && explicitIds.has(extId))) return true
    const name = String(prop.name || '').trim()
    if (!name) return false
    if (new RegExp(`\\b${escapeRegex(name)}\\b`, 'i').test(haystack)) return true
    const tokens = name.toLowerCase().split(/\s+/).filter((t) => t.length >= 4)
    return tokens.length === 1 && new RegExp(`\\b${escapeRegex(tokens[0])}\\b`, 'i').test(haystack)
  })
}

function collectPeople(film, shot, beats, { characterOf, facePictureOf }) {
  const shotText = [
    shot.action,
    shot.staging,
    shot.ends,
    shot.line,
    ...beats.flatMap((b) => [b.action, b.dialogue, b.eyeline])
  ].filter(Boolean).join(' ')
  const mentionedCast = (film.cast || [])
    .filter((c) => {
      const full = String(c?.as || '').trim()
      const fn = first(full)
      if (full && new RegExp(`\\b${escapeRegex(full)}\\b`, 'i').test(shotText)) return true
      return fn.length >= 3 && new RegExp(`\\b${escapeRegex(fn)}\\b`, 'i').test(shotText)
    })
    .map((c) => c.as)
  const rawNames = [
    shot.speaker,
    ...(shot.characters || []),
    ...beats.map((b) => b.speaker),
    ...(shot.character && shot.character !== 'none' ? [characterOf(shot.character)?.name] : []),
    ...mentionedCast
  ].filter(Boolean)
  const seen = new Set()
  const origCast = originalCastMap(film)
  const people = []
  for (const raw of rawNames) {
    const key = first(raw)
    if (!key || seen.has(key)) continue
    seen.add(key)
    const castEntry = (film.cast || []).find((c) => first(c.as) === key || (c.characterId && first(characterOf(c.characterId)?.name) === key)) || null
    const presetId = castEntry?.characterId || (shot.character && shot.character !== 'none' && first(characterOf(shot.character)?.name) === key ? shot.character : null)
    const preset = presetId ? characterOf(presetId) : null
    const face = (exists(castEntry?.face) ? castEntry.face : null) || facePictureOf(preset)
    const orig = origCast.get(key) || null
    const isMain = Boolean(shot.character && shot.character !== 'none' && presetId === shot.character)
    people.push({
      key,
      name: castEntry?.as || preset?.name || raw,
      isMain,
      hasLora: isMain && Boolean(preset?.lora),
      face: exists(face) ? face : null,
      outfit: trimDot(castEntry?.outfit || orig?.outfit || ''),
      description: trimDot(castEntry?.description || orig?.description || ''),
      manner: trimDot(orig?.manner || preset?.manner || ''),
      voiceNote: trimDot(castEntry?.voiceNote || orig?.voiceNote || '')
    })
  }
  return people
}

/**
 * Collects all shot/production references for a StoryBuilder-imported movie within H3 Ref2VA limits
 * (12 files total: up to 9 pictures, 3 videos, 3 audio), assigning independent 1-based Ref2VA tags.
 */
export function collectStoryBuilderReferences({
  film,
  scene,
  shot,
  beats = [],
  sketch = null,
  room = null,
  location = null,
  video = null,
  videoKind = null,
  characterOf = () => null,
  facePictureOf = () => null
}) {
  const loc = location || findLocation(film, scene)
  const people = collectPeople(film, shot, beats, { characterOf, facePictureOf })
  const matchedProps = findMatchedProps(film, scene, shot, beats)
  const videoList = []
  if (exists(video)) {
    const role = videoKind || (isPrevis(video) ? 'previs' : 'guidance')
    videoList.push({
      kind: 'video',
      file: video,
      hasAudio: false,
      role,
      roleHint: role === 'previs'
        ? 'grey previs video for camera trajectory and spatial blocking only (ignore grey geometry/lighting)'
        : 'guidance video for camera movement, framing, and spatial blocking only'
    })
  }
  const audioList = []
  if (exists(shot.voiceLine?.file)) {
    const who = shot.speaker || people[0]?.name || 'the speaker'
    audioList.push({
      kind: 'audio',
      file: shot.voiceLine.file,
      role: 'voice',
      speaker: who,
      line: shot.line || '',
      roleHint: `voice timbre and cadence reference for ${who}`
    })
  }

  const maxPictures = Math.min(REF2VA_LIMITS.picture, REF2VA_LIMITS.total - videoList.length - audioList.length)
  const pictures = []
  const seenFiles = new Set()
  const addPicture = (file, meta) => {
    if (!exists(file) || seenFiles.has(file) || pictures.length >= maxPictures) return null
    seenFiles.add(file)
    const entry = { kind: 'picture', file, ...meta }
    pictures.push(entry)
    return entry
  }

  // 1. Shot sketch / primary first frame
  if (exists(sketch)) addPicture(sketch, { role: 'sketch', roleHint: 'opening storyboard sketch for [Shot 1]' })

  // 2. Location primary picture (attached even if shot has no sketch)
  const locHint = `environment / location: ${loc?.name || scene?.location || 'scene setting'}${loc?.description ? ` (${trimDot(loc.description)})` : ''}`
  if (exists(room)) {
    addPicture(room, { role: 'location', location: loc, roleHint: locHint })
  } else if (loc?.pictures?.length) {
    const firstLocPic = loc.pictures.find(exists)
    if (firstLocPic) addPicture(firstLocPic, { role: 'location', location: loc, roleHint: locHint })
  }

  // 3. Cast face pictures (main character + co-stars + made-up cast)
  for (const person of people) {
    if (person.face) {
      const hint = [
        `character ${person.name}`,
        !person.hasLora && person.description ? person.description : null,
        person.outfit ? `wearing ${person.outfit}` : null
      ].filter(Boolean).join(', ')
      const pic = addPicture(person.face, { role: 'person', person, roleHint: hint })
      if (pic) person.picture = pic
    }
  }

  // 4. Matched prop pictures
  for (const prop of matchedProps) {
    const picFile = (prop.pictures || []).find(exists)
    if (picFile) {
      const pic = addPicture(picFile, {
        role: 'prop',
        prop,
        roleHint: `prop / asset: ${prop.name}${prop.description ? ` (${trimDot(prop.description)})` : ''}`
      })
      if (pic) prop.picture = pic
    }
  }

  // 5. Additional storyboard beat images (beyond the shot sketch). An approved Look Development frame
  // (src/service/lookdev.js) wins over the storyboard draft for the same beat: it already carries the final
  // character appearance, environment, materials, lighting and colour palette. Stale frames are never sent.
  const boardImages = film.storyboard?.images || {}
  const lookImages = film.lookdev?.beats || {}
  const normBeats = normalizeBeats(shot)
  const beatSources = Array.isArray(shot.beats) && shot.beats.length ? shot.beats : beats
  beatSources.forEach((beat, idx) => {
    const cleanBeat = beats[idx] || beat
    const from = cleanBeat.from ?? beat.from
    const to = cleanBeat.to ?? beat.to
    const norm = normBeats[idx]
    const look = norm && lookImages[norm.id]
    const lookItem = look && look.approved != null ? look.history?.[look.approved] : null
    const lookFile = lookItem && norm && lookItem.sourceFingerprint === beatFingerprint(shot, norm) && exists(lookItem.file) ? lookItem.file : null
    if (lookFile) {
      addPicture(lookFile, {
        role: 'beatImage',
        look: true,
        beatIndex: idx + 1,
        from,
        to,
        action: cleanBeat.action || beat.action || '',
        roleHint: `approved look development frame for beat ${idx + 1} (${fmtSec(from)}s-${fmtSec(to)}s): the final character appearance, environment, materials, lighting and colour palette${cleanBeat.action || beat.action ? `; ${trimDot(cleanBeat.action || beat.action)}` : ''}`
      })
      return
    }
    const img = boardImages[beat?.id] || boardImages[beats[idx]?.id]
    if (img?.status === 'ready' && exists(img.file)) {
      addPicture(img.file, {
        role: 'beatImage',
        beatIndex: idx + 1,
        from,
        to,
        action: cleanBeat.action || beat.action || '',
        roleHint: `storyboard reference for beat ${idx + 1} (${fmtSec(from)}s-${fmtSec(to)}s)${cleanBeat.action || beat.action ? `: ${trimDot(cleanBeat.action || beat.action)}` : ''}`
      })
    }
  })

  // 6. Extra location angles / pictures if picture slots remain
  if (loc) {
    for (const angle of loc.angles || []) {
      addPicture(angle?.file, { role: 'locationAngle', view: angle?.view || 'angle', location: loc, roleHint: `alternate ${angle?.view || 'angle'} view of ${loc.name || 'the environment'}` })
    }
    for (const pic of loc.pictures || []) {
      addPicture(pic, { role: 'locationAngle', view: 'reference', location: loc, roleHint: `additional environment view of ${loc.name || 'the location'}` })
    }
  }

  // H3 forbids audio-only reference runs; require at least 1 picture or video for Ref2VA.
  const hasVisual = pictures.length > 0 || videoList.length > 0
  const media = hasVisual ? [...pictures, ...videoList, ...audioList] : []
  let pNum = 0
  let vNum = 0
  let aNum = 0
  for (const m of media) {
    if (m.kind === 'picture') m.tag = `<Picture ${++pNum}>`
    else if (m.kind === 'video') m.tag = `<Video ${++vNum}>`
    else if (m.kind === 'audio') m.tag = `<Audio ${++aNum}>`
  }

  return {
    media,
    pictures,
    videos: videoList,
    audios: hasVisual ? audioList : [],
    location: loc,
    people,
    props: matchedProps
  }
}

/**
 * Normalizes a StoryBuilder shot's beats into clean Create Timeline items (up to 5 beats),
 * preserving rich fields (action, camera, framing, dialogue, expression, lighting, sound,
 * eyeline, motion_principles) and falling back to a beat from the shot when absent.
 */
export function buildTimelineBeats(shot, { defaultSeconds = 5 } = {}) {
  const seconds = Math.min(15, Math.max(1, Number(shot?.seconds) || defaultSeconds))
  const hasBeats = Array.isArray(shot?.beats) && shot.beats.length > 0
  const normalized = normalizeBeats({ ...shot, seconds })
  return normalized.map((b, idx) => {
    const row = {
      from: +(b.fromFrame / 24).toFixed(2),
      to: +(b.toFrame / 24).toFixed(2)
    }
    if (typeof b.camera === 'string' && b.camera.trim()) row.camera = b.camera.trim()
    else if (b.camera && typeof b.camera === 'object') {
      const cam = {}
      if (b.camera.movement && MOVEMENTS[b.camera.movement]) cam.movement = b.camera.movement
      if (b.camera.speed && PACES[b.camera.speed]) cam.speed = b.camera.speed
      if (b.camera.motivation && String(b.camera.motivation).trim()) cam.motivation = String(b.camera.motivation).trim()
      if (Object.keys(cam).length) row.camera = cam
    }
    for (const key of ['action', 'dialogue', 'expression', 'lighting', 'sound', 'eyeline']) {
      if (b[key] && String(b[key]).trim()) row[key] = String(b[key]).trim()
    }
    if (!hasBeats && idx === 0 && !row.dialogue && shot?.line && String(shot.line).trim()) {
      row.dialogue = String(shot.line).trim()
    }
    const framing = normalizeFraming(b.framing)
    if (framing) row.framing = framing
    if (Array.isArray(b.motion_principles) && b.motion_principles.length) row.motion_principles = [...b.motion_principles]
    return row
  })
}

function beatCameraWords(camera) {
  if (!camera) return ''
  if (typeof camera === 'string') return trimDot(camera)
  if (typeof camera === 'object') {
    const move = camera.movement ? [camera.speed && camera.movement !== 'static' ? PACES[camera.speed] || camera.speed : null, MOVEMENTS[camera.movement] || camera.movement].filter(Boolean).join(' ') : ''
    return [move, camera.motivation ? `motivated by ${camera.motivation}` : ''].filter(Boolean).join(', ')
  }
  return ''
}

function dialogueTagFor(rawDialogue, { speakerRef, language = 'English' }) {
  const text = String(rawDialogue || '').trim()
  if (!text) return ''
  if (/<d>\s*(?:\[[^\]]+\])?[\s\S]*?<\/d>/i.test(text)) {
    return text.replace(/<d>\s*(\[[A-Za-z ]+\])?\s*[“"‘']?([\s\S]*?)[”"’']?\s*<\/d>/gi, (_, lang, words) => `<d>${lang || `[${language}]`} ${words.trim()}</d>`)
  }
  const clean = text.replace(/^[“"‘']+|[”"’']+$/g, '').trim()
  return clean ? `${speakerRef} speaks: <d>[${language}] ${clean}</d>` : ''
}

function motionDetailsForBeat(beat, rawBeat, style) {
  const cues = []
  if (Array.isArray(beat?.motion_principles) && beat.motion_principles.length) {
    cues.push(beat.motion_principles.map((p) => motionPhrase(p, style)).join(', '))
  }
  const sec = rawBeat?.secondary_motion
  if (sec && typeof sec === 'object') {
    for (const k of ['contact', 'followThrough', 'weight', 'breathing', 'gaze']) {
      if (sec[k] && String(sec[k]).trim()) cues.push(trimDot(sec[k]))
    }
  }
  if (!cues.length) {
    cues.push(
      style === 'live_action'
        ? 'natural weight transfer with firm foot contact, subtle shoulder and chest breathing, eyes leading the head turn before the torso follows, and soft cloth settling into place'
        : 'clear physical weight, anticipation before movement, and natural follow-through settling smoothly'
    )
  }
  return cues.join('; ')
}

function visualStyleLine({ film, shot, motionStyle }) {
  const look = trimDot(film.look?.notes || '')
  const cam = cameraText(shot.camera) || trimDot(shot.camera)
  const medium =
    motionStyle === 'anime'
      ? '2D anime cinematic film style'
      : motionStyle === 'stylized_3d'
        ? 'Stylized 3D animated film style'
        : 'Live-action 35mm cinematic film style'
  return [medium, look || 'naturalistic lighting and tactile surface detail', cam ? `framed as ${cam.toLowerCase()}` : null].filter(Boolean).join(', ') + '.'
}

/**
 * Builds a complete six-section MiniMax H3 Ref2VA prompt from a StoryBuilder-imported shot,
 * attaching every reference tag (<Picture N>, <Video N>, <Audio N>) and expanding every beat
 * with detailed natural body movements.
 */
export function buildStoryBuilderRef2VAPrompt({
  film,
  scene,
  shot,
  beats = [],
  refs,
  outside = false,
  motionStyle = DEFAULT_MOTION_STYLE
}) {
  const rawBeats = Array.isArray(shot.beats) && shot.beats.length ? shot.beats : []
  const existing = sectionMap(shot.prompt)
  const language = shot.language || film.language || 'English'
  const subjectDefs = []
  const retentionLines = []
  let subjectNum = 0
  const nextSubject = () => `<Subject ${++subjectNum}>`

  // Track assigned subject tags for prose use
  const sketchPic = refs.pictures.find((p) => p.role === 'sketch') || null
  const locPic = refs.pictures.find((p) => p.role === 'location') || null
  const anglePics = refs.pictures.filter((p) => p.role === 'locationAngle')
  const beatPics = refs.pictures.filter((p) => p.role === 'beatImage')
  const videoRef = refs.videos[0] || null
  const audioRef = refs.audios[0] || null

  // 1. Sketch & Beat storyboard frame references
  if (sketchPic) {
    subjectDefs.push(`${sketchPic.tag} is the opening storyboard frame reference for [Shot 1], defining initial framing and placement.`)
    retentionLines.push(`${sketchPic.tag} ([Shot 1] opening frame): fully_preserved - anchors the opening composition and spatial layout at 0.00 seconds.`)
  }
  for (const bp of beatPics) {
    if (bp.look) {
      subjectDefs.push(`${bp.tag} is the approved look development frame for beat ${bp.beatIndex} (${fmtSec(bp.from)}s-${fmtSec(bp.to)}s): the final character appearance, environment, materials, lighting and colour palette.`)
      retentionLines.push(`${bp.tag} (beat ${bp.beatIndex} look): fully_preserved - preserves the approved character appearance, wardrobe, environment materials, lighting and colour palette${videoRef ? ` while the motion, camera and timing follow ${videoRef.tag}` : ''}.`)
    } else {
      subjectDefs.push(`${bp.tag} is the storyboard reference for beat ${bp.beatIndex} (${fmtSec(bp.from)}s-${fmtSec(bp.to)}s)${bp.action ? `: ${trimDot(bp.action)}` : ''}.`)
      retentionLines.push(`${bp.tag} (beat ${bp.beatIndex} composition): partially_preserved - guides character pose and framing target during ${fmtSec(bp.from)}s-${fmtSec(bp.to)}s while keeping continuous live motion.`)
    }
  }

  // 2. Location subject
  let locSubject = null
  if (locPic) {
    locSubject = nextSubject()
    const locName = refs.location?.name || scene?.location || 'the scene location'
    const locDesc = trimDot(refs.location?.description || '')
    subjectDefs.push(`${locSubject} is the setting in ${locPic.tag}, ${locName}${locDesc ? `: ${locDesc}` : ''}.`)
    retentionLines.push(`${locSubject} (appears in [Shot 1]): fully_preserved - preserves ${outside ? 'the environment, ground, foliage, sky,' : 'the room, architecture, furnishings,'} atmosphere, and lighting palette of ${locPic.tag} across camera motion.`)
  }
  for (const ap of anglePics) {
    subjectDefs.push(`${ap.tag} provides an additional ${ap.view || 'alternate'} angle reference of ${locSubject || 'the scene location'}.`)
    retentionLines.push(`${ap.tag}: partially_preserved - informs spatial depth and side-wall continuity when the camera moves.`)
  }

  // 3. People subjects (every person with a face picture gets a <Subject N>)
  const personByFirst = new Map()
  for (const person of refs.people) {
    if (!person.picture) continue
    const subj = nextSubject()
    person.subjectTag = subj
    personByFirst.set(person.key, person)
    const refWord = person.hasLora ? `{char} (${person.name})` : person.name
    const outfitNote = person.outfit ? `, wearing ${person.outfit}` : ''
    const descNote = !person.hasLora && person.description ? `: ${person.description}` : ''
    subjectDefs.push(`${subj} is ${refWord}, defined by ${person.picture.tag}${descNote}${outfitNote}.`)
    if (person.hasLora) {
      retentionLines.push(`${subj} (appears in [Shot 1]): partially_preserved - retains {char}'s exact identity${person.outfit ? ` and {char} wears ${person.outfit} throughout` : ''} from ${person.picture.tag}; posture and natural body movement follow detailed_description.`)
    } else {
      retentionLines.push(`${subj} (appears in [Shot 1]): partially_preserved - keeps ${person.name}'s exact facial features, hair, build${person.outfit ? `, and ${person.name} wears ${person.outfit} throughout` : ''} from ${person.picture.tag}; posture and natural body movement follow detailed_description, never appearing as a static portrait.`)
    }
  }

  // 4. Prop subjects
  for (const prop of refs.props) {
    if (!prop.picture) continue
    const subj = nextSubject()
    prop.subjectTag = subj
    const desc = trimDot(prop.description || '')
    subjectDefs.push(`${subj} is the ${prop.name} from ${prop.picture.tag}${desc ? `: ${desc}` : ''}.`)
    retentionLines.push(`${subj} (appears in [Shot 1]): fully_preserved - keeps the exact shape, materials, color, and surface texture of the ${prop.name} from ${prop.picture.tag}.`)
  }

  // 5. Video reference (camera & blocking isolation)
  if (videoRef) {
    const kindNote = videoRef.role === 'previs'
      ? 'provides only the camera trajectory, speed, framing, and spatial blocking; ignore all grey placeholder geometry and lighting'
      : 'provides the camera movement, framing, and spatial blocking trajectory only'
    subjectDefs.push(`${videoRef.tag} ${kindNote}.`)
    retentionLines.push(`${videoRef.tag} (camera movement and blocking): partially_preserved - transfers only the camera path, pacing, and character blocking; ignores original subjects, textures, and lighting.`)
  }

  // 6. Audio reference
  const speakerKey = first(shot.speaker || refs.people[0]?.name)
  const speakerObj = personByFirst.get(speakerKey) || null
  const speakerLabel = speakerObj ? `${speakerObj.subjectTag}` : (shot.speaker || refs.people[0]?.name || 'the speaker')
  if (audioRef) {
    subjectDefs.push(`${audioRef.tag} provides the spoken voice timbre and natural cadence reference for ${speakerLabel}.`)
    retentionLines.push(`${audioRef.tag}: reference - clones the vocal timbre, tone, and natural rhythm for ${speakerLabel}'s dialogue.`)
  }

  // Helper to substitute character/prop names with <Subject N> (and {char} where needed) in prose
  const bindNames = (text) => {
    let out = String(text || '')
    for (const person of personByFirst.values()) {
      const re = new RegExp(`\\b${escapeRegex(person.name)}\\b|\\b${escapeRegex(person.key)}\\b`, 'gi')
      out = out.replace(re, person.subjectTag)
    }
    for (const prop of refs.props) {
      if (prop.subjectTag && prop.name) {
        out = out.replace(new RegExp(`\\b${escapeRegex(prop.name)}\\b`, 'gi'), `${prop.subjectTag} (${prop.name})`)
      }
    }
    return out
  }

  // Task tag & summary
  const tasks = [
    sketchPic && 'keyframe completion',
    'reference generation',
    audioRef && 'audio reference'
  ].filter(Boolean).join(' + ')
  const castTags = [...personByFirst.values()].map((p) => p.subjectTag)
  const verbBegin = castTags.length > 1 ? 'begin' : 'begins'
  const verbMove = castTags.length > 1 ? 'move' : 'moves'
  const summaryParts = [
    `[${tasks}]`,
    `In ${locSubject || trimDot(refs.location?.name || scene?.heading || 'the scene')}, ${castTags.length ? castTags.join(' and ') : 'the subject'} ${sketchPic ? `${verbBegin} from ${sketchPic.tag} and ${verbMove}` : verbMove} continuously as ${trimDot(bindNames(shot.action || beats[0]?.action || 'the scene action'))}.`,
    videoRef ? `The camera motion and blocking follow ${videoRef.tag}.` : trimDot(shot.camera) ? `The camera executes ${trimDot(shot.camera).toLowerCase()}.` : null,
    audioRef ? `${speakerLabel} delivers spoken dialogue using the voice timbre of ${audioRef.tag}.` : null
  ].filter(Boolean)

  // Detailed description (style + [Shot 1] + beat-by-beat natural body movement)
  const styleLine = visualStyleLine({ film, shot, motionStyle: cleanMotionStyle(shot.motion_style) || motionStyle })
  const openingParts = []
  if (sketchPic) openingParts.push(`Opening seamlessly from ${sketchPic.tag},`)
  if (locSubject) openingParts.push(`the scene unfolds inside ${locSubject} (${trimDot(refs.location?.name || scene?.location || '')}${scene?.time ? `, ${scene.time.toLowerCase()}` : ''})${anglePics.length ? `, maintaining spatial continuity with ${anglePics.map((p) => p.tag).join(', ')}` : ''}.`)
  else if (scene?.heading) openingParts.push(`the scene unfolds at ${trimDot(scene.heading)}.`)
  if (shot.staging) openingParts.push(sentence(bindNames(shot.staging)))
  for (const person of personByFirst.values()) {
    const bits = [
      person.hasLora ? `${person.subjectTag} ({char})` : person.subjectTag,
      person.outfit ? `wears ${person.outfit}` : null,
      person.manner ? `carrying ${person.manner}` : null
    ].filter(Boolean)
    if (bits.length > 1) openingParts.push(`${bits.join(' ')}.`)
    else openingParts.push(`${bits[0]} stands ready in frame.`)
  }
  for (const prop of refs.props) {
    if (prop.subjectTag) openingParts.push(`${prop.subjectTag} (${prop.name}) is visible in the scene.`)
  }
  if (videoRef) {
    openingParts.push(videoRef.role === 'previs' ? previsWords(shot.stage, Number(videoRef.tag.match(/\d+/)?.[0] || 1)) : `The camera path, speed, and blocking follow ${videoRef.tag} faithfully.`)
  } else if (shot.camera) {
    openingParts.push(`Camera direction: ${trimDot(shot.camera)}.`)
  }
  if (shot.intent?.purpose) {
    openingParts.push(`Dramatic intent: ${trimDot(shot.intent.purpose)}${shot.intent.emotion ? ` (shifting emotionally from ${shot.intent.emotion.start} to ${shot.intent.emotion.end})` : ''}.`)
  }

  let dialogueInserted = false
  const beatParagraphs = beats.map((beat, idx) => {
    const rawBeat = rawBeats[idx] || {}
    const beatPic = beatPics.find((bp) => bp.beatIndex === idx + 1)
    const camWords = bindNames([beat.framing ? SHOT_SIZES[beat.framing] : null, beatCameraWords(beat.camera)].filter(Boolean).join(', '))
    const actionText = sentence(bindNames(beat.action || (idx === 0 ? shot.action : '')))
    const exprText = beat.expression ? `Facial expression and breath: ${trimDot(beat.expression)}.` : ''
    const eyeText = beat.eyeline ? `Eyeline shifts naturally toward ${bindNames(trimDot(beat.eyeline))}.` : ''
    const bodyText = `Body mechanics: ${motionDetailsForBeat(beat, rawBeat, cleanMotionStyle(shot.motion_style) || motionStyle)}.`
    const lightText = beat.lighting ? `Lighting: ${trimDot(beat.lighting)}.` : ''
    const beatPicCue = beatPic ? `Transitions toward the pose and composition anchored in ${beatPic.tag}.` : ''

    let spokenText = ''
    const beatLine = beat.dialogue || (idx === beats.length - 1 && !dialogueInserted && shot.line ? shot.line : '')
    if (beatLine) {
      dialogueInserted = true
      const bSpeakerKey = first(rawBeat.speaker || shot.speaker || refs.people[0]?.name)
      const bSpeaker = personByFirst.get(bSpeakerKey) || speakerObj
      const whoSpeak = bSpeaker ? `${bSpeaker.subjectTag} (S1)` : `${shot.speaker || 'The speaker'} (S1)`
      const lang = rawBeat.language || language
      const tagged = dialogueTagFor(beatLine, { speakerRef: whoSpeak, language: lang })
      const withId = /\(S\d+\)/.test(tagged) ? tagged : `${whoSpeak} speaks${audioRef ? ` in the voice timbre of ${audioRef.tag}` : ''}: ${tagged.replace(/^[^:]+:\s*/, '')}`
      spokenText = `${withId} As the words finish, their lips close softly with a natural exhale and physical settle rather than idle mouth movement.`
    }

    return [
      `At ${atClock(beat.from)} (${fmtSec(beat.from)}s-${fmtSec(beat.to)}s):`,
      camWords ? `${camWords}.` : null,
      beatPicCue,
      actionText,
      bodyText,
      exprText,
      eyeText,
      lightText,
      spokenText
    ].filter(Boolean).join(' ')
  })

  if (!dialogueInserted && shot.line) {
    const whoSpeak = speakerObj ? `${speakerObj.subjectTag} (S1)` : `${shot.speaker || 'The speaker'} (S1)`
    const tagged = dialogueTagFor(shot.line, { speakerRef: whoSpeak, language })
    const withId = /\(S\d+\)/.test(tagged) ? tagged : `${whoSpeak} speaks${audioRef ? ` in the voice timbre of ${audioRef.tag}` : ''}: ${tagged.replace(/^[^:]+:\s*/, '')}`
    beatParagraphs.push(`${withId} After speaking, they exhale gently and settle naturally into stillness.`)
  }

  const endsLine = shot.ends ? `The shot resolves cleanly as ${trimDot(bindNames(shot.ends))}, holding natural breathing and subtle posture settle to the final frame.` : null
  const rawBody = existing.detailed_description || existing.integrated_multimodal_description || ''
  const extraPromptNote = rawBody && rawBody.length > 20 ? `Visual continuity notes: ${trimDot(bindNames(rawBody.replace(/^\[Shot \d+\]\s*/i, '')))}` : null

  const detailedLines = [
    styleLine,
    `[Shot 1] ${openingParts.filter(Boolean).join(' ')}`,
    ...beatParagraphs,
    endsLine,
    // Keep extra prompt detail only if short and distinct so we don't repeat boilerplate
    !beats.length && extraPromptNote ? extraPromptNote : null
  ].filter(Boolean)

  // Soundscape & Music
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
  const beatSounds = beats.map((b) => cap(trimDot(b.sound))).filter(Boolean)
  const foley = 'Soft footsteps, subtle clothing fabric rustle, and natural breathing accompany every physical shift.'
  const soundscape = [
    existing.overall_soundscape,
    ...beatSounds.map(sentence),
    foley
  ].filter(Boolean).join(' ') || (outside ? 'Natural outdoor ambience, light air movement, footsteps, and subtle clothing rustle.' : 'Quiet room tone, subtle footsteps, fabric rustle, and natural breathing.')

  const music = existing.non_diegetic_music || 'N/A'

  return [
    `subject_definitions:\n${subjectDefs.join('\n')}`,
    `summary:\n${summaryParts.join(' ')}`,
    `retention_analysis:\n${retentionLines.join('\n')}`,
    `detailed_description:\n${detailedLines.join('\n')}`,
    `overall_soundscape:\n${soundscape}`,
    `non_diegetic_music:\n${music}`
  ].join('\n\n')
}

/**
 * Builds a detailed integrated_multimodal_description prompt with beats and natural body
 * movements when a StoryBuilder shot has no image/video files on disk yet (text mode).
 */
export function buildStoryBuilderTextPrompt({ film, scene, shot, beats = [], motionStyle = DEFAULT_MOTION_STYLE }) {
  const existing = sectionMap(shot.prompt)
  const style = cleanMotionStyle(shot.motion_style) || motionStyle
  const styleLine = visualStyleLine({ film, shot, motionStyle: style })
  const rawBeats = Array.isArray(shot.beats) && shot.beats.length ? shot.beats : []
  const language = shot.language || film.language || 'English'
  const loc = findLocation(film, scene)
  const castDescriptions = (film.cast || [])
    .filter((c) => {
      const fn = first(c.as)
      return (shot.characters || []).some((n) => first(n) === fn) || first(shot.speaker) === fn
    })
    .map((c) => [c.as, c.description ? trimDot(c.description) : null, c.outfit ? `wearing ${trimDot(c.outfit)}` : null].filter(Boolean).join(', '))
    .filter(Boolean)

  const open = [
    styleLine,
    '[Shot 1]',
    loc ? `Set in ${loc.name}${scene?.time ? ` (${scene.time.toLowerCase()})` : ''}${loc.description ? `: ${trimDot(loc.description)}` : ''}.` : (scene?.heading ? `Set at ${trimDot(scene.heading)}.` : null),
    shot.staging ? sentence(shot.staging) : null,
    castDescriptions.length ? `${castDescriptions.join('; ')}.` : null,
    shot.camera ? `Camera: ${trimDot(shot.camera)}.` : null
  ].filter(Boolean).join(' ')

  let spoke = false
  const beatLines = beats.map((beat, idx) => {
    const rawBeat = rawBeats[idx] || {}
    const camWords = [beat.framing ? SHOT_SIZES[beat.framing] : null, beatCameraWords(beat.camera)].filter(Boolean).join(', ')
    const action = sentence(beat.action || (idx === 0 ? shot.action : ''))
    const body = `Body mechanics: ${motionDetailsForBeat(beat, rawBeat, style)}.`
    const expr = beat.expression ? `Facial expression and breath: ${trimDot(beat.expression)}.` : ''
    const eye = beat.eyeline ? `Eyeline shifts naturally toward ${trimDot(beat.eyeline)}.` : ''
    let line = ''
    const beatDialogue = beat.dialogue || (idx === beats.length - 1 && !spoke && shot.line ? shot.line : '')
    if (beatDialogue) {
      spoke = true
      const who = rawBeat.speaker || shot.speaker || 'The speaker'
      const lang = rawBeat.language || language
      const tagged = dialogueTagFor(beatDialogue, { speakerRef: `${who} (S1)`, language: lang })
      line = `${/\(S\d+\)/.test(tagged) ? tagged : `${who} (S1) speaks: ${tagged.replace(/^[^:]+:\s*/, '')}`} After speaking, lips settle softly with a natural exhale.`
    }
    return [`At ${atClock(beat.from)} (${fmtSec(beat.from)}s-${fmtSec(beat.to)}s):`, camWords ? `${camWords}.` : null, action, body, expr, eye, line].filter(Boolean).join(' ')
  })

  if (!spoke && shot.line) {
    const who = shot.speaker || 'The speaker'
    const tagged = dialogueTagFor(shot.line, { speakerRef: `${who} (S1)`, language })
    beatLines.push(`${/\(S\d+\)/.test(tagged) ? tagged : `${who} (S1) speaks: ${tagged.replace(/^[^:]+:\s*/, '')}`} After speaking, lips settle softly with a natural exhale.`)
  }
  const endLine = shot.ends ? `The shot resolves as ${trimDot(shot.ends)}, holding natural breathing and posture settle.` : null
  const bodyBlock = [open, ...beatLines, endLine].filter(Boolean).join('\n')
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
  const beatSounds = beats.map((b) => cap(trimDot(b.sound))).filter(Boolean)
  const soundscape = [existing.overall_soundscape, ...beatSounds.map(sentence), 'Soft footsteps, clothing fabric rustle, and natural breathing accompany every shift.'].filter(Boolean).join(' ')
  const music = existing.non_diegetic_music || 'N/A'
  return `integrated_multimodal_description: ${bodyBlock}\n\noverall_soundscape: ${soundscape}\n\nnon_diegetic_music: ${music}`
}

export function normalizeContractFields(shot) {
  let intent = null
  let locks = null
  let motion_style = DEFAULT_MOTION_STYLE
  try {
    if (shot?.intent) intent = cleanIntent(shot.intent)
    if (shot?.locks) locks = cleanLocks(shot.locks)
    if (shot?.motion_style) motion_style = cleanMotionStyle(shot.motion_style) || DEFAULT_MOTION_STYLE
  } catch {
    // Keep partial values safe if an imported shot has loose metadata
  }
  return { intent, locks, motion_style }
}

/**
 * Formats a detailed plain-language directing brief for "Rewrite prompt" / "Write the prompt"
 * so any writer sees every attached character, environment, prop/asset, beat, and natural body
 * movement cue clearly.
 */
export function buildStoryBuilderWriterIdea({ baseIdea, refs, beats = [], shot = {} }) {
  const lines = [String(baseIdea || '').trim()]
  if (refs?.media?.length) {
    lines.push(
      'Attached reference roles (map every one into subject_definitions, retention_analysis, and detailed_description):',
      ...refs.media.map((m) => `- ${m.tag}: ${m.roleHint || m.kind}`)
    )
  }
  if (beats.length) {
    lines.push(
      'Timed beats (keep chronological inside [Shot 1] with natural weight transfer, breathing, eyeline leads, hand articulation, and physical follow-through after dialogue):',
      ...beats.map((b, i) => `- Beat ${i + 1} (${fmtSec(b.from)}s-${fmtSec(b.to)}s): ${[b.framing && SHOT_SIZES[b.framing], beatCameraWords(b.camera), b.action, b.expression, b.eyeline && `eyeline ${b.eyeline}`, b.dialogue && `line "${b.dialogue}"`].filter(Boolean).join('; ')}`)
    )
  }
  if (shot.ends) lines.push(`Ending settle: ${trimDot(shot.ends)}.`)
  return lines.filter(Boolean).join('\n')
}
