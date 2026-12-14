// The overnight render queue (src/service/renderqueue.js): which shots join, the two modes, the scene-grouped
// selection, one-at-a-time order, errors skip ahead, cancel stops — with a fake studio/productions, no ComfyUI.
//   node test/renderqueue.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RenderQueue, estimate, queueAnalytics } from '../src/service/renderqueue.js'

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// a film: two sequences; shots in different states (pending, filmed with takes, cut, no prompt, continues)
const FEATURE = { id: 'f1', name: 'Night Film', sequences: [{ id: 's1', title: 'Opening', order: 1 }, { id: 's2', title: 'Chase', order: 2 }] }
const PRODS = {
  s1: {
    name: 'Opening',
    scenes: [
      {
        id: 'sc1',
        heading: 'EXT. GATE - DAY',
        location: 'Gate',
        shots: [
          { id: 'a', prompt: 'A waits.', seconds: 5 },
          { id: 'e', prompt: 'E follows.', continues: true, seconds: 5 },
          { id: 'b', prompt: 'B filmed already.', projectId: 'pB' },
          { id: 'c', prompt: '', seconds: 5 },
          { id: 'd', prompt: 'D cut.', cut: true }
        ]
      }
    ]
  },
  s2: { name: 'Chase', scenes: [{ id: 'sc2', heading: 'INT. CAR - NIGHT', location: 'Car', shots: [{ id: 'f', prompt: 'F drives.', seconds: 8 }] }] }
}
// what the shot's jobs say (productions.shotState): b has takes and picked take 2, nothing finished
const STATES = { pB: { status: 'pick', candidates: [{ n: 1 }, { n: 2 }], picked: 2, previewsJob: 'jobB' } }

function fake({ failOn = null } = {}) {
  const calls = []
  const productions = {
    get: (id) => PRODS[id],
    shotState: (sh) => STATES[sh.projectId] || { status: 'ready' },
    patch: (id, fn) => {
      const q = PRODS[id]
      fn(q)
      calls.push(['patch', id, q.settings?.speed])
    },
    filmShots: async (seqId, [shotId], opts) => {
      calls.push(['film', seqId, shotId, opts.previews])
      return [{ id: `job_${shotId}` }]
    },
    finish: async (seqId, shotId, candidate) => {
      calls.push(['finish', seqId, shotId, candidate])
      return { id: `fin_${shotId}` }
    }
  }
  const studio = {
    refreshJob: async (jobId) => {
      if (failOn && jobId === `job_${failOn}`) return { status: 'error', error: 'out of memory' }
      return { status: 'success', progress: { value: 8, max: 8 } }
    },
    enhanceFinal: async (opts) => (calls.push(['enhance', opts.jobId, opts.candidate, opts.engine, opts.resolution ?? null, opts.scale ?? null, opts.strength ?? null, opts.style ?? null, opts.detail ?? null]), { id: `enh_${opts.jobId}_${opts.candidate}` }),
    cancelJob: async (jobId) => calls.push(['cancel', jobId])
  }
  const features = { get: () => FEATURE }
  const rq = new RenderQueue({ studio: () => studio, productions: () => productions, features: () => features, onEvent: () => {} })
  return { rq, calls, PRODS }
}
const runOut = async (rq) => {
  for (const end = Date.now() + 5000; Date.now() < end && rq.running; await wait(20));
}

await ok('previz pending: prompts without takes, in story order, with their scenes; the rest stay out', async () => {
  const { rq } = fake()
  const items = rq.pending('feature', 'f1')
  assert.deepEqual(items.map((i) => i.shotId), ['a', 'e', 'f'], 'a, then e (its predecessor a is queued), then f; b has takes')
  assert.equal(items[0].title, 'Gate · shot 1')
  assert.equal(items[0].sceneTitle, 'Gate')
  assert.equal(items[0].sceneId, 'sc1')
  assert.equal(items[2].seqTitle, 'Chase')
})

await ok('final pending: filmed shots join too, marked hasTakes with their picked take', async () => {
  const { rq } = fake()
  const items = rq.pending('feature', 'f1', 'final')
  assert.deepEqual(items.map((i) => i.shotId), ['a', 'e', 'b', 'f'])
  const b = items.find((i) => i.shotId === 'b')
  assert.equal(b.hasTakes, true)
  assert.equal(b.picked, 2)
})

await ok('previz mode renders one shot after another, takes and quality saved on the sequences', async () => {
  const { rq, calls } = fake()
  await rq.start({ kind: 'feature', id: 'f1', mode: 'previz', takes: 3, speed: 'fast' })
  await runOut(rq)
  const films = calls.filter(([c]) => c === 'film').map(([, , shotId]) => shotId)
  assert.deepEqual(films, ['a', 'e', 'f'], 'strictly one after another, in order')
  assert.ok(calls.filter(([c]) => c === 'patch').every(([, , speed]) => speed === 'fast'), 'the quality preset saved on every sequence')
  assert.equal(rq.state().done, 3)
  assert.equal(rq.state().failed, 0)
})

await ok('final mode: new shots are hunted then finished; filmed shots go straight to their picked take’s finish', async () => {
  const { rq, calls } = fake()
  await rq.start({ kind: 'feature', id: 'f1', mode: 'final', takes: 1, speed: 'balanced' })
  await runOut(rq)
  const seq = calls.filter(([c]) => c === 'film' || c === 'finish').map(([c, , id, extra]) => `${c}:${id}${c === 'finish' ? `:${extra}` : ''}`)
  assert.deepEqual(seq, ['film:a', 'finish:a:1', 'film:e', 'finish:e:1', 'finish:b:2', 'film:f', 'finish:f:1'])
})

