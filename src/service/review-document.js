import fs from 'node:fs'
import { beatFingerprint, normalizeBeats } from './storyOperations.js'
import { storyboardPrompt } from './storyboard.js'

const text = (value) => String(value ?? '').trim()
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const lines = (value) => esc(value || '—')
const exists = (file) => !!file && fs.existsSync(file)
const time = (seconds) => `${Math.floor(Number(seconds) / 60)}:${String(Math.round((Number(seconds) % 60) * 4) / 4).padStart(2, '0')}`

export function buildReviewDocument(film, { characters = [], voices = [] } = {}) {
  const scenes = (film.scenes || []).map((scene, sceneIndex) => ({
    ...scene,
    number: sceneIndex + 1,
    shots: (scene.shots || []).map((shot, shotIndex) => {
      const beats = normalizeBeats(shot).map((beat) => {
        const record = film.storyboard?.images?.[beat.id]
        const current = record && record.sourceFingerprint === beatFingerprint(shot, beat)
        const imageStatus = !record ? 'missing' : record.status === 'generating' ? 'generating' : !current ? 'stale' : record.status || 'ready'
        return {
          ...beat,
          from: beat.fromFrame / 24,
          to: beat.toFrame / 24,
          image: record?.file || null,
          imageStatus,
          imageApproved: !!record?.approved,
          storyboardPrompt: record?.prompt || storyboardPrompt(film, scene, shot, beat)
        }
      })
      return { ...shot, number: shotIndex + 1, beats }
    })
  }))
  const shots = scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
  const beats = shots.flatMap(({ shot }) => shot.beats)
  const images = beats.filter((beat) => exists(beat.image))
  const coverImage = shots.find(({ shot }) => exists(shot.sketch))?.shot.sketch || images[0]?.image || null
  const missing = beats.filter((beat) => beat.imageStatus === 'missing').length
  const stale = beats.filter((beat) => beat.imageStatus === 'stale').length
  const generating = beats.filter((beat) => beat.imageStatus === 'generating').length
  const ready = beats.filter((beat) => beat.imageStatus === 'ready' && exists(beat.image)).length
  const characterBible = (film.cast || []).map((person) => {
    const bible = characters.find((character) => character.id === person.characterId) || null
    return {
      ...person,
      bible,
      pictures: bible?.pictures?.length ? bible.pictures : person.face ? [{ file: person.face, role: 'face' }] : [],
      voice: voices.find((voice) => voice.id === bible?.voiceId) || null
    }
  })
  return {
    characterBible,
    title: film.name || 'Untitled film',
    logline: film.logline || film.preproduction?.original?.film?.idea || '',
    idea: film.preproduction?.original?.film?.idea || film.logline || '',
    audience: film.preproduction?.original?.film?.audience || '',
    genre: film.preproduction?.original?.film?.genre || '',
    tone: film.preproduction?.original?.film?.tone || '',
    aspect: film.aspect || '16:9',
    projectType: film.projectType || 'film',
    targetSeconds: film.targetSeconds || 0,
    episodeCount: film.episodeCount || 1,
    episodeSeconds: film.episodeSeconds ?? null,
    language: film.language || 'English',
    languages: film.languages || [film.language || 'English'],
    revision: film.revision || 1,
    storyboardRevision: film.storyboard?.revision || film.storyboard?.sourceStoryRevision || 1,
    approved: !!film.storyboard?.approved,
    generatedAt: new Date().toISOString(),
    generator: film.preproduction?.source?.generator?.name || 'Techlit Studio',
    sourceId: film.preproduction?.source?.id || film.id,
    look: film.look || {},
    settings: film.settings || {},
    cast: film.cast || [],
    locations: film.locations || [],
    props: film.props || [],
    acts: film.acts || [],
    scenes,
    screenplay: film.script?.text || '',
    documentation: film.preproduction?.documentation || {},
    extensions: film.preproduction?.extensions || {},
    coverImage,
    summary: {
      scenes: scenes.length,
      shots: shots.length,
      beats: beats.length,
      dialogue: scenes.reduce((n, scene) => n + (scene.elements || []).filter((element) => element.type === 'dialogue').length, 0),
      cast: (film.cast || []).length,
      locations: (film.locations || []).length,
      ready,
      missing,
      stale,
      generating,
      seconds: shots.reduce((n, { shot }) => n + (Number(shot.seconds) || 0), 0)
    }
  }
}

