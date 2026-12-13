import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { assetFiles, thumbnailImage } from './review-pdf.js'

// The interactive review edition: the same buildReviewDocument the cinematic PDF renders, published as a
// simple ready-to-host website instead of pages. One zip: index.html, every referenced image under assets/,
// and a README. No libraries, no build step, no JavaScript framework — a scrollable production site whose
// top menu jumps between the same seven chapters the PDF book has. Host the folder as-is, or just open
// index.html.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const text = (value) => String(value ?? '').trim()
const time = (seconds) => `${Math.floor(Number(seconds) / 60)}:${String(Math.round((Number(seconds) % 60) * 4) / 4).padStart(2, '0')}`

const field = (label, value) => (text(value) ? `<div class="field"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : '')
const figure = (file, { caption = '', status = 'ready', assetUrl, className = '' } = {}) => {
  const url = file && assetUrl(file)
  return `<figure class="frame ${className} ${url ? '' : 'missing'}">${url ? `<img src="${esc(url)}" alt="${esc(caption)}" loading="lazy">` : `<div class="placeholder"><span>${status === 'stale' ? 'STALE IMAGE' : status === 'generating' ? 'GENERATING' : 'IMAGE NOT GENERATED'}</span></div>`}${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`
}

export function renderSiteHtml(document, { assetUrl = () => null } = {}) {
  const accent = /^#[a-f0-9]{6}$/i.test(document.look?.accent || '') ? document.look.accent : '#c64b60'
  const summary = document.summary
  const actTitle = (scene) => (document.acts || []).find((act) => act.id === scene.actId)?.title || ''
  const locationByName = new Map((document.locations || []).map((location) => [location.name.toLowerCase(), location]))
  const docNotes = Object.entries(document.documentation || {})
  const chapters = [
    ['story', '01 · Story'], ['world', '02 · World'], ['bible', '03 · Character Bible'],
    ['screenplay', '04 · Screenplay'], ['shots', '05 · Shot Book'], ['atlas', '06 · Beat Atlas'], ['appendix', '07 · Appendix']
  ]
  const shots = document.scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
  let beatNo = 0

  const shotCard = ({ scene, shot }) => {
    const intent = shot.intent || {}
    return `<article class="card shot-card" id="shot-${esc(scene.number)}-${esc(shot.number)}">
      ${figure(shot.sketch, { caption: 'Selected first frame', assetUrl })}
      <div class="card-body">
        <span class="eyebrow">SCENE ${esc(scene.number)} · SHOT ${esc(shot.number)} · ${esc(shot.seconds)}s</span>
        <h3>${esc(shot.action || 'Untitled shot')}</h3>
        ${shot.line ? `<blockquote><span>${esc(shot.speaker || 'Speaker')}</span>“${esc(shot.line)}”</blockquote>` : '<p class="quiet">NO SPOKEN LINE</p>'}
        <dl class="fields">${field('Camera', shot.camera)}${field('Staging', shot.staging)}${field('Ends / handoff', shot.ends)}${field('Motion style', shot.motion_style)}${field('Purpose', intent.purpose)}${field('Emotional movement', intent.emotion ? `${intent.emotion.start} → ${intent.emotion.end}` : '')}</dl>
        <details class="prompt"><summary>H3 PROMPT · COMPLETE</summary><pre>${esc(shot.prompt || 'No H3 prompt written yet.')}</pre></details>
      </div>
    </article>`
  }
  const beatCard = (scene, shot, beat) => {
    beatNo++
    const principles = Array.isArray(beat.motion_principles) ? beat.motion_principles.join(' · ') : beat.motion_principles
    return `<article class="card beat-card" id="beat-${beatNo}">
      ${figure(beat.image, { caption: beat.imageApproved ? 'Approved reference' : 'Reference draft', status: beat.imageStatus, assetUrl })}
      <div class="card-body">
        <span class="eyebrow">BEAT ${String(beatNo).padStart(2, '0')} · ${esc(time(beat.from))}–${esc(time(beat.to))}</span>
        <h3>${esc(beat.action || shot.action || 'Untitled beat')}</h3>
        <dl class="fields">${field('Camera', typeof beat.camera === 'string' ? beat.camera : beat.camera?.movement || shot.camera)}${field('Framing', beat.framing)}${field('Performance', beat.expression)}${field('Eyeline', beat.eyeline)}${field('Dialogue', beat.dialogue)}${field('Sound', beat.sound)}${field('Motion principles', principles)}</dl>
        <div class="prompt-line"><span>STORYBOARD PROMPT</span><p>${esc(beat.storyboardPrompt)}</p></div>
      </div>
    </article>`
  }

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(document.title)} · Preproduction review</title><style>
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; color: #2a2328; background: #f7f4f5; font: 15px/1.6 'Segoe UI', system-ui, sans-serif; --accent: ${accent}; }
    h1,h2,h3,.stat strong { font-family: Georgia, 'Times New Roman', serif; font-weight: 500; }
    h1 { font-size: 56px; line-height: 1.02; letter-spacing: -1.6px; margin: 0 0 20px; }
    h2 { font-size: 34px; line-height: 1.15; margin: 0 0 14px; }
    h3 { font-size: 19px; line-height: 1.3; margin: 0 0 10px; }
    p { margin: 0 0 12px; }
    .progress { position: fixed; z-index: 60; top: 0; left: 0; height: 2px; width: 0; background: var(--accent); }
    .top { position: sticky; z-index: 50; top: 0; display: flex; align-items: center; gap: 18px; padding: 12px 22px; color: #efe7ea; background: rgba(27,21,26,.92); backdrop-filter: blur(6px); }
    .top strong { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 34vw; }
    .top nav { display: flex; gap: 2px; flex-wrap: wrap; }
    .top nav a { color: #c4b6bc; text-decoration: none; padding: 4px 9px; border-radius: 4px; font-size: 12.5px; }
    .top nav a:hover { color: #fff; background: rgba(255,255,255,.08); }
    .top nav a.on { color: #fff; background: rgba(255,255,255,.12); }
    .top .when { margin-left: auto; color: #9d8f95; font-size: 11.5px; white-space: nowrap; }
    .hero { position: relative; overflow: hidden; color: #fff; background: #171217; }
    .hero-art { position: absolute; inset: 0; opacity: .5; }
    .hero-art:after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(18,12,17,.25), rgba(18,12,17,.94) 78%); }
    .hero-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .hero-inner { position: relative; max-width: 1180px; margin: 0 auto; padding: 110px 28px 64px; }
    .hero .logline { max-width: 760px; color: #e9dde2; font: 21px/1.5 Georgia, serif; }
    .hero-meta { display: flex; flex-wrap: wrap; gap: 8px 22px; margin-top: 42px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,.35); color: #cdbfc5; font-size: 11.5px; letter-spacing: 1px; text-transform: uppercase; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 0 28px; }
    section.chapter { padding: 64px 0 30px; }
    .chapter-head { display: flex; align-items: end; justify-content: space-between; gap: 16px; margin-bottom: 22px; padding-bottom: 12px; border-bottom: 2px solid var(--accent); }
    .chapter-head .sub { color: #857279; font-size: 12px; letter-spacing: 1px; text-transform: uppercase; white-space: nowrap; }
    .lede { max-width: 860px; color: #4b4045; font: 17.5px/1.65 Georgia, serif; white-space: pre-wrap; }
    .eyebrow { display: block; margin-bottom: 8px; color: var(--accent); font-size: 10.5px; font-weight: 700; letter-spacing: 1.8px; text-transform: uppercase; }
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 26px 0 8px; }
    .stat { padding: 14px 16px; border-top: 2px solid var(--accent); background: #fff; }
    .stat strong { display: block; font-size: 30px; line-height: 1.1; }
    .stat span { display: block; margin-top: 4px; color: #8a7c82; font-size: 10px; letter-spacing: 1.2px; text-transform: uppercase; }
    .notice { margin: 18px 0; padding: 12px 16px; border-left: 3px solid var(--accent); background: #fff; }
    .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; margin: 14px 0; }
    dt { color: var(--accent); font-size: 9.5px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; }
    dd { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 18px; }
    .card { background: #fff; border: 1px solid #e2d9dd; }
    .frame { position: relative; overflow: hidden; margin: 0; background: #ece5e8; }
    .frame img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .frame figcaption { padding: 7px 10px; color: #857279; background: #f4eff1; font-size: 11px; }
    .shot-card .frame { height: 240px; }
    .beat-card .frame { aspect-ratio: 16 / 9; height: auto; }
    .placeholder { display: grid; place-items: center; height: 100%; min-height: 150px; color: #a17683; font-size: 10.5px; font-weight: 700; letter-spacing: 1.5px; }
    .card-body { padding: 14px 16px 16px; }
    blockquote { margin: 10px 0; padding: 10px 14px; border-left: 3px solid var(--accent); background: #f6f1f3; font: 15.5px/1.5 Georgia, serif; }
    blockquote span { display: block; margin-bottom: 3px; color: var(--accent); font: 700 9.5px/1 'Segoe UI', sans-serif; letter-spacing: 1.2px; text-transform: uppercase; }
    .quiet { color: #9a8b91; font-size: 10px; letter-spacing: 1.2px; }
    details.prompt { margin-top: 12px; border-top: 1px solid #e2d9dd; }
    details.prompt summary { padding: 9px 0; color: var(--accent); cursor: pointer; font-size: 10.5px; font-weight: 700; letter-spacing: 1.4px; }
    pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 11.5px/1.6 Consolas, monospace; }
    pre.json { max-height: 420px; overflow: auto; padding: 14px; background: #f3edef; }
    .prompt-line { margin-top: 12px; padding: 10px 12px; background: #f6f1f3; }
    .prompt-line span { color: var(--accent); font-size: 9.5px; font-weight: 700; letter-spacing: 1.2px; }
    .prompt-line p { margin: 5px 0 0; font-size: 12px; white-space: pre-wrap; }
    .scene-block { margin: 22px 0; padding: 20px; background: #fff; border: 1px solid #e2d9dd; }
    .scene-block .frame { height: 230px; margin-bottom: 14px; }
    .bible { display: grid; grid-template-columns: 300px 1fr; gap: 22px; margin-bottom: 22px; padding: 20px; background: #fff; border: 1px solid #e2d9dd; }
    .bible .frame { height: 300px; }
    .bible .gallery { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
    .bible .gallery .frame { height: 150px; }
    .appendix .note { margin-bottom: 18px; padding: 18px 20px; background: #fff; border: 1px solid #e2d9dd; }
    .appendix .note h3 { color: var(--accent); }
    footer.colophon { margin-top: 50px; padding: 26px 0 60px; border-top: 1px solid #ddd2d6; color: #857279; font-size: 12.5px; }
    @media (max-width: 760px) { .fields { grid-template-columns: 1fr; } .stats { grid-template-columns: repeat(2, 1fr); } .bible { grid-template-columns: 1fr; } .top .when { display: none; } }
  </style></head><body>
    <div class="progress" id="progress"></div>
    <header class="top"><strong>${esc(document.title)}</strong><nav>${chapters.map(([id, label]) => `<a href="#${id}">${esc(label)}</a>`).join('')}</nav><span class="when">Revision ${esc(document.revision)} · ${esc(new Date(document.generatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</span></header>
    <section class="hero">${document.coverImage && assetUrl(document.coverImage) ? `<div class="hero-art"><img src="${esc(assetUrl(document.coverImage))}" alt="Cover storyboard"></div>` : ''}<div class="hero-inner"><span class="eyebrow" style="color:#ef9dad">A film in ${summary.scenes} ${summary.scenes === 1 ? 'scene' : 'scenes'} · ${summary.shots} shots · ${summary.beats} beats</span><h1>${esc(document.title)}</h1><p class="logline">${esc(document.logline)}</p><div class="hero-meta"><span>${esc(document.projectType)}${document.projectType === 'series' ? ` · ${esc(document.episodeCount)} episodes` : ''}</span><span>${esc(document.aspect)}</span><span>${esc(document.languages.join(' / '))}</span><span>${esc(summary.seconds)} seconds planned</span><span>${document.approved ? 'Storyboard approved' : 'Review draft'}</span></div></div></section>
    <div class="wrap">
      <section class="chapter" id="story"><div class="chapter-head"><h2>Story</h2><span class="sub">01 · The foundation</span></div><p class="lede">${esc(document.idea)}</p><div class="stats">${[[summary.scenes, 'Scenes'], [summary.shots, 'Shots'], [summary.beats, 'Timed beats'], [summary.dialogue, 'Dialogue lines'], [summary.ready, 'Beat images ready'], [summary.cast, 'Cast'], [summary.locations, 'Locations'], [document.aspect, 'Frame']].map(([v, l]) => `<div class="stat"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join('')}</div>
      ${summary.missing || summary.stale || summary.generating ? `<div class="notice"><strong>Image review</strong><p>${summary.missing ? `${summary.missing} beat images are not generated. ` : ''}${summary.stale ? `${summary.stale} images are stale after story edits. ` : ''}${summary.generating ? `${summary.generating} images are still generating.` : ''} Placeholders stay in the Beat Atlas so every beat remains in this document.</p></div>` : '<div class="notice"><strong>Storyboard complete</strong><p>Every timed beat has a generated reference image.</p></div>'}
      <dl class="fields">${field('Logline', document.logline)}${field('Audience', document.audience)}${field('Genre', document.genre)}${field('Tone', document.tone)}${field('Project type', document.projectType)}${field('Target length', `${document.targetSeconds} seconds`)}${field('Languages', document.languages.join(', '))}${document.projectType === 'series' ? field('Episodes', `${document.episodeCount}${document.episodeSeconds ? ` · ${document.episodeSeconds}s average` : ''}`) : ''}${field('Visual direction', document.look?.notes)}${field('Lookbook', document.look?.lookbook?.words)}</dl></section>

      <section class="chapter" id="world"><div class="chapter-head"><h2>World</h2><span class="sub">02 · Cast, places &amp; props</span></div><div class="grid">${document.cast.map((person) => `<article class="card">${figure(person.face, { caption: person.as, assetUrl })}<div class="card-body"><h3>${esc(person.as)}</h3><dl class="fields">${field('Description', person.description)}${field('Outfit', person.outfit)}${field('Voice', person.voiceNote)}</dl></div></article>`).join('') || '<p>No cast listed.</p>'}</div>
      <div class="grid" style="margin-top:18px">${document.locations.map((location) => `<article class="card">${figure((location.pictures || [])[0], { caption: location.name, assetUrl })}<div class="card-body"><h3>${esc(location.name)}</h3><dl class="fields">${field('Description', location.description)}${field('Establishing prompt', location.prompt)}</dl></div></article>`).join('')}${document.props.map((prop) => `<article class="card">${figure((prop.pictures || [])[0], { caption: prop.name, assetUrl })}<div class="card-body"><h3>${esc(prop.name)}</h3><p>${esc(prop.description)}</p></div></article>`).join('')}</div></section>

      <section class="chapter" id="bible"><div class="chapter-head"><h2>Character Bible</h2><span class="sub">03 · Identity, manner, voice</span></div>${(document.characterBible || []).map((person) => {
        const bible = person.bible || {}
        return `<article class="bible">${figure(person.pictures[0]?.file, { caption: person.pictures[0]?.role || 'Reference', assetUrl })}<div><span class="eyebrow">CHARACTER BIBLE</span><h3>${esc(bible.name || person.as)}</h3><p class="lede">${esc(bible.about || person.description || '')}</p><dl class="fields">${field('Film role', person.as)}${field('Manner & movement', bible.manner)}${field('Film wardrobe', person.outfit)}${field('Voice direction', bible.voiceNote || person.voiceNote)}${field('Voice description', person.voice?.description)}${field('Character preset', bible.id || 'Made-up film character')}${field('H3 trigger', bible.trigger)}${field('H3 LoRA', bible.lora ? `${bible.lora} (${bible.strength})` : '')}</dl></div><div class="gallery">${person.pictures.slice(1).map((picture) => figure(picture.file, { caption: picture.role || 'Reference', assetUrl })).join('')}</div></article>`
      }).join('') || '<p>No character bible entries are attached to this film.</p>'}</section>

      <section class="chapter" id="screenplay"><div class="chapter-head"><h2>Screenplay</h2><span class="sub">04 · The complete manuscript</span></div><pre class="lede" style="font-family:Georgia,serif;white-space:pre-wrap">${esc(document.screenplay || 'No screenplay written yet.')}</pre>
      ${document.scenes.map((scene) => `<div class="scene-block"><span class="eyebrow">SCENE ${esc(scene.number)}${actTitle(scene) ? ` · ${esc(actTitle(scene))}` : ''}</span><h3>${esc(scene.heading)}</h3>${figure(locationByName.get((scene.location || '').toLowerCase())?.pictures?.[0], { caption: scene.location, assetUrl })}<dl class="fields">${field('Location', scene.location)}${field('Time', scene.time)}${field('Animator notes', scene.animatorNotes)}</dl>${(scene.elements || []).map((element) => (element.type === 'dialogue' ? `<blockquote><span>${esc(element.who)}</span>“${esc(element.text)}”${element.delivery ? `<small> (${esc(element.delivery)})</small>` : ''}</blockquote>` : `<p>${esc(element.text)}</p>`)).join('')}</div>`).join('')}</section>

      <section class="chapter" id="shots"><div class="chapter-head"><h2>Shot Book</h2><span class="sub">05 · ${summary.shots} shots, complete H3 direction</span></div><div class="grid">${shots.map(shotCard).join('') || '<p>No shots planned yet.</p>'}</div></section>

      <section class="chapter" id="atlas"><div class="chapter-head"><h2>Beat Atlas</h2><span class="sub">06 · ${summary.beats} timed moments</span></div><p class="lede">Every beat with its reference image, timing, performance, sound and storyboard prompt. Missing or stale references stay visible so nothing disappears from review.</p>
      ${document.scenes.map((scene) => `<h3 style="margin:26px 0 12px">Scene ${esc(scene.number)} · ${esc(scene.heading)}</h3><div class="grid">${scene.shots.flatMap((shot) => shot.beats.map((beat) => beatCard(scene, shot, beat))).join('')}</div>`).join('')}</section>

      <section class="chapter appendix" id="appendix"><div class="chapter-head"><h2>Appendix</h2><span class="sub">07 · Notes &amp; source</span></div>${docNotes.map(([key, value]) => `<article class="note"><h3>${esc(key.replace(/([A-Z])/g, ' $1'))}</h3>${typeof value === 'string' ? `<p class="lede">${esc(value)}</p>` : `<pre class="json">${esc(JSON.stringify(value, null, 2))}</pre>`}</article>`).join('')}${Object.keys(document.extensions || {}).length ? `<article class="note"><h3>Extensions</h3><pre class="json">${esc(JSON.stringify(document.extensions, null, 2))}</pre></article>` : ''}<article class="note"><h3>Source</h3><dl class="fields">${field('Generated by', document.generator)}${field('Source ID', document.sourceId)}${field('Production revision', document.revision)}${field('Storyboard revision', document.storyboardRevision)}${field('Compiled', new Date(document.generatedAt).toLocaleString('en-GB'))}${field('Frame', document.aspect)}</dl></article></section>

      <footer class="colophon">Compiled locally by Techlit Studio. No content was sent to an external service. This site preserves the complete screenplay, every H3 prompt and every timed beat — host the folder anywhere.</footer>
    </div>
    <script>
      // Reading progress and the chapter the reader is in; nothing else.
      const bar = document.getElementById('progress')
      const links = [...document.querySelectorAll('.top nav a')]
      const chapters = links.map((a) => document.getElementById(a.hash.slice(1)))
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - innerHeight
        bar.style.width = (max > 0 ? (scrollY / max) * 100 : 0) + '%'
        let at = 0
        chapters.forEach((el, i) => { if (el && el.getBoundingClientRect().top <= 140) at = i })
        links.forEach((a, i) => a.classList.toggle('on', i === at))
      }
      addEventListener('scroll', onScroll, { passive: true })
      onScroll()
    </script>
  </body></html>`
}

const README = (title) => `${title} — preproduction review site

Open index.html in any modern browser (double-click works; or host this folder
on any static server and share the link).

This is a plain website: scroll through it, or use the menu at the top to jump
between chapters. Shot prompts sit behind each shot's "H3 PROMPT" heading — tap
to expand. Nothing loads from the network.

Files: index.html is the whole site, assets/ holds every image the review
references. No libraries, no build step.
`

export async function writeReviewHtmlSite({ document, destination, ffmpeg = null, onProgress = null }) {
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
  report('html', 'Building the review site…', 75)
  zip.file('index.html', renderSiteHtml(document, { assetUrl: (file) => assetNames.get(file) || null }))
  zip.file('README.txt', README(document.title))
  report('writing', 'Saving the site zip…', 92)
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  const temp = `${destination}.${process.pid}.tmp`
  fs.writeFileSync(temp, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  fs.renameSync(temp, destination)
  report('done', 'HTML review saved.', 100)
  const shotCount = document.scenes.reduce((n, scene) => n + scene.shots.length, 0)
  return { file: destination, summary: document.summary, cards: shotCount + document.summary.beats, bytes: fs.statSync(destination).size }
}