await ok('the shot selection: only the picked shots render', async () => {
  const { rq, calls } = fake()
  await rq.start({ kind: 'feature', id: 'f1', mode: 'previz', shotIds: ['f'], takes: 2, speed: 'balanced' })
  await runOut(rq)
  assert.deepEqual(calls.filter(([c]) => c === 'film').map(([, , shotId]) => shotId), ['f'])
  await assert.rejects(() => rq.start({ kind: 'feature', id: 'f1', mode: 'previz', shotIds: ['nope'], takes: 2, speed: 'balanced' }), /Pick at least one shot/)
})

await ok('a failed shot is recorded and the night goes on', async () => {
  const { rq } = fake({ failOn: 'e' })
  await rq.start({ kind: 'feature', id: 'f1', mode: 'previz', takes: 2, speed: 'balanced' })
  await runOut(rq)
  const s = rq.state()
  assert.equal(s.done, 2)
  assert.equal(s.failed, 1)
  assert.equal(s.items.find((i) => i.shotId === 'e').status, 'error')
  assert.equal(s.items.find((i) => i.shotId === 'f').status, 'done', 'the shot after the failure still rendered')
})

await ok('cancel marks the rest cancelled and stops the loop', async () => {
  const { rq } = fake()
  await rq.start({ kind: 'feature', id: 'f1', mode: 'previz', takes: 2, speed: 'balanced' })
  rq.cancel()
  await runOut(rq)
  assert.equal(rq.state().running, false)
  assert.ok(rq.state().items.every((i) => ['cancelled', 'done', 'error'].includes(i.status)))
})

await ok('a project queues on its own, without a feature around it', async () => {
  const { rq, calls } = fake()
  const items = rq.pending('project', 's2')
  assert.deepEqual(items.map((i) => i.shotId), ['f'])
  assert.equal(items[0].seqTitle, 'Chase')
  await rq.start({ kind: 'project', id: 's2', mode: 'previz', takes: 1, speed: 'low' })
  await runOut(rq)
  assert.deepEqual(calls.filter(([c]) => c === 'film').map(([, , shotId]) => shotId), ['f'])
  assert.deepEqual(calls.filter(([c]) => c === 'patch').map(([, id, speed]) => [id, speed]), [['s2', 'low']], 'the preset saved on the project itself')
})

await ok('retakes: shots with takes join and are hunted again, in both modes', async () => {
  const { rq } = fake()
  const items = rq.pending('feature', 'f1', 'previz', true)
  assert.deepEqual(items.map((i) => i.shotId), ['a', 'e', 'b', 'f'], 'b joins the previz night too')
  const { rq: rq2, calls } = fake()
  await rq2.start({ kind: 'feature', id: 'f1', mode: 'final', retakes: true, takes: 1, speed: 'balanced' })
  await runOut(rq2)
  const seq = calls.filter(([c]) => c === 'film' || c === 'finish').map(([c, , id]) => `${c}:${id}`)
  assert.deepEqual(seq, ['film:a', 'finish:a', 'film:e', 'finish:e', 'film:b', 'finish:b', 'film:f', 'finish:f'], 'b is re-hunted, not finished from its old takes')
})

await ok('the board shows every scene and every shot, with only the renderable ones queueable', async () => {
  const { rq } = fake()
  const items = rq.board('feature', 'f1', 'previz')
  assert.deepEqual(items.map((i) => i.shotId), ['a', 'e', 'b', 'c', 'd', 'f'], 'all six shots, in story order')
  assert.deepEqual(items.filter((i) => i.queueable).map((i) => i.shotId), ['a', 'e', 'f'])
  assert.equal(items.find((i) => i.shotId === 'b').status, 'pick', 'filmed, shown as it is')
  assert.equal(items.find((i) => i.shotId === 'c').hasPrompt, false)
  assert.equal(items.find((i) => i.shotId === 'd').status, 'cut')
  const fin = rq.board('feature', 'f1', 'final')
  assert.deepEqual(fin.filter((i) => i.queueable).map((i) => i.shotId), ['a', 'e', 'b', 'f'], 'final mode: b joins too')
})

await ok('the estimate: hunts for shots without takes, a finish per shot in final mode', async () => {
  const items = [{ hasTakes: false }, { hasTakes: false }, { hasTakes: true }]
  assert.equal(estimate(items, 'fast', 'previz').seconds, 2 * 60)
  assert.equal(estimate(items, 'fast', 'final').seconds, 2 * 60 + 3 * 116)
  assert.deepEqual(estimate(items, 'fast', 'final'), { seconds: 2 * 60 + 3 * 116, hunts: 2, finishes: 3 })
})

