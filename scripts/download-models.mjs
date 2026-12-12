// The installer's --models step: pre-download the H3 models a fresh local ComfyUI needs, using the same
// ModelInstaller as Settings → Setup, against the just-installed ComfyUI that install.sh started headless.
// Resumes interrupted downloads (the .part file) and checks every file against its SHA-256, as the app does.
//   node scripts/download-models.mjs <comfy url> [--optional]   (default: the required models only)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Comfy } from '../src/service/comfy.js'
import { ModelInstaller } from '../src/service/models.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = process.argv[2] || 'http://127.0.0.1:8199'
const optional = process.argv.includes('--optional')
const manifest = JSON.parse((await import('node:fs')).readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
const ids = manifest.models.filter((m) => optional || !m.optional).map((m) => m.id)
if (!ids.length) {
  console.error('no models to download')
  process.exit(1)
}

const comfy = new Comfy(url, 'iv-studio-installer')
let last = null
const installer = new ModelInstaller({
  comfy,
  manifest,
  onUpdate: (u) => {
    if (u.status === last?.status && u.status === 'downloading') return // one progress line per state change
    last = u
    if (u.status !== 'downloading') console.log(`${u.id}: ${u.status}${u.error ? ` — ${u.error}` : ''}`)
  }
})
console.log(`downloading ${ids.length} model${ids.length === 1 ? '' : 's'} into the ComfyUI at ${url}${optional ? ' (including optional)' : ''}`)
installer.enqueue(ids)
for (;;) {
  await new Promise((r) => setTimeout(r, 2000))
  const states = Object.values(installer.status())
  if (!installer.running && !states.some((s) => ['queued', 'downloading', 'verifying'].includes(s.status))) break
}
const states = installer.status()
const errors = Object.entries(states).filter(([, s]) => s.status === 'error')
const done = Object.values(states).filter((s) => s.status === 'done').length
console.log(`\n${done} of ${ids.length} downloaded${errors.length ? `, ${errors.length} failed` : ''}`)
for (const [id, s] of errors) console.error(`  ${id}: ${s.error}`)
if (errors.length) {
  if (errors.some(([, s]) => /401|403|gated|licen[cs]e/i.test(s.error || '')))
    console.error('a gated model failed: accept its licence on Hugging Face, run `hf auth login` (or set HF_TOKEN), then re-run with --models')
  process.exit(1)
}