function imageFigure(file, { className = '', caption = '', status = 'ready', assetUrl }) {
  const url = file && assetUrl(file)
  return `<figure class="image-frame ${className} ${url ? '' : 'missing'}">${url ? `<img src="${esc(url)}" alt="${esc(caption)}">` : `<div class="image-placeholder"><span>${status === 'stale' ? 'STALE IMAGE' : status === 'generating' ? 'GENERATING' : 'IMAGE NOT GENERATED'}</span><small>${esc(caption)}</small></div>`}${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`
}

function field(label, value, className = '') {
  if (!text(value)) return ''
  return `<div class="field ${className}"><dt>${esc(label)}</dt><dd>${lines(value)}</dd></div>`
}

function chapter(number, title, subtitle) {
  return `<section class="chapter"><div class="chapter-rule"></div><div class="chapter-number">${esc(number)}</div><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></section>`
}

function stat(value, label) {
  return `<div class="stat"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`
}

function shotCard(scene, shot, assetUrl) {
  const intent = shot.intent || {}
  const locks = shot.locks ? Object.entries(shot.locks).filter(([, value]) => value === true).map(([key]) => key.replaceAll('_', ' ')).join(' · ') : ''
  return `<article class="shot" id="shot-${esc(scene.number)}-${esc(shot.number)}">
    <header class="shot-head"><div><span class="eyebrow">SCENE ${esc(scene.number)} · SHOT ${esc(shot.number)}</span><h3>${esc(shot.action || 'Untitled shot')}</h3></div><span class="duration">${esc(shot.seconds)}s</span></header>
    <div class="shot-lead">${imageFigure(shot.sketch, { className: 'shot-sketch', caption: shot.sketchStale ? 'Storyboard needs redrawing' : 'Selected first frame', status: shot.sketchStale ? 'stale' : shot.sketch ? 'ready' : 'missing', assetUrl })}
      <div class="shot-intro"><p class="pullquote">${esc(shot.action || 'No action written.')}</p>${shot.line ? `<blockquote><span>${esc(shot.speaker || 'Speaker')}</span>“${esc(shot.line)}”</blockquote>` : '<p class="quiet">NO SPOKEN LINE</p>'}</div>
    </div>
    <dl class="fields two">${field('Camera', shot.camera)}${field('Seconds', `${shot.seconds}s`)}${field('Staging', shot.staging)}${field('Ends / handoff', shot.ends)}${field('Characters', (shot.characters || []).join(', '))}${field('Motion style', shot.motion_style)}${field('Seed', shot.seed ?? '')}${field('Purpose', intent.purpose)}${field('Emotional movement', intent.emotion ? `${intent.emotion.start} → ${intent.emotion.end}` : '')}${field('Continuity locks', locks)}${field('Animator notes', shot.animatorNotes, 'wide')}</dl>
    <details class="prompt" open><summary>H3 PROMPT · COMPLETE</summary><pre>${esc(shot.prompt || 'No H3 prompt written yet.')}</pre></details>
  </article>`
}

function bibleCard(person, assetUrl) {
  const bible = person.bible || {}
  const extraLoras = (bible.models?.h3?.loras || []).map((lora) => `${lora.name} (${lora.strength})`).join(' · ')
  return `<article class="bible">
    <header class="shot-head"><div><span class="eyebrow">CHARACTER BIBLE</span><h3>${esc(bible.name || person.as)}</h3><p>${esc(bible.about || person.description || '')}</p></div><span class="duration">${esc(person.as)}</span></header>
    <div class="bible-gallery">${person.pictures.map((picture) => imageFigure(picture.file, { caption: picture.role || 'Reference', assetUrl })).join('') || imageFigure(null, { caption: 'No character reference images', assetUrl })}</div>
    <dl class="fields two">${field('Film role', person.as)}${field('About', bible.about || person.description)}${field('Appearance', bible.look || person.description)}${field('Manner & movement', bible.manner)}${field('Film wardrobe', person.outfit)}${field('Voice direction', bible.voiceNote || person.voiceNote)}${field('Voice description', person.voice?.description)}${field('Voice reference words', person.voice?.text)}${field('Voice engine', person.voice?.engine)}${field('Character preset', bible.id || 'Made-up film character')}${field('H3 trigger', bible.trigger)}${field('H3 LoRA', bible.lora)}${field('LoRA strength', bible.strength)}${field('Additional H3 LoRAs', extraLoras)}${field('Visual RefMod', bible.visualRefmod || bible.refmod)}${field('Voice RefMod', bible.voiceRefmod)}</dl>
  </article>`
}