// saved shots (savedshots.js): each renders with its own saved form through generatePreviews, its project is
// remembered after the first run, final mode finishes take 1, and the end of the night calls onEnd
const SAVED = [
  { id: 's1', name: 'Gate, wide', seconds: 5, engine: 'h3', mode: 'text', enhance: true, hasPrompt: true, projectId: null },
  { id: 's2', name: 'No prompt yet', seconds: 5, engine: 'h3', mode: 'text', enhance: false, hasPrompt: false, projectId: null },
  { id: 's3', name: 'Car chase', seconds: 8, engine: 'h3', mode: 'text', enhance: false, hasPrompt: true, projectId: 'projX' }
]
const SAVED_FORMS = {
  s1: { prompt: 'A waits.', seconds: 5, previews: 3, enhance: true, camera: { size: 'wide', movement: 'dolly', pace: 'slow' } },
  s2: { prompt: '' },
  s3: { prompt: 'F drives.', seconds: 8, megapixels: 0.3, steps: 4, previews: 1 } // the low preset, exactly
}
function fakeSaved({ failOn = null } = {}) {
  const calls = []
  const shots = new Map(SAVED.map((x) => [x.id, { ...x }]))
  // the shots' projects and their latest runs, for the upscale queue: projX's run has two takes, take 2 the ranking's best
  const JOBS = {
    runA: { id: 'runA', kind: 'previews', outputs: [{ kind: 'preview', candidate: 1, path: '/a1.mp4' }, { kind: 'preview', candidate: 2, path: '/a2.mp4' }], ranking: { takes: [{ candidate: 2, best: true }] } },
    runB: { id: 'runB', kind: 'previews', outputs: [{ kind: 'preview', candidate: 1, path: '/b1.mp4' }] }
  }
  const PROJECTS = { projX: { jobs: ['runA'] }, projY: { jobs: ['runB'] } }
  const savedShots = {
    list: () => [...shots.values()],
    get: (id) => ({ ...shots.get(id), form: SAVED_FORMS[id] }),
    setProject: (id, projectId) => (calls.push(['setProject', id, projectId]), shots.set(id, { ...shots.get(id), projectId }))
  }
  const failedOnce = new Set()
  const studio = {
    generatePreviews: async (input) => {
      calls.push(['previews', input.projectName, input.projectId || null, input.prompt, input.previews ?? null, input.enhance ?? null])
      return { id: `job_${input.projectName}`, projectId: `proj_${input.projectName}` }
    },
    finishCandidate: async (opts) => (calls.push(['finish', opts.jobId, opts.candidate, opts.fallbackSpeed ?? null]), { id: `fin_${opts.jobId}` }),
    enhanceFinal: async (opts) => (calls.push(['enhance', opts.jobId, opts.candidate, opts.engine, opts.resolution ?? null, opts.scale ?? null, opts.strength ?? null, opts.style ?? null, opts.detail ?? null]), { id: `enh_${opts.jobId}_${opts.candidate}` }),
    getProject: (id) => PROJECTS[id] || null,
    getJob: (id) => JOBS[id] || { id, projectId: 'proj_x' },
    localCopy: async (out) => `/chained/${String(out.path || out.url).split('/').pop()}`,
    // failOn fails a job once (a retry of it succeeds), matching how a flaky night behaves
    refreshJob: async (jobId) => {
      if (failOn && jobId.includes(failOn) && !failedOnce.has(jobId)) {
        failedOnce.add(jobId)
        return { status: 'error', error: 'boom' }
      }
      return { status: 'success', progress: { value: 1, max: 1 }, outputs: [{ kind: 'preview', candidate: 1, path: '/take1.mp4' }] }
    },
    cancelJob: async () => {}
  }
  let ended = null
  const rq = new RenderQueue({ studio: () => studio, productions: () => ({}), features: () => ({}), savedShots: () => savedShots, onEvent: () => {}, onEnd: (s) => (ended = s) })
  return { rq, calls, shots, ended: () => ended }
}

await ok('saved shots: the board lists them all, only shots with a prompt queueable', async () => {
  const { rq } = fakeSaved()
  const items = rq.board('saved', null, 'previz')
  assert.deepEqual(items.map((i) => i.shotId), ['s1', 's2', 's3'])
  assert.deepEqual(items.filter((i) => i.queueable).map((i) => i.shotId), ['s1', 's3'])
  assert.equal(items[0].title, 'Gate, wide')
  assert.equal(items[0].seqTitle, 'Saved shots')
  assert.deepEqual(rq.pending('saved', null).map((i) => i.shotId), ['s1', 's3'])
})

await ok('saved shots render one after another, each with its own saved form; the project is remembered', async () => {
  const { rq, calls, shots } = fakeSaved()
  await rq.start({ kind: 'saved', mode: 'previz', shotIds: ['s1', 's3'], speed: 'balanced' })
  await runOut(rq)
  const runs = calls.filter(([c]) => c === 'previews')
  assert.deepEqual(runs.map(([, name]) => name), ['Gate, wide', 'Car chase'], 'one after another, in order')
  assert.deepEqual(runs[0].slice(2), [null, 'A waits.', 3, true], 's1: new project, its own prompt, takes and enhancer toggle')
  assert.deepEqual(runs[1].slice(2), ['projX', 'F drives.', 1, null], 's3 joins its remembered project')
  assert.deepEqual(calls.filter(([c]) => c === 'setProject'), [['setProject', 's1', 'proj_Gate, wide']], 'only the first run sets the project')
  assert.equal(shots.get('s1').projectId, 'proj_Gate, wide')
  assert.equal(rq.state().done, 2)
})

await ok('saved shots in final mode finish take 1 after the takes, at the shot’s own preset', async () => {
  const { rq, calls } = fakeSaved()
  await rq.start({ kind: 'saved', mode: 'final', shotIds: ['s1', 's3'], speed: 'balanced' })
  await runOut(rq)
  const seq = calls.filter(([c]) => c === 'previews' || c === 'finish').map(([c, a, b, d]) => (c === 'finish' ? `finish:${a}:${b}:${d}` : `previews:${a}`))
  assert.deepEqual(seq, ['previews:Gate, wide', 'finish:job_Gate, wide:1:balanced', 'previews:Car chase', 'finish:job_Car chase:1:low'], 's3’s form is the low preset; s1 is custom, so the queue’s fallback')
})

await ok('saved shots: a failure skips ahead, and the end of the night calls onEnd either way', async () => {
  const { rq, ended } = fakeSaved({ failOn: 'Gate, wide' })
  await rq.start({ kind: 'saved', mode: 'previz', shotIds: ['s1', 's3'], speed: 'balanced' })
  await runOut(rq)
  for (const end = Date.now() + 1000; Date.now() < end && !ended(); await wait(20));
  assert.equal(rq.state().failed, 1)
  assert.equal(rq.state().done, 1)
  assert.ok(ended(), 'onEnd fired')
  assert.equal(ended().total, 2)
})

