import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import JSZip from 'jszip'
import { lintPrompt } from './lint.js'
import { cleanIntent, cleanLocks, cleanMotionStyle } from './contract.js'
import { cleanBeats } from './beats.js'
import { normalizeFraming, SHOT_SIZES } from './camera.js'
import { beatFingerprint, normalizeBeats } from './storyOperations.js'
import { STORYBOARD_STYLE, storyboardPrompt } from './storyboard.js'
import { EXAMPLE_PREPRODUCTION, PREPRODUCTION_AGENT_INSTRUCTIONS, PREPRODUCTION_FORMAT, PREPRODUCTION_JSON_SCHEMA, PREPRODUCTION_README, PREPRODUCTION_VERSION } from './preproduction-kit.js'

const MAX_MANIFEST = 50 * 1024 * 1024
const MAX_ASSET = 50 * 1024 * 1024
const MAX_TOTAL_ASSETS = 250 * 1024 * 1024
const MAX_PACKAGE = MAX_MANIFEST + MAX_TOTAL_ASSETS
const megabytes = (bytes) => bytes / 1024 / 1024
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus'])
const ASPECTS = new Set(['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'])
const id6 = () => randomUUID().slice(0, 6)
const now = () => new Date().toISOString()
const hash = (value) => createHash('sha256').update(value).digest('hex')
const clone = (value) => structuredClone(value)
const text = (value) => String(value ?? '').trim()
const firstName = (value) => text(value).split(/\s+/)[0].toLowerCase()
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const list = (value) => Array.isArray(value) ? value : []

const INTENT_LIMITS = { purpose: 300, objective: 300, obstacle: 300, reveals: 300, turn: 300 }

function clampWords(value, max) {
  const s = text(value)
  if (s.length <= max) return { value: s, trimmed: false }
  const cut = s.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  const head = space >= Math.floor(max * 0.6) ? cut.slice(0, space) : cut
  return { value: `${head.replace(/[\s.,;:!?-]+$/, '')}…`, trimmed: true }
}

function fitIntent(intent) {
  if (!isObject(intent)) return { intent, trimmed: [] }
  const next = { ...intent }
  const trimmed = []
  const clampField = (obj, key, max, path) => {
    if (typeof obj[key] !== 'string') return
    const res = clampWords(obj[key], max)
    if (res.trimmed) {
      trimmed.push({ path, max, length: text(obj[key]).length })
      obj[key] = res.value
    }
  }
  for (const [key, max] of Object.entries(INTENT_LIMITS)) clampField(next, key, max, `intent.${key}`)
  if (isObject(next.emotion)) {
    next.emotion = { ...next.emotion }
    clampField(next.emotion, 'start', 120, 'intent.emotion.start')
    clampField(next.emotion, 'end', 120, 'intent.emotion.end')
  }
  if (isObject(next.relation)) {
    next.relation = { ...next.relation }
    clampField(next.relation, 'prev', 200, 'intent.relation.prev')
    clampField(next.relation, 'next', 200, 'intent.relation.next')
  }
  return { intent: next, trimmed }
}

function safePackagePath(value) {
  const given = String(value || '').replaceAll('\\', '/')
  if (!given || given.includes('\0') || given.startsWith('/') || /^[a-z]:\//i.test(given)) throw new Error(`Unsafe package path: ${value}`)
  const normalized = path.posix.normalize(given)
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) throw new Error(`Unsafe package path: ${value}`)
  return normalized
}

function screenplayFor(film, scenes) {
  const parts = film.name ? [`Title: ${film.name}`, ''] : []
  for (const scene of scenes) {
    parts.push(scene.heading || 'INT. NEW SCENE - DAY', '')
    for (const element of scene.elements || []) {
      if (element.type === 'dialogue') {
        parts.push(text(element.who).toUpperCase() || 'SPEAKER')
        if (text(element.delivery)) parts.push(`(${text(element.delivery)})`)
        parts.push(text(element.text), '')
      } else parts.push(text(element.text), '')
    }
  }
  return parts.join('\n').trim() + '\n'
}

function issue(list, path, message) {
  list.push({ path, message })
}

