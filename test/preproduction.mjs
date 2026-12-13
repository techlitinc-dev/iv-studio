import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { Productions } from '../src/service/productions.js'
import { Storyboards, beatAnimaticPlan } from '../src/service/storyboard.js'
import { EXAMPLE_PREPRODUCTION, Preproductions, safePackagePath, validatePreproduction } from '../src/service/preproduction.js'

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = path.join(REPO, 'resources', 'agent-skills', 'director-skills')

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const clone = (value) => structuredClone(value)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-preproduction-'))
  const source = path.join(root, 'source')
  fs.mkdirSync(path.join(source, 'assets', 'images'), { recursive: true })
  const data = clone(EXAMPLE_PREPRODUCTION)
  data.film.kind = 'series'
  data.film.episodeCount = 3
  data.film.episodeSeconds = 4
  data.film.targetSeconds = 12
  data.film.productionLanguage = 'English'
  data.film.language = 'Hindi'
  data.film.languages = ['Hindi', 'English']
  data.scenes[0].shots[1].language = 'Hindi'
  data.scenes[0].shots[1].beats[0].language = 'Hindi'
  data.scenes[0].elements[1].language = 'Hindi'
  const face = Buffer.from('external face image')
  const board = Buffer.from('external storyboard image')
  const spare = Buffer.from('unreferenced documentation image')
  fs.writeFileSync(path.join(source, 'assets', 'images', 'face.png'), face)
  fs.writeFileSync(path.join(source, 'assets', 'images', 'board.png'), board)
  fs.writeFileSync(path.join(source, 'assets', 'images', 'spare.png'), spare)
  data.assets = [
    { id: 'face-asset', kind: 'image', path: 'assets/images/face.png', sha256: sha(face) },
    { id: 'board-asset', kind: 'image', path: 'assets/images/board.png', sha256: sha(board) },
    { id: 'spare-asset', kind: 'image', path: 'assets/images/spare.png', sha256: sha(spare) }
  ]
  data.cast[0].face = 'face-asset'
  data.scenes[0].shots[0].sketch = 'board-asset'
  data.scenes[0].shots[0].beats[0].image = 'board-asset'
  data.scenes[0].shots[0].beats[0].approved = true
  data.scenes[0].shots[1].beats[0].image = 'board-asset'
  fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify(data, null, 2))
  fs.writeFileSync(path.join(source, 'screenplay.md'), data.screenplay)
  fs.writeFileSync(path.join(source, 'production-notes.md'), data.documentation.productionNotes)
  const characters = [{ id: 'tess', name: 'Tess' }]
  const productions = new Productions({
    dataDir: path.join(root, 'native'),
    studio: () => ({
      characters: () => characters,
      generatePreviews: () => { throw new Error('Import must not render') },
      gpuBusy: async () => false
    }),
    edits: null,
    localCopy: (file) => file
  })
  const packages = new Preproductions({ dataDir: path.join(root, 'native'), productions, characters: () => characters })
  return { root, source, data, productions, packages }
}

await ok('the complete example validates, including scenes, dialogue, beats and H3 prompts', () => {
  const report = validatePreproduction(EXAMPLE_PREPRODUCTION)
  assert.equal(report.valid, true, JSON.stringify(report.errors))
  assert.equal(report.summary.scenes, 1)
  assert.equal(report.summary.shots, 2)
  assert.equal(report.summary.beats, 2)
  assert.equal(report.summary.dialogue, 1)
  assert.equal(report.summary.prompts, 2)
})

await ok('validation catches broken timing, missing IDs and unknown assets', () => {
  const data = clone(EXAMPLE_PREPRODUCTION)
  delete data.scenes[0].shots[0].id
  data.scenes[0].shots[1].beats[0].from = 0.3
  data.scenes[0].shots[1].beats[0].image = 'missing-asset'
  const report = validatePreproduction(data)
  assert.equal(report.valid, false)
  assert.ok(report.errors.some((e) => e.path === 'scenes[0].shots[0].id'))
  assert.ok(report.errors.some((e) => e.path.endsWith('.from')))
  assert.ok(report.errors.some((e) => e.path.endsWith('.image')))
  const malformed = clone(EXAMPLE_PREPRODUCTION)
  malformed.scenes[0].elements = null
  malformed.scenes[0].shots[0] = null
  malformed.locations[0].pictures = {}
  assert.doesNotThrow(() => validatePreproduction(malformed))
  assert.equal(validatePreproduction(malformed).valid, false)
})

