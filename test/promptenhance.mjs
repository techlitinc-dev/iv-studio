// The prompt enhancer (src/service/promptenhance.js): the writer's pass adds natural motion and cinematic
// texture; the rules and the context go to the writer, and an empty answer is an error (the render then goes
// out as written). The writer round-trip is faked.
import assert from 'node:assert/strict'
import { enhancePrompt } from '../src/service/promptenhance.js'

let n = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    console.log('FAIL', name, '-', err.message)
    process.exitCode = 1
  }
}

const WRITER = { engine: 'local', model: 'test-model' }
const INPUT = { prompt: '{char} waits at the gate. She says: <d>[English] You came.</d>', seconds: 5, mode: 'text', camera: { size: 'wide', movement: 'dolly', pace: 'slow' }, character: 'Tess', motionStyle: 'live_action' }

await ok('the writer gets the rules, the context and the prompt, and its answer comes back', async () => {
  let seen = null
  const out = await enhancePrompt(INPUT, {
    writer: WRITER,
    call: async ({ system, user, schema }) => {
      seen = { system, user, schema }
      return '{char} waits at the gate, weight settling on one hip, wind moving her hair. She says: <d>[English] You came.</d>'
    }
  })
  assert.match(out, /weight settling/)
  assert.match(seen.system, /main job is the bodies/i, 'body movement leads the sheet')
  assert.match(seen.system, /weight and balance/i)
  assert.match(seen.system, /inertia and follow-through/i)
  assert.match(seen.system, /breathing, blinks/i)
  assert.match(seen.system, /natural motion/i)
  assert.match(seen.system, /never break/i)
  assert.match(seen.system, /<d>/, 'the spoken-line rule is in the sheet')
  assert.match(seen.user, /5 seconds/)
  assert.match(seen.user, /Wide shot.*slow dolly in/s)
  assert.match(seen.user, /Tess/)
  assert.match(seen.user, /Live-action: Movement throughout: naturalistic/, 'the shot’s motion style goes along in its own words')
  assert.ok(seen.user.includes(INPUT.prompt), 'the prompt goes along word for word')
  assert.equal(seen.schema.required[0], 'prompt')
})

await ok('an empty prompt is refused before the writer is asked', async () => {
  await assert.rejects(() => enhancePrompt({ prompt: '  ' }, { writer: WRITER, call: async () => 'x' }), /nothing to enhance/)
})

await ok('no writer picked is said in words', async () => {
  await assert.rejects(() => enhancePrompt(INPUT, { writer: null }), /prompt writer/i)
})

await ok('an empty answer from the writer is an error (the render goes out as written)', async () => {
  await assert.rejects(() => enhancePrompt(INPUT, { writer: WRITER, call: async () => '' }), /nothing back/)
  await assert.rejects(() => enhancePrompt(INPUT, { writer: WRITER, call: async () => null }), /nothing back/)
})

await ok('context is optional: a bare prompt still enhances (with the default movement style)', async () => {
  const out = await enhancePrompt({ prompt: 'Rain on a window.' }, { writer: WRITER, call: async ({ user }) => (assert.match(user, /Live-action[\s\S]*The prompt:\nRain on a window\./), 'Rain on a window, drops racing.') })
  assert.equal(out, 'Rain on a window, drops racing.')
})

await ok('the movement style guides the bodies: anime reads its own, an unknown style falls back to live-action', async () => {
  let user = null
  await enhancePrompt({ prompt: 'She turns.' , motionStyle: 'anime' }, { writer: WRITER, call: async (x) => ((user = x.user), 'She turns.') })
  assert.match(user, /Anime \/ 2D: Movement throughout: drawn animation/)
  await enhancePrompt({ prompt: 'She turns.', motionStyle: 'nonsense' }, { writer: WRITER, call: async (x) => ((user = x.user), 'She turns.') })
  assert.match(user, /Live-action: Movement throughout: naturalistic/)
})

await ok('light strength holds the writer back; full is the default', async () => {
  let system = null
  await enhancePrompt({ prompt: 'She turns.', strength: 'light' }, { writer: WRITER, call: async (x) => ((system = x.system), 'She turns.') })
  assert.match(system, /Hold back: add at most one sentence/)
  await enhancePrompt({ prompt: 'She turns.' }, { writer: WRITER, call: async (x) => ((system = x.system), 'She turns.') })
  assert.doesNotMatch(system, /Hold back/)
})

console.log(`\n${n} checks`)