function validatePreproduction(data, { characters = [] } = {}) {
  const errors = []
  const warnings = []
  if (!isObject(data)) {
    issue(errors, '$', 'The package root must be a JSON object.')
    return { valid: false, errors, warnings, summary: {}, characters: [] }
  }
  if (data.format !== PREPRODUCTION_FORMAT) issue(errors, 'format', `Use "${PREPRODUCTION_FORMAT}".`)
  if (data.version !== PREPRODUCTION_VERSION) issue(errors, 'version', `This app reads version ${PREPRODUCTION_VERSION}; the package says ${JSON.stringify(data.version)}.`)
  if (!isObject(data.film)) issue(errors, 'film', 'Film details are required.')
  const film = data.film || {}
  if (!text(film.name)) issue(errors, 'film.name', 'Give the film a name.')
  if (!text(film.logline || film.idea)) issue(errors, 'film.logline', 'Add an idea or logline.')
  if (!ASPECTS.has(film.aspect)) issue(errors, 'film.aspect', `Use one of: ${[...ASPECTS].join(', ')}.`)
  if (!['film', 'song', 'series', undefined].includes(film.kind)) issue(errors, 'film.kind', 'Project type is film, song or series.')
  if (!(Number(film.targetSeconds) > 0)) issue(errors, 'film.targetSeconds', 'Target length must be greater than zero.')
  if (film.episodeCount !== undefined && (!Number.isInteger(film.episodeCount) || film.episodeCount < 1)) issue(errors, 'film.episodeCount', 'Episode count is a whole number of at least 1.')
  if (film.episodeSeconds != null && !(Number(film.episodeSeconds) > 0)) issue(errors, 'film.episodeSeconds', 'Episode duration must be greater than zero, or null.')
  if (film.kind === 'series' && film.episodeSeconds && Math.abs(film.episodeCount * film.episodeSeconds - film.targetSeconds) > 0.5) issue(warnings, 'film.targetSeconds', 'Total runtime does not equal episodeCount × episodeSeconds; review the series timing.')
  if (film.language !== undefined && !text(film.language)) issue(errors, 'film.language', 'Dialogue language cannot be empty.')
  if (film.productionLanguage !== undefined && !text(film.productionLanguage)) issue(errors, 'film.productionLanguage', 'Production text language cannot be empty.')
  if (film.languages !== undefined && !Array.isArray(film.languages)) issue(errors, 'film.languages', 'Languages must be an array of language names.')
  if (film.settings?.video && film.settings.video !== 'h3') issue(errors, 'film.settings.video', 'Preproduction packages use MiniMax H3 prompts.')
  if (film.craft !== undefined) {
    if (!isObject(film.craft)) issue(errors, 'film.craft', 'Craft choices are an object: preset, directors, structure.')
    else if (film.craft.preset !== undefined && film.craft.preset !== null && !['hollywood', 'bollywood'].includes(film.craft.preset)) issue(errors, 'film.craft.preset', 'Craft preset is "hollywood" or "bollywood".')
  }
  if (!Array.isArray(data.scenes)) issue(errors, 'scenes', 'Scenes must be an array.')

  const collections = { acts: data.acts || [], cast: data.cast || [], locations: data.locations || [], props: data.props || [], assets: data.assets || [], scenes: data.scenes || [] }
  const ids = new Map()
  const register = (value, at, required = true) => {
    if (!text(value)) {
      if (required) issue(errors, at, 'A stable ID is required.')
      return
    }
    if (ids.has(value)) issue(errors, at, `Duplicate ID "${value}" (first used at ${ids.get(value)}).`)
    else ids.set(value, at)
  }
  for (const [kind, rows] of Object.entries(collections)) {
    if (!Array.isArray(rows)) {
      issue(errors, kind, `${kind} must be an array.`)
      collections[kind] = []
      continue
    }
    rows.forEach((row, index) => {
      if (!isObject(row)) {
        issue(errors, `${kind}[${index}]`, 'Each entry must be an object.')
        rows[index] = {}
      }
      register(rows[index].id, `${kind}[${index}].id`)
    })
  }

  const castIds = new Set(collections.cast.map((c) => c.id))
  const locationIds = new Set(collections.locations.map((l) => l.id))
  const actIds = new Set(collections.acts.map((a) => a.id))
  const assetMap = new Map()
  collections.assets.forEach((asset, index) => {
    const at = `assets[${index}]`
    if (!['image', 'audio'].includes(asset.kind)) issue(errors, `${at}.kind`, 'Asset kind is image or audio.')
    try {
      const safe = safePackagePath(asset.path)
      if (!safe.startsWith('assets/')) issue(errors, `${at}.path`, 'Media must live under assets/.')
      const ext = path.posix.extname(safe).toLowerCase()
      if (asset.kind === 'image' && !IMAGE_EXTENSIONS.has(ext)) issue(errors, `${at}.path`, 'Use PNG, JPG, WebP or GIF images.')
      if (asset.kind === 'audio' && !AUDIO_EXTENSIONS.has(ext)) issue(errors, `${at}.path`, 'Use WAV, MP3, FLAC, M4A, AAC, OGG or OPUS audio.')
    } catch (error) {
      issue(errors, `${at}.path`, error.message)
    }
    if (asset.id) assetMap.set(asset.id, asset)
  })
  const assetRef = (value, at) => {
    if (value == null || value === '') return
    if (!assetMap.has(value)) issue(errors, at, `No asset with ID "${value}".`)
  }
  collections.cast.forEach((person, index) => assetRef(person.face, `cast[${index}].face`))
  collections.locations.forEach((location, i) => {
    list(location.pictures).forEach((ref, j) => assetRef(ref, `locations[${i}].pictures[${j}]`))
    list(location.angles).forEach((angle, j) => assetRef(angle?.asset || angle?.file, `locations[${i}].angles[${j}]`))
  })
  collections.props.forEach((prop, i) => list(prop.pictures).forEach((ref, j) => assetRef(ref, `props[${i}].pictures[${j}]`)))

  const characterPreview = collections.cast.map((person) => {
    const byId = characters.find((c) => c.id === person.characterId)
    const byName = characters.find((c) => firstName(c.name) === firstName(person.as))
    return { externalId: person.id, name: person.as, suggestedCharacterId: byId?.id || byName?.id || null, choices: characters.map((c) => ({ id: c.id, name: c.name })) }
  })
  const castMap = new Map(collections.cast.map((person) => [person.id, person]))
  const castName = (value) => castMap.get(value)?.as || value
  let shotCount = 0
  let beatCount = 0
  let dialogueCount = 0
  let promptCount = 0
  collections.scenes.forEach((scene, sceneIndex) => {
    const sceneAt = `scenes[${sceneIndex}]`
    if (!text(scene.heading)) issue(errors, `${sceneAt}.heading`, 'Every scene needs a heading.')
    if (scene.actId && actIds.size && !actIds.has(scene.actId)) issue(errors, `${sceneAt}.actId`, `No act with ID "${scene.actId}".`)
    if (scene.locationId && !locationIds.has(scene.locationId)) issue(errors, `${sceneAt}.locationId`, `No location with ID "${scene.locationId}".`)
    if (!Array.isArray(scene.elements)) issue(errors, `${sceneAt}.elements`, 'Scene elements must be an array.')
    if (!Array.isArray(scene.shots)) issue(errors, `${sceneAt}.shots`, 'Scene shots must be an array.')
    const scriptLines = []
    list(scene.elements).forEach((element, index) => {
      if (!isObject(element)) {
        issue(errors, `${sceneAt}.elements[${index}]`, 'Each scene element must be an object.')
        return
      }
      if (!['action', 'dialogue'].includes(element.type)) issue(errors, `${sceneAt}.elements[${index}].type`, 'Element type is action or dialogue.')
      if (!text(element.text)) issue(errors, `${sceneAt}.elements[${index}].text`, 'An action or dialogue element needs words.')
      if (element.type === 'dialogue') {
        dialogueCount++
        if (!text(element.who)) issue(errors, `${sceneAt}.elements[${index}].who`, 'Dialogue needs a speaker.')
        scriptLines.push(text(element.text).replace(/\s+/g, ' '))
      }
    })
    const shotLines = []
    list(scene.shots).forEach((shot, shotIndex) => {
      shotCount++
      const at = `${sceneAt}.shots[${shotIndex}]`
      if (!isObject(shot)) {
        issue(errors, at, 'Each shot must be an object.')
        return
      }
      register(shot.id, `${at}.id`)
      const seconds = Number(shot.seconds)
      if (!(seconds >= 1 && seconds <= 15)) issue(errors, `${at}.seconds`, 'H3 shots are 1–15 seconds.')
      if (!text(shot.action)) issue(warnings, `${at}.action`, 'The shot has no action.')
      if (!Array.isArray(shot.characters)) issue(errors, `${at}.characters`, 'Characters must be an array of cast IDs or names.')
      for (const person of list(shot.characters)) if (castIds.size && !castIds.has(person) && !collections.cast.some((c) => firstName(c.as) === firstName(person))) issue(warnings, `${at}.characters`, `"${person}" is not in the cast; it will be treated as a name.`)
      if (shot.speaker && castIds.size && !castIds.has(shot.speaker) && !collections.cast.some((c) => firstName(c.as) === firstName(shot.speaker))) issue(warnings, `${at}.speaker`, `"${shot.speaker}" is not in the cast; it will be treated as a name.`)
      if (shot.line) {
        shotLines.push(text(shot.line).replace(/\s+/g, ' '))
        if (!text(shot.speaker)) issue(errors, `${at}.speaker`, 'A spoken line needs a speaker.')
      }
      if (shot.promptFor && shot.promptFor !== 'h3') issue(errors, `${at}.promptFor`, 'Prompts must be for H3.')
      if (text(shot.prompt)) {
        promptCount++
        const person = castMap.get(shot.character)
        const findings = lintPrompt(shot.prompt, { mode: 'text', seconds: seconds || 5, media: [], character: person?.characterId || null })
        for (const finding of findings) issue(finding.level === 'error' ? errors : warnings, `${at}.prompt`, `${finding.code}: ${finding.message}`)
      } else issue(warnings, `${at}.prompt`, 'The shot has no H3 prompt yet.')
      try {
        if (shot.intent) {
          const { intent: fitted, trimmed } = fitIntent(shot.intent)
          for (const entry of trimmed) issue(warnings, `${at}.${entry.path}`, `${entry.path} is ${entry.length} characters (max ${entry.max}); it will be shortened on import.`)
          cleanIntent(fitted)
        }
        if (shot.locks) cleanLocks(shot.locks)
        if (shot.motion_style) cleanMotionStyle(shot.motion_style)
      } catch (error) {
        issue(errors, at, error.message)
      }
      assetRef(shot.sketch, `${at}.sketch`)
      assetRef(shot.voice, `${at}.voice`)
      if (shot.continues && shotIndex === 0) issue(errors, `${at}.continues`, 'The first shot in a scene cannot continue from an earlier shot.')
      const beats = list(shot.beats)
      if (!beats.length) issue(warnings, `${at}.beats`, 'The shot has no timed beats; one will be created from its action.')
      if (beats.length > 5) issue(errors, `${at}.beats`, 'A shot takes up to five beats.')
      let cursor = 0
      beats.forEach((beat, beatIndex) => {
        beatCount++
        if (!isObject(beat)) {
          issue(errors, `${at}.beats[${beatIndex}]`, 'Each beat must be an object.')
          return
        }
        register(beat.id, `${at}.beats[${beatIndex}].id`, false)
        const from = Number(beat.from)
        const to = Number(beat.to)
        const beatAt = `${at}.beats[${beatIndex}]`
        if (!(from >= 0 && to > from)) issue(errors, `${beatAt}`, 'Each beat needs a start and an end after the start.')
        if (Math.abs(from - cursor) > 0.0001) issue(errors, `${beatAt}.from`, `Expected ${cursor}s so the beats cover the shot without a gap or overlap.`)
        if (!Number.isInteger(from * 4) || !Number.isInteger(to * 4)) issue(errors, `${beatAt}`, 'Beat times use quarter-second boundaries.')
        if (to > seconds + 0.0001) issue(errors, `${beatAt}.to`, `Beat ends after the ${seconds}s shot.`)
        cursor = to
        if (!text(beat.action) && !text(beat.dialogue)) issue(warnings, `${beatAt}.action`, 'The beat has no action or dialogue.')
        if (text(beat.framing) && !normalizeFraming(beat.framing)) issue(warnings, `${beatAt}.framing`, `Framing "${text(beat.framing)}" is not a standard size (${Object.keys(SHOT_SIZES).join(', ')}); it will be omitted on import.`)
        assetRef(beat.image, `${beatAt}.image`)
      })
      if (beats.length && seconds > 0 && Math.abs(cursor - seconds) > 0.0001) issue(errors, `${at}.beats`, `The beats end at ${cursor}s; they must end at ${seconds}s.`)
      try {
        cleanBeats(
          beats.map((beat) => ({ ...beat, framing: text(beat.framing) ? normalizeFraming(beat.framing) || undefined : undefined, secondary_motion: undefined })),
          seconds || 5,
          { motionStyle: shot.motion_style || 'live_action' }
        )
      } catch (error) {
        issue(errors, `${at}.beats`, error.message)
      }
    })
    if (scriptLines.join(' ') !== shotLines.join(' ')) issue(warnings, sceneAt, 'Shot dialogue does not exactly match the screenplay dialogue and order.')
  })
  const referenced = new Set()
  const collect = (value) => value && referenced.add(value)
  collections.cast.forEach((c) => collect(c.face))
  collections.locations.forEach((l) => (list(l.pictures).forEach(collect), list(l.angles).forEach((a) => collect(a?.asset || a?.file))))
  collections.props.forEach((p) => list(p.pictures).forEach(collect))
  collections.scenes.forEach((s) => list(s.shots).forEach((s) => (collect(s?.sketch), collect(s?.voice), list(s?.beats).forEach((b) => collect(b?.image)))))
  collections.assets.forEach((asset, i) => {
    if (!referenced.has(asset.id)) issue(warnings, `assets[${i}]`, 'This asset is not referenced by the production; it will still be preserved.')
  })
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    characters: characterPreview,
    summary: {
      name: film.name,
      generator: data.source?.generator?.name || 'External package',
      acts: collections.acts.length || (collections.scenes.length ? 1 : 0),
      scenes: collections.scenes.length,
      shots: shotCount,
      beats: beatCount,
      dialogue: dialogueCount,
      prompts: promptCount,
      cast: collections.cast.length,
      locations: collections.locations.length,
      props: collections.props.length,
      assets: collections.assets.length
    }
  }
}

