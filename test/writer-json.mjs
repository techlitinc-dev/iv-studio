// Reading a writer's JSON answer (prompter.js parseJson, salvageJson): fences and chatter around the object are
// dropped, and an answer cut off at the token limit keeps the objects it finished (GitHub #27: the storyboard of a
// 5-minute film stopped with "The writer returned something unreadable").
//   node test/writer-json.mjs
import assert from 'node:assert/strict'
import { parseJson, salvageJson } from '../src/service/prompter.js'
import { hermesJson } from '../src/service/harness.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

await ok('plain, fenced, thinking and chatty answers all read', () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 })
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseJson('<think>hmm {not json}</think>\n{"a":1}'), { a: 1 })
  assert.deepEqual(parseJson('Here is the plan:\n{"a": {"b": [1, 2]}}\nHope that helps!'), { a: { b: [1, 2] } })
})

await ok('garbage still says the writer was unreadable', () => {
  assert.throws(() => parseJson('I could not do that.'), /unreadable/)
  assert.throws(() => parseJson('{"shots": [{"action": "She wal'), /unreadable/)
})

await ok('a shot list cut off mid-shot keeps every finished shot', () => {
  const shot = (k) => ({ action: `Shot ${k}: she says "hi" {and} [waves]`, staging: 'screen-left', camera: 'Wide', characters: ['Tess'], speaker: '', line: '', seconds: 5, ends: 'still' })
  const whole = JSON.stringify({ shots: [shot(1), shot(2), shot(3)] })
  const cut = whole.slice(0, whole.indexOf('Shot 3') + 20)
  assert.throws(() => parseJson(cut))
  const saved = salvageJson(cut)
  assert.equal(saved._cut, true)
  assert.deepEqual(saved.shots, [shot(1), shot(2)])
})

await ok('a runaway field inside the first shot leaves nothing to keep', () => {
  assert.equal(salvageJson(`{"shots": [{"action": "${'and then '.repeat(500)}`), null)
  assert.equal(salvageJson('nothing here'), null)
})

await ok('escaped quotes and brackets inside strings don’t confuse the cut', () => {
  const t = '{"shots": [{"action": "a \\"quoted\\" }] word", "seconds": 4}, {"action": "b'
  assert.deepEqual(salvageJson(t).shots, [{ action: 'a "quoted" }] word', seconds: 4 }])
})

const runtime = (answers) => {
  let calls = 0
  return {
    calls: () => calls,
    find: () => '/fake/hermes',
    turnFactory: ({ emit }) => {
      const answer = answers[calls++]
      emit({ type: 'say', text: answer })
      return { child: { kill() {} }, cancel() {}, done: Promise.resolve({ ok: true }) }
    }
  }
}
const request = { system: 'Write shots', user: 'A chase', schema: { type: 'object' }, timeoutMs: 1000 }

await ok('Hermes retries malformed JSON once and returns the valid second response', async () => {
  const fake = runtime(['{"shots": [{"action": "an "unescaped" quote"}]}', '{"shots": [{"action": "A clean shot"}]}'])
  const out = await hermesJson(request, fake)
  assert.equal(out.shots[0].action, 'A clean shot')
  assert.equal(fake.calls(), 2)
})

await ok('Hermes salvage keeps finished shots when its answer is truncated', async () => {
  const whole = JSON.stringify({ shots: [{ action: 'one' }, { action: 'two' }, { action: 'three' }] })
  const cut = whole.slice(0, whole.indexOf('three') + 5)
  const fake = runtime([cut])
  const out = await hermesJson({ ...request, salvage: true }, fake)
  assert.equal(out._cut, true)
  assert.deepEqual(out.shots, [{ action: 'one' }, { action: 'two' }])
  assert.equal(fake.calls(), 1)
})

await ok('two malformed Hermes responses produce a useful writer error', async () => {
  const fake = runtime(['{"shots": [}', '{"shots": [}'])
  await assert.rejects(() => hermesJson(request, fake), /unreadable JSON after two attempts/)
  assert.equal(fake.calls(), 2)
})

console.log(`\n${n} checks passed`)
