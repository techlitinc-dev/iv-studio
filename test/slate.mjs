// The slate (productions.js list() fields and slateProgress): the Projects page's table — every film's
// shape from its JSON (free), and progress for the visible rows from the job records (read-only).
//   node test/slate.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-slate-test-'))

const jobsByProject = {
  pa: [
    { id: 'j1', kind: 'previews', status: 'success', createdAt: '2026-03-01T10:00:00Z', outputs: [{ kind: 'preview', candidate: 1, path: '/t/1.mp4' }, { kind: 'preview', candidate: 2, path: '/t/2.mp4' }] },
    { id: 'j2', kind: 'finish', status: 'success', createdAt: '2026-03-01T11:00:00Z', parent: 'j1', plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', path: '/t/final.mp4' }] }
  ],
  pb: [{ id: 'j3', kind: 'previews', status: 'success', createdAt: '2026-03-01T10:00:00Z', outputs: [{ kind: 'preview', candidate: 1, path: '/t/3.mp4' }] }],
  pc: [{ id: 'j4', kind: 'previews', status: 'running', createdAt: '2026-03-01T10:00:00Z', outputs: [] }]
}

const makeProductions = (dataDir) =>
  new Productions({
    dataDir,
    studio: () => ({ characters: () => [], gpuBusy: async () => false, listJobs: (pid) => jobsByProject[pid] || [] }),
    edits: null,
    localCopy: (f) => f
  })

await ok('the list carries the slate fields, from the JSON alone', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const p = productions.create({ name: 'Slate film' })
  productions.patch(p.id, (q) => {
    q.scenes = [
      {
        id: 'a',
        heading: 'INT. A - DAY',
        actId: q.acts[0].id,
        elements: [],
        shots: [
          { id: 's1', seconds: 5, prompt: 'x', sketch: '/sk/1.png', plan: { start: '2026-03-02', end: '2026-03-02' } },
          { id: 's2', seconds: 7, prompt: '', plan: { start: '2026-03-04', end: '2026-03-04' } },
          { id: 's3', seconds: 3, cut: true }
        ]
      }
    ]
  })
  const row = productions.list().find((x) => x.id === p.id)
  assert.equal(row.acts, 1)
  assert.equal(row.scenes, 1)
  assert.equal(row.shots, 2, 'a cut shot is not counted')
  assert.equal(row.seconds, 12)
  assert.equal(row.sketched, 1)
  assert.equal(row.prompted, 1)
  assert.equal(row.planned, 2)
  assert.equal(row.firstDay, '2026-03-02')
  assert.equal(row.lastDay, '2026-03-04')
  assert.equal(row.kind, 'short')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('slateProgress counts finished, pick, filming, ready and draft per film', () => {
  const dataDir = tmp()
  const productions = makeProductions(dataDir)
  const p = productions.create({ name: 'Progress film' })
  productions.patch(p.id, (q) => {
    q.scenes = [
      {
        id: 'a',
        heading: 'INT. A - DAY',
        actId: q.acts[0].id,
        elements: [],
        shots: [
          { id: 's1', seconds: 5, prompt: 'x', projectId: 'pa' },
          { id: 's2', seconds: 5, prompt: 'x', projectId: 'pb' },
          { id: 's3', seconds: 5, prompt: 'x', projectId: 'pc' },
          { id: 's4', seconds: 5, prompt: 'x' },
          { id: 's5', seconds: 5 },
          { id: 's6', seconds: 5, prompt: 'x', cut: true, projectId: 'pa' }
        ]
      }
    ]
  })
  const out = productions.slateProgress([p.id, 'missing'])
  const c = out[p.id]
  assert.deepEqual(c, { shots: 5, finished: 1, pick: 1, filming: 1, error: 0, ready: 1, draft: 1 })
  assert.equal(out.missing, undefined, 'a film that is gone is skipped')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