function parseManifest(raw) {
  if (Buffer.byteLength(raw) > MAX_MANIFEST) throw new Error(`preproduction.json is too large (${megabytes(MAX_MANIFEST)} MB maximum).`)
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new Error(`preproduction.json is not valid JSON: ${error.message}`)
  }
}

async function loadSource(source) {
  const file = path.resolve(String(source || ''))
  if (!fs.existsSync(file)) throw new Error('Choose a preproduction JSON file, ZIP or folder that exists.')
  const stat = fs.statSync(file)
  if (stat.isDirectory()) {
    const manifest = path.join(file, 'preproduction.json')
    if (!fs.existsSync(manifest)) throw new Error('That folder has no preproduction.json.')
    const raw = fs.readFileSync(manifest, 'utf8')
    return {
      data: parseManifest(raw),
      raw,
      readText: async (name) => {
        const target = path.join(file, name)
        return fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null
      },
      readAsset: async (asset) => {
        const safe = safePackagePath(asset.path)
        const target = path.resolve(file, safe)
        if (!target.startsWith(`${path.resolve(file)}${path.sep}`)) throw new Error(`Asset escapes the package folder: ${asset.path}`)
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error(`Missing asset: ${asset.path}`)
        if (fs.statSync(target).size > MAX_ASSET) throw new Error(`Asset is over 50 MB: ${asset.path}`)
        return fs.readFileSync(target)
      }
    }
  }
  if (stat.size > MAX_PACKAGE) throw new Error(`The package is too large (${megabytes(MAX_PACKAGE)} MB maximum).`)
  if (path.extname(file).toLowerCase() === '.json') {
    const root = path.dirname(file)
    const raw = fs.readFileSync(file, 'utf8')
    return {
      data: parseManifest(raw),
      raw,
      readText: async (name) => {
        const target = path.join(root, name)
        return fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null
      },
      readAsset: async (asset) => {
        const safe = safePackagePath(asset.path)
        const target = path.resolve(root, safe)
        if (!target.startsWith(`${root}${path.sep}`)) throw new Error(`Asset escapes the package folder: ${asset.path}`)
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error(`Missing asset: ${asset.path}`)
        if (fs.statSync(target).size > MAX_ASSET) throw new Error(`Asset is over 50 MB: ${asset.path}`)
        return fs.readFileSync(target)
      }
    }
  }
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  const files = Object.values(zip.files).filter((entry) => !entry.dir)
  for (const entry of files) safePackagePath(entry.name)
  const manifests = files.filter((entry) => path.posix.basename(entry.name) === 'preproduction.json')
  if (manifests.length !== 1) throw new Error(`The ZIP needs exactly one preproduction.json; found ${manifests.length}.`)
  const manifest = manifests[0]
  const root = manifest.name.slice(0, -'preproduction.json'.length)
  const raw = await manifest.async('string')
  return {
    data: parseManifest(raw),
    raw,
    readText: async (name) => {
      const entry = zip.file(`${root}${name}`)
      return entry ? entry.async('string') : null
    },
    readAsset: async (asset) => {
      const safe = safePackagePath(asset.path)
      const entry = zip.file(`${root}${safe}`)
      if (!entry) throw new Error(`Missing asset: ${asset.path}`)
      const bytes = await entry.async('uint8array')
      if (bytes.byteLength > MAX_ASSET) throw new Error(`Asset is over 50 MB: ${asset.path}`)
      return Buffer.from(bytes)
    }
  }
}

