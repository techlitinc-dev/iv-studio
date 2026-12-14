// The Shot Look Brief (src/service/lookbrief.js): per-kind labels, RefMod numbering, subject deduplication,
// full LoRA stack + trigger ledger, adaptive fallbacks and rewrite validation. Pure, no GPU or ComfyUI.
import assert from 'node:assert/strict'
import {
  applyTriggerLedger,
  briefPromptContext,
  buildShotLookBrief,
  buildTriggerLedger,
  collectLoraStack,
  mediaLabels,
  preflightLoraStack,
  refmodEntries,
  validateEnhancedPrompt
} from '../src/service/lookbrief.js'
import { RECOMMENDED } from '../src/service/recommended.js'

let n = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok ', name)
  } catch (err) {
    console.log('FAIL', name, '-', err.message)
    process.exitCode = 1
  }
}

const CHARS = [
  { id: 'mara', name: 'Mara Voss', lora: 'MiniMax H3\\mara\\mara_h3.safetensors', strength: 0.8, trigger: 'mara', models: { h3: { loras: [{ name: 'mara_raincoat.safetensors', strength: 0.7 }] } } },
  { id: 'maya', name: 'Maya', refmod: 'characters/maya_ab12cd', strength: 0.9, trigger: '' }
]

ok('per-kind media labels count pictures, videos and audios independently and honour m.previs', () => {
  const labels = mediaLabels([
    { kind: 'picture', path: '/refs/coat.png', role: 'wardrobe' },
    { kind: 'video', path: '/clips/guidance.mp4' },
    { kind: 'audio', path: '/audio/rain.wav' },
    { kind: 'video', path: '/clips/blender_export.mp4', previs: true },
    { kind: 'picture', path: '/looks/approved.png', lookdev: { beatId: 'b1' } }
  ], 'reference')
  assert.deepEqual(labels.map((l) => l.tag), ['<Picture 1>', '<Video 1>', '<Audio 1>', '<Video 2>', '<Picture 2>'])
  assert.equal(labels[3].previs, true)
  assert.match(labels[3].roleHint, /camera trajectory and spatial blocking only/)
  assert.equal(labels[4].role, 'look_frame')
})

ok('RefMod numbering puts a RefMod character first, or starts at 1 beside a LoRA character', () => {
  const loraLead = refmodEntries({ character: CHARS[0], refmods: [{ name: 'places/bus_stop', role: 'place', note: 'Shelter' }] })
  assert.deepEqual(loraLead.map((r) => [r.tag, r.name, r.role]), [['<RefMod 1>', 'places/bus_stop', 'place']])
  const refLead = refmodEntries({ character: CHARS[1], refmods: [{ name: 'places/kitchen' }] })
  assert.deepEqual(refLead.map((r) => [r.tag, r.name, r.source]), [['<RefMod 1>', 'characters/maya_ab12cd', 'character'], ['<RefMod 2>', 'places/kitchen', 'shot']])
})

ok('full LoRA stack keeps adapter, character, bible and shot order with triggers and tested modes', () => {
  const stack = collectLoraStack({
    character: CHARS[0],
    extraLoras: [{ name: 'camera_motion_h3_lora_v1.safetensors', strength: 0.9 }],
    adapters: [{ name: 'pika_h3_flex_ref2va_v1.safetensors', strength: 1 }],
    recommended: RECOMMENDED
  })
  assert.deepEqual(stack.map((l) => l.source), ['pika', 'character', 'bible', 'shot'])
  assert.deepEqual(stack[1].triggers, ['mara'])
  assert.equal(stack[3].category, 'camera')
  assert.deepEqual(stack[3].triggers, ['camera motion'])
  assert.equal(stack[3].placement, 'start')
  assert.deepEqual(stack[3].worksInModes, ['text', 'frames', 'reference'])
})

ok('trigger ledger restores a dropped start trigger into [Shot 1]', () => {
  const ledger = buildTriggerLedger([{ name: 'camera_motion.safetensors', triggers: ['camera motion'], placement: 'start' }])
  const { prompt, added } = applyTriggerLedger('integrated_multimodal_description: [Shot 1] Live-action. Mara waits.', ledger)
  assert.deepEqual(added, ['camera motion'])
  assert.match(prompt, /\[Shot 1\] camera motion\. Live-action/)
  assert.deepEqual(applyTriggerLedger(prompt, ledger).added, [], 'already present is left alone')
})

