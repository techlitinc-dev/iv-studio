import assert from 'node:assert/strict'
import fs from 'node:fs'
import { ACTIVITY_OPENS, ACTIVITY_REFS, activityOpen } from '../src/service/activity-links.js'
import { refsOf } from '../src/service/activity.js'

assert.equal(new Set(ACTIVITY_REFS).size, ACTIVITY_REFS.length)
for (const key of ACTIVITY_REFS) {
  const refs = { [key]: `${key}-1` }
  assert.deepEqual(refsOf(refs), refs)
  assert.equal(activityOpen(refs)?.id, refs[key], key)
}
assert.equal(activityOpen({}), null)
assert.equal(activityOpen({ jobId: 'j1', projectId: 'p1' }).kind, 'shot', 'the specific shot wins over its queue')

const app = fs.readFileSync(new URL('../src/renderer/src/App.jsx', import.meta.url), 'utf8')
const chat = fs.readFileSync(new URL('../src/renderer/src/components/ChatWindow.jsx', import.meta.url), 'utf8')
for (const kind of new Set(ACTIVITY_OPENS.map(([, kind]) => kind))) {
  assert.ok(app.includes(`kind === '${kind}'`) || ['music', 'lines', 'voices', 'images'].includes(kind), `App opens ${kind}`)
}
assert.ok(chat.includes("window.ivstudio.chat.openInApp({ kind, id })"), 'the popped-out chat uses the same navigation contract')
console.log(`ok  ${ACTIVITY_REFS.length} Activity entity links work in embedded and popped-out chat`)
