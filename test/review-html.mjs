// The web review export: the same buildReviewDocument the cinematic PDF renders, published as a simple
// ready-to-host website (one zip: index.html + assets/, no libraries).
//   node test/review-html.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { buildReviewDocument } from '../src/service/review-document.js'
import { renderSiteHtml, writeReviewHtmlSite } from '../src/service/review-html.js'
import { assetFiles } from '../src/service/review-pdf.js'
import { beatFingerprint } from '../src/service/storyOperations.js'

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

  const html = renderSiteHtml(document, { assetUrl: () => 'assets/x.jpg' })
  for (const needle of ['The Potter', 'A potter finds her best bowl', '>Story<', '>World<', 'Character Bible', '>Screenplay<', 'Shot Book', 'Beat Atlas', '>Appendix<', 'She lifts the bowl into the light', 'Hands close around the bowl', 'INT. STUDIO - NIGHT']) {
    check(html.includes(needle), `the site HTML contains "${needle}"`)
  }
  check(!/src="https?:|href="https?:/.test(html), 'no external network references in the site HTML')
  check(!/impress/i.test(html), 'no impress.js anywhere in the site')
  check((html.match(/<article class="card/g) || []).length >= 5, 'cast, world, shot and beat cards render')
  check(/<header class="top">[\s\S]*<nav>/.test(html) && (html.match(/<section class="chapter/g) || []).length === 7, 'a sticky menu and the seven chapters')
  check(/addEventListener\('scroll'/.test(html), 'a tiny inline script keeps the progress bar and menu')

  const destination = path.join(root, 'site.zip')
  const result = await writeReviewHtmlSite({ document, destination, ffmpeg: null })
  check(result.file === destination && fs.statSync(destination).size > 2000, 'the site zip is written')
  const zip = await JSZip.loadAsync(fs.readFileSync(destination))
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir)
  check(!names.includes('impress.js'), 'no presentation engine in the zip')
  check(names.includes('index.html') && names.includes('README.txt'), 'the zip has the site and its README')
  const index = await zip.file('index.html').async('string')
  check(!/src="data:|href="data:/.test(index), 'every image is a file in the zip, not a data URI')
  const assets = names.filter((name) => name.startsWith('assets/'))
  check(assets.length === assetFiles(document).length && assets.length >= 2, `all ${assetFiles(document).length} referenced images are files under assets/`)
  for (const name of assets) check(index.includes(name), `index.html references ${name}`)
  const readme = await zip.file('README.txt').async('string')
  check(/Open index\.html/.test(readme) && /scroll/i.test(readme), 'the README explains hosting and reading')
  check(result.cards === 1 + 2, `the run reports its card count (${result.cards})`)
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

if (failed) {
  console.log(`${failed} failed`)
  process.exit(1)
}