function beatCard(scene, shot, beat, index, assetUrl) {
  const principles = Array.isArray(beat.motion_principles) ? beat.motion_principles.join(' · ') : beat.motion_principles
  const secondary = beat.secondary_motion && Object.values(beat.secondary_motion).filter((value) => typeof value === 'string').join(' · ')
  return `<article class="beat" id="beat-${esc(scene.number)}-${esc(shot.number)}-${esc(index + 1)}">
    <header><span class="beat-index">${String(index + 1).padStart(2, '0')}</span><div><span class="eyebrow">SCENE ${esc(scene.number)} · SHOT ${esc(shot.number)}</span><h3>${esc(beat.action || shot.action || 'Untitled beat')}</h3></div><span class="timecode">${esc(time(beat.from))}–${esc(time(beat.to))}</span></header>
    ${imageFigure(beat.image, { className: 'beat-image', caption: `${beat.imageApproved ? 'Approved' : beat.imageStatus === 'ready' ? 'Reference draft' : beat.imageStatus} · ${beat.storyboardPrompt ? 'Beat reference' : ''}`, status: beat.imageStatus, assetUrl })}
    <dl class="fields two">${field('Action', beat.action)}${field('Camera', typeof beat.camera === 'string' ? beat.camera : beat.camera?.movement || shot.camera)}${field('Framing', beat.framing)}${field('Performance', beat.expression)}${field('Eyeline', beat.eyeline)}${field('Lighting', beat.lighting)}${field('Dialogue', beat.dialogue)}${field('Sound', beat.sound)}${field('Motion principles', principles)}${field('Secondary motion', secondary)}</dl>
    <div class="beat-prompt"><span>STORYBOARD PROMPT</span><p>${lines(beat.storyboardPrompt)}</p></div>
  </article>`
}

