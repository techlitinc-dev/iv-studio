// The interactive review export: the same buildReviewDocument the cinematic PDF renders, published as a
// ready-to-host impress.js slideshow (one zip: index.html + impress.js + assets/).
//   node test/review-html.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { buildReviewDocument } from '../src/service/review-document.js'
import { renderPresentationHtml, writeReviewHtmlSite } from '../src/service/review-html.js'
import { assetFiles } from '../src/service/review-pdf.js'
import { beatFingerprint } from '../src/service/storyOperations.js'

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const IMPRESS = path.join(REPO, 'resources', 'vendor', 'impress.js')
// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

let failed = 0
const check = (cond, msg) => {
  console.log(`${cond ? 'ok ' : 'FAIL'} ${msg}`)
  if (!cond) failed++
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-review-html-'))
try {
  const sketch = path.join(root, 'sketch.png')
  const beatImage = path.join(root, 'beat.png')
  fs.writeFileSync(sketch, PNG)
  fs.writeFileSync(beatImage, PNG)
  const shot = {
    id: 's1', action: 'She lifts the bowl into the light', seconds: 4, camera: 'Slow push in', speaker: 'Maya', line: 'That is the one.',
    staging: 'At the wheel', ends: 'Hold on the bowl', prompt: 'integrated_multimodal_description: [Shot 1] Wide…', intent: { purpose: 'Reveal the craft', emotion: { start: 'quiet', end: 'proud' } },
    beats: [
      { id: 'b1', from: 0, to: 2, action: 'Hands close around the bowl', camera: 'Slow push in', expression: 'focused', sound: 'wheel slowing' },
      { id: 'b2', from: 2, to: 4, action: 'She raises it and smiles', camera: 'Holds', dialogue: 'That is the one.' }
    ]
  }
  const film = {
    id: 'film-1', name: 'The Potter', logline: 'A potter finds her best bowl on the last night of the studio.', aspect: '16:9', targetSeconds: 120, revision: 3,
    language: 'English', languages: ['English'], projectType: 'film', look: { accent: '#c64b60', notes: 'Warm lamplight' },
    cast: [{ id: 'c1', as: 'Maya', characterId: null, description: 'The potter', outfit: 'Clay-dusted apron', face: sketch }],
    locations: [{ id: 'l1', name: 'The studio', description: 'A night pottery studio', pictures: [sketch], prompt: 'Wide establishing' }],
    props: [{ id: 'p1', name: 'Terracotta bowl', description: 'Fresh from the wheel', pictures: [beatImage] }],
    acts: [], screenplay: 'INT. STUDIO - NIGHT\n\nShe lifts the bowl.', script: { text: 'INT. STUDIO - NIGHT\n\nShe lifts the bowl.' },
    documentation: { productionNotes: 'Shot over one imagined night.', glossary: { term: 'Bowl' } },
    scenes: [{ id: 'sc1', heading: 'INT. STUDIO - NIGHT', location: 'The studio', time: 'Night', elements: [{ type: 'action', text: 'She lifts the bowl.' }, { type: 'dialogue', who: 'MAYA', text: 'That is the one.' }], shots: [shot] }],
    storyboard: { revision: 2, approved: false, images: { b1: { file: beatImage, status: 'ready', approved: true, prompt: 'A low-poly 3D previz frame…', sourceFingerprint: beatFingerprint(shot, shot.beats[0]) } } }
  }
  const document = buildReviewDocument(film, { characters: [], voices: [] })
  check(document.summary.scenes === 1 && document.summary.beats === 2, 'the review document carries the film (same source as the PDF)')

  const html = renderPresentationHtml(document, { assetUrl: () => 'assets/x.jpg' })
  for (const needle of ['The Potter', 'A potter finds her best bowl', '01', 'Story', 'World', 'Character Bible', 'Screenplay', 'Shot Book', 'Beat Atlas', 'Appendix', 'She lifts the bowl into the light', 'Hands close around the bowl', 'impress.js']) {
    check(html.includes(needle), `the presentation HTML contains "${needle}"`)
  }
  check(!/src="https?:|href="https?:/.test(html), 'no external network references in the presentation HTML')
  check((html.match(/class="step/g) || []).length >= 12, 'the deck has a cover, chapters and content slides')

  const destination = path.join(root, 'site.zip')
  const result = await writeReviewHtmlSite({ document, destination, impressFile: IMPRESS, ffmpeg: null })
  check(result.file === destination && fs.statSync(destination).size > 10000, 'the site zip is written')
  const zip = await JSZip.loadAsync(fs.readFileSync(destination))
  const index = await zip.file('index.html').async('string')
  check(/<div id="impress">/.test(index), 'the zip index.html is the impress presentation')
  check(!/src="data:|href="data:/.test(index), 'every image is a file in the zip, not a data URI')
  check(index.includes('impress.js') && (await zip.file('impress.js').async('nodebuffer')).equals(fs.readFileSync(IMPRESS)), 'the vendored impress.js ships in the zip, byte for byte')
  const assets = Object.keys(zip.files).filter((name) => name.startsWith('assets/') && !zip.files[name].dir)
  check(assets.length === assetFiles(document).length && assets.length >= 2, `all ${assetFiles(document).length} referenced images are files under assets/`)
  for (const name of assets) check(index.includes(name), `index.html references ${name}`)
  const readme = await zip.file('README.txt').async('string')
  check(/Open index\.html/.test(readme) && /Space move/.test(readme), 'the README explains hosting and controls')
  check(result.slides >= 12, `the run reports its slide count (${result.slides})`)
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

if (failed) {
  console.log(`${failed} failed`)
  process.exit(1)
}
