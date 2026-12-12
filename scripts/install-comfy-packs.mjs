// The one-click installer's headless half: install Techlit Studio's node packs into a chosen ComfyUI.
// The same PC pack list and installer the app's Setup uses (nodepacks.js pcPacks + installPacks), including
// PC-only packs for Refine faces and Replace, so a script-installed ComfyUI matches an app-installed one.
// (The in-app Local ComfyUI page installs the smaller RunPod-exact editor list instead.)
//   node scripts/install-comfy-packs.mjs <comfy folder> [python]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findPython, installPacks, pcPacks } from '../src/service/nodepacks.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const comfy = process.argv[2]
if (!comfy || !fs.existsSync(path.join(comfy, 'main.py'))) {
  console.error('usage: node scripts/install-comfy-packs.mjs <comfy folder> [python]')
  process.exit(2)
}
const python = process.argv[3] || findPython(comfy) || findPython(path.dirname(comfy))
if (!python) {
  console.error(`no Python found in ${comfy} (looked for venv/.venv/env) — pass it as the second argument`)
  process.exit(1)
}
const customNodes = path.join(comfy, 'custom_nodes')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
const packs = pcPacks(manifest, { linux: process.platform !== 'win32' })
console.log(`installing ${packs.length} node packs into ${customNodes} with ${python}`)
const results = await installPacks(packs, {
  customNodes,
  python,
  resourcesDir: path.join(ROOT, 'resources'),
  onProgress: ({ label, step, detail }) => console.log(`  ${label}: ${step}${detail ? ` — ${detail}` : ''}`)
})
for (const r of results.filter((r) => r.status === 'skipped')) console.log(`  ${r.label}: already there, left alone`)
const failed = results.filter((r) => r.status === 'failed')
if (failed.length) {
  console.error(`failed: ${failed.map((f) => `${f.label} (${f.detail})`).join('; ')}`)
  process.exit(1)
}
console.log('node packs installed')