export function renderReviewHtml(document, { assetUrl = () => null } = {}) {
  const accent = /^#[a-f0-9]{6}$/i.test(document.look?.accent || '') ? document.look.accent : '#c64b60'
  const summary = document.summary
  const cover = document.coverImage && assetUrl(document.coverImage)
  const locationByName = new Map(document.locations.map((location) => [location.name.toLowerCase(), location]))
  const actTitle = (scene) => document.acts.find((act) => act.id === scene.actId)?.title || ''
  const docNotes = Object.entries(document.documentation || {})
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(document.title)} · Preproduction review</title><style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html { color: #211d20; background: #fff; font-family: Arial, Helvetica, sans-serif; font-size: 10.2pt; line-height: 1.5; }
    body { margin: 0; --accent: ${accent}; }
    h1,h2,h3,h4,p,figure,dl,dd,blockquote { margin: 0; }
    h1,h2,h3,.stat strong,.duration,.timecode { font-family: Georgia, 'Times New Roman', serif; }
    h1 { font-size: 52pt; line-height: .98; font-weight: 500; letter-spacing: -1.8pt; }
    h2 { font-size: 30pt; line-height: 1.06; font-weight: 500; letter-spacing: -.5pt; }
    h3 { font-size: 16pt; line-height: 1.2; font-weight: 500; }
    img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .eyebrow { display: block; margin-bottom: 3mm; color: var(--accent); font-size: 7.5pt; font-weight: 700; letter-spacing: 1.8pt; text-transform: uppercase; }
    .cover { position: relative; min-height: 280mm; padding: 19mm 17mm 18mm; overflow: hidden; break-after: page; color: #fff; background: #171217; }
    .cover-art { position: absolute; inset: 0; opacity: .48; }
    .cover-art:after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg,rgba(18,12,17,.2),rgba(18,12,17,.92) 75%); }
    .cover-content { position: relative; display: flex; flex-direction: column; min-height: 258mm; }
    .cover-brand { display: flex; justify-content: space-between; padding-bottom: 6mm; border-bottom: 1px solid rgba(255,255,255,.35); font-size: 8pt; letter-spacing: 2pt; }
    .cover-title { margin-top: auto; max-width: 165mm; }
    .cover-title .eyebrow { color: #ef9dad; }
    .cover-logline { max-width: 130mm; margin-top: 7mm; color: #eee4e7; font-family: Georgia,serif; font-size: 16pt; line-height: 1.4; }
    .cover-meta { display: flex; flex-wrap: wrap; gap: 7mm 12mm; margin-top: 13mm; padding-top: 6mm; border-top: 1px solid rgba(255,255,255,.35); color: #d8cbd0; font-size: 8pt; letter-spacing: .8pt; text-transform: uppercase; }
    .front { break-after: page; padding: 16mm 16mm 20mm; }
    .front-title { margin: 5mm 0 10mm; }
    .stats { display: grid; grid-template-columns: repeat(4,1fr); gap: 3mm; margin: 9mm 0; }
    .stat { padding: 5mm 4mm; border-top: 2px solid var(--accent); background: #f5f1f2; }
    .stat strong { display: block; font-size: 23pt; line-height: 1; }
    .stat span { display: block; margin-top: 2mm; color: #76696f; font-size: 7pt; letter-spacing: 1pt; text-transform: uppercase; }
    .notice { margin: 7mm 0; padding: 4mm 5mm; border-left: 3px solid var(--accent); background: #f7f2f3; }
    .lede { max-width: 150mm; color: #4b4045; font-family: Georgia,serif; font-size: 14pt; line-height: 1.55; }
    .chapter { break-before: page; min-height: 245mm; padding: 18mm 16mm; color: #fff; background: #1b151a; }
    .chapter-rule { width: 25mm; height: 2px; margin-bottom: 28mm; background: var(--accent); }
    .chapter-number { color: var(--accent); font-family: Georgia,serif; font-size: 54pt; line-height: 1; }
    .chapter h2 { margin-top: 5mm; font-size: 45pt; }
    .chapter p { max-width: 120mm; margin-top: 8mm; color: #cdbfc5; font-size: 13pt; }
    .section { break-after: page; padding: 14mm 15mm 20mm; }
    .section-head { display: flex; align-items: end; justify-content: space-between; gap: 10mm; margin-bottom: 9mm; padding-bottom: 5mm; border-bottom: 1px solid #d9cfd3; }
    .section-head h2 { max-width: 145mm; }
    .section-head .small { color: #807178; font-size: 8pt; text-transform: uppercase; letter-spacing: 1pt; }
    .fields { display: grid; gap: 4mm 7mm; margin: 6mm 0; }
    .fields.two { grid-template-columns: 1fr 1fr; }
    .field { break-inside: avoid; }
    .field.wide { grid-column: 1/-1; }
    dt { margin-bottom: 1mm; color: var(--accent); font-size: 7pt; font-weight: 700; letter-spacing: 1.1pt; text-transform: uppercase; }
    dd { white-space: pre-wrap; overflow-wrap: anywhere; }
    .cards { display: grid; grid-template-columns: repeat(2,1fr); gap: 5mm; }
    .card { break-inside: avoid; padding: 5mm; border: 1px solid #ded4d8; }
    .card h3 { margin-bottom: 3mm; }
    .card .image-frame { height: 57mm; margin: -5mm -5mm 5mm; }
    .image-frame { position: relative; overflow: hidden; background: #e9e2e5; }
    .image-frame img { object-fit: cover; }
    .image-frame figcaption { padding: 2mm 3mm; color: #76676e; background: #f4eff1; font-size: 7.5pt; }
    .image-placeholder { display: flex; height: 100%; min-height: 45mm; flex-direction: column; align-items: center; justify-content: center; gap: 3mm; padding: 5mm; color: #8d6973; text-align: center; }
    .image-placeholder span { font-size: 8pt; font-weight: 700; letter-spacing: 1.5pt; }
    .image-placeholder small { max-width: 90%; }
    .screenplay { max-width: 155mm; font-family: Georgia,serif; font-size: 11.5pt; line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
    .scene-intro { margin: 7mm 0; padding: 5mm; background: #f5f1f2; }
    .shot { break-before: page; padding: 13mm 14mm 18mm; }
    .shot-head { display: flex; align-items: start; justify-content: space-between; gap: 8mm; margin-bottom: 8mm; padding-bottom: 5mm; border-bottom: 2px solid var(--accent); }
    .duration,.timecode { flex: none; color: var(--accent); font-size: 18pt; white-space: nowrap; }
    .shot-lead { display: grid; grid-template-columns: 1.15fr .85fr; gap: 7mm; align-items: stretch; }
    .shot-sketch { min-height: 77mm; }
    .shot-intro { display: flex; flex-direction: column; justify-content: space-between; padding: 5mm 0; }
    .pullquote { color: #3f3439; font-family: Georgia,serif; font-size: 14pt; line-height: 1.5; }
    blockquote { margin-top: 6mm; padding: 5mm; border-left: 3px solid var(--accent); background: #f6f1f3; font-family: Georgia,serif; font-size: 13pt; }
    blockquote span { display: block; margin-bottom: 2mm; color: var(--accent); font-family: Arial,sans-serif; font-size: 7pt; font-weight: 700; letter-spacing: 1pt; text-transform: uppercase; }
    .quiet { color: #8b7c82; font-size: 7.5pt; letter-spacing: 1.2pt; }
    .prompt { margin-top: 7mm; border-top: 1px solid #d9cfd3; }
    .prompt summary { padding: 4mm 0; color: var(--accent); cursor: pointer; font-size: 7.5pt; font-weight: 700; letter-spacing: 1.3pt; }
    pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 8.3pt/1.55 Consolas,'Courier New',monospace; }
    .bible { break-before: page; padding: 13mm 14mm 18mm; }
    .bible-gallery { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 4mm; margin-bottom: 7mm; }
    .bible-gallery .image-frame { height: 82mm; }
    .atlas-intro { margin-bottom: 8mm; }
    .atlas-scene { break-before: page; padding: 13mm 14mm 18mm; }
    .atlas-scene > h2 { margin-bottom: 2mm; }
    .atlas-shot-title { margin: 8mm 0 4mm; padding: 4mm 0; border-top: 1px solid #d9cfd3; color: #5d4e55; font-size: 11pt; }
    .beat { break-inside: avoid-page; margin: 6mm 0 9mm; padding-top: 4mm; border-top: 2px solid var(--accent); }
    .beat > header { display: flex; align-items: start; gap: 4mm; margin-bottom: 4mm; }
    .beat > header > div { flex: 1; }
    .beat-index { display: grid; place-items: center; width: 11mm; height: 11mm; flex: none; color: #fff; background: var(--accent); font: 16pt Georgia,serif; }
    .beat-image { height: 88mm; }
    .beat-prompt { padding: 4mm; background: #f5f1f2; }
    .beat-prompt > span { color: var(--accent); font-size: 7pt; font-weight: 700; letter-spacing: 1pt; }
    .beat-prompt p { margin-top: 2mm; font-size: 8.5pt; white-space: pre-wrap; }
    .appendix { break-before: page; padding: 14mm 15mm 20mm; }
    .note { margin-bottom: 7mm; }
    .note h3 { margin-bottom: 2mm; color: var(--accent); font-size: 12pt; }
    .note p,.note pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .colophon { margin-top: 12mm; padding-top: 5mm; border-top: 1px solid #d9cfd3; color: #75676d; font-size: 8pt; }
    @media (max-width: 700px) { .shot-lead,.fields.two,.cards { grid-template-columns: 1fr; } }
  </style></head><body>
    <section class="cover">${cover ? `<div class="cover-art"><img src="${esc(cover)}" alt="Cover storyboard"></div>` : ''}<div class="cover-content"><div class="cover-brand"><span>TECHLIT STUDIO</span><span>PREPRODUCTION REVIEW</span></div><div class="cover-title"><span class="eyebrow">A film in ${summary.scenes} ${summary.scenes === 1 ? 'scene' : 'scenes'} · ${summary.shots} shots · ${summary.beats} beats</span><h1>${esc(document.title)}</h1><p class="cover-logline">${esc(document.logline)}</p></div><div class="cover-meta"><span>${esc(document.projectType)}${document.projectType === 'series' ? ` · ${esc(document.episodeCount)} episodes` : ''}</span><span>${esc(document.aspect)}</span><span>${esc(document.languages.join(' / '))}</span><span>${esc(summary.seconds)} seconds planned</span><span>Revision ${esc(document.revision)}</span><span>${document.approved ? 'Storyboard approved' : 'Review draft'}</span><span>${esc(new Date(document.generatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</span></div></div></section>
    <section class="front"><span class="eyebrow">THE REVIEW EDITION</span><h2 class="front-title">Everything needed to see the film before it moves.</h2><p class="lede">${esc(document.idea)}</p><div class="stats">${stat(summary.scenes, 'Scenes')}${stat(summary.shots, 'Shots')}${stat(summary.beats, 'Timed beats')}${stat(summary.dialogue, 'Dialogue lines')}${stat(summary.ready, 'Beat images ready')}${stat(summary.cast, 'Cast')}${stat(summary.locations, 'Locations')}${stat(document.aspect, 'Frame')}</div>
      ${summary.missing || summary.stale || summary.generating ? `<div class="notice"><strong>Image review</strong><p>${summary.missing ? `${summary.missing} beat images are not generated. ` : ''}${summary.stale ? `${summary.stale} images are stale after story edits. ` : ''}${summary.generating ? `${summary.generating} images are still generating.` : ''} Placeholders are kept in the Beat Atlas so every beat remains in this document.</p></div>` : '<div class="notice"><strong>Storyboard complete</strong><p>Every timed beat has a generated reference image.</p></div>'}
      <dl class="fields two">${field('Audience', document.audience)}${field('Genre', document.genre)}${field('Tone', document.tone)}${field('Project type', document.projectType)}${field('Languages', document.languages.join(', '))}${document.projectType === 'series' ? field('Episodes', `${document.episodeCount}${document.episodeSeconds ? ` · ${document.episodeSeconds}s each` : ''}`) : ''}${field('Visual direction', document.look?.notes)}${field('Lookbook', document.look?.lookbook?.words)}${field('Source', document.generator)}${field('Source ID', document.sourceId)}${field('Compiled', new Date(document.generatedAt).toLocaleString('en-GB'))}</dl>
      <div class="notice"><strong>Inside this volume</strong><p>01 · Story &nbsp; 02 · World &nbsp; 03 · Character Bible &nbsp; 04 · Screenplay &nbsp; 05 · Shot Book &nbsp; 06 · Beat Atlas &nbsp; 07 · Appendix</p></div>
    </section>
    ${chapter('01', 'Story', 'The idea, the audience and the visual rules that hold the film together.')}
    <section class="section"><div class="section-head"><h2>The foundation</h2><span class="small">Story & visual direction</span></div><p class="lede">${esc(document.idea)}</p><dl class="fields two">${field('Logline', document.logline)}${field('Audience', document.audience)}${field('Genre', document.genre)}${field('Tone', document.tone)}${field('Project type', document.projectType)}${field('Target length', `${document.targetSeconds} seconds`)}${field('Languages', document.languages.join(', '))}${document.projectType === 'series' ? field('Episodes', `${document.episodeCount}${document.episodeSeconds ? ` · ${document.episodeSeconds}s average` : ''}`) : ''}${field('Frame', document.aspect)}${field('Visual direction', document.look?.notes, 'wide')}${field('Lookbook', document.look?.lookbook?.words, 'wide')}${field('Style LoRAs', (document.look?.loras || []).map((lora) => `${lora.name} (${lora.strength})`).join(' · '), 'wide')}</dl></section>
    ${chapter('02', 'World', 'The people, places and objects that must remain recognisable in every frame.')}
    <section class="section"><div class="section-head"><h2>Cast & characters</h2><span class="small">${summary.cast} in the company</span></div><div class="cards">${document.cast.map((person) => `<article class="card">${imageFigure(person.face, { caption: person.as, assetUrl })}<h3>${esc(person.as)}</h3><dl>${field('Preset', person.characterId || 'Made-up film character')}${field('Description', person.description)}${field('Outfit', person.outfit)}${field('Voice', person.voiceNote)}</dl></article>`).join('') || '<p>No cast listed.</p>'}</div></section>
    <section class="section"><div class="section-head"><h2>Places & props</h2><span class="small">Continuity references</span></div><div class="cards">${document.locations.map((location) => `<article class="card">${imageFigure((location.pictures || [])[0], { caption: location.name, assetUrl })}<h3>${esc(location.name)}</h3><dl>${field('Description', location.description)}${field('Establishing prompt', location.prompt)}</dl></article>`).join('')}${document.props.map((prop) => `<article class="card">${imageFigure((prop.pictures || [])[0], { caption: prop.name, assetUrl })}<h3>${esc(prop.name)}</h3><p>${lines(prop.description)}</p></article>`).join('') || '<p>No locations or props listed.</p>'}</div></section>
    ${chapter('03', 'Character Bible', 'Identity, appearance, manner, voice, wardrobe, model references and every approved character view.')}
    ${document.characterBible.map((person) => bibleCard(person, assetUrl)).join('') || '<section class="section"><p>No character bible entries are attached to this film.</p></section>'}
    ${chapter('04', 'Screenplay', 'The complete story in reading order. Every action and every spoken line.')}
    <section class="section"><div class="section-head"><h2>Screenplay</h2><span class="small">Complete manuscript</span></div><div class="screenplay">${esc(document.screenplay || 'No screenplay written yet.')}</div></section>
    ${document.scenes.map((scene) => `<section class="section"><div class="section-head"><h2>Scene ${esc(scene.number)}</h2><span class="small">${esc(actTitle(scene))}</span></div><span class="eyebrow">${esc(scene.heading)}</span><div class="scene-intro">${imageFigure(locationByName.get((scene.location || '').toLowerCase())?.pictures?.[0], { caption: scene.location, assetUrl })}<dl class="fields two">${field('Location', scene.location)}${field('Time', scene.time)}${field('Animator notes', scene.animatorNotes)}</dl></div><dl>${(scene.elements || []).map((element) => element.type === 'dialogue' ? `<dd><blockquote><span>${esc(element.who)}</span>“${esc(element.text)}”${element.delivery ? `<small> (${esc(element.delivery)})</small>` : ''}</blockquote></dd>` : `<dd><p>${lines(element.text)}</p></dd>`).join('')}</dl></section>`).join('')}
    ${chapter('05', 'Shot Book', 'Camera, staging, handoff, intention and the complete H3 direction for every shot.')}
    ${document.scenes.flatMap((scene) => scene.shots.map((shot) => shotCard(scene, shot, assetUrl))).join('') || '<section class="section"><p>No shots planned yet.</p></section>'}
    ${chapter('06', 'Beat Atlas', 'Every timed moment with its reference image, performance, sound and complete storyboard prompt.')}
    <section class="section atlas-intro"><div class="section-head"><h2>The film, moment by moment</h2><span class="small">${summary.beats} beats</span></div><p class="lede">The Beat Atlas is the visual timing document. Timecodes are in seconds. Missing or stale references stay visible so nothing disappears from review.</p></section>
    ${document.scenes.map((scene) => `<section class="atlas-scene"><span class="eyebrow">BEAT ATLAS · SCENE ${esc(scene.number)}</span><h2>${esc(scene.heading)}</h2>${scene.shots.map((shot) => `<h3 class="atlas-shot-title">Shot ${esc(shot.number)} · ${esc(shot.action)}</h3>${shot.beats.map((beat, index) => beatCard(scene, shot, beat, index, assetUrl)).join('')}`).join('')}</section>`).join('')}
    ${chapter('07', 'Appendix', 'Continuity, production notes, source information and additional documentation.')}
    <section class="appendix"><div class="section-head"><h2>Production appendix</h2><span class="small">Source & continuity</span></div>${docNotes.map(([key, value]) => `<article class="note"><h3>${esc(key.replace(/([A-Z])/g, ' $1'))}</h3>${typeof value === 'string' ? `<p>${lines(value)}</p>` : `<pre>${esc(JSON.stringify(value, null, 2))}</pre>`}</article>`).join('')}${Object.keys(document.extensions || {}).length ? `<article class="note"><h3>Extensions</h3><pre>${esc(JSON.stringify(document.extensions, null, 2))}</pre></article>` : ''}<article class="note"><h3>Source</h3><dl class="fields two">${field('Generated by', document.generator)}${field('Source ID', document.sourceId)}${field('Production revision', document.revision)}${field('Storyboard revision', document.storyboardRevision)}${field('Compiled', new Date(document.generatedAt).toLocaleString('en-GB'))}${field('Frame', document.aspect)}</dl></article><p class="colophon">Compiled locally by Techlit Studio. No content was sent to an external service. This review document preserves the complete screenplay, every H3 prompt and every timed beat.</p></section>
  </body></html>`
}
