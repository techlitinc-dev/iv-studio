// Create → Image's prompt enhancer (src/service/imageenhance.js): family rules, reference labels,
// LoRA trigger preservation, invariant checks and text-only Hermes warnings. No GPU or ComfyUI.
import assert from 'node:assert/strict'
import { enhanceImagePrompt, validateImagePrompt } from '../src/service/imageenhance.js'

let n = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok ', name)
  } catch (err) {
    console.log('FAIL', name, '-', err.message)
    process.exitCode = 1
  }
}

await ok('H3 Image edit: gets <Picture 1>/<Picture 2> roles, family tips, LoRA triggers and reference frames', async () => {
  let seen = null
  const out = await enhanceImagePrompt({
    prompt: 'Make it night, keep <Picture 1> framing, use the coat from <Picture 2>. rain_look',
    mode: 'edit',
    family: 'h3image',
    familyLabel: 'MiniMax H3 Image',
    tips: 'Call the pictures <Picture 1>, <Picture 2>.',
    noNegative: true,
    refs: ['/refs/frame.png', '/refs/coat.png'],
    images: [{ name: 'reference-1.jpg', data: 'jpeg', label: '<Picture 1>' }],
    loras: [{ name: 'rain_look.safetensors', strength: 0.8, triggers: ['rain_look'] }],
    note: 'Sodium streetlight.'
  }, {
    writer: { engine: 'hermes' },
    call: async (req) => {
      seen = req
      return { prompt: 'Repaint <Picture 1> as a rainy night with sodium streetlight, keeping its exact framing and putting the yellow raincoat from <Picture 2> on her. rain_look, wet asphalt, Portra grain.', reply: 'Added night lighting.' }
    }
  })
  assert.equal(out.valid, true, out.issues.join(' '))
  assert.match(seen.system, /MiniMax H3 Image/)
  assert.match(seen.user, /the picture to edit/)
  assert.match(seen.user, /Sodium streetlight/)
  assert.match(out.prompt, /rain_look/)
})

await ok('a dropped trigger is restored, a dropped <Picture N> or invented <Picture N> is flagged invalid', async () => {
  const out = await enhanceImagePrompt({
    prompt: '<Picture 1> in rain_noir style.',
    mode: 'edit',
    family: 'flux2',
    refs: ['/a.png'],
    loras: [{ name: 'rain_noir.safetensors', strength: 0.7, triggers: ['rain_noir'] }]
  }, {
    writer: { engine: 'local' },
    call: async () => ({ prompt: 'A cinematic night street, <Picture 2>.' })
  })
  assert.ok(out.prompt.includes('rain_noir'), 'trigger restored')
  assert.equal(out.valid, false)
  assert.ok(out.missing.includes('<Picture 1>'))
  assert.ok(out.issues.some((i) => i.includes('<Picture 2>')))

  const gen = validateImagePrompt({ before: 'A cat.', after: 'A cat in <Picture 1>.', refCount: 0 })
  assert.equal(gen.ok, false)
})

await ok('negative prompt is only returned for families that use one, and text-only Hermes warns', async () => {
  const h3 = await enhanceImagePrompt({ prompt: 'A bottle.', family: 'h3image', noNegative: true }, {
    writer: { engine: 'local' },
    call: async () => ({ prompt: 'A glass perfume bottle on wet stone.', negative: 'blurry' })
  })
  assert.equal(h3.negative, undefined)

  const flux = await enhanceImagePrompt({ prompt: 'A bottle.', family: 'flux2', noNegative: false, negative: 'blurry' }, {
    writer: { engine: 'local' },
    call: async ({ system, user }) => {
      assert.match(user, /Current negative prompt/)
      return { prompt: 'A glass perfume bottle on wet stone, crisp studio light.', negative: 'blurry, extra caps' }
    }
  })
  assert.equal(flux.negative, 'blurry, extra caps')

  const warned = await enhanceImagePrompt({
    prompt: 'A bottle.',
    family: 'chatgpt',
    mode: 'edit',
    refs: ['/bottle.png'],
    images: [{ name: 'reference-1.jpg', data: 'jpeg', label: '<Picture 1>' }]
  }, {
    writer: { engine: 'hermes' },
    harness: {
      isHarness: (e) => e === 'hermes',
      harnessJson: async (req) => {
        req.onMeta?.({ picturesSent: 0, requested: req.images.length, seesPictures: false })
        return { prompt: 'A glass perfume bottle on a stone counter.' }
      }
    }
  })
  assert.match(warned.visionWarning, /did not accept the 1 attached picture/)
  assert.ok(warned.warnings.includes(warned.visionWarning))
  assert.equal(warned.valid, true)
})

console.log(`\n${n} checks`)