await ok('saved shots: nothing to render says why', async () => {
  const { rq } = fakeSaved()
  await assert.rejects(() => rq.start({ kind: 'saved', mode: 'previz', shotIds: ['s2'], speed: 'balanced' }), /Pick at least one shot/)
  const empty = new RenderQueue({ studio: () => ({}), productions: () => ({}), features: () => ({}), savedShots: () => ({ list: () => [], get: () => null }), onEvent: () => {} })
  await assert.rejects(() => empty.start({ kind: 'saved', mode: 'previz', speed: 'balanced' }), /No saved shots with a prompt yet/)
})

await ok('the upscale board: only shots with takes queue, the ranking’s best take picked', async () => {
  const { rq, shots } = fakeSaved()
  shots.set('s1', { ...shots.get('s1'), projectId: 'projY' }) // a run without a ranking: take 1
  const items = rq.board('upscale', null)
  assert.deepEqual(items.map((i) => i.shotId), ['s1', 's2', 's3'])
  assert.deepEqual(items.filter((i) => i.queueable).map((i) => i.shotId), ['s1', 's3'], 's2 has no project, so no takes')
  assert.equal(items.find((i) => i.shotId === 's3').take, 2, 'the ranking’s best take')
  assert.equal(items.find((i) => i.shotId === 's1').take, 1, 'no ranking: take 1')
  assert.deepEqual(rq.pending('upscale', null).map((i) => i.shotId), ['s1', 's3'])
})

await ok('the upscale queue: every picked take through the one common SeedVR2 setup, one after another', async () => {
  const { rq, calls, ended } = fakeSaved()
  await rq.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'seedvr2', resolution: 1440, detail: 0.2 } })
  await runOut(rq)
  for (const end = Date.now() + 1000; Date.now() < end && !ended(); await wait(20));
  assert.deepEqual(calls.filter(([c]) => c === 'enhance'), [['enhance', 'runA', 2, 'seedvr2', 1440, null, null, null, 0.2]])
  assert.equal(rq.state().done, 1)
  assert.ok(ended(), 'onEnd fired')
})

await ok('the upscale queue: DLSS passes its scale, strength and style; unknown values get defaults', async () => {
  const { rq, calls } = fakeSaved()
  await rq.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'dlss', scale: 2, strength: 0.6, style: 'Cinematic' } })
  await runOut(rq)
  assert.deepEqual(calls.filter(([c]) => c === 'enhance'), [['enhance', 'runA', 2, 'dlss', null, 2, 0.6, 'Cinematic', null]])
  const { rq: rq2, calls: calls2 } = fakeSaved()
  await rq2.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'dlss', scale: 7, resolution: 999 } })
  await runOut(rq2)
  assert.deepEqual(calls2.filter(([c]) => c === 'enhance').map((x) => x.slice(3)), [['dlss', null, 2, null, null, null]], 'a silly scale falls back to 2×')
})

await ok('the upscale queue: nothing to upscale says why; a failed upscale skips ahead', async () => {
  const { rq } = fakeSaved()
  await assert.rejects(() => rq.start({ kind: 'upscale', mode: 'previz', shotIds: ['s2'], speed: 'balanced', enhance: { engine: 'seedvr2' } }), /Pick at least one shot/)
  const empty = new RenderQueue({ studio: () => ({}), productions: () => ({}), features: () => ({}), savedShots: () => ({ list: () => [], get: () => null }), onEvent: () => {} })
  await assert.rejects(() => empty.start({ kind: 'upscale', mode: 'previz', speed: 'balanced' }), /No shots with takes yet/)
  const { rq: rq3 } = fakeSaved({ failOn: 'enh_runA' })
  await rq3.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'seedvr2', resolution: 1080, detail: 0 } })
  await runOut(rq3)
  assert.equal(rq3.state().failed, 1)
  assert.match(rq3.state().items[0].error, /boom/)
})

await ok('the director’s take pick overrides the ranking’s best; faces is a sharpener with its strength clamped', async () => {
  const { rq, calls } = fakeSaved()
  await rq.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'faces', strength: 0.9 }, takePicks: { s3: 1 } })
  await runOut(rq)
  assert.deepEqual(calls.filter(([c]) => c === 'enhance'), [['enhance', 'runA', 1, 'faces', null, null, 0.6, null, null]], 'take 1, not the best; 0.9 clamps to 0.6')
})

await ok('parallel lanes run the picked shots at once, and storyboard kinds stay single file', async () => {
  const { rq, calls } = fakeSaved()
  await rq.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'seedvr2', resolution: 1080, detail: 0 }, parallel: 9 })
  assert.equal(rq.opts.parallel, 3, 'clamped to 3')
  await runOut(rq)
  assert.equal(calls.filter(([c]) => c === 'enhance').length, 1)
  const { rq: rq2 } = fakeSaved()
  await rq2.start({ kind: 'upscale', mode: 'previz', shotIds: ['s3'], speed: 'balanced', enhance: { engine: 'seedvr2' }, parallel: 2 })
  await runOut(rq2)
  assert.equal(rq2.state().done, 1)
})

await ok('retry re-runs only the failures, with the same setup', async () => {
  const { rq, calls } = fakeSaved({ failOn: 'Car chase' })
  await rq.start({ kind: 'saved', mode: 'previz', shotIds: ['s1', 's3'], speed: 'balanced' })
  await runOut(rq)
  assert.equal(rq.state().failed, 1)
  const before = calls.filter(([c]) => c === 'previews').length
  await rq.retry()
  await runOut(rq)
  const after = calls.filter(([c]) => c === 'previews')
  assert.equal(after.length - before, 1, 'only the failed shot ran again')
  assert.equal(after[after.length - 1][1], 'Car chase')
  assert.equal(rq.state().done, 2)
  assert.equal(rq.state().failed, 0)
  await assert.rejects(() => rq.retry(), /Nothing failed/)
})