ok('Refs + LoRAs + RefMods with no LookDev, video or audio: one identity owner, backdrop excluded, zero Video/Audio tags', () => {
  const brief = buildShotLookBrief({
    form: {
      mode: 'reference',
      character: 'mara',
      prompt: '{char} waits.',
      seconds: 5,
      camera: { size: 'medium', movement: 'dolly', pace: 'slow' },
      media: [
        { kind: 'picture', path: '/refs/coat.png', role: 'wardrobe' },
        { kind: 'picture', path: '/refs/mara_face.png', role: 'face' },
        { kind: 'picture', path: '/refs/ticket.png', role: 'prop' }
      ],
      refmods: [{ name: 'places/bus_stop', role: 'place', note: 'Bus stop' }],
      extraLoras: [{ name: 'rain_noir.safetensors', strength: 0.7, triggers: ['rain_noir'] }]
    },
    characters: CHARS,
    recommended: RECOMMENDED
  })
  assert.equal(brief.anchors.hasPreviz, false)
  assert.equal(brief.anchors.hasLookdev, false)
  assert.equal(brief.anchors.hasAudio, false)
  assert.equal(brief.anchors.hasRefmods, true)
  assert.equal(brief.pictures[1].duplicateIdentity, true)
  assert.equal(brief.subjects[0].identityFrom, '{char} (character LoRA)')
  assert.ok(brief.subjects[0].excluded.some((x) => x.includes('competing identity')))
  const coat = brief.subjects.find((s) => s.identityFrom.includes('<Picture 1>'))
  assert.ok(coat.excluded.some((x) => x.includes('background')))
  assert.equal(brief.refmods[0].tag, '<RefMod 1>')
  const ctx = briefPromptContext(brief)
  assert.match(ctx, /do NOT write <Picture N>, <Video N> or <Audio N>|use ONLY these labels/i)
  assert.doesNotMatch(ctx, /<Video 1>/)
  assert.doesNotMatch(ctx, /<Audio 1>/)
  const good = validateEnhancedPrompt({
    before: '{char} waits.',
    after: 'subject_definitions:\n<Subject 1> is {char} in the <Picture 1> coat (expression from <Picture 2>) at <Subject 2> (<RefMod 1>) with <Picture 3>.\ndetailed_description:\n[Shot 1] rain_noir. {char} waits.',
    brief
  })
  assert.equal(good.ok, true, good.issues.join(' '))
  const invented = validateEnhancedPrompt({ before: '{char} waits.', after: '{char} follows <Video 1> and <Audio 1>.', brief })
  assert.equal(invented.ok, false)
  assert.ok(invented.issues.some((i) => i.includes('no video attached')))
})

ok('validateEnhancedPrompt rejects dropped dialogue, tags and triggers', () => {
  const brief = buildShotLookBrief({
    form: { mode: 'reference', character: 'mara', media: [{ kind: 'picture', path: '/p.png', role: 'environment' }], extraLoras: [{ name: 'rain_noir.safetensors', triggers: ['rain_noir'] }] },
    characters: CHARS
  })
  const before = '{char} (S1) says: <d>[English] You came.</d>'
  const res = validateEnhancedPrompt({ before, after: 'She waits in the rain.', brief })
  assert.equal(res.ok, false)
  assert.ok(res.missing.some((m) => m.includes('You came.')))
  assert.ok(res.missing.includes('{char}'))
  assert.ok(res.missing.some((m) => m.includes('rain_noir')))
})

ok('preflightLoraStack flags heavy total stacks, mode mismatches, turnaround sheets and style clashes', () => {
  const brief = buildShotLookBrief({
    form: {
      mode: 'reference',
      character: 'mara',
      media: [{ kind: 'picture', path: '/p.png' }],
      extraLoras: [
        { name: 'natural_face_speech_h3_lora_v2.safetensors', strength: 0.7 },
        { name: 'minimax_h3_five_view_512.safetensors', strength: 1 },
        { name: 'noir_a.safetensors', strength: 0.8 },
        { name: 'noir_b.safetensors', strength: 0.8 }
      ]
    },
    characters: CHARS,
    recommended: RECOMMENDED
  })
  const codes = preflightLoraStack({ brief, recommended: RECOMMENDED }).map((i) => i.code)
  assert.ok(codes.includes('lora-stack-total'), codes.join(','))
  assert.ok(codes.includes('lora-turnaround'))
  assert.ok(codes.includes('lora-mode'))
  assert.ok(codes.includes('lora-style-clash'))
})

ok('Text mode with no media and no cast stays clean and warns against reference tags', () => {
  const brief = buildShotLookBrief({ form: { mode: 'text', character: 'none', prompt: 'Rain on a window.', seconds: 5 }, characters: [] })
  assert.equal(brief.anchors.hasCast, false)
  assert.equal(brief.pictures.length, 0)
  assert.match(briefPromptContext(brief), /do NOT write <Picture N>, <Video N> or <Audio N>/)
})

console.log(`\n${n} checks`)
