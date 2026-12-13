import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { assetFiles, thumbnailImage } from './review-pdf.js'

// The interactive review edition: the same buildReviewDocument the cinematic PDF renders, published as a
// ready-to-host impress.js slideshow instead of pages. One zip: index.html (the presentation), impress.js,
// every referenced image under assets/, and a README. Arrow keys or space walk the film; the menu jumps
// between chapters; P toggles autoplay. Everything is local — host the folder as-is, or just open index.html.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const text = (value) => String(value ?? '').trim()
const time = (seconds) => `${Math.floor(Number(seconds) / 60)}:${String(Math.round((Number(seconds) % 60) * 4) / 4).padStart(2, '0')}`

const field = (label, value) => (text(value) ? `<div class="field"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : '')
const figure = (file, { caption = '', status = 'ready', assetUrl, className = '' } = {}) => {
  const url = file && assetUrl(file)
  return `<figure class="frame ${className} ${url ? '' : 'missing'}">${url ? `<img src="${esc(url)}" alt="${esc(caption)}" loading="lazy">` : `<div class="placeholder"><span>${status === 'stale' ? 'STALE IMAGE' : status === 'generating' ? 'GENERATING' : 'IMAGE NOT GENERATED'}</span></div>`}${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`
}

export function renderPresentationHtml(document, { assetUrl = () => null } = {}) {
  const accent = /^#[a-f0-9]{6}$/i.test(document.look?.accent || '') ? document.look.accent : '#c64b60'
  const summary = document.summary
  const actTitle = (scene) => (document.acts || []).find((act) => act.id === scene.actId)?.title || ''
  const locationByName = new Map((document.locations || []).map((location) => [location.name.toLowerCase(), location]))
  const docNotes = Object.entries(document.documentation || {})
  // The walk: cover, front, then for each chapter a divider and its slides. x advances by 1440 per step;
  // dividers sit deeper (z) and turned, so flying between chapters feels like moving through a set.
  let x = 0
  const steps = []
  const step = (id, body, { depth = 0, turn = 0 } = {}) => {
    const at = x
    x += 1440
    return `<div class="step${depth ? ' divider' : ''}" id="${esc(id)}" data-x="${at}" data-z="${depth}" data-rotate-y="${turn}">${body}</div>`
  }
  const chapterLinks = [
    ['story', '01 · Story'], ['world', '02 · World'], ['bible', '03 · Character Bible'],
    ['screenplay', '04 · Screenplay'], ['shots', '05 · Shot Book'], ['atlas', '06 · Beat Atlas'], ['appendix', '07 · Appendix']
  ]

  steps.push(step('cover', `<div class="cover-brand"><span>TECHLIT STUDIO</span><span>INTERACTIVE REVIEW</span></div><h1>${esc(document.title)}</h1><p class="logline">${esc(document.logline)}</p><p class="cover-meta">${esc(document.projectType)} · ${esc(document.aspect)} · ${esc(summary.seconds)} seconds planned · Revision ${esc(document.revision)} · ${document.approved ? 'Storyboard approved' : 'Review draft'}</p>`, { depth: 300 }))
  steps.push(step('front', `<span class="eyebrow">THE FILM BEFORE IT MOVES</span><h2>${summary.scenes} ${summary.scenes === 1 ? 'scene' : 'scenes'} · ${summary.shots} shots · ${summary.beats} timed beats</h2><p class="lede">${esc(document.idea)}</p><div class="stats">${[[summary.scenes, 'Scenes'], [summary.shots, 'Shots'], [summary.beats, 'Timed beats'], [summary.dialogue, 'Dialogue lines'], [summary.ready, 'Beat images ready'], [summary.cast, 'Cast'], [summary.locations, 'Locations'], [document.aspect, 'Frame']].map(([v, l]) => `<div class="stat"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join('')}</div><p class="hint">Use ← → or Space to walk the film · the top menu jumps between chapters · P starts the slideshow</p>`))

  steps.push(step('ch-story', `<span class="chapter-no">01</span><h2>Story</h2><p>The idea, the audience and the visual rules that hold the film together.</p>`, { depth: -1400, turn: 8 }))
  steps.push(step('story', `<span class="eyebrow">01 · STORY</span><h2>The foundation</h2><p class="lede">${esc(document.idea)}</p><dl class="fields">${field('Logline', document.logline)}${field('Audience', document.audience)}${field('Genre', document.genre)}${field('Tone', document.tone)}${field('Target length', `${document.targetSeconds} seconds`)}${field('Languages', document.languages.join(', '))}${field('Visual direction', document.look?.notes)}${field('Lookbook', document.look?.lookbook?.words)}</dl>`))

  steps.push(step('ch-world', `<span class="chapter-no">02</span><h2>World</h2><p>The people, places and objects that must stay recognisable in every frame.</p>`, { depth: -1400, turn: 8 }))
  steps.push(step('world-cast', `<span class="eyebrow">02 · WORLD · CAST</span><div class="cards">${document.cast.map((person) => `<article class="card">${figure(person.face, { caption: person.as, assetUrl })}<h3>${esc(person.as)}</h3><dl class="fields">${field('Description', person.description)}${field('Outfit', person.outfit)}${field('Voice', person.voiceNote)}</dl></article>`).join('') || '<p>No cast listed.</p>'}</div>`))
  steps.push(step('world-places', `<span class="eyebrow">02 · WORLD · PLACES &amp; PROPS</span><div class="cards">${document.locations.map((location) => `<article class="card">${figure((location.pictures || [])[0], { caption: location.name, assetUrl })}<h3>${esc(location.name)}</h3><dl class="fields">${field('Description', location.description)}</dl></article>`).join('')}${document.props.map((prop) => `<article class="card">${figure((prop.pictures || [])[0], { caption: prop.name, assetUrl })}<h3>${esc(prop.name)}</h3><p>${esc(prop.description)}</p></article>`).join('') || '<p>No locations or props listed.</p>'}</div>`))

  steps.push(step('ch-bible', `<span class="chapter-no">03</span><h2>Character Bible</h2><p>Identity, appearance, manner, voice, wardrobe and every approved character view.</p>`, { depth: -1400, turn: 8 }))
  for (const [index, person] of (document.characterBible || []).entries()) {
    const bible = person.bible || {}
    steps.push(step(`bible-${index + 1}`, `<span class="eyebrow">03 · CHARACTER BIBLE</span><div class="split">${figure(person.pictures[0]?.file, { caption: person.pictures[0]?.role || 'Reference', assetUrl, className: 'lead' })}<div><h2>${esc(bible.name || person.as)}</h2><p class="lede">${esc(bible.about || person.description || '')}</p><dl class="fields">${field('Film role', person.as)}${field('Manner & movement', bible.manner)}${field('Film wardrobe', person.outfit)}${field('Voice direction', bible.voiceNote || person.voiceNote)}${field('Voice description', person.voice?.description)}${field('Character preset', bible.id || 'Made-up film character')}${field('H3 trigger', bible.trigger)}${field('H3 LoRA', bible.lora ? `${bible.lora} (${bible.strength})` : '')}</dl></div></div><div class="gallery">${person.pictures.slice(1).map((picture) => figure(picture.file, { caption: picture.role || 'Reference', assetUrl })).join('')}</div>`))
  }

  steps.push(step('ch-screenplay', `<span class="chapter-no">04</span><h2>Screenplay</h2><p>The complete story in reading order. Every action and every spoken line.</p>`, { depth: -1400, turn: 8 }))
  steps.push(step('screenplay', `<span class="eyebrow">04 · SCREENPLAY</span><div class="screenplay">${esc(document.screenplay || 'No screenplay written yet.')}</div>`))
  for (const [index, scene] of document.scenes.entries()) {
    steps.push(step(`scene-${scene.number}`, `<span class="eyebrow">SCENE ${esc(scene.number)}${actTitle(scene) ? ` · ${esc(actTitle(scene))}` : ''}</span><h2>${esc(scene.heading)}</h2>${figure(locationByName.get((scene.location || '').toLowerCase())?.pictures?.[0], { caption: scene.location, assetUrl, className: 'scene-place' })}<dl class="fields">${field('Location', scene.location)}${field('Time', scene.time)}</dl><div class="dialogue">${(scene.elements || []).map((element) => (element.type === 'dialogue' ? `<blockquote><span>${esc(element.who)}</span>“${esc(element.text)}”</blockquote>` : `<p>${esc(element.text)}</p>`)).join('')}</div>`))
  }

  steps.push(step('ch-shots', `<span class="chapter-no">05</span><h2>Shot Book</h2><p>Camera, staging, handoff, intention and the complete H3 direction for every shot.</p>`, { depth: -1400, turn: 8 }))
  for (const { scene, shot } of document.scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))) {
    const intent = shot.intent || {}
    steps.push(step(`shot-${scene.number}-${shot.number}`, `<span class="eyebrow">SCENE ${esc(scene.number)} · SHOT ${esc(shot.number)} · ${esc(shot.seconds)}s</span><div class="split">${figure(shot.sketch, { caption: 'Selected first frame', assetUrl, className: 'lead' })}<div><h2>${esc(shot.action || 'Untitled shot')}</h2><p class="lede">${esc(shot.line ? `${shot.speaker}: “${shot.line}”` : 'No spoken line.')}</p><dl class="fields">${field('Camera', shot.camera)}${field('Staging', shot.staging)}${field('Ends / handoff', shot.ends)}${field('Motion style', shot.motion_style)}${field('Purpose', intent.purpose)}${field('Emotional movement', intent.emotion ? `${intent.emotion.start} → ${intent.emotion.end}` : '')}</dl></div></div><details class="prompt"><summary>H3 PROMPT · COMPLETE</summary><pre>${esc(shot.prompt || 'No H3 prompt written yet.')}</pre></details>`))
  }

  steps.push(step('ch-atlas', `<span class="chapter-no">06</span><h2>Beat Atlas</h2><p>Every timed moment with its reference image, performance, sound and storyboard prompt.</p>`, { depth: -1400, turn: 8 }))
  let beatNo = 0
  for (const scene of document.scenes) {
    for (const shot of scene.shots) {
      for (const [index, beat] of shot.beats.entries()) {
        beatNo++
        const principles = Array.isArray(beat.motion_principles) ? beat.motion_principles.join(' · ') : beat.motion_principles
        steps.push(step(`beat-${beatNo}`, `<span class="eyebrow">BEAT ${String(beatNo).padStart(2, '0')} · SCENE ${esc(scene.number)} · SHOT ${esc(shot.number)} · ${esc(time(beat.from))}–${esc(time(beat.to))}</span><div class="split">${figure(beat.image, { caption: beat.imageApproved ? 'Approved reference' : 'Reference draft', status: beat.imageStatus, assetUrl, className: 'lead' })}<div><h2>${esc(beat.action || shot.action || 'Untitled beat')}</h2><dl class="fields">${field('Camera', typeof beat.camera === 'string' ? beat.camera : beat.camera?.movement || shot.camera)}${field('Framing', beat.framing)}${field('Performance', beat.expression)}${field('Eyeline', beat.eyeline)}${field('Dialogue', beat.dialogue)}${field('Sound', beat.sound)}${field('Motion principles', principles)}</dl></div></div><div class="prompt-line"><span>STORYBOARD PROMPT</span><p>${esc(beat.storyboardPrompt)}</p></div>`))
      }
    }
  }

  steps.push(step('ch-appendix', `<span class="chapter-no">07</span><h2>Appendix</h2><p>Continuity, production notes, source information and additional documentation.</p>`, { depth: -1400, turn: 8 }))
  for (const [index, [key, value]] of docNotes.entries()) {
    steps.push(step(`appendix-${index + 1}`, `<span class="eyebrow">07 · APPENDIX</span><h2>${esc(key.replace(/([A-Z])/g, ' $1'))}</h2>${typeof value === 'string' ? `<p class="lede">${esc(value)}</p>` : `<pre class="json">${esc(JSON.stringify(value, null, 2))}</pre>`}`))
  }
  steps.push(step('colophon', `<span class="eyebrow">COLOPHON</span><h2>${esc(document.title)}</h2><dl class="fields">${field('Generated by', document.generator)}${field('Production revision', document.revision)}${field('Storyboard revision', document.storyboardRevision)}${field('Compiled', new Date(document.generatedAt).toLocaleString('en-GB'))}${field('Frame', document.aspect)}</dl><p class="lede">Compiled locally by Techlit Studio. Host this folder anywhere and open index.html — the whole presentation runs in the browser, with nothing external.</p>`))

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(document.title)} · Interactive preproduction review</title><style>
    * { box-sizing: border-box; }
    html { background: #100c10; }
    body { margin: 0; color: #efe7ea; background: radial-gradient(1200px 800px at 70% 20%, #241a20, #100c10); font: 15px/1.55 'Segoe UI', system-ui, sans-serif; --accent: ${accent}; }
    h1,h2,.stat strong { font-family: Georgia, 'Times New Roman', serif; font-weight: 500; }
    h1 { font-size: 64px; line-height: 1.02; letter-spacing: -2px; margin: 0 0 24px; }
    h2 { font-size: 34px; line-height: 1.12; margin: 0 0 14px; }
    p { margin: 0 0 12px; }
    .step { width: 1120px; min-height: 700px; padding: 44px 48px; }
    .step .eyebrow { display: block; margin-bottom: 14px; color: var(--accent); font-size: 11px; font-weight: 700; letter-spacing: 2.4px; text-transform: uppercase; }
    .step.divider { display: flex; flex-direction: column; justify-content: center; color: #fff; }
    .chapter-no { color: var(--accent); font: 96px/1 Georgia, serif; }
    .divider h2 { font-size: 58px; margin-top: 10px; }
    .divider p { max-width: 640px; color: #cdbfc5; font-size: 18px; }
    .logline { max-width: 780px; color: #e5d8dd; font: 22px/1.5 Georgia, serif; }
    .cover-brand { display: flex; justify-content: space-between; margin-bottom: 140px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,.35); font-size: 11px; letter-spacing: 2.4px; }
    .cover-meta { margin-top: 90px; color: #b7a7ae; font-size: 12px; letter-spacing: 1.2px; text-transform: uppercase; }
    .lede { max-width: 880px; color: #d8cbd1; font: 19px/1.6 Georgia, serif; white-space: pre-wrap; }
    .hint { margin-top: 40px; color: #8f7f86; font-size: 13px; }
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 26px; }
    .stat { padding: 14px; border-top: 2px solid var(--accent); background: rgba(255,255,255,.04); }
    .stat strong { display: block; font-size: 34px; line-height: 1; }
    .stat span { display: block; margin-top: 6px; color: #a08f96; font-size: 10px; letter-spacing: 1.4px; text-transform: uppercase; }
    .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 22px; margin: 18px 0; }
    dt { color: var(--accent); font-size: 10px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; }
    dd { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .split { display: grid; grid-template-columns: 1.05fr 1fr; gap: 26px; align-items: start; }
    .frame { position: relative; overflow: hidden; margin: 0; background: #241b20; border: 1px solid #3a2c33; }
    .frame img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .frame figcaption { padding: 8px 10px; color: #a08f96; background: #1b1419; font-size: 11px; }
    .frame.lead { height: 430px; }
    .frame.scene-place { height: 260px; margin-bottom: 14px; }
    .placeholder { display: grid; place-items: center; height: 100%; min-height: 180px; color: #9a6f7c; font-size: 11px; font-weight: 700; letter-spacing: 1.6px; }
    .cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
    .card { padding: 0 0 14px; border: 1px solid #3a2c33; background: rgba(255,255,255,.03); }
    .card h3, .card dl, .card p { margin-left: 14px; margin-right: 14px; }
    .card .frame { height: 240px; margin-bottom: 12px; border: none; }
    .gallery { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 16px; }
    .gallery .frame { height: 170px; }
    .screenplay { max-width: 940px; font: 17px/1.8 Georgia, serif; white-space: pre-wrap; overflow-wrap: anywhere; }
    .dialogue p { max-width: 900px; }
    blockquote { margin: 12px 0; padding: 12px 16px; border-left: 3px solid var(--accent); background: rgba(255,255,255,.05); font: 17px/1.5 Georgia, serif; }
    blockquote span { display: block; margin-bottom: 4px; color: var(--accent); font: 700 10px/1 'Segoe UI', sans-serif; letter-spacing: 1.4px; text-transform: uppercase; }
    details.prompt { margin-top: 16px; border-top: 1px solid #3a2c33; }
    details.prompt summary { padding: 10px 0; color: var(--accent); cursor: pointer; font-size: 11px; font-weight: 700; letter-spacing: 1.6px; }
    pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.6 Consolas, monospace; }
    pre.json { max-height: 460px; overflow: auto; padding: 14px; background: #171116; }
    .prompt-line { margin-top: 14px; padding: 12px 14px; background: rgba(255,255,255,.04); }
    .prompt-line span { color: var(--accent); font-size: 10px; font-weight: 700; letter-spacing: 1.4px; }
    .prompt-line p { margin: 6px 0 0; font-size: 12.5px; white-space: pre-wrap; }
    .hud { position: fixed; z-index: 100; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 16px; padding: 10px 18px; color: #cdbfc5; background: rgba(14,10,13,.82); backdrop-filter: blur(6px); font-size: 12px; }
    .hud strong { color: #fff; font-size: 13px; }
    .hud nav { display: flex; gap: 4px; flex-wrap: wrap; }
    .hud nav a { color: #b7a7ae; text-decoration: none; padding: 3px 8px; border-radius: 4px; }
    .hud nav a:hover { color: #fff; background: rgba(255,255,255,.08); }
    .hud .count { margin-left: auto; font-variant-numeric: tabular-nums; }
    .hud button { padding: 4px 10px; border: 1px solid #4a3841; border-radius: 4px; color: #efe7ea; background: transparent; cursor: pointer; font: inherit; }
    .hud button.on { border-color: var(--accent); color: var(--accent); }
    .progress { position: fixed; z-index: 100; top: 0; left: 0; height: 2px; width: 0; background: var(--accent); transition: width .3s; }
    .fallback { position: absolute; inset: 0; display: none; place-items: center; color: #cdbfc5; text-align: center; }
    body.impress-off .fallback { display: grid; }
    body.impress-off .step { position: relative; margin: 24px auto; min-height: 0; }
    @media (max-width: 900px) { .split, .fields, .cards { grid-template-columns: 1fr; } .gallery { grid-template-columns: repeat(2, 1fr); } }
  </style></head><body>
    <div class="progress" id="progress"></div>
    <header class="hud"><strong>${esc(document.title)}</strong><nav>${chapterLinks.map(([id, label]) => `<a href="#/${id}">${esc(label)}</a>`).join('')}</nav><button id="play" type="button" title="Play the film as a slideshow (P)">▶ Slideshow</button><span class="count" id="count">1 / ${steps.length}</span></header>
    <div id="impress">${steps.join('\n')}</div>
    <div class="fallback"><p>The 3D presentation needs JavaScript.<br>Enable it and reload — or host this folder and share the link.</p></div>
    <script src="impress.js"></script>
    <script>
      const api = impress()
      if (api.init) api.init()
      const impressSupported = document.body.classList.contains('impress-supported')
      if (!impressSupported) document.body.classList.add('impress-off')
      const steps = [...document.querySelectorAll('.step')]
      const count = document.getElementById('count')
      const progress = document.getElementById('progress')
      let timer = null
      const show = () => {
        const active = document.querySelector('.step.active')
        const index = steps.indexOf(active)
        if (index >= 0) {
          count.textContent = (index + 1) + ' / ' + steps.length
          progress.style.width = ((index + 1) / steps.length * 100) + '%'
        }
      }
      document.body.addEventListener('impress:stepenter', show)
      show()
      const playButton = document.getElementById('play')
      const stop = () => { clearInterval(timer); timer = null; playButton.classList.remove('on'); playButton.textContent = '▶ Slideshow' }
      const start = () => { timer = setInterval(() => api.next(), 9000); playButton.classList.add('on'); playButton.textContent = '⏸ Slideshow' }
      const toggle = () => (timer ? stop() : start())
      playButton.addEventListener('click', toggle)
      document.addEventListener('keydown', (event) => {
        if (event.key === 'p' || event.key === 'P') toggle()
        if (event.key === 'o' || event.key === 'O') location.hash = '#/front'
      })
      // Fit steps to any window: zoom keeps impress's own transforms untouched.
      const fit = () => {
        const zoom = Math.min(1, (innerWidth * 0.94) / 1220, (innerHeight * 0.9) / 780)
        for (const step of steps) step.style.zoom = zoom
      }
      addEventListener('resize', fit)
      fit()
    </script>
  </body></html>`
}

const README = (title) => `${title} — interactive preproduction review

Open index.html in any modern browser (double-click works; or host this folder on
any static server and share the link).

Controls: Left / Right arrows or Space move between slides · the top menu jumps
between chapters · the Slideshow button (or P) auto-plays, 9 seconds per slide ·
click any shot's "H3 PROMPT" to expand it.

Files: index.html is the presentation, impress.js is the open-source presentation
engine (MIT/GPL, (c) Bartek Szopka and contributors), assets/ holds every image
referenced by the review. Nothing loads from the network.
`

export async function writeReviewHtmlSite({ document, destination, impressFile, ffmpeg = null, onProgress = null }) {
  const report = (stage, detail, progress) => onProgress?.({ stage, detail, progress })
  const zip = new JSZip()
  const urls = new Map()
  const files = assetFiles(document)
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-review-html-'))
  try {
    report('images', `Preparing images (0/${files.length})…`, 5)
    for (const [index, file] of files.entries()) {
      const url = await thumbnailImage(file, index, { ffmpeg, tempDir })
      if (url) urls.set(file, url)
      const done = index + 1
      report('images', `Preparing images (${done}/${files.length})…`, 5 + Math.round((done / files.length) * 60))
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
  // Image URLs are data: URIs from thumbnailing; turn them into real files under assets/.
  const assetNames = new Map()
  const extOf = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
  let n = 0
  for (const [file, data] of urls) {
    const match = /^data:([^;,]+);base64,(.*)$/.exec(data)
    const name = `assets/image-${String(++n).padStart(3, '0')}.${extOf[match?.[1]] || 'bin'}`
    zip.file(name, Buffer.from(match ? match[2] : data.split(',').pop(), 'base64'))
    assetNames.set(file, name)
  }
  report('html', 'Building the interactive review…', 75)
  const html = renderPresentationHtml(document, { assetUrl: (file) => assetNames.get(file) || null })
  zip.file('index.html', html)
  zip.file('README.txt', README(document.title))
  zip.file('impress.js', fs.readFileSync(impressFile))
  report('writing', 'Saving the site zip…', 92)
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  const temp = `${destination}.${process.pid}.tmp`
  fs.writeFileSync(temp, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  fs.renameSync(temp, destination)
  report('done', 'HTML review saved.', 100)
  return { file: destination, summary: document.summary, slides: html.split('class="step').length - 1, bytes: fs.statSync(destination).size }
}
