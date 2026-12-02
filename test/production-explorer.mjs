import assert from 'node:assert/strict'
import { SCENE_PAGE_SIZE, SHOT_PAGE_SIZE, explorerStats, filterScenes, groupByAct, pageOf } from '../src/renderer/src/components/productionExplorer.js'

const acts = [{ id: 'a1', title: 'Act 1' }, { id: 'a2', title: 'Act 2' }]
const scenes = Array.from({ length: 1000 }, (_, i) => ({
  id: `scene-${i + 1}`,
  actId: i < 500 ? 'a1' : 'a2',
  heading: `INT. LOCATION ${i + 1} - NIGHT`,
  location: `Location ${i + 1}`,
  stale: i === 999,
  shots: Array.from({ length: 5 }, (_, j) => ({
    id: `shot-${i + 1}-${j + 1}`,
    action: j === 2 ? `Maya delivers the signal in scene ${i + 1}` : `Action ${j + 1}`,
    seconds: 5,
    state: { status: i === 999 && j === 4 ? 'error' : j === 0 ? 'finished' : j === 1 ? 'ready' : 'draft' }
  }))
}))

assert.equal(filterScenes(scenes, { query: 'S1000', acts }).length, 1)
assert.equal(filterScenes(scenes, { query: '42.3', acts })[0].sc.id, 'scene-42')
assert.equal(filterScenes(scenes, { query: 'maya delivers', acts }).length, 1000)
assert.equal(filterScenes(scenes, { actId: 'a2', acts }).length, 500)
assert.equal(filterScenes(scenes, { status: 'todo', acts }).length, 1000)
assert.equal(filterScenes(scenes, { status: 'planning', acts }).length, 1)
assert.equal(filterScenes(scenes, { status: 'error', acts }).length, 1)
assert.equal(filterScenes(scenes, { status: 'done', acts }).length, 1000)
console.log('ok  text, act, scene/shot number, planning and render-status filters work across 1,000 scenes')

const filtered = filterScenes(scenes, { actId: 'a2', acts })
const first = pageOf(filtered, 0, SCENE_PAGE_SIZE)
const last = pageOf(filtered, 99, SCENE_PAGE_SIZE)
assert.equal(first.items.length, 50)
assert.equal(first.start, 1)
assert.equal(first.end, 50)
assert.equal(last.page, 9)
assert.equal(last.pages, 10)
assert.equal(last.items.length, 50)
assert.equal(last.start, 451)
assert.equal(last.end, 500)
assert.equal(last.items.at(-1).sc.id, 'scene-1000')
assert.equal(pageOf(scenes[0].shots, 9, SHOT_PAGE_SIZE).items.length, 5)
console.log('ok  scene and shot pages stay bounded and preserve global scene numbering')

const groups = groupByAct(first.items, acts)
assert.equal(groups.length, 1)
assert.equal(groups[0].act.id, 'a2')
assert.equal(groups[0].scenes[0].sc.id, 'scene-501')
assert.deepEqual(explorerStats(groups[0].scenes), { scenes: 50, shots: 250, finished: 50, seconds: 1250 })
console.log('ok  act groups and progress rollups use the visible page without changing source data')

console.log('\n3 checks passed')