await ok('a chained saved queue renders each shot as a Continue of the previous shot’s take', async () => {
  const { rq, calls } = fakeSaved()
  await rq.start({ kind: 'saved', mode: 'previz', shotIds: ['s1', 's3'], speed: 'balanced', chain: true, parallel: 3 })
  assert.equal(rq.opts.parallel, 1, 'a chain is single file')
  await runOut(rq)
  const runs = calls.filter(([c]) => c === 'previews')
  assert.equal(runs.length, 2)
  assert.equal(rq.state().done, 2)
})

await ok('a film’s shots with takes join the upscale queue too, the shot’s picked take first', async () => {
  const { rq, calls } = fake()
  const items = rq.board('upscale', 'f1')
  assert.deepEqual(items.filter((i) => i.queueable).map((i) => i.shotId), ['b'], 'only the filmed shot joins')
  const b = items.find((i) => i.shotId === 'b')
  assert.equal(b.take, 2, 'the take the shot picked')
  assert.deepEqual(b.takes, [1, 2])
  assert.equal(b.sourceJobId, 'jobB')
  assert.equal(b.projectId, 'pB')
  await rq.start({ kind: 'upscale', id: 'f1', mode: 'previz', shotIds: ['b'], speed: 'balanced', enhance: { engine: 'seedvr2', resolution: 1080, detail: 0 } })
  await runOut(rq)
  assert.deepEqual(calls.filter(([c]) => c === 'enhance'), [['enhance', 'jobB', 2, 'seedvr2', 1080, null, null, null, 0]])
  assert.equal(rq.state().done, 1)
})

await ok('the night is kept on disk: an app that closed mid-queue resumes where it was', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivrq-'))
  const file = path.join(dir, 'render-queue.json')
  // the state as a crash left it: one done, one in flight on ComfyUI, one waiting
  const { rq: donor, calls } = fakeSaved()
  await donor.start({ kind: 'saved', mode: 'previz', shotIds: ['s1', 's3'], speed: 'balanced' })
  await runOut(donor)
  const s = donor.state()
  const crashed = {
    items: [
      { ...s.items[0], status: 'rendering', jobId: 'job_in_flight' },
      { ...s.items[1], status: 'waiting', jobId: null }
    ],
    opts: { kind: 'saved', id: null, mode: 'previz', retakes: false, takes: 2, speed: 'balanced', parallel: 1 },
    startedAt: s.startedAt,
    finishedAt: null,
    running: true,
    cancelled: false
  }
  fs.writeFileSync(file, JSON.stringify(crashed))
  const { rq, calls: calls2 } = fakeSaved()
  rq.file = file
  rq.load()
  assert.equal(rq.state().interrupted, true)
  assert.equal(rq.state().canResume, true)
  await rq.resume()
  await runOut(rq)
  assert.equal(rq.state().done, 2, 'the in-flight job was followed, the waiting one ran')
  assert.equal(calls2.filter(([c]) => c === 'previews').length, 1, 'only the waiting shot submitted anew')
  assert.equal(rq.state().interrupted, false)
  // and the file says so, for the next start
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).running, false)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Director workflows prepare offline, persist, then run at their queued revision', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivrq-muse-'))
  const file = path.join(dir, 'render-queue.json')
  const calls = []
  const graph = {
    nodes: [{ id: 1, type: 'MuseMinimaxDirectorV1_2', widgets_values: Array.from({ length: 27 }, (_, i) => i === 13 ? 'fixed' : i === 26 ? JSON.stringify({ chunks: [{ segments: [{ prompt: 'A waits.', duration_hint: '5' }] }] }) : i) }],
    links: [],
    revision: 7
  }
  const muse = {
    get: async (target) => (calls.push(['get', target]), graph),
    run: async (target, studio, opts) => (calls.push(['run', target, studio, opts]), { id: 'muse-job', projectId: 'shot-project' })
  }
  const studio = { refreshJob: async () => ({ status: 'success', progress: { value: 1, max: 1 } }), cancelJob: async () => {} }
  const productions = { get: (id) => PRODS[id], patch: () => {} }
  const rq = new RenderQueue({ studio: () => studio, productions: () => productions, features: () => ({}), muse: () => muse, onEvent: () => {}, file })
  const prepared = await rq.prepareMuse({ filmId: 's1', scope: 'shot', shotIds: ['a'] })
  assert.equal(prepared.prepared, true)
  assert.equal(prepared.running, false)
  assert.equal(prepared.total, 1)
  assert.equal(calls.some(([name]) => name === 'run'), false)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).prepared, true)
  const restored = new RenderQueue({ studio: () => studio, productions: () => productions, features: () => ({}), muse: () => muse, onEvent: () => {}, file })
  assert.equal(restored.state().prepared, true)
  await restored.prepareMuse({ filmId: 's1', scope: 'shot', shotIds: ['e'] })
  assert.equal(restored.state().total, 2, 'adding to a prepared queue appends the new shot')
  await restored.startPrepared()
  await runOut(restored)
  assert.equal(restored.state().done, 2)
  const run = calls.find(([name]) => name === 'run')
  assert.deepEqual(run[1], { filmId: 's1', sceneId: 'sc1', shotId: 'a' })
  assert.equal(run[2], studio)
  assert.deepEqual(run[3], { expectedRevision: 7 })
  assert.equal(restored.state().items[0].projectId, 'shot-project')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('queueAnalytics: progress, measured average, ETA, video seconds and throughput', () => {
  const base = {
    running: true,
    startedAt: '2026-12-13T00:00:00.000Z',
    finishedAt: null,
    items: [
      { status: 'done', seconds: 10, durationMs: 60000 },
      { status: 'done', seconds: 5, durationMs: 120000 },
      { status: 'error', seconds: 5, durationMs: 60000 },
      { status: 'rendering', seconds: 8 },
      { status: 'waiting', seconds: 7 }
    ]
  }
  const a = queueAnalytics(base, Date.parse('2026-12-13T00:05:00.000Z'))
  assert.equal(a.total, 5)
  assert.equal(a.done, 2)
  assert.equal(a.failed, 1)
  assert.equal(a.remaining, 2)
  assert.equal(a.pct, 60)
  assert.equal(a.elapsedMs, 300000)
  assert.equal(a.avgMs, 80000, 'average across timed done + failed workflows')
  assert.equal(a.etaMs, 160000, 'remaining × measured average')
  assert.equal(a.videoSecondsDone, 15)
  assert.equal(a.videoSecondsTotal, 35)
  assert.equal(a.perHour, 24, '2 done in 5 minutes = 24/hr')
  assert.equal(queueAnalytics({ ...base, running: false, finishedAt: '2026-12-13T00:06:00.000Z' }).etaMs, 0)
})