export class Preproductions {
  constructor({ dataDir, productions, characters = () => [], skillsDir = '' }) {
    this.dataDir = dataDir
    this.productions = productions
    this.characters = characters
    // The director-skills craft library (MIT, github.com/0xhughs/director-skills) bundled into the agent kit
    this.skillsDir = skillsDir
  }

  async inspect(source) {
    const loaded = await loadSource(source)
    const report = validatePreproduction(loaded.data, { characters: this.characters() })
    report.fingerprint = hash(loaded.raw)
    let total = 0
    for (const [index, asset] of (loaded.data.assets || []).entries()) {
      try {
        const bytes = await loaded.readAsset(asset)
        total += bytes.byteLength
        if (total > MAX_TOTAL_ASSETS) throw new Error('Package assets exceed 250 MB.')
        if (asset.sha256 && hash(bytes) !== asset.sha256.toLowerCase()) throw new Error(`SHA-256 does not match ${asset.path}.`)
      } catch (error) {
        issue(report.errors, `assets[${index}].path`, error.message)
      }
    }
    if (!loaded.data.screenplay) {
      const screenplay = await loaded.readText('screenplay.md')
      if (screenplay) loaded.data.screenplay = screenplay
    }
    const notes = await loaded.readText('production-notes.md')
    if (notes && !loaded.data.documentation?.productionNotes) loaded.data.documentation = { ...(loaded.data.documentation || {}), productionNotes: notes }
    report.valid = report.errors.length === 0
    return report
  }