await ok('inspection checks media and import creates a complete editable production without rendering', async () => {
  const { root, source, productions, packages } = fixture()
  try {
    const report = await packages.inspect(source)
    assert.equal(report.valid, true, JSON.stringify(report.errors))
    const jsonReport = await packages.inspect(path.join(source, 'preproduction.json'))
    assert.equal(jsonReport.valid, true, 'a bare preproduction.json imports with its sibling media')
    assert.equal(report.characters[0].suggestedCharacterId, 'tess')
    const film = await packages.import(source, { fingerprint: report.fingerprint, characters: { 'cast-tess': 'tess' } })
    assert.equal(film.scenes.length, 1)
    assert.equal(film.scenes[0].shots.length, 2)
    assert.equal(film.scenes[0].shots[0].beats.length, 1)
    assert.match(film.scenes[0].shots[0].prompt, /\{char\}/)
    assert.equal(film.scenes[0].shots[1].line, "That's the one.")
    assert.equal(film.projectType, 'series')
    assert.equal(film.targetSeconds, 12)
    assert.equal(film.episodeCount, 3)
    assert.equal(film.episodeSeconds, 4)
    assert.deepEqual(film.languages, ['Hindi', 'English'])
    assert.equal(film.productionLanguage, 'English')
    assert.equal(film.scenes[0].shots[1].language, 'Hindi')
    assert.equal(film.scenes[0].shots[1].beats[0].language, 'Hindi')
    assert.equal(film.scenes[0].elements[1].language, 'Hindi')
    assert.equal(film.cast[0].characterId, 'tess')
    assert.ok(fs.existsSync(film.cast[0].face))
    assert.equal(Object.keys(film.storyboard.images).length, 2)
    assert.ok(Object.values(film.storyboard.images).every((image) => image.status === 'ready'))
    assert.equal(Object.values(film.storyboard.images).filter((image) => image.approved).length, 1)
    const storyboards = new Storyboards({ films: () => productions, images: () => ({}) })
    const board = storyboards.get(film.id)
    assert.ok(board.images.every((image) => image.status === 'ready' && !image.stale), 'imported beat fingerprints match the current storyboard')
    const unapproved = board.images.find((image) => !image.approved)
    assert.doesNotThrow(() => storyboards.approve(film.id, { beatId: unapproved.beatId }))
    const used = storyboards.useImage(film.id, unapproved.beatId)
    assert.equal(productions.get(film.id).scenes.flatMap((s) => s.shots).find((s) => s.id === used.shotId).sketch, used.file)
    assert.ok(beatAnimaticPlan(productions.get(film.id)).every((beat) => beat.image), 'every imported image joins the animatic without regeneration')
    assert.ok(fs.existsSync(film.preproduction.sourcePackage))
    assert.equal(Object.keys(film.preproduction.assetPaths).length, 3, 'unreferenced package media is preserved too')
    const castId = film.cast[0].id
    productions.update(film.id, { name: 'Edited after import' })
    assert.equal(productions.get(film.id).cast[0].id, castId, 'later production edits preserve cast IDs')
    assert.equal(productions.list().length, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('valid manifests larger than 5 MB can be inspected and imported', async () => {
  const { root, source, data, packages } = fixture()
  try {
    data.documentation.largeNote = 'x'.repeat(6 * 1024 * 1024)
    fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify(data, null, 2))
    const report = await packages.inspect(source)
    assert.equal(report.valid, true, JSON.stringify(report.errors))
    const film = await packages.import(source, { fingerprint: report.fingerprint })
    assert.equal(film.preproduction.documentation.largeNote.length, 6 * 1024 * 1024)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('ZIP export and reimport preserve prompts, beats, media IDs and documentation', async () => {
  const { root, source, packages } = fixture()
  try {
    const first = await packages.import(source)
    const destination = path.join(root, 'roundtrip.zip')
    await packages.export(first.id, destination)
    const zip = await JSZip.loadAsync(fs.readFileSync(destination))
    const document = JSON.parse(await zip.file('preproduction.json').async('string'))
    assert.deepEqual(document.assets.map((asset) => asset.id).sort(), ['board-asset', 'face-asset', 'spare-asset'])
    assert.ok(document.assets.every((asset) => /^[a-f0-9]{64}$/.test(asset.sha256)))
    assert.equal(document.scenes[0].shots[0].prompt, first.scenes[0].shots[0].prompt)
    assert.equal(document.film.kind, 'series')
    assert.equal(document.film.targetSeconds, 12)
    assert.equal(document.film.episodeCount, 3)
    assert.equal(document.film.episodeSeconds, 4)
    assert.deepEqual(document.film.languages, ['Hindi', 'English'])
    assert.equal(document.film.productionLanguage, 'English')
    assert.equal(document.scenes[0].shots[1].language, 'Hindi')
    assert.equal(document.scenes[0].shots[1].beats[0].language, 'Hindi')
    assert.equal(document.documentation.continuityNotes, first.preproduction.documentation.continuityNotes)
    const report = await packages.inspect(destination)
    assert.equal(report.valid, true, JSON.stringify(report.errors))
    const second = await packages.import(destination, { fingerprint: report.fingerprint })
    assert.equal(second.scenes[0].shots[0].prompt, first.scenes[0].shots[0].prompt)
    assert.equal(second.preproduction.externalIds.shots[second.scenes[0].shots[0].id], 'shot-1')
    assert.equal(Object.keys(second.preproduction.assetPaths).length, 3)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('changed packages are refused after preview and failed imports are atomic', async () => {
  const { root, source, data, productions, packages } = fixture()
  try {
    const report = await packages.inspect(source)
    fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify({ ...data, film: { ...data.film, name: 'Changed' } }))
    await assert.rejects(() => packages.import(source, { fingerprint: report.fingerprint }), /changed after it was inspected/)
    assert.equal(productions.list().length, 0)
    const invalid = clone(data)
    invalid.assets[0].path = 'assets/images/missing.png'
    fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify(invalid))
    await assert.rejects(() => packages.import(source), /Missing asset/)
    assert.equal(productions.list().length, 0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('descriptive beat framing like "Wide establishing shot" normalizes cleanly on inspect and import', async () => {
  const { root, source, data, packages } = fixture()
  try {
    data.scenes[0].shots[0].beats[0].framing = 'Wide establishing shot'
    data.scenes[0].shots[1].beats[0].framing = 'Tight detail on an 85mm lens, locked camera with natural subject motion'
    fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify(data, null, 2))
    const report = await packages.inspect(source)
    assert.equal(report.valid, true, JSON.stringify(report.errors))
    const film = await packages.import(source, { fingerprint: report.fingerprint })
    assert.equal(film.scenes[0].shots[0].beats[0].framing, 'wide')
    assert.equal(film.scenes[0].shots[1].beats[0].framing, 'extreme-close')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('non-size framing phrases and long intent fields warn on inspect and clean on import', async () => {
  const { root, source, data, packages } = fixture()
  try {
    data.scenes[0].shots[0].beats[0].framing = 'Side-on tracking shot'
    data.scenes[0].shots[0].intent.reveals = `${'word '.repeat(65)}ending`
    fs.writeFileSync(path.join(source, 'preproduction.json'), JSON.stringify(data, null, 2))
    const report = await packages.inspect(source)
    assert.equal(report.valid, true, JSON.stringify(report.errors))
    assert.ok(report.warnings.some((w) => w.path === 'scenes[0].shots[0].beats[0].framing'))
    assert.ok(report.warnings.some((w) => w.path === 'scenes[0].shots[0].intent.reveals'))
    const film = await packages.import(source, { fingerprint: report.fingerprint })
    assert.equal('framing' in film.scenes[0].shots[0].beats[0], false)
    assert.ok(film.scenes[0].shots[0].intent.reveals.length <= 300)
    assert.ok(film.scenes[0].shots[0].intent.reveals.endsWith('…'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('the agent kit contains the schema, instructions, valid example and the bundled director-skills craft library', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-agent-kit-'))
  try {
    const productions = new Productions({ dataDir: root, studio: () => ({ characters: () => [] }), edits: null, localCopy: (file) => file })
    const packages = new Preproductions({ dataDir: root, productions, skillsDir: SKILLS_DIR })
    const destination = path.join(root, 'agent-kit.zip')
    await packages.agentKit(destination)
    const zip = await JSZip.loadAsync(fs.readFileSync(destination))
    assert.ok(zip.file('AGENT_INSTRUCTIONS.md'))
    const instructions = await zip.file('AGENT_INSTRUCTIONS.md').async('string')
    assert.match(instructions, /film\.productionLanguage, defaulting to English/)
    assert.match(instructions, /Write only spoken dialogue and sung lyrics/)
    assert.match(instructions, /extreme-wide, wide, medium, close, extreme-close/)
    assert.match(instructions, /director-skills\/SKILL\.md first/, 'the instructions point at the craft-library router')
    assert.match(instructions, /the schema wins/, 'the instructions keep the schema canonical')
    assert.ok(zip.file('preproduction.schema.json'))
    const schema = JSON.parse(await zip.file('preproduction.schema.json').async('string'))
    assert.deepEqual(schema.properties.scenes.items.properties.shots.items.properties.beats.items.properties.framing.enum, ['extreme-wide', 'wide', 'medium', 'close', 'extreme-close'])
    const example = JSON.parse(await zip.file('example/preproduction.json').async('string'))
    assert.equal(validatePreproduction(example).valid, true)
    // The vendored craft library ships whole, license included — a drift guard for the bundle
    assert.ok(zip.file('director-skills/LICENSE'), 'the library license ships with the kit')
    assert.match(await zip.file('director-skills/LICENSE').async('string'), /MIT License/)
    const skillNames = fs.readdirSync(path.join(SKILLS_DIR, 'skills'))
    assert.equal(skillNames.length, 9, 'nine sub-skills are vendored')
    for (const name of skillNames) assert.ok(zip.file(`director-skills/skills/${name}/SKILL.md`), `${name} ships in the kit`)
    const names = await Promise.all(skillNames.map((name) => zip.file(`director-skills/skills/${name}/SKILL.md`).async('string')))
    assert.ok(names.every((text) => /^---\nname:/m.test(text)), 'every sub-skill has skill frontmatter')
    const readme = await zip.file('README.md').async('string')
    assert.match(readme, /MIT-licensed filmmaking craft library/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

await ok('package paths cannot escape the package root', () => {
  assert.throws(() => safePackagePath('../outside.png'), /Unsafe package path/)
  assert.throws(() => safePackagePath('/absolute.png'), /Unsafe package path/)
  assert.throws(() => safePackagePath('assets/../../outside.png'), /Unsafe package path/)
  assert.equal(safePackagePath('assets/images/face.png'), 'assets/images/face.png')
})

console.log(`\n${n} checks passed`)
