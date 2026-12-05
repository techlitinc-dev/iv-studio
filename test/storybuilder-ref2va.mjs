// StoryBuilder-imported movies -> Open in Create Ref2VA integration test.
// Verifies all references (sketch, beat images, location + angles, cast faces, props, video, audio)
// are attached within Ref2VA limits, beats/contract stay attached, detailed body-movement 6-section
// Ref2VA prompt passes lintPrompt cleanly, and planPreviews preserves the 6-section order.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lintPrompt } from '../src/service/lint.js'
import { planPreviews } from '../src/service/plan.js'
import { EXAMPLE_PREPRODUCTION, Preproductions } from '../src/service/preproduction.js'
import { Productions } from '../src/service/productions.js'
import { systemPrompt } from '../src/service/prompter.js'
import { collectStoryBuilderReferences, REF2VA_LIMITS } from '../src/service/storybuilder-ref2va.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  try {
    await fn()
    n++
    console.log(`ok  ${name}`)
  } catch (err) {
    failed++
    console.error(`FAIL ${name}:`, err)
  }
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex')

function buildImportedFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-sb-ref2va-'))
  const source = path.join(root, 'pkg')
  fs.mkdirSync(path.join(source, 'assets', 'images'), { recursive: true })
  fs.mkdirSync(path.join(source, 'assets', 'audio'), { recursive: true })

  const files = {
    face1: Buffer.from('face-mira'),
    face2: Buffer.from('face-arjun'),
    loc1: Buffer.from('tea-stall-main'),
    loc2: Buffer.from('tea-stall-quarter'),
    prop1: Buffer.from('brass-kettle'),
    sketch1: Buffer.from('shot-sketch'),
    beat1: Buffer.from('beat-1-img'),
    beat2: Buffer.from('beat-2-img'),
    voice1: Buffer.from('voice-audio')
  }
  const write = (sub, buf) => {
    const p = path.join(source, sub)
    fs.writeFileSync(p, buf)
    return { path: sub, sha256: sha(buf) }
  }

  const data = structuredClone(EXAMPLE_PREPRODUCTION)
  data.film.name = 'Monsoon Kettle'
  data.film.language = 'English'
  data.film.targetSeconds = 8
  data.film.look = { notes: 'Warm monsoon evening glow, shallow depth of field', loras: [] }

  const aFace1 = write('assets/images/mira.png', files.face1)
  const aFace2 = write('assets/images/arjun.png', files.face2)
  const aLoc1 = write('assets/images/stall.png', files.loc1)
  const aLoc2 = write('assets/images/stall_quarter.png', files.loc2)
  const aProp1 = write('assets/images/kettle.png', files.prop1)
  const aSketch1 = write('assets/images/sketch.png', files.sketch1)
  const aBeat1 = write('assets/images/beat1.png', files.beat1)
  const aBeat2 = write('assets/images/beat2.png', files.beat2)
  const aVoice1 = write('assets/audio/mira_line.wav', files.voice1)

  data.assets = [
    { id: 'a-face1', kind: 'image', ...aFace1 },
    { id: 'a-face2', kind: 'image', ...aFace2 },
    { id: 'a-loc1', kind: 'image', ...aLoc1 },
    { id: 'a-loc2', kind: 'image', ...aLoc2 },
    { id: 'a-prop1', kind: 'image', ...aProp1 },
    { id: 'a-sketch1', kind: 'image', ...aSketch1 },
    { id: 'a-beat1', kind: 'image', ...aBeat1 },
    { id: 'a-beat2', kind: 'image', ...aBeat2 },
    { id: 'a-voice1', kind: 'audio', ...aVoice1, duration: 2.1 }
  ]

  data.cast = [
    { id: 'cast-mira', as: 'Mira', description: 'late 20s, calm eyes', outfit: 'a damp ochre linen coat', face: 'a-face1', manner: 'unhurried grounded posture' },
    { id: 'cast-arjun', as: 'Arjun', description: 'early 30s, weathered hands', outfit: 'a dark cotton kurta', face: 'a-face2' }
  ]
  data.locations = [
    { id: 'loc-stall', name: 'Tea Stall', description: 'corrugated tin awning, wet flagstones', pictures: ['a-loc1'], angles: [{ view: 'quarter', asset: 'a-loc2' }] }
  ]
  data.props = [
    { id: 'prop-kettle', name: 'Brass Kettle', description: 'tarnished copper-brass spout', pictures: ['a-prop1'] }
  ]

  data.scenes = [
    {
      id: 'sc-1',
      heading: 'EXT. TEA STALL - NIGHT',
      locationId: 'loc-stall',
      location: 'Tea Stall',
      time: 'NIGHT',
      inside: false,
      elements: [{ type: 'action', text: 'Mira reaches for the Brass Kettle while Arjun watches.' }],
      shots: [
        {
          id: 'sh-1',
          action: 'Mira steps up to the counter, lifts the Brass Kettle, and speaks to Arjun.',
          staging: 'Mira stands screen-left facing screen-right; Arjun leans on the counter screen-right.',
          camera: 'Medium shot, slow dolly in',
          ends: 'Mira sets the Brass Kettle back onto the counter and holds Arjun’s gaze.',
          characters: ['cast-mira', 'cast-arjun'],
          speaker: 'cast-mira',
          line: 'The train leaves in ten minutes.',
          seconds: 8,
          sketch: 'a-sketch1',
          voice: 'a-voice1',
          prompt: '',
          intent: { purpose: 'Mira quietly warns Arjun before departing', emotion: { start: 'hesitant', end: 'resolved' }, role: 'coverage' },
          locks: { character_identity: true, wardrobe: true, location: true, look: true },
          motion_style: 'live_action',
          beats: [
            {
              id: 'b-1',
              from: 0,
              to: 4,
              framing: 'medium',
              camera: { movement: 'dolly', speed: 'slow', motivation: 'Mira stepping toward the counter' },
              action: 'Mira shifts her weight onto her front foot and lifts the Brass Kettle by its handle.',
              expression: 'focused, steady breath',
              eyeline: 'the Brass Kettle, then up to Arjun',
              sound: 'rain pattering on tin',
              motion_principles: ['weight', 'anticipation'],
              secondary_motion: { contact: 'damp coat sleeve brushing the counter edge', followThrough: 'kettle handle swings gently before settling' },
              image: 'a-beat1'
            },
            {
              id: 'b-2',
              from: 4,
              to: 8,
              framing: 'close',
              camera: 'Slow push toward Mira',
              action: 'Mira steadies her wrist and looks straight at Arjun.',
              dialogue: 'The train leaves in ten minutes.',
              expression: 'quiet resolve',
              eyeline: 'Arjun',
              sound: 'steam hissing softly',
              motion_principles: ['reaction_delay', 'micro_expression'],
              image: 'a-beat2'
            }
          ]
        }
      ]
    }
  ]

  const jsonFile = path.join(source, 'preproduction.json')
  fs.writeFileSync(jsonFile, JSON.stringify(data, null, 2))

  const dataDir = path.join(root, 'data')
  const projects = new Map()
  const studio = {
    characters: () => [],
    createProject: (name) => {
      const proj = { id: `proj-${projects.size + 1}`, name }
      projects.set(proj.id, proj)
      return proj
    },
    getProject: (id) => projects.get(id) || null
  }
  const productions = new Productions({ dataDir, studio: () => studio })
  const preproduction = new Preproductions({
    dataDir,
    productions,
    characters: () => []
  })

  return { root, jsonFile, productions, preproduction }
}

