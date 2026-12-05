import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { EXAMPLE_PREPRODUCTION, Preproductions } from '../src/service/preproduction.js'
import { buildReviewDocument, renderReviewHtml } from '../src/service/review-document.js'
import { writeReviewPdf } from '../src/service/review-pdf.js'
import { beatFingerprint, normalizeBeats } from '../src/service/storyOperations.js'
import { agentPromptFor } from '../src/service/agent-prompt.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-review-document-'))
try {
  fs.writeFileSync(path.join(root, 'preproduction.json'), JSON.stringify(EXAMPLE_PREPRODUCTION))
  const image = path.join(root, 'reference.png')
  fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
  const productions = new Productions({ dataDir: root, studio: () => ({ characters: () => [{ id: 'tess', name: 'Tess Marlow' }] }), edits: null, localCopy: (file) => file })
  const packages = new Preproductions({ dataDir: root, productions, characters: () => [{ id: 'tess', name: 'Tess Marlow' }] })
  const film = await packages.import(path.join(root, 'preproduction.json'))
  film.name = 'Review <script>alert("no")</script>'
  film.projectType = 'series'
  film.targetSeconds = 120
  film.episodeCount = 3
  film.episodeSeconds = 40
  film.language = 'Hindi'
  film.languages = ['Hindi', 'English', 'Tamil']
  film.cast[0].face = image
  const longPrompt = 'integrated_multimodal_description:\nA complete prompt that must not be truncated.\n' + 'Detailed direction. '.repeat(300)
  const scene = film.scenes[0]
  scene.shots[0].sketch = image
  scene.shots[1].prompt = longPrompt
  scene.shots[0].beats[0].secondary_motion = { contact: 'The apron and hands settle naturally', intensity: 1 }
  film.storyboard.images = {}
  for (const [index, shot] of scene.shots.entries()) {
    const beat = shot.beats[0]
    film.storyboard.images[beat.id] = {
      status: 'ready',
      file: image,
      prompt: `Storyboard prompt for shot ${index + 1}`,
      sourceFingerprint: index === 0 ? beatFingerprint(shot, normalizeBeats(shot)[0]) : 'stale-revision',
      approved: index === 0
    }
  }
  const review = buildReviewDocument(film, {
    characters: [{
      id: 'tess',
      name: 'Tess Marlow',
      about: 'A patient potter in her thirties',
      look: 'Shoulder-length auburn hair, freckles, thoughtful green eyes',
      manner: 'Measured hands and quiet, dry humour',
      voiceNote: 'Soft Bristol West Country voice',
      voiceId: 'voice-tess',
      trigger: 't3ss4',
      lora: 'tess.safetensors',
      strength: 0.8,
      pictures: [{ file: image, role: 'face' }, { file: image, role: 'outfit' }]
    }],
    voices: [{ id: 'voice-tess', description: 'Close, warm and unhurried', text: 'That is the one.', engine: 'voxcpm2' }]
  })

  await ok('the snapshot contains the whole production and image status', () => {
    assert.equal(review.summary.scenes, 1)
    assert.equal(review.summary.shots, 2)
    assert.equal(review.summary.beats, 2)
    assert.equal(review.summary.dialogue, 1)
    assert.equal(review.summary.ready, 1, JSON.stringify(review.summary))
    assert.equal(review.summary.stale, 1)
    assert.equal(review.summary.missing, 0)
    assert.equal(review.coverImage, image)
    assert.equal(review.scenes[0].shots[0].beats[0].storyboardPrompt, 'Storyboard prompt for shot 1')
    assert.equal(review.scenes[0].shots[1].beats[0].imageStatus, 'stale')
    assert.equal(review.characterBible.length, 1)
    assert.equal(review.characterBible[0].pictures.length, 2)
    assert.equal(review.characterBible[0].voice.description, 'Close, warm and unhurried')
    assert.equal(review.projectType, 'series')
    assert.equal(review.targetSeconds, 120)
    assert.equal(review.episodeCount, 3)
    assert.deepEqual(review.languages, ['Hindi', 'English', 'Tamil'])
  })

  await ok('the layout includes every chapter, prompt, dialogue and timed beat without truncation', () => {
    const html = renderReviewHtml(review, { assetUrl: () => 'data:image/png;base64,AA==' })
    for (const chapter of ['Story', 'World', 'Character Bible', 'Screenplay', 'Shot Book', 'Beat Atlas', 'Appendix']) assert.match(html, new RegExp(chapter))
    assert.match(html, /A patient potter in her thirties/)
    assert.match(html, /Shoulder-length auburn hair, freckles, thoughtful green eyes/)
    assert.match(html, /Measured hands and quiet, dry humour/)
    assert.match(html, /Soft Bristol West Country voice/)
    assert.match(html, /t3ss4/)
    assert.match(html, /series/)
    assert.match(html, /3 · 40s each/)
    assert.match(html, /Hindi, English, Tamil/)
    assert.match(html, /Storyboard prompt for shot 1/)
    assert.match(html, /Storyboard prompt for shot 2/)
    assert.match(html, /That&#39;s the one\./)
    assert.match(html, /The apron and hands settle naturally/)
    assert.match(html, /H3 PROMPT · COMPLETE/)
    assert.ok(html.includes(longPrompt), 'the complete long H3 prompt is present')
    assert.ok(html.includes('data:image/png;base64,AA=='), 'reference images are included')
  })

  await ok('the copyable agent prompt carries duration, project type and multilingual direction', () => {
    const series = agentPromptFor(film, { projectType: 'series', targetSeconds: 120, episodeCount: 3, episodeSeconds: 40, language: 'Hindi', additionalLanguages: ['English', 'Tamil'] })
    assert.match(series, /TOTAL TARGET RUNTIME: 120 seconds \(2.00 minutes\)/)
    assert.match(series, /EPISODES: 3 · average 40 seconds each/)
    assert.match(series, /PRODUCTION TEXT LANGUAGE: English/)
    assert.match(series, /DIALOGUE LANGUAGE: Hindi/)
    assert.match(series, /ALL DIALOGUE LANGUAGES: Hindi, English, Tamil/)
    assert.match(series, /Write every non-dialogue field and document in English/)
    assert.match(series, /Write only spoken dialogue and sung lyrics in Hindi, English, Tamil/)
    assert.match(series, /H3 <d>\[Language\] tag/)
    const marathi = agentPromptFor(film, { projectType: 'film', targetSeconds: 120, episodeCount: 1, episodeSeconds: null, productionLanguage: 'English', language: 'Marathi', additionalLanguages: [] })
    assert.match(marathi, /PRODUCTION TEXT LANGUAGE: English/)
    assert.match(marathi, /DIALOGUE LANGUAGE: Marathi/)
    assert.doesNotMatch(marathi, /Write naturally in Marathi/)
    const song = agentPromptFor(film, { projectType: 'song', targetSeconds: 180, episodeCount: 1, episodeSeconds: null, language: 'English', additionalLanguages: [] })
    assert.match(song, /PROJECT TYPE: SONG/)
    assert.match(song, /music video/)
    assert.match(song, /TOTAL TARGET RUNTIME: 180 seconds/)
  })

  await ok('all imported text is escaped and cannot inject markup', () => {
    const html = renderReviewHtml(review)
    assert.ok(!html.includes('<script>alert'))
    assert.ok(html.includes('Review &lt;script&gt;alert'))
    assert.ok(!html.includes('<script src'))
  })

  await ok('writeReviewPdf reports ordered progress stages from image prep to 100%', async () => {
    const events = []
    const destination = path.join(root, 'review.pdf')
    const fakePdf = Buffer.from(`%PDF-1.4\n${'0'.repeat(1200)}\n%%EOF`)
    class FakeWindow {
      async loadFile() {}
      isDestroyed() { return false }
      destroy() {}
      webContents = {
        executeJavaScript: async () => {},
        printToPDF: async () => fakePdf
      }
    }
    const result = await writeReviewPdf({
      document: review,
      destination,
      BrowserWindow: FakeWindow,
      onProgress: (event) => events.push(event)
    })
    assert.equal(result.file, destination)
    assert.ok(fs.existsSync(destination))
    assert.deepEqual(events.map((e) => e.stage), ['images', 'images', 'html', 'loading', 'rendering', 'writing', 'done'])
    assert.equal(events[0].progress, 5)
    assert.equal(events.at(-1).progress, 100)
    for (let i = 1; i < events.length; i++) assert.ok(events[i].progress >= events[i - 1].progress)
  })
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

console.log(`\n${n} checks passed`)