  async import(source, { fingerprint = null, characters = {} } = {}) {
    const loaded = await loadSource(source)
    if (fingerprint && hash(loaded.raw) !== fingerprint) throw new Error('The package changed after it was inspected. Inspect it again before importing.')
    const report = validatePreproduction(loaded.data, { characters: this.characters() })
    if (!loaded.data.screenplay) loaded.data.screenplay = await loaded.readText('screenplay.md')
    const notes = await loaded.readText('production-notes.md')
    if (notes && !loaded.data.documentation?.productionNotes) loaded.data.documentation = { ...(loaded.data.documentation || {}), productionNotes: notes }
    if (!report.valid) {
      const error = new Error(`Fix ${report.errors.length} package error${report.errors.length === 1 ? '' : 's'} before importing. ${report.errors[0].message}`)
      error.report = report
      throw error
    }
    const productionId = randomUUID().slice(0, 8)
    const finalDir = path.join(this.dataDir, 'preproduction', `${productionId}-package`)
    const tempDir = `${finalDir}.${process.pid}.tmp`
    fs.rmSync(tempDir, { recursive: true, force: true })
    const assetPaths = new Map()
    try {
      let total = 0
      for (const asset of loaded.data.assets || []) {
        const bytes = await loaded.readAsset(asset)
        total += bytes.byteLength
        if (total > MAX_TOTAL_ASSETS) throw new Error('Package assets exceed 250 MB.')
        if (asset.sha256 && hash(bytes) !== asset.sha256.toLowerCase()) throw new Error(`SHA-256 does not match ${asset.path}.`)
        const safe = safePackagePath(asset.path)
        const target = path.join(tempDir, safe)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, bytes)
        assetPaths.set(asset.id, target)
      }
      fs.mkdirSync(tempDir, { recursive: true })
      fs.writeFileSync(path.join(tempDir, 'preproduction.json'), loaded.raw)
      if (loaded.data.screenplay) fs.writeFileSync(path.join(tempDir, 'screenplay.md'), loaded.data.screenplay)
      if (loaded.data.documentation?.productionNotes) fs.writeFileSync(path.join(tempDir, 'production-notes.md'), loaded.data.documentation.productionNotes)
      const finalAssets = new Map([...assetPaths].map(([id, file]) => [id, file.startsWith(`${tempDir}${path.sep}`) ? path.join(finalDir, path.relative(tempDir, file)) : file]))
      const film = this.productionFromPackage(loaded.data, productionId, path.join(finalDir, 'preproduction.json'), finalAssets, characters, loaded.raw)
      fs.renameSync(tempDir, finalDir)
      try {
        this.productions.write(film)
      } catch (error) {
        fs.rmSync(finalDir, { recursive: true, force: true })
        throw error
      }
      return film
    } catch (error) {
      fs.rmSync(tempDir, { recursive: true, force: true })
      throw error
    }
  }

  productionFromPackage(data, productionId, sourcePackage, assetPaths, characterChoices, raw) {
    const external = { acts: {}, scenes: {}, shots: {}, beats: {}, cast: {}, locations: {}, props: {} }
    const sourceActs = data.acts?.length ? data.acts : [{ id: 'act-1', title: 'Act 1', minutes: Math.max(1, Math.round((data.film.targetSeconds || 120) / 60)) }]
    const mapIds = (rows, key) => Object.fromEntries(rows.map((row) => {
      const internal = id6()
      external[key][internal] = row.id
      return [row.id, internal]
    }))
    const actIds = mapIds(sourceActs, 'acts')
    const castIds = mapIds(data.cast || [], 'cast')
    const locationIds = mapIds(data.locations || [], 'locations')
    const propIds = mapIds(data.props || [], 'props')
    const cast = (data.cast || []).map((person) => {
      const available = this.characters()
      const hasChoice = Object.prototype.hasOwnProperty.call(characterChoices, person.id)
      const choice = hasChoice ? characterChoices[person.id] : person.characterId
      const suggested = choice && available.some((c) => c.id === choice) ? choice : hasChoice ? null : available.find((c) => firstName(c.name) === firstName(person.as))?.id || null
      return {
        id: castIds[person.id],
        ...(suggested ? { characterId: suggested, as: person.as, face: assetPaths.get(person.face) || null } : { characterId: null, as: person.as, description: person.description || '', face: assetPaths.get(person.face) || null }),
        ...(text(person.outfit) ? { outfit: text(person.outfit) } : {}),
        ...(text(person.voiceNote) ? { voiceNote: text(person.voiceNote) } : {})
      }
    })
    const nativeCast = new Map((data.cast || []).map((person, index) => [person.id, { ...person, native: cast[index], internalId: castIds[person.id] }]))
    const personName = (value) => nativeCast.get(value)?.as || text(value)
    const mainCharacter = (value) => nativeCast.get(value)?.native.characterId || 'none'
    const locations = (data.locations || []).map((location) => ({
      id: locationIds[location.id],
      name: location.name,
      description: location.description || '',
      prompt: location.prompt || '',
      pictures: (location.pictures || []).map((ref) => assetPaths.get(ref)).filter(Boolean),
      angles: (location.angles || []).map((angle) => ({ ...angle, file: assetPaths.get(angle.asset || angle.file) || null })).filter((angle) => angle.file)
    }))
    const locationNames = new Map(locations.map((location) => [location.id, location.name]))
    const scenes = []
    const storyboardImages = {}
    let shotCount = 0
    for (const [sceneIndex, sourceScene] of (data.scenes || []).entries()) {
      const sceneId = id6()
      external.scenes[sceneId] = sourceScene.id
      const scene = {
        id: sceneId,
        heading: sourceScene.heading,
        location: locationNames.get(locationIds[sourceScene.locationId]) || sourceScene.location || '',
        time: sourceScene.time || 'DAY',
        ...(sourceScene.inside !== undefined ? { inside: !!sourceScene.inside } : {}),
        ...(sourceScene.animatorNotes ? { animatorNotes: sourceScene.animatorNotes } : {}),
        elements: (sourceScene.elements || []).map((element) => ({ ...element, ...(element.type === 'dialogue' ? { who: personName(element.who) } : {}) })),
        shots: [],
        actId: actIds[sourceScene.actId] || Object.values(actIds)[0]
      }
      for (const sourceShot of sourceScene.shots || []) {
        shotCount++
        const shotId = id6()
        external.shots[shotId] = sourceShot.id
        const shot = {
          id: shotId,
          action: sourceShot.action || '',
          staging: sourceShot.staging || '',
          camera: sourceShot.camera || '',
          ends: sourceShot.ends || '',
          characters: (sourceShot.characters || []).map(personName),
          speaker: personName(sourceShot.speaker),
          line: sourceShot.line || '',
          animatorNotes: sourceShot.animatorNotes || '',
          seconds: Math.min(15, Math.max(1, Number(sourceShot.seconds) || 5)),
          prompt: sourceShot.prompt || '',
          promptFor: 'h3',
          ...(sourceShot.language ? { language: sourceShot.language } : {}),
          character: mainCharacter(sourceShot.character),
          projectId: null,
          voiceLine: null,
          ...(sourceShot.seed != null ? { seed: Math.max(0, Math.floor(Number(sourceShot.seed)) || 0) } : {}),
          ...(sourceShot.intent ? (() => { const cleaned = cleanIntent(fitIntent(sourceShot.intent).intent); return cleaned ? { intent: cleaned } : {} })() : {}),
          ...(sourceShot.locks ? { locks: sourceShot.locks } : {}),
          ...(sourceShot.motion_style ? { motion_style: sourceShot.motion_style } : {}),
          ...(sourceShot.stage ? { stage: sourceShot.stage } : {}),
          ...(sourceShot.continues ? { continues: true } : {}),
          sketch: assetPaths.get(sourceShot.sketch) || null,
          sketchStale: false
        }
        if (sourceShot.voice && assetPaths.has(sourceShot.voice)) {
          const asset = data.assets.find((a) => a.id === sourceShot.voice)
          shot.voiceLine = { file: assetPaths.get(sourceShot.voice), duration: Number(asset.duration) || 0, external: true }
          shot.seconds = Math.min(15, Math.max(shot.seconds, Math.ceil(shot.voiceLine.duration + 0.5)))
        }
        const sourceBeats = sourceShot.beats?.length ? sourceShot.beats : [{ from: 0, to: shot.seconds, action: shot.action, camera: shot.camera }]
        shot.beats = sourceBeats.map((sourceBeat) => {
          const beatId = id6()
          external.beats[beatId] = sourceBeat.id
          const beat = { ...sourceBeat, id: beatId, from: Number(sourceBeat.from), to: Number(sourceBeat.to) }
          if (beat.framing !== undefined) {
            const framing = normalizeFraming(beat.framing)
            if (framing) beat.framing = framing
            else delete beat.framing
          }
          delete beat.storyboardPrompt
          delete beat.image
          delete beat.approved
          return beat
        })
        if (!shot.sketch) {
          const firstImage = sourceBeats.find((beat) => assetPaths.has(beat.image))
          if (firstImage) shot.sketch = assetPaths.get(firstImage.image)
        }
        sourceBeats.forEach((sourceBeat, index) => {
          if (!assetPaths.has(sourceBeat.image)) return
          const beat = shot.beats[index]
          storyboardImages[beat.id] = {
            status: 'ready',
            file: assetPaths.get(sourceBeat.image),
            model: 'external',
            // Package storyboard images are external previz references, not native-generation claims. The package
            // contract migrates them into the current review format while model: 'external' preserves provenance.
            style: STORYBOARD_STYLE,
            prompt: sourceBeat.storyboardPrompt || storyboardPrompt({ ...data.film, locations }, scene, shot, beat),
            sourceFingerprint: beatFingerprint(shot, normalizeBeats(shot)[index]),
            approved: sourceBeat.approved === true,
            revision: 1,
            finishedAt: now()
          }
        })
        scene.shots.push(shot)
      }
      scenes.push(scene)
    }
    const createdAt = now()
    return {
      id: productionId,
      kind: 'short',
      name: data.film.name,
      logline: data.film.logline || data.film.idea || '',
      aspect: data.film.aspect,
      targetSeconds: Number(data.film.targetSeconds) || scenes.flatMap((s) => s.shots).reduce((n, s) => n + s.seconds, 0) || 120,
      projectType: data.film.kind || 'film',
      episodeCount: Math.max(1, Math.floor(Number(data.film.episodeCount) || 1)),
      episodeSeconds: data.film.episodeSeconds != null ? Number(data.film.episodeSeconds) : null,
      productionLanguage: text(data.film.productionLanguage) || 'English',
      language: text(data.film.language) || 'English',
      languages: [...new Set([text(data.film.language) || 'English', ...(Array.isArray(data.film.languages) ? data.film.languages.map(text).filter(Boolean) : [])])],
      step: shotCount ? 'board' : 'story',
      story: data.documentation?.story || '',
      createdAt,
      cast,
      locations,
      props: (data.props || []).map((prop) => ({ id: propIds[prop.id], name: prop.name, description: prop.description || '', pictures: (prop.pictures || []).map((ref) => assetPaths.get(ref)).filter(Boolean) })),
      look: { notes: '', loras: [], ...(data.film.look || {}) },
      settings: { picture: data.film.settings?.picture || 'auto', speed: data.film.settings?.speed || null, video: 'h3' },
      script: { text: data.screenplay || screenplayFor(data.film, data.scenes || []), updatedAt: createdAt },
      acts: sourceActs.map((act) => ({ id: actIds[act.id], title: act.title, minutes: Number(act.minutes) || Math.max(1, Math.round((data.film.targetSeconds || 120) / 60)), ...(act.episode ? { episode: act.episode } : {}), ...(act.seconds ? { seconds: act.seconds } : {}) })),
      scenes,
      breakdown: shotCount ? { state: 'done', scenes: scenes.length, scenesDone: scenes.length, shots: shotCount, shotsDone: shotCount, error: null, at: createdAt, external: true } : null,
      storyboard: { images: storyboardImages, approved: false, sourceStoryRevision: 1 },
      editId: null,
      preproduction: {
        format: PREPRODUCTION_FORMAT,
        version: PREPRODUCTION_VERSION,
        source: { ...(data.source || {}), importedAt: createdAt, fingerprint: hash(raw) },
        sourcePackage,
        assetPaths: Object.fromEntries(assetPaths),
        externalIds: external,
        documentation: data.documentation || {},
        extensions: data.extensions || {},
        original: clone(data)
      }
    }
  }

  exportDocument(film) {
    const original = film.preproduction?.original || {}
    const external = film.preproduction?.externalIds || { acts: {}, scenes: {}, shots: {}, beats: {}, cast: {}, locations: {}, props: {} }
    const media = []
    const mediaIds = new Map()
    const usedAssetIds = new Set()
    const originalAssetByFile = new Map(Object.entries(film.preproduction?.assetPaths || {}).map(([id, file]) => [path.resolve(file), (original.assets || []).find((asset) => asset.id === id)]).filter(([, asset]) => asset))
    const addAsset = (file, kind, duration = undefined, preferredId = null) => {
      if (!file) return null
      const source = path.resolve(file)
      if (mediaIds.has(source)) return mediaIds.get(source)
      const previous = originalAssetByFile.get(source)
      let id = preferredId || previous?.id
      if (!id || usedAssetIds.has(id)) {
        do { id = `asset-${media.length + 1}` } while (usedAssetIds.has(id))
      }
      const safeName = path.basename(source).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || `${id}.${kind === 'image' ? 'png' : 'wav'}`
      const asset = { ...previous, id, kind: previous?.kind || kind, path: previous?.path || `assets/${kind === 'image' ? 'images' : 'audio'}/${String(media.length + 1).padStart(3, '0')}-${safeName}`, source, ...(duration ? { duration } : {}) }
      media.push(asset)
      usedAssetIds.add(id)
      mediaIds.set(source, id)
      return id
    }
    const originalCast = new Map((original.cast || []).map((c) => [c.id, c]))
    const cast = (film.cast || []).map((person) => {
      const externalId = external.cast?.[person.id] || person.id || `cast-${id6()}`
      const previous = originalCast.get(externalId) || {}
      return {
        ...previous,
        id: externalId,
        characterId: person.characterId || null,
        as: person.as,
        description: person.description || previous.description || '',
        outfit: person.outfit || '',
        voiceNote: person.voiceNote || previous.voiceNote || '',
        face: addAsset(person.face, 'image')
      }
    })
    const castByName = new Map(cast.map((c) => [firstName(c.as), c.id]))
    const personId = (name) => castByName.get(firstName(name)) || name
    const mainCast = (characterId, speaker, characters) => cast.find((c) => c.characterId && c.characterId === characterId)?.id || personId(speaker || characters?.[0] || '')
    const locations = (film.locations || []).map((location) => ({
      id: external.locations?.[location.id] || location.id,
      name: location.name,
      description: location.description || '',
      prompt: location.prompt || '',
      pictures: (location.pictures || []).map((file) => addAsset(file, 'image')).filter(Boolean),
      angles: (location.angles || []).map((angle) => ({ ...angle, file: undefined, asset: addAsset(angle.file, 'image') })).filter((angle) => angle.asset)
    }))
    const locationByName = new Map(locations.map((l) => [l.name.toLowerCase(), l.id]))
    const scenes = (film.scenes || []).map((scene) => ({
      id: external.scenes?.[scene.id] || scene.id,
      actId: external.acts?.[scene.actId] || scene.actId,
      heading: scene.heading,
      location: scene.location || '',
      locationId: locationByName.get((scene.location || '').toLowerCase()) || '',
      time: scene.time || 'DAY',
      ...(scene.inside !== undefined ? { inside: scene.inside } : {}),
      ...(scene.animatorNotes ? { animatorNotes: scene.animatorNotes } : {}),
      elements: (scene.elements || []).map((element) => ({ ...element, ...(element.type === 'dialogue' ? { who: personId(element.who) } : {}) })),
      shots: (scene.shots || []).map((shot) => ({
        id: external.shots?.[shot.id] || shot.id,
        action: shot.action || '',
        staging: shot.staging || '',
        camera: shot.camera || '',
        ends: shot.ends || '',
        characters: (shot.characters || []).map(personId),
        speaker: personId(shot.speaker),
        line: shot.line || '',
        seconds: shot.seconds,
        seed: shot.seed ?? null,
        character: mainCast(shot.character, shot.speaker, shot.characters),
        prompt: shot.prompt || '',
        promptFor: 'h3',
        language: shot.language || film.language || 'English',
        ...(shot.intent ? { intent: shot.intent } : {}),
        ...(shot.locks ? { locks: shot.locks } : {}),
        ...(shot.motion_style ? { motion_style: shot.motion_style } : {}),
        ...(shot.stage ? { stage: shot.stage } : {}),
        ...(shot.continues ? { continues: true } : {}),
        animatorNotes: shot.animatorNotes || '',
        sketch: addAsset(shot.sketch, 'image'),
        voice: addAsset(shot.voiceLine?.file, 'audio', shot.voiceLine?.duration),
        beats: normalizeBeats(shot).map((beat) => {
          const source = (shot.beats || []).find((b) => b.id === beat.id) || beat
          const record = film.storyboard?.images?.[beat.id]
          return {
            ...source,
            id: external.beats?.[beat.id] || beat.id,
            from: beat.fromFrame / 24,
            to: beat.toFrame / 24,
            storyboardPrompt: record?.prompt || storyboardPrompt(film, scene, shot, beat),
            image: addAsset(record?.file, 'image'),
            approved: !!record?.approved
          }
        })
      }))
    }))
    for (const [id, file] of Object.entries(film.preproduction?.assetPaths || {})) {
      const previous = (original.assets || []).find((asset) => asset.id === id)
      if (previous) addAsset(file, previous.kind, previous.duration, id)
    }
    const data = {
      ...clone(original),
      format: PREPRODUCTION_FORMAT,
      version: PREPRODUCTION_VERSION,
      source: { ...(film.preproduction?.source || original.source || {}), id: film.preproduction?.source?.id || original.source?.id || film.id, exportedAt: now(), generator: { name: 'Techlit Studio', version: '1' } },
      film: {
        ...(original.film || {}),
        name: film.name,
        logline: film.logline,
        aspect: film.aspect,
        targetSeconds: film.targetSeconds,
        kind: film.projectType || original.film?.kind || 'film',
        episodeCount: film.episodeCount || 1,
        episodeSeconds: film.episodeSeconds ?? null,
        productionLanguage: film.productionLanguage || 'English',
        language: film.language || 'English',
        languages: film.languages || [film.language || 'English'],
        look: film.look || { notes: '', loras: [] },
        settings: { picture: film.settings?.picture || 'auto', speed: film.settings?.speed || null, video: 'h3' }
      },
      acts: (film.acts || []).map((act) => ({ id: external.acts?.[act.id] || act.id, title: act.title, minutes: act.minutes, ...(act.episode ? { episode: act.episode } : {}), ...(act.seconds ? { seconds: act.seconds } : {}) })),
      cast,
      locations,
      props: (film.props || []).map((prop) => ({ id: external.props?.[prop.id] || prop.id, name: prop.name, description: prop.description || '', pictures: (prop.pictures || []).map((file) => addAsset(file, 'image')).filter(Boolean) })),
      assets: media.map(({ source, ...asset }) => asset),
      scenes,
      screenplay: film.script?.text || screenplayFor(film, film.scenes || []),
      documentation: film.preproduction?.documentation || original.documentation || {},
      extensions: film.preproduction?.extensions || original.extensions || {}
    }
    return { data, media }
  }

  async export(filmId, destination) {
    const film = this.productions.get(filmId)
    const { data, media } = this.exportDocument(film)
    for (const [index, asset] of media.entries()) {
      if (!fs.existsSync(asset.source) || !fs.statSync(asset.source).isFile()) throw new Error(`Missing media for export: ${asset.source}`)
      const bytes = fs.readFileSync(asset.source)
      asset.bytes = bytes
      data.assets[index].sha256 = hash(bytes)
    }
    const zip = new JSZip()
    zip.file('preproduction.json', JSON.stringify(data, null, 2))
    zip.file('screenplay.md', data.screenplay)
    const notes = data.documentation?.productionNotes || Object.entries(data.documentation || {}).map(([key, value]) => `## ${key}\n\n${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`).join('\n\n')
    zip.file('production-notes.md', typeof notes === 'string' ? notes : JSON.stringify(notes, null, 2))
    for (const asset of media) zip.file(asset.path, asset.bytes)
    zip.file('checksums.json', JSON.stringify(Object.fromEntries(data.assets.map((asset) => [asset.path, asset.sha256 || null])), null, 2))
    await writeZip(zip, destination)
    return destination
  }

  async agentKit(destination) {
    const zip = new JSZip()
    zip.file('README.md', PREPRODUCTION_README)
    zip.file('AGENT_INSTRUCTIONS.md', PREPRODUCTION_AGENT_INSTRUCTIONS)
    zip.file('preproduction.schema.json', JSON.stringify(PREPRODUCTION_JSON_SCHEMA, null, 2))
    zip.file('example/preproduction.json', JSON.stringify(EXAMPLE_PREPRODUCTION, null, 2))
    zip.file('example/screenplay.md', EXAMPLE_PREPRODUCTION.screenplay)
    zip.file('example/production-notes.md', EXAMPLE_PREPRODUCTION.documentation.productionNotes)
    if (this.skillsDir && fs.existsSync(this.skillsDir)) {
      const entries = fs.readdirSync(this.skillsDir, { recursive: true }).sort()
      for (const entry of entries) {
        const full = path.join(this.skillsDir, String(entry))
        if (!fs.statSync(full).isFile()) continue
        zip.file(`director-skills/${String(entry).split(path.sep).join('/')}`, fs.readFileSync(full))
      }
    }
    await writeZip(zip, destination)
    return destination
  }
}

async function writeZip(zip, destination) {
  const target = path.resolve(destination)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  const temp = `${target}.${process.pid}.tmp`
  fs.writeFileSync(temp, bytes)
  fs.renameSync(temp, target)
}

export { EXAMPLE_PREPRODUCTION, PREPRODUCTION_JSON_SCHEMA, safePackagePath, screenplayFor, validatePreproduction }