await ok('StoryBuilder import -> createRequest attaches all references, beats, and detailed Ref2VA body-movement prompt', async () => {
  const { root, jsonFile, productions, preproduction } = buildImportedFixture()
  const preview = await preproduction.inspect(jsonFile)
  assert.equal(preview.errors.length, 0, preview.errors.map((e) => e.message).join('; '))
  const imported = await preproduction.import(jsonFile, { fingerprint: preview.fingerprint, characters: {} })
  const film = productions.get(imported.id)
  const shot = film.scenes[0].shots[0]

  // Attach a Blender guidance video too so we exercise picture + video + audio together
  const guideFile = path.join(root, 'guidance.mp4')
  fs.writeFileSync(guideFile, 'fake-mp4')
  productions.setShotGuidance(film.id, shot.id, guideFile)

  const res = await productions.createRequest(film.id, shot.id)
  assert.equal(res.request.mode, 'reference')
  assert.equal(res.asked.mode, 'reference')

  // Verify all reference types are attached: sketch, location, 2 cast faces, prop, 2 beat images, location angle, guidance video, voice audio
  const pics = res.request.media.filter((m) => m.kind === 'picture')
  const vids = res.request.media.filter((m) => m.kind === 'video')
  const auds = res.request.media.filter((m) => m.kind === 'audio')
  assert.equal(pics.length, 8, 'sketch + location + Mira + Arjun + Brass Kettle + 2 beat images + quarter angle')
  assert.equal(vids.length, 1, 'guidance video attached as <Video 1>')
  assert.equal(auds.length, 1, 'voiceLine attached as <Audio 1>')
  assert.ok(res.request.voiceLine, 'voiceLine slot also preserved for lip-sync')

  // Verify asked.media carries roleHint for Rewrite prompt and idea carries reference roles + beats
  assert.ok(res.asked.media.some((m) => /character Mira/i.test(m.roleHint || '')), 'asked.media includes character roleHint')
  assert.ok(res.asked.media.some((m) => /environment \/ location: Tea Stall/i.test(m.roleHint || '')), 'asked.media includes environment roleHint')
  assert.ok(res.asked.media.some((m) => /prop \/ asset: Brass Kettle/i.test(m.roleHint || '')), 'asked.media includes prop roleHint')
  assert.ok(res.asked.media.some((m) => /voice timbre/i.test(m.roleHint || '')), 'asked.media includes audio roleHint')
  assert.match(res.idea, /Attached reference roles/)
  assert.match(res.idea, /Timed beats/)

  const writerSys = systemPrompt({
    mode: res.asked.mode,
    seconds: res.request.seconds,
    media: res.asked.media
  })
  assert.match(writerSys, /<Picture 2> \(environment \/ location: Tea Stall/)
  assert.match(writerSys, /<Picture 3> \(character Mira/)
  assert.match(writerSys, /<Picture 5> \(prop \/ asset: Brass Kettle/)
  assert.match(writerSys, /<Audio 1> \(voice timbre and cadence reference for Mira/)

  // Verify beats and contract fields are carried into both request and asked (for Create.jsx)
  assert.equal(res.request.beats.length, 2)
  assert.equal(res.asked.beats.length, 2)
  assert.equal(res.asked.intent.purpose, 'Mira quietly warns Arjun before departing')
  assert.equal(res.asked.motion_style, 'live_action')

  // Verify exact six-section Ref2VA order
  const prompt = res.request.prompt
  const order = ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']
  let lastIdx = -1
  for (const heading of order) {
    const idx = prompt.indexOf(heading)
    assert.ok(idx > lastIdx, `missing or out-of-order section ${heading}`)
    lastIdx = idx
  }

  // Verify every tag, dialogue tag, retention markers, and natural body movement focus
  for (let i = 1; i <= pics.length; i++) assert.ok(prompt.includes(`<Picture ${i}>`), `missing <Picture ${i}>`)
  assert.ok(prompt.includes('<Video 1>'))
  assert.ok(prompt.includes('<Audio 1>'))
  assert.match(prompt, /<d>\[English\] The train leaves in ten minutes\.<\/d>/)
  assert.match(prompt, /fully_preserved|partially_preserved/)
  assert.match(prompt, /<Audio 1>: reference -/)
  assert.match(prompt, /Body mechanics:/)
  assert.match(prompt, /damp coat sleeve brushing the counter edge/)
  assert.match(prompt, /lips close softly with a natural exhale/)

  // Verify prompt passes lintPrompt with zero errors and zero warnings
  const findings = lintPrompt(prompt, {
    mode: res.request.mode,
    seconds: res.request.seconds,
    media: res.request.media,
    voiceLine: res.request.voiceLine
  })
  const serious = findings.filter((f) => f.level === 'error' || f.level === 'warning')
  assert.deepEqual(serious, [], `unexpected lint findings: ${JSON.stringify(serious)}`)

  // Verify planPreviews keeps 6-section order (beat timeline stays inside detailed_description before overall_soundscape)
  const plan = planPreviews(res.request, [])
  const compiled = plan.values['87']
  const idxDetailed = compiled.indexOf('detailed_description:')
  const idxTimeline = compiled.indexOf('Shot timeline (')
  const idxSound = compiled.indexOf('overall_soundscape:')
  const idxMusic = compiled.indexOf('non_diegetic_music:')
  assert.ok(idxDetailed >= 0 && idxTimeline > idxDetailed && idxSound > idxTimeline && idxMusic > idxSound, 'timeline stays inside detailed_description before overall_soundscape and non_diegetic_music')

  fs.rmSync(root, { recursive: true, force: true })
})

await ok('collectStoryBuilderReferences enforces 12 total / 9 picture / 3 video / 3 audio Ref2VA limits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-sb-limits-'))
  const mk = (name) => {
    const f = path.join(dir, name)
    fs.writeFileSync(f, name)
    return f
  }
  const extraPics = Array.from({ length: 12 }, (_, i) => mk(`p${i}.png`))
  const film = {
    locations: [{ id: 'l1', name: 'Hall', description: 'big hall', pictures: [extraPics[0]], angles: extraPics.slice(1, 6).map((f, i) => ({ view: `v${i}`, file: f })) }],
    cast: extraPics.slice(6, 11).map((f, i) => ({ as: `Actor${i}`, face: f, outfit: 'coat' })),
    props: [{ id: 'pr1', name: 'Lantern', pictures: [extraPics[11]] }],
    storyboard: { images: {} }
  }
  const shot = {
    action: 'Actor0 holds Lantern.',
    characters: ['Actor0', 'Actor1', 'Actor2', 'Actor3', 'Actor4'],
    voiceLine: { file: mk('v.wav') }
  }
  const refs = collectStoryBuilderReferences({
    film,
    scene: { location: 'Hall' },
    shot,
    beats: [],
    sketch: mk('sketch.png'),
    video: mk('guide.mp4')
  })
  assert.ok(refs.media.length <= REF2VA_LIMITS.total)
  assert.ok(refs.pictures.length <= REF2VA_LIMITS.picture)
  assert.ok(refs.videos.length <= REF2VA_LIMITS.video)
  assert.ok(refs.audios.length <= REF2VA_LIMITS.audio)
  assert.equal(refs.videos.length, 1)
  assert.equal(refs.audios.length, 1)
  assert.equal(refs.pictures.length, 9)
  assert.equal(refs.media.length, 11)
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`\n${n} of ${n + failed} passed`)
process.exit(failed ? 1 : 0)