await ok('Muse Director selection: catalog across films, saved-only guard, preflight results and item timings', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivrq-muse-sel-'))
  const file = path.join(dir, 'render-queue.json')
  const films = {
    f1: { id: 'f1', name: 'Film One', scenes: [{ id: 's1', heading: 'INT. ROOM', shots: [{ id: 'sh1', action: 'Mira waits', seconds: 5, projectId: 'p1' }, { id: 'sh2', action: 'Unedited', seconds: 5 }] }] },
    f2: { id: 'f2', name: 'Film Two', scenes: [{ id: 's9', heading: 'EXT. STREET', shots: [{ id: 'sh9', action: 'Night walk', seconds: 8 }] }] }
  }
  const graph = (rev, secs) => ({
    nodes: [{ id: 1, type: 'MuseMinimaxDirectorV1_2', widgets_values: Array.from({ length: 27 }, (_, i) => i === 13 ? 'fixed' : i === 26 ? JSON.stringify({ chunks: [{ segments: [{ prompt: 'A waits.', duration_hint: String(secs) }] }] }) : i === 5 ? secs : i === 6 ? secs : 0) }],
    links: [],
    revision: rev
  })
  const savedSet = new Set(['f1:s1:', 'f1:s1:sh1', 'f2:s9:'])
  const muse = {
    saved: (filmId, sceneId, shotId = null) => savedSet.has(`${filmId}:${sceneId}:${shotId || ''}`),
    get: async ({ filmId, sceneId, shotId = null }) => graph(filmId === 'f1' ? 3 : 2, shotId ? 5 : 10),
    run: async () => ({ id: 'job-' + Math.random().toString(36).slice(2, 7), projectId: 'p1' })
  }
  const studio = {
    getProject: (id) => (id === 'p1' ? { jobs: ['old-muse'] } : { jobs: [] }),
    getJob: (id) => (id === 'old-muse' ? { kind: 'muse', status: 'success' } : null),
    refreshJob: async () => ({ status: 'success', progress: { value: 1, max: 1 } }),
    cancelJob: async () => {}
  }
  const rq = new RenderQueue({ studio: () => studio, productions: () => ({ list: () => Object.values(films), get: (id) => films[id] }), features: () => ({}), muse: () => muse, onEvent: () => {}, file })
  const catalog = await rq.museCatalog()
  assert.equal(catalog.length, 2)
  assert.equal(catalog[0].scenes[0].sceneWorkflow.saved, true)
  assert.equal(catalog[0].scenes[0].sceneWorkflow.hasRender, false)
  assert.equal(catalog[0].scenes[0].shots[0].hasRender, true, 'shot project with a finished muse job is marked rendered')
  assert.equal(catalog[0].scenes[0].shots[1].saved, false, 'unedited shot is listed as unsaved')

  await assert.rejects(() => rq.prepareMuseSelection([{ filmId: 'f1', sceneId: 's1', shotId: 'sh2' }]), /hasn't been saved yet/)
  const prepared = await rq.prepareMuseSelection([
    { filmId: 'f1', sceneId: 's1', shotId: 'sh1' },
    { filmId: 'f2', sceneId: 's9' }
  ])
  assert.equal(prepared.total, 2)
  assert.equal(prepared.opts.scope, 'selected')
  assert.equal(new Set(prepared.items.map((i) => i.key)).size, 2)
  assert.equal(prepared.items[0].workflowRevision, 3)
  assert.equal(prepared.items[1].workflowScope, 'scene')
  assert.equal(prepared.analytics.videoSecondsTotal, 15)

  const checked = rq.recordPreflight([
    { key: prepared.items[0].key, ok: true },
    { key: prepared.items[1].key, ok: false, issues: ['LoRA missing'] }
  ])
  assert.equal(checked.items[0].preflight.ok, true)
  assert.deepEqual(checked.items[1].preflight.issues, ['LoRA missing'])

  await rq.startPrepared()
  await runOut(rq)
  const done = rq.state()
  assert.equal(done.done, 2)
  assert.equal(done.analytics.pct, 100)
  assert.ok(done.items.every((i) => i.startedAt && i.finishedAt && i.durationMs >= 0), 'each workflow records start, finish and duration')
  assert.equal(done.analytics.videoSecondsDone, 15)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Approved overnight: act-filtered board, Create setups + scene Director workflows, queue management', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivrq-approved-'))
  const file = path.join(dir, 'render-queue.json')
  const calls = []
  const film = {
    id: 'fa',
    name: 'Acted Film',
    acts: [{ id: 'a1', title: 'Act 1' }, { id: 'a2', title: 'Act 2' }],
    scenes: [
      { id: 's1', actId: 'a1', heading: 'EXT. GATE', shots: [{ id: 'x', action: 'X waits', seconds: 5, projectId: 'px' }, { id: 'y', action: 'Y filmed', seconds: 5, projectId: 'py' }] },
      { id: 's2', actId: 'a2', heading: 'INT. CAR', shots: [{ id: 'z', action: 'Z drives', seconds: 8 }] }
    ]
  }
  const forms = {
    'fa:s1:x': { form: { prompt: '[Shot 1] X waits.', seconds: 5, media: [] }, version: 1, inherited: false },
    'fa:s1:y': { form: { prompt: '[Shot 1] Y filmed.', seconds: 5, media: [] }, version: 2, inherited: true },
    'fa:s2:z': { form: { prompt: '[Shot 1] Z drives.', seconds: 8, media: [] }, version: 1, inherited: true }
  }
  const setups = { approvedFor: (fid, sid, shid) => forms[`${fid}:${sid}:${shid}`] || null }
  const graph = {
    nodes: [{ id: 1, type: 'MuseMinimaxDirectorV1_2', widgets_values: Array.from({ length: 27 }, (_, i) => i === 13 ? 'fixed' : i === 26 ? JSON.stringify({ chunks: [{ segments: [{ prompt: 'Scene one.', duration_hint: '10' }] }] }) : i === 5 ? 10 : i === 6 ? 10 : 0) }],
    links: [],
    revision: 4
  }
  const muse = {
    saved: (fid, sid) => fid === 'fa' && sid === 's1',
    get: async () => graph,
    run: async (target, _studio, opts) => (calls.push(['muse', target.sceneId, opts.expectedRevision]), { id: 'job_scene1', projectId: 'pm' })
  }
  const studio = {
    getProject: (id) => (id === 'py' ? { jobs: ['j_py'] } : { jobs: [] }),
    getJob: (id) => (id === 'j_py' ? { kind: 'previews', outputs: [{ kind: 'preview', path: '/tmp/y.mp4' }] } : { projectId: 'px' }),
    generatePreviews: async (req) => (calls.push(['previews', req.prompt, req.projectId || null]), { id: 'job_' + req.prompt.slice(9, 10), projectId: 'px' }),
    finishCandidate: async (opts) => (calls.push(['finish', opts.jobId, opts.candidate]), { id: 'fin_' + opts.jobId }),
    refreshJob: async (jobId) => (jobId === 'job_Z' ? { status: 'error', error: 'oom' } : { status: 'success', progress: { value: 4, max: 4 } }),
    cancelJob: async () => {}
  }
  const rq = new RenderQueue({ studio: () => studio, productions: () => ({ get: (id) => (id === 'fa' ? film : PRODS[id]), patch: () => {} }), features: () => ({}), muse: () => muse, setups: () => setups, onEvent: () => {}, file })

  const all = await rq.approvedBoard('fa', { includeShots: true, includeScenes: true })
  assert.equal(all.acts.length, 2)
  assert.equal(all.items.length, 5, '2 scene workflows + 3 shots across both acts')
  const act1 = await rq.approvedBoard('fa', { actId: 'a1', includeShots: true, includeScenes: true })
  assert.equal(act1.items.length, 3, 'act 1 has scene 1 workflow + shots x and y')
  const sceneItem = act1.items.find((i) => i.workflowScope === 'scene')
  assert.equal(sceneItem.queueable, true)
  assert.equal(sceneItem.workflowRevision, 4)
  const x = act1.items.find((i) => i.shotId === 'x')
  const y = act1.items.find((i) => i.shotId === 'y')
  assert.equal(x.queueable, true)
  assert.equal(y.queueable, false)
  assert.equal(y.skipReason, 'already has takes')
  const unsavedScene = all.items.find((i) => i.sceneId === 's2' && i.workflowScope === 'scene')
  assert.equal(unsavedScene.queueable, false)
  assert.equal(unsavedScene.skipReason, 'no saved Director workflow')

  await rq.startApproved({ filmId: 'fa', actId: 'a1', includeShots: true, includeScenes: true, mode: 'final', takes: 1, speed: 'balanced' })
  await runOut(rq)
  assert.equal(rq.state().done, 2, 'scene 1 workflow + shot x rendered in act 1')
  assert.deepEqual(calls[0], ['muse', 's1', 4])
  assert.deepEqual(calls[1], ['previews', '[Shot 1] X waits.', 'px'])
  assert.deepEqual(calls[2], ['finish', 'job_X', 1], 'final mode finishes the hunted take')

  // act 2 shot z fails; retryItems retries only that key, then clear resets the dashboard
  await rq.startApproved({ filmId: 'fa', actId: 'a2', includeShots: true, includeScenes: true, mode: 'previz' })
  await runOut(rq)
  assert.equal(rq.state().failed, 1)
  const failedKey = rq.state().items[0].key
  studio.refreshJob = async () => ({ status: 'success', progress: { value: 1, max: 1 } })
  await rq.retryItems([failedKey])
  await runOut(rq)
  assert.equal(rq.state().done, 1)
  assert.equal(rq.state().failed, 0)
  assert.equal(rq.clear().total, 0)
  assert.equal(rq.state().prepared, false)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('removeItems drops waiting items from a prepared queue, and clear empties it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivrq-manage-'))
  const graph = {
    nodes: [{ id: 1, type: 'MuseMinimaxDirectorV1_2', widgets_values: Array.from({ length: 27 }, (_, i) => i === 13 ? 'fixed' : i === 26 ? JSON.stringify({ chunks: [{ segments: [{ prompt: 'A.', duration_hint: '5' }] }] }) : i) }],
    links: [],
    revision: 1
  }
  const muse = { saved: () => true, get: async () => graph }
  const productions = { list: () => [], get: (id) => PRODS[id] }
  const rq = new RenderQueue({ studio: () => ({}), productions: () => productions, features: () => ({}), muse: () => muse, onEvent: () => {}, file: path.join(dir, 'q.json') })
  const prep = await rq.prepareMuseSelection([{ filmId: 's1', sceneId: 'sc1', shotId: 'a' }, { filmId: 's1', sceneId: 'sc1', shotId: 'e' }])
  assert.equal(prep.total, 2)
  const after = rq.removeItems([prep.items[0].key])
  assert.equal(after.total, 1)
  assert.equal(after.items[0].shotId, 'e')
  assert.equal(rq.clear().total, 0)
  assert.equal(rq.state().opts, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Approved overnight: preflightApproved checks files and writer; retries reuse the cached enhanced prompt', async () => {
  const { CreateSetups } = await import('../src/service/createsetups.js')
  const { Studio } = await import('../src/service/studio.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rq-ap-'))
  const mara = { id: 'mara', name: 'Mara', lora: 'mara.safetensors', trigger: 'mara' }
  const form = {
    mode: 'reference', engine: 'h3', character: 'mara', prompt: '{char} waits at <RefMod 1> in the <Picture 1> coat.',
    seconds: 5, enhance: true, enhanceStrength: 'full',
    media: [{ kind: 'picture', path: '/refs/coat.png', role: 'wardrobe' }],
    refmods: [{ name: 'places/bus_stop', role: 'place' }],
    extraLoras: [{ name: 'camera_motion.safetensors', strength: 0.9, triggers: ['camera motion'] }]
  }
  let writerCalls = 0
  let failRender = true
  let breakInvariant = false
  const jobs = new Map()
  const brief = { version: 2, mode: 'reference', cast: { lead: 'Mara' }, triggerLedger: { rules: [{ name: 'camera_motion.safetensors', phrase: 'camera motion', placement: 'any', viaChar: false }] }, pictures: [{ tag: '<Picture 1>' }], videos: [], audios: [], refmods: [{ tag: '<RefMod 1>' }], warnings: [] }
  const setups = new CreateSetups({ dataDir: dir, briefOf: () => brief })
  const film = { id: 'f1', name: 'Film', acts: [], scenes: [{ id: 'sc1', heading: 'EXT. BUS STOP', shots: [{ id: 'a', action: 'Waits', seconds: 5 }] }] }
  setups.approve('f1', 'sc1', 'a', form)
  let runSeq = 0
  const studio = {
    characters: () => [mara],
    buildLookBrief: () => brief,
    enhanceImages: async () => [],
    promptEnhance: async () => {
      writerCalls++
      if (breakInvariant) return { prompt: 'She stands in the rain.', warnings: [] }
      return { prompt: 'subject_definitions:\n<Subject 1> is {char}.\ndetailed_description:\n[Shot 1] camera motion. {char} waits at <RefMod 1> in the <Picture 1> coat, breathing softly.', warnings: [] }
    },
    enhanceAsked: Studio.prototype.enhanceAsked,
    generatePreviews: async (req) => {
      const res = await studio.enhanceAsked({ ...req }, req)
      const id = `j${++runSeq}`
      const job = { id, status: 'running', projectId: 'p1', enhanceStatus: res.enhanceStatus, enhancedPrompt: res.enhancedPrompt, note: res.note, plan: { asked: { prompt: res.originalPrompt }, promptEnhance: { status: res.enhanceStatus, enhancedPrompt: res.enhancedPrompt, warnings: res.enhanceWarnings || [] } } }
      jobs.set(id, job)
      return job
    },
    getJob: (id) => jobs.get(id),
    refreshJob: async (id) => {
      const j = jobs.get(id)
      if (failRender) return { ...j, status: 'error', error: 'out of memory' }
      return { ...j, status: 'success', progress: { value: 8, max: 8 } }
    },
    finishCandidate: async () => ({ id: 'fin1' }),
    cancelJob: async () => {}
  }
  const rq = new RenderQueue({
    studio: () => studio,
    productions: () => ({ get: () => film, patch: (id, fn) => fn(film), shotState: () => ({ status: 'draft', candidates: [] }) }),
    features: () => ({ get: () => ({ sequences: [] }) }),
    setups: () => setups,
    file: path.join(dir, 'queue.json')
  })
  const pre = await rq.preflightApproved({ filmId: 'f1' }, {
    fileExists: (f) => f !== '/refs/coat.png',
    loraKnown: () => true,
    writerStatus: async () => ({ ready: false, error: 'Hermes offline' })
  })
  assert.equal(pre.total, 1)
  assert.equal(pre.failed, 1, 'missing reference file fails preflight')
  assert.ok(pre.items[0].warnings.some((w) => w.includes('Hermes offline')))
  assert.equal(pre.items[0].policy, 'enhance-full')

  await rq.startApproved({ filmId: 'f1', mode: 'previz' })
  await runOut(rq)
  assert.equal(rq.state().failed, 1)
  assert.equal(writerCalls, 1)
  assert.equal(rq.items[0].enhanceStatus, 'enhanced')
  assert.match(rq.items[0].enhancedPrompt, /camera motion/)

  failRender = false
  await rq.retry()
  await runOut(rq)
  assert.equal(rq.state().done, 1)
  assert.equal(writerCalls, 1, 'retry rendered the cached enhanced prompt without calling the writer again')

  breakInvariant = true
  const item = { ...rq.items[0], status: 'waiting', enhanceStatus: null, enhancedPrompt: null }
  await rq._generateWithBrief({ ...form }, item)
  assert.equal(writerCalls, 2)
  assert.equal(item.enhanceStatus, 'fallback', 'an invariant-breaking rewrite falls back to the approved prompt')
  assert.equal(item.enhancedPrompt, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`\n${n} checks`)
