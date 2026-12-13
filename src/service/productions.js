import { isHarness } from './harness.js'
// Projects: a short film from script to rough cut. (Called "productions" in the code: a "project" already means
// one shot's renders, see Studio.createProject.) A production holds:
//   brief    name, logline, aspect, target length, look (style LoRAs, notes)
//   assets   cast (character presets, each with its voice), locations and props (descriptions, pictures)
//   script   screenplay text (plain or Fountain), parsed into scenes by screenplay.js
//   scenes   each with shots: what we see, the camera, who's in it, a spoken line, seconds and an H3 prompt.
//            Each shot renders as an ordinary Techlit Studio shot (shot.projectId), so it also shows in Shots.
//   sketches a still per shot for the storyboard (shot.sketch), made by Images and kept out of its gallery
//   cut      an Edit with every shot in script order (editId)
// step is where the person is in the Projects wizard (idea, story, cast, board, film, watch).
// Breaking the script down uses the local writer: one call per scene for the shot list, then one per shot
// for its H3 prompt. Rendering, picking and finishing are Studio's own.
import { withLine } from './lint.js'
import { needsPrevis, previsWords, stageFields } from './staging.js'
import { buildStoryBuilderRef2VAPrompt, buildStoryBuilderTextPrompt, buildStoryBuilderWriterIdea, buildTimelineBeats, collectStoryBuilderReferences, isStoryBuilderFilm, normalizeContractFields } from './storybuilder-ref2va.js'
import { cleanBeats } from './beats.js'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { probe } from './media.js'
import { ASPECTS } from './plan.js'
import { SPEED_IDS, SPEEDS, applySpeed, finishFor, isSpeed } from './speed.js'
import { LTX, writeLtx } from './ltx.js'
import { gptModelOk } from './gptimages.js'
import { DEFAULT_LOCAL_MODEL, jpegOf, writeHarness, writeLocal } from './prompter.js'
import { askWriter, continuityCheck, writerSees, coverageRules, promptVariants, rewritePrompt, shotListCsv, shotListMarkdown } from './filmcraft.js'
import { grammarAdvise, grammarCheck } from './grammar.js'
import { cleanIntent } from './contract.js'
import { planContract } from './planner.js'
import { parseScript, sceneText } from './screenplay.js'
import { stripOrderedScenes, breakdownStale } from './breakdown.js'
import { applyOps } from './timeline.js'
import { applyStoryOperation } from './storyOperations.js'
import { commitJson, writeConflict } from './json-store.js'

const now = () => new Date().toISOString()
const id6 = () => randomUUID().slice(0, 6)
// Schedule days (the Plan view): YYYY-MM-DD or nothing.
const isoDay = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) ? String(x) : null)
// A plan patch -> a stored plan: { start, end } validated, or null to clear.
function planDays(plan) {
  if (plan === null) return null
  const start = isoDay(plan?.start)
  const end = isoDay(plan?.end)
  if (!start || !end) throw new Error('Plan dates are days, YYYY-MM-DD.')
  if (end < start) throw new Error('The plan ends before it starts.')
  return { start, end }
}
const first = (x) => String(x || '').split(/\s+/)[0].toLowerCase() // people match by first name
// the film's video model: MiniMax H3 (the default) or LTX 2.5 (GitHub #34)
const videoOf = (p) => (p?.settings?.video === LTX ? LTX : 'h3')
// a shot's own seed when it has one, else a new one each time it's filmed
const shotSeed = (sh) => (Number.isInteger(sh?.seed) ? sh.seed : Math.floor(Math.random() * 1e9))
// a script's cue in capitals ("KEEPER") reads as a name ("Keeper")
const nameCase = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase()) : n)
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const STEPS = ['idea', 'story', 'cast', 'board', 'film', 'watch']
const FORMAT_FOR = { '16:9': '1080p', '9:16': 'vertical', '1:1': 'square' }
const DONE = ['success', 'error', 'cancelled']
// Continue mode's previews open with the source's last 23 frames (its 22-frame overlap and one more; measured)
const CONTINUE_OVERLAP = 23 / 24

const SHOT_RULES = `You are a film director breaking one scene of a screenplay into shots for an AI video model. Each shot is one continuous camera take of 3 to 10 seconds with native sound.
- Keep the scene's order. Cover its action within the seconds you are given for the scene: when there's more than fits, keep the moments that tell the story and every spoken line.
- Every line of dialogue appears in exactly one shot, word for word, and a shot has at most one speaker. A long speech can be split over shots, each with its own part.
- Open with a shot that shows where we are, then go closer when people talk or do something small.
- action: what we see, present tense, one or two concrete sentences: who, where, what they do and how. Name people by their names. No camera words here.
- A shot never cuts. Something like "close-up on her hand, then cut to a wide shot" is two shots: write them as two.
- staging: where each person is at the start of the shot by screen side (screen-left is the viewer's left, not the character's), which way they face, who they look at and how far apart they are, and where they move. With two people, keep the camera on one side of the line between them for the whole scene, so they stay on the same sides of the frame.
- camera: one shot size and the camera's movement (e.g. "Wide, slow push in", "Close-up, handheld"), never two sizes with an arrow. Choose the framing that shows the action: hands and the object for a small action, enough body and floor for a movement, the face for a reaction.
- ends: how the shot leaves things: where each person is and which way they face, where their hands and the important props are, who they look at and which way anyone is moving. The next shot starts from exactly that, unless the scene says otherwise.
- characters: the names of the people on screen (from the cast list, or as the script names them).
- speaker and line: who speaks in this shot and their exact words, or "" for both.
- seconds: 3 to 10. A spoken line needs about 1 second per 2.5 words plus 1 second.
- intent (every shot): why the shot exists and what changes in it — purpose (one line), the feeling where the shot starts and where it ends, and its role: coverage (the story moves), transition (getting somewhere), reaction (someone feels something) or pause (the cut breathes). The grammar check and the take review read these; write what the shot truly does, not decoration.
- Don't add lines, people, props or camera moves the script doesn't have. A quiet reaction can carry a moment.`
const SHOT_SCHEMA = {
  type: 'object',
  properties: {
    shots: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        // length limits keep a small local writer from running on in one field until its answer is cut off (#27)
        properties: {
          action: { type: 'string', maxLength: 500 },
          staging: { type: 'string', maxLength: 500 },
          camera: { type: 'string', maxLength: 160 },
          characters: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 60 } },
          speaker: { type: 'string', maxLength: 60 },
          line: { type: 'string', maxLength: 800 },
          seconds: { type: 'number' },
          ends: { type: 'string', maxLength: 400 },
          intent: {
            type: 'object',
            properties: {
              purpose: { type: 'string', maxLength: 300 },
              objective: { type: 'string', maxLength: 300 },
              obstacle: { type: 'string', maxLength: 300 },
              emotion: { type: 'object', properties: { start: { type: 'string', maxLength: 120 }, end: { type: 'string', maxLength: 120 } } },
              role: { type: 'string', maxLength: 40 }
            }
          }
        },
        required: ['action', 'staging', 'camera', 'characters', 'speaker', 'line', 'seconds', 'ends']
      }
    }
  },
  required: ['shots']
}

// The shot schema for a stretch of this many seconds: no more shots than 3-second shots would fill, plus two (#27).
export function shotSchemaFor(seconds) {
  const s = structuredClone(SHOT_SCHEMA)
  s.properties.shots.maxItems = Math.max(3, Math.ceil(seconds / 3) + 2)
  return s
}

// A scene in parts of about `each` seconds for the shot planner, split between script elements (a line of dialogue
// or a paragraph of action is never cut), each with its share of the scene's seconds: [{ text, seconds }].
// A scene up to 1.25 parts long stays whole.
export function sceneParts(scene, seconds, each = 60) {
  const els = scene.elements || []
  const n = Math.min(els.length, Math.ceil(seconds / each))
  if (n <= 1 || seconds <= each * 1.25) return [{ text: sceneText(scene), seconds, elements: els }]
  const size = (e) => String(e.text || '').length + 20
  const total = els.reduce((t, e) => t + size(e), 0)
  const groups = [[]]
  let done = 0
  for (const e of els) {
    // start the next part once this one has its share (and there are parts left to fill)
    if (groups[groups.length - 1].length && groups.length < n && done >= (total * groups.length) / n) groups.push([])
    groups[groups.length - 1].push(e)
    done += size(e)
  }
  return groups.map((g, k) => ({
    text: sceneText({ heading: `${scene.heading}${k ? ' (continued)' : ''}`, elements: g }),
    seconds: Math.max(6, Math.round((seconds * g.reduce((t, e) => t + size(e), 0)) / total)),
    elements: g
  }))
}

// Words for matching a line: lower case, straight quotes, no punctuation.
const lineWords = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .trim()
// A shot's words hold a script line: all of it, or (for a writer that changed a word or two) at least 80% of its
// words in a shot line of about the same length.
function holds(have, want) {
  if (!have || !want) return false
  if (have.includes(want)) return true
  const w = want.split(' ')
  const h = new Set(have.split(' '))
  return w.length >= 4 && w.filter((x) => h.has(x)).length / w.length >= 0.8 && have.split(' ').length <= w.length * 1.5
}

// Every line of dialogue in `elements` (a scene's or a part's script) in some shot (GitHub #27: a small local writer
// leaves a few out). A line counts when a shot's line holds it, or when up to four shots in a row hold it between
// them (a speech split over shots). Lines are looked for from the shot of the line before, so a line said twice
// needs two shots. A line no shot holds gets a shot of its own after the shot of the line before it, with the
// action written just before it in the script. Returns { shots, added }.
export function keepLines(shots, elements = []) {
  const out = shots.map((s) => ({ ...s }))
  let added = 0
  let after = 0
  let action = ''
  let last = ''
  const used = new Set() // shots already matched to a line
  // the index of the shot (from `from` on) where `want` is said: in one shot's line, or across the lines of up to
  // four shots in a row that start with its first words; -1 when nowhere
  const findLine = (want, from, fresh = false) => {
    for (let j = from; j < out.length; j++) {
      if (fresh && used.has(j)) continue
      const first = lineWords(out[j].line)
      if (!first) continue
      if (holds(first, want)) return j
      if (!want.startsWith(first)) continue
      let joined = first
      for (let k = j + 1, n = 1; k < out.length && n < 4; k++) {
        if (!out[k].line) continue
        joined = `${joined} ${lineWords(out[k].line)}`
        n++
        if (holds(joined, want)) return k
      }
    }
    return -1
  }
  for (const e of elements) {
    if (e.type !== 'dialogue') {
      action = String(e.text || '').trim()
      continue
    }
    const want = lineWords(e.text)
    if (!want) continue
    // the same words again need the next shot; another line can share the shot of the one before
    const k = findLine(want, want === last ? after + 1 : after)
    last = want
    if (k >= 0) {
      used.add(k)
      after = k
      continue
    }
    // said earlier than expected (the writer moved it) in a shot no other line took: it's there, nothing to add
    const early = findLine(want, 0, true)
    if (early >= 0 && early < after) {
      used.add(early)
      continue
    }
    const prev = out.length ? out[Math.min(after, out.length - 1)] : null
    const words = String(e.text).split(/\s+/).filter(Boolean).length
    const shot = {
      action: action ? action.slice(0, 480) : `${e.who} speaks.`,
      staging: prev?.ends || prev?.staging || '',
      camera: 'Medium close-up, static',
      characters: [e.who],
      speaker: e.who,
      line: String(e.text).trim(),
      seconds: Math.min(10, Math.max(3, Math.round(words / 2.5 + 1))),
      ends: prev?.ends || ''
    }
    const pos = out.length ? Math.min(after + 1, out.length) : 0
    out.splice(pos, 0, shot)
    // the matched shots at or after pos moved down one
    for (const u of [...used].filter((u) => u >= pos).sort((a, b) => b - a)) (used.delete(u), used.add(u + 1))
    used.add(pos)
    after = pos
    added++
  }
  return { shots: out, added }
}

// withLine lives with the prompt checker now (Create's writers use it too)
export { withLine }

// A shot with no line says so, or H3 may give someone words ("Thank you.") of its own. Speaker tags go too.
// The film's look as words for the writers: the person's notes, the Lookbook's look language and the chosen
// cinematography (Slate's setups, kept on the look as { id, label, snippet }).
export function lookWords(look = {}) {
  return [look.notes, look.lookbook?.words, ...(look.setups || []).map((s) => s.snippet)]
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .join(' ')
}
const HISTORY = 20
// Keeps a shot's current prompt in its history (newest first, at most 20) before it changes.
function remember(sh, why) {
  if (!sh.prompt) return
  sh.history = [{ prompt: sh.prompt, why, at: new Date().toISOString() }, ...(sh.history || [])].slice(0, HISTORY)
}

export function withSilence(prompt) {
  if (/<d>/.test(prompt) || /nobody speaks/i.test(prompt)) return prompt
  const quiet = String(prompt).replace(/\s*\(S\d+\)/g, '')
  const said = 'Nobody speaks in this shot: no dialogue, only the sounds of the place.'
  const cut = quiet.search(/\n\s*\noverall_soundscape:/)
  return cut < 0 ? `${quiet.trimEnd()} ${said}` : `${quiet.slice(0, cut).trimEnd()} ${said}${quiet.slice(cut)}`
}

// How well a spoken take matches its line (0 to 1): its words found, in any order, against the longer of the two,
// so a dropped word and an added one ("Mine." heard as "Mine swept") both count against it.
export function wordMatch(line, heard) {
  const words = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  const want = words(line)
  const got = words(heard)
  if (!want.length) return 1
  const total = Math.max(want.length, got.length)
  let n = 0
  for (const w of want) {
    const i = got.indexOf(w)
    if (i >= 0) (n++, got.splice(i, 1))
  }
  return n / total
}

const SCRIPT_RULES = `You write short films for an AI video model that films one 3 to 10 second shot at a time, with sound and spoken lines.
- Write the film the person describes, in plain, concrete, visual English. Show, don't explain.
- Keep the idea's own events, twist and ending exactly as given. Never swap them for a different or simpler story: if the idea says a puzzle is finished and then an extra piece turns up, the puzzle is finished and the piece is extra.
- Keep where people are and what they hold consistent from beat to beat: someone sitting on the floor doesn't push back a chair.
- Keep it small: few places, few people, simple physical actions the camera can see, short spoken lines.
- Use the cast's names for the people in it. Don't invent more than one extra person unless the idea needs them.
- Every scene happens in one place at one time. place is a short name ("Pottery studio"), time is DAY, NIGHT, MORNING or EVENING, inside is true for interiors, and looks is one sentence on what the place looks like (the room, the light, the colours).
- beats run in order. An action beat fills only action: one short sentence of what we see. A line beat fills speaker (a cast name), delivery (two or three words on how it's said, or "") and words: only what they say out loud, with no name, no quote marks and no "she says". Lines are short: one sentence.
- Write exactly the number of beats you are given, and end on a clear final image or line.
Example of three beats:
{"kind":"action","action":"Tess lifts a finished bowl off the wheel and turns it in the light.","speaker":"","delivery":"","words":""}
{"kind":"line","action":"","speaker":"Tess","delivery":"to herself","words":"That's the one."}
{"kind":"action","action":"She sets it on a shelf crowded with a dozen almost identical bowls.","speaker":"","delivery":"","words":""}`
// Lengths are capped so a small writer can't run one string on and on (Ollama holds it to the schema).
function scriptSchema(beats) {
  const str = (n) => ({ type: 'string', maxLength: n })
  return {
    type: 'object',
    properties: {
      title: str(60),
      scenes: {
        type: 'array',
        minItems: 1,
        maxItems: Math.max(1, Math.ceil(beats / 3)),
        items: {
          type: 'object',
          properties: {
            place: str(40),
            time: { type: 'string', enum: ['DAY', 'NIGHT', 'MORNING', 'EVENING'] },
            inside: { type: 'boolean' },
            looks: str(240),
            beats: { type: 'array', minItems: 1, maxItems: beats, items: { type: 'object', properties: { kind: { type: 'string', enum: ['action', 'line'] }, action: str(220), speaker: str(30), delivery: str(40), words: str(160) }, required: ['kind', 'action', 'speaker', 'delivery', 'words'] } }
          },
          required: ['place', 'time', 'inside', 'looks', 'beats']
        }
      }
    },
    required: ['title', 'scenes']
  }
}

// Only the words said out loud. The writer sometimes wraps a line as prose: Theo: "It's mine," he says.
const QUOTED = /["“]([^"“”]+)["”]/g
const SAYS = /\b(?:he|she|they|[A-Z][a-z]+)\s+(?:says|said|asks|asked|whispers|whispered|mutters|muttered|shouts|shouted|replies|replied|adds|added|calls|snaps)\b/
export function spokenWords(text) {
  let t = String(text || '').trim().replace(/^[A-Z][\w'.-]*(?: [A-Z][\w'.-]*)?\s*(?:\([^)]*\))?\s*:\s*/, '')
  const quoted = [...t.matchAll(QUOTED)].map((m) => m[1].trim().replace(/,$/, '.'))
  if (quoted.length && (/^["“]/.test(t) || SAYS.test(t.replace(QUOTED, '')))) t = quoted.join(' ')
  const single = t.match(/^['‘](.+)['’]$/)
  if (single) t = single[1]
  return t.replace(/^["“]|["”]$/g, '').trim()
}

// One beat from the writer, put right when it fills the wrong fields: the words in delivery, "Tess (quiet)" as the
// words, or a line with nobody saying anything. Takes the older { text, who, how } shape too.
export function beatOf(b) {
  let kind = b.kind === 'line' ? 'line' : 'action'
  let action = String(b.action ?? (kind === 'action' ? b.text : '') ?? '').trim()
  const speaker = String(b.speaker ?? b.who ?? '').trim()
  let delivery = String(b.delivery ?? b.how ?? '').trim().replace(/^\(|\)$/g, '').trim()
  let words = String(b.words ?? (kind === 'line' ? b.text : '') ?? '').trim()
  const first = speaker.split(/\s+/)[0].toLowerCase()
  if (words && first && new RegExp(`^${first.replace(/[^\w]/g, '')}\\b[^.!?]*$`, 'i').test(words.replace(/\([^)]*\)/g, '').trim()) && words.split(/\s+/).length <= 3) words = ''
  if (!words && delivery.split(/\s+/).length >= 3) [words, delivery] = [delivery, '']
  words = spokenWords(words)
  if (kind === 'line' && !words) kind = 'action'
  if (kind === 'action' && !action && words && speaker) kind = 'line'
  return kind === 'line' ? { kind, speaker, delivery, words } : { kind, action: action || words }
}

// A scene heading's place and time from the writer's, which can come as "Bus stop – rainy afternoon" + "AFTERNOON".
const TIMES = [
  ['NIGHT', /night|midnight|\b\d{1,2}\s*a\.?m\b|late/i],
  ['MORNING', /morning|dawn|sunrise/i],
  ['EVENING', /evening|dusk|sunset|twilight/i],
  ['DAY', /day|noon|afternoon/i]
]
export function heading(place, time) {
  const [name, ...rest] = String(place || 'Somewhere').split(/\s+[-–—]\s+/)
  const said = [time, ...rest].filter(Boolean).join(' ')
  return { place: name.trim() || 'Somewhere', time: TIMES.find(([, re]) => re.test(said))?.[0] || 'DAY' }
}

// The writer's film as screenplay text, which parseScript reads back.
export function scriptText(out) {
  const parts = out.title ? [`Title: ${out.title.trim()}`, ''] : []
  for (const sc of out.scenes || []) {
    const { place, time } = heading(sc.place, sc.time)
    parts.push(`${sc.inside === false ? 'EXT.' : 'INT.'} ${place.toUpperCase()} - ${time}`, '')
    for (const raw of sc.beats || []) {
      const b = beatOf(raw)
      if (b.kind === 'line' && b.speaker) parts.push(b.speaker.toUpperCase(), ...(b.delivery ? [`(${b.delivery})`] : []), b.words, '')
      else if (b.kind === 'line' || b.action) parts.push(b.kind === 'line' ? b.words : b.action, '')
    }
  }
  return parts.join('\n').trim() + '\n'
}

// A shot's text prompt as a Frames prompt: H3 opens on <Picture 1> (the shot's sketch) when the prompt says so.
const FIRST_FRAME = 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.'
// A film shot is one unbroken take, but writers still add "[Shot 2] At 00:03.000, close-up of ..." (and H3 then
// cuts; with a face picture attached it once cut to the picture itself). Later [Shot n] parts are folded into
// [Shot 1] as what happens next in the same take.
export function oneTake(prompt) {
  return String(prompt || '')
    .replace(/\s*\n\s*\[Shot (?:[2-9]|\d{2,})\]\s*(?:At \d{1,2}:\d{2}(?:\.\d+)?,?\s*)?/g, ' Then, in the same unbroken take, ')
    .replace(/unbroken take, (?:a |an )?(extreme close-up|close-up|medium close-up|medium shot|wide shot|full shot) (of|on)\b/gi, (_, size, w) => `unbroken take, the camera moves into a ${size.toLowerCase()} ${w}`)
    .replace(/unbroken take, (The|His|Her|He|She|They|Their|It|Its|A|An) /g, (_, w) => `unbroken take, ${w.toLowerCase()} `)
}

export function asFirstFrame(prompt) {
  const body = String(prompt || '').trim()
  return body.startsWith(FIRST_FRAME) ? body : `${FIRST_FRAME}\n\n${body}`
}

// A shot that opens on its sketch (<Picture 1>) and stays in the place's picture (<Picture 2>), for reference to video:
// the sketch fixes the first frame and the place carries its room, light and colours through the whole take.
// Anyone else on screen (people) comes as the next pictures: their face carries into the shot. With previs (the
// shot's staging board plan) its grey previs clip is <Video 1>, for the camera move and the blocking; sketch or
// room false leaves that picture out (and renumbers the rest).
// Written in the full-reference format of MiniMax's H3 guide; the text prompt's three fields become its last three.
// An outdoor scene's place picture is kept as a place: told "the room, its furniture", H3 opened outdoor shots on a
// furnished room (outside: EXT. scenes, see isOutside).
export const isOutside = (sc) => sc?.inside === false || /^\s*EXT\b/i.test(sc?.heading || '')

export function withRoom(prompt, { place, description, people = [], sketch = true, room = true, previs = null, guide = false, outside = false, outfits = {} }) {
  const body = String(prompt || '').trim().replace(`${FIRST_FRAME}\n\n`, '')
  const field = (name) => (body.match(new RegExp(`${name}:\\s*([\\s\\S]*?)(?=\\n\\s*\\n\\s*(?:overall_soundscape|non_diegetic_music):|$)`)) || [])[1]?.trim()
  const shots = (field('integrated_multimodal_description') ?? body).replace(/\s+(\[Shot \d+\])/g, '\n$1')
  const inShots = Array.from({ length: (shots.match(/\[Shot \d+\]/g) || ['']).length }, (_, i) => `[Shot ${i + 1}]`).join(', ')
  let k = 0
  const sk = sketch ? ++k : 0
  const rm = room ? ++k : 0
  const face = people.map(() => ++k)
  const subject = (i) => i + 1 + (room ? 1 : 0)
  const opens = [sk && `begins from <Picture ${sk}>`, rm && 'stays in <Subject 1> for the whole shot'].filter(Boolean).join(' and ')
  const where = [sk && `The shot begins from <Picture ${sk}>`, rm && `takes place in <Subject 1>, the place in <Picture ${rm}>, throughout`].filter(Boolean).join(' and ')
  return [
    'subject_definitions:',
    ...(sk ? [`<Picture ${sk}> is the first frame of [Shot 1], the storyboard sketch of this shot.`] : []),
    ...(rm ? [`<Subject 1> is the place in <Picture ${rm}>: ${place || 'the set'}${description ? `, ${description.replace(/[.\s]+$/, '')}` : ''}.`] : []),
    ...people.map((name, i) => `<Subject ${subject(i)}> is ${name}, the person in <Picture ${face[i]}>.`),
    '',
    'summary:',
    `[${sk ? 'keyframe completion + ' : ''}reference generation] The target video ${opens || 'is one shot'}.${people.length ? ` ${people.map((name, i) => `${name} is <Subject ${subject(i)}>`).join(' and ')}.` : ''}${previs || guide ? ' Its camera move and blocking follow <Video 1>.' : ''}`,
    '',
    'retention_analysis:',
    ...(sk ? [`<Picture ${sk}> ([Shot 1] first frame): fully_preserved - the shot begins from it at 0.00 seconds.`] : []),
    ...(rm ? [`<Subject 1> (appears in ${inShots}): fully_preserved - ${outside ? 'the place, its ground, plants and sky' : 'the room, its furniture'}, light and colours, wherever the camera looks; the framing is newly directed.`] : []),
    // (a drawn face is a studio portrait: H3 once cut to it whole, plain background and all)
    // with an outfit, the clothes are named and held; without one they follow the shot (GitHub #37)
    ...people.map((name, i) => {
      const o = String(outfits[first(name)] || '').replace(/[.\s]+$/, '')
      const kept = o ? `${name}'s face and hair, and ${name} wears ${o} throughout; pose, light and background follow the shot` : `${name}'s face and hair only; pose, clothes, light and background follow the shot`
      return `<Subject ${subject(i)}> (appears in ${inShots}): partially_preserved - ${kept}, and the picture itself never appears as a frame.`
    }),
    ...(previs || guide ? ['<Video 1> (camera movement and blocking): partially_preserved - its camera path, speed and framing, and where the people stand and walk; not its look.'] : []),
    '',
    'detailed_description:',
    ...[where && `${where}.`, previs ? previsWords(previs, 1) : guide ? 'The camera move, framing and blocking of the whole shot follow <Video 1> exactly: the same path, speed and framing, and the people stand and walk where it shows them.' : null].filter(Boolean),
    shots,
    '',
    `overall_soundscape:\n${field('overall_soundscape') || (outside ? 'The quiet sounds of the place.' : 'Quiet room tone.')}`,
    '',
    `non_diegetic_music:\n${field('non_diegetic_music') || 'N/A'}`
  ].join('\n')
}

export const SKETCH_STYLES = {
  sketch: 'Monochrome hand-drawn cinematic storyboard sketch, pencil and ink linework, simple shading, clear silhouettes, rough composition guides, no colour, no photorealism, no detailed rendering.',
  previz: 'Low-quality 3D previz render, simple untextured grey blockout geometry, mannequin characters, flat solid shading, basic set dressing, neutral grey background, readable camera composition and blocking, no photorealism, no detailed materials.'
}

// A storyboard still's prompt: a film still of the shot, in the film's look.
export function sketchPrompt({ action, camera, place, time, description, look, faces = [], staging, outfits = [] }) {
  return [
    `Cinematic film still, ${camera ? `${camera.replace(/[.\s]+$/, '').toLowerCase()} framing` : 'medium shot'}.`,
    faces.length ? `${faces.map((f, i) => `${f} is the person in picture ${i + 1}`).join('; ')}; keep their face.` : '',
    ...outfits.map(([n, o]) => `${n} wears ${String(o).replace(/[.\s]+$/, '')}.`),
    action,
    staging ? `${staging.replace(/[.\s]+$/, '')}.` : '',
    place ? `${place}${time ? `, ${time.toLowerCase()}` : ''}${description ? `: ${description}` : ''}.` : '',
    look ? `Look: ${look}.` : 'Natural light, realistic, shallow depth of field.',
    'One single frame: no split screen, no collage, no text, no captions, no borders.'
  ]
    .filter(Boolean)
    .join(' ')
}

// The empty place, drawn once so every sketch there shares its room, light and colours.
export function placePrompt({ place, time, description, look }) {
  return [
    `Cinematic film still, wide establishing shot of ${place || 'the place'}${time ? `, ${time.toLowerCase()}` : ''}.`,
    description ? `${description}.` : '',
    'Nobody in it: an empty set, ready for the actors.',
    look ? `Look: ${look}.` : 'Natural light, realistic.',
    'One single frame: no split screen, no collage, no text, no captions, no borders.'
  ]
    .filter(Boolean)
    .join(' ')
}

// A made-up person's face, drawn once so they look the same in every sketch and shot.
export function facePrompt({ role, description, look, outfit }) {
  return [
    `Cinematic film still, head-and-shoulders portrait of ${role || 'a person'}${description ? `: ${String(description).replace(/[.\s]+$/, '')}` : ''}.`,
    'Facing the camera, a calm everyday expression, the whole face clear and evenly lit, a plain soft background.',
    outfit ? `Wearing ${String(outfit).replace(/[.\s]+$/, '')}.` : '',
    look ? `Look: ${look}.` : 'Natural light, realistic skin.',
    'One person only. One single frame: no split screen, no collage, no text, no captions, no borders.'
  ]
    .filter(Boolean)
    .join(' ')
}

// More views of a place from its photo, so a shot from another angle still finds the same room: the QMA camera
// angles LoRA on Qwen Image 2.1's edit (gribbliest/qwen-image-2.1-qma-camera-angles, Apache-2.0), with camera-only
// prompts as its card advises. Tested on a living room (2026-11-01): the quarter turn, the side and the wide view
// are real camera moves in the same room; its "back view" kept facing the windows, so there is no reverse.
// (Without the LoRA, Flux 3 Klein and Qwen 2.1 edits redrew the same view whatever the words said.)
export const ANGLES = {
  quarter: '<qma> front-right quarter view eye-level shot medium shot',
  side: '<qma> left side view eye-level shot medium shot',
  wide: '<qma> front view eye-level shot wide shot'
}
// Which picture of a place suits a shot: the wide view for a wide or establishing shot; for a camera turned away
// from the photo's direction on its staging board (or words like reverse, side, profile), the side view; for a slight
// turn (or over-the-shoulder, three-quarter), the quarter view; else the place's own photo.
export function placePicture(loc, sh = {}) {
  const has = (f) => f && fs.existsSync(f)
  const main = (loc?.pictures || []).find(has) || null
  // (an angle drawn from an older photo no longer matches the place)
  const view = (v) => (loc?.angles || []).find((a) => a.view === v && has(a.file) && (!a.from || a.from === main))?.file || null
  const words = sh.camera || ''
  const raw = sh.stage?.camera ? ((((Number(sh.stage.camera.facing) || 0) % 360) + 360) % 360) : null
  const turn = raw == null ? 0 : Math.min(raw, 360 - raw)
  if (/\b(wide|establishing|extreme long|long shot)\b/i.test(words)) return view('wide') || main
  if (turn > 70 || /\b(reverse|side|profile)\b/i.test(words)) return view('side') || main
  if (turn >= 20 || /\b(over the shoulder|over-the-shoulder|three-quarter|quarter)\b/i.test(words)) return view('quarter') || main
  return main
}

// An animatic's timing: each shot holds for its length (longer when its line runs longer), in script order.
export function animaticPlan(scenes) {
  let at = 0
  return scenes.flatMap((sc) =>
    sc.shots.map((sh, i) => {
      const seconds = +Math.max(sh.seconds || 5, sh.voiceLine?.duration ? sh.voiceLine.duration + 0.4 : 0).toFixed(2)
      const row = { shot: sh.id, scene: sc.heading, n: i + 1, at: +at.toFixed(2), seconds, sketch: sh.sketch && !sh.sketchStale ? sh.sketch : null, line: sh.line ? `${sh.speaker ? `${nameCase(sh.speaker)}: ` : ''}${sh.line}` : '', action: sh.action || '', voice: sh.voiceLine?.file || null }
      at += seconds
      return row
    })
  )
}

export class Productions {
  // studio: () => the current Studio. voices: () => the voice engine (or null). images: () => Images (sketches).
  // edits: Edits. localCopy(file): an output as a file on this PC. onChange(id): a production changed
  // (breakdown progress, renders).
  constructor({ dataDir, studio, voices = () => null, images = () => null, previs = () => null, catalog = () => null, edits, localCopy, onChange = () => {}, model = () => DEFAULT_LOCAL_MODEL, writer = () => ({ engine: 'local' }), sketchPicture = () => 'auto' }) {
    this.dir = path.join(dataDir, 'productions')
    this.studio = studio
    this.voices = voices
    this.previs = previs // the staging board in motion (previs.js), for shots whose camera arcs
    this.images = images
    this.catalog = catalog // the ready-made characters, for faces of presets that have none of their own
    this.edits = edits
    this.localCopy = localCopy
    this.onChange = onChange
    this.model = model // the local model, for scripts and storyboard plans
    this.writer = writer // the prompt writer chosen in Settings ({ engine, model }), for each shot's H3 prompt
    this.sketchPicture = sketchPicture // the app-wide panel artist (Settings → Sketches): 'auto', 'gptimage', 'h3image', …
    this.running = new Map() // production id -> breakdown promise
    this.writing = new Set() // production ids whose script is being written
    this.filming = new Map() // production id -> { speaking: shot id or null, waiting: Set of shot ids } while lines are said
    // A breakdown still "running" on disk when the app starts was cut off by a quit or crash: mark it stopped,
    // or its scenes would show "Planning…" forever. Scenes that got their shots keep them; breaking down again
    // picks up the rest. Written directly (not write()) so the recovery doesn't reorder the projects list.
    for (const f of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
      if (!f.endsWith('.json')) continue
      const p = readJson(path.join(this.dir, f), null)
      if (p?.breakdown?.state !== 'running') continue
      p.breakdown = { ...p.breakdown, state: 'error', error: 'Stopped when Techlit Studio closed. Break it down again to finish it.' }
      fs.writeFileSync(`${this.file(p.id)}.tmp`, JSON.stringify(p, null, 2))
      fs.renameSync(`${this.file(p.id)}.tmp`, this.file(p.id))
    }
  }

  file = (id) => path.join(this.dir, `${id}.json`)
  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(this.dir, f), null))
      .filter((p) => p && !p.archivedInto) // a sequence archived into a merged feature lives on inside it
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => {
        const shots = p.scenes.flatMap((s) => s.shots).filter((sh) => !sh.cut)
        const days = shots.flatMap((sh) => [sh.plan?.start, sh.plan?.end]).filter(Boolean).sort()
        return {
          id: p.id,
          name: p.name,
          logline: p.logline,
          aspect: p.aspect,
          kind: p.kind || 'short',
          step: p.step || (shots.length ? 'board' : p.scenes.length ? 'cast' : 'idea'),
          scenes: p.scenes.length,
          shots: shots.length,
          acts: (p.acts || []).length,
          seconds: shots.reduce((n, sh) => n + (Number(sh.seconds) || 0), 0),
          sketched: shots.filter((sh) => sh.sketch && !sh.sketchStale).length,
          prompted: shots.filter((sh) => String(sh.prompt || '').trim()).length,
          planned: shots.filter((sh) => sh.plan?.start).length,
          firstDay: days[0] || null,
          lastDay: days[days.length - 1] || null,
          cover: shots.find((s) => s.sketch)?.sketch || null,
          updatedAt: p.updatedAt
        }
      })
  }
  // Finished/pick/filming/error counts per film, for the slate's visible rows (the Projects page asks for a
  // page of ids at a time). Read-only: job records as they are, no ComfyUI refresh — a film mid-render shows
  // its last known state until its own page refreshes it.
  slateProgress(ids = []) {
    const out = {}
    for (const id of ids.slice(0, 60)) {
      let p
      try {
        p = this.get(id)
      } catch {
        continue
      }
      const c = { shots: 0, finished: 0, pick: 0, filming: 0, error: 0, ready: 0, draft: 0 }
      for (const sc of p.scenes || [])
        for (const sh of sc.shots || []) {
          if (sh.cut) continue
          c.shots++
          const st = this.shotState(sh).status
          if (st === 'finished') c.finished++
          else if (st === 'pick') c.pick++
          else if (['rendering', 'finishing', 'speaking', 'queued'].includes(st)) c.filming++
          else if (st === 'error') c.error++
          else if (st === 'ready') c.ready++
          else c.draft++
        }
      out[id] = c
    }
    return out
  }
  // Which projects each character preset plays in (the cast entries' characterId links), for the Characters
  // page's grouping: { characterId: [{ id, name, updatedAt }] }, each list most-recent project first.
  characterProjects() {
    const out = {}
    if (!fs.existsSync(this.dir)) return out
    const films = fs
      .readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(this.dir, f), null))
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    for (const p of films) {
      for (const c of p.cast || []) {
        if (!c.characterId) continue
        ;(out[c.characterId] ||= []).push({ id: p.id, name: p.name, updatedAt: p.updatedAt })
      }
    }
    return out
  }
  get(id) {
    const p = readJson(this.file(id), null)
    if (!p) throw new Error(`No project ${id}`)
    // acts (production.md: a movie is acts → scenes → shots): older files get one act holding every scene,
    // and any scene whose act is gone lands in the first. Written back once, without touching updatedAt.
    if (!Array.isArray(p.acts) || !p.acts.length || (p.scenes || []).some((sc) => !sc.actId || !p.acts.some((a) => a.id === sc.actId))) {
      if (!Array.isArray(p.acts) || !p.acts.length) p.acts = [{ id: id6(), title: 'Act 1', minutes: Math.max(1, Math.round((p.targetSeconds || 120) / 60)) }]
      const first = p.acts[0].id
      for (const sc of p.scenes || []) if (!sc.actId || !p.acts.some((a) => a.id === sc.actId)) sc.actId = first
      this.write(p, { touch: false })
    }
    return p
  }
  write(p, { touch = true, expectedRevision = null } = {}) {
    if (touch) p.updatedAt = now()
    return commitJson(this.file(p.id), p, { touch, expectedRevision })
  }
  create({ name = 'Untitled film', logline = '', aspect = '16:9', targetSeconds = 120, script = '', story = '', projectType = 'film', episodeCount = 1, episodeSeconds = null, productionLanguage = 'English', language = 'English', languages = null } = {}) {
    if (!ASPECTS[aspect]) throw new Error(`aspect must be ${Object.keys(ASPECTS).join(', ')}.`)
    const p = { id: randomUUID().slice(0, 8), kind: 'short', name, logline, aspect, targetSeconds, projectType, episodeCount, episodeSeconds, productionLanguage, language, languages: languages || [language], step: 'idea', story: String(story || ''), createdAt: now(), cast: [], locations: [], props: [], look: { notes: '', loras: [] }, script: { text: script }, acts: [{ id: id6(), title: 'Act 1', minutes: Math.max(1, Math.round(targetSeconds / 60)) }], scenes: [], breakdown: null, editId: null }
    if (script) Object.assign(p, this.parsed(p, script))
    return this.write(p)
  }
  remove(id) {
    fs.rmSync(this.file(id), { force: true })
    return true
  }

  // Replaces the act structure (the dashboard's acts manager). Scenes whose act is gone land in the first
  // act; scene order (the story's order) is untouched — acts are contiguous blocks the dashboard keeps.
  setActs(id, acts) {
    return this.patch(id, (p) => {
      if (!Array.isArray(acts) || !acts.length) throw new Error('A film needs at least one act.')
      p.acts = acts.map((a) => {
        const minutes = Number(a.minutes)
        if (!a.title || !String(a.title).trim()) throw new Error('Every act needs a title.')
        if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`Act "${a.title}" needs a length in minutes.`)
        return { id: a.id || id6(), title: String(a.title).trim(), minutes: +minutes.toFixed(1) }
      })
      const first = p.acts[0].id
      for (const sc of p.scenes || []) if (!p.acts.some((a) => a.id === sc.actId)) sc.actId = first
    })
  }

  // The brief and the assets: any of name, logline, aspect, targetSeconds, look, cast, locations, props, step.
  update(id, patch) {
    const p = this.get(id)
    const oldOutfits = new Map((p.cast || []).map((c) => [first(c.as), String(c.outfit || '').trim()]))
    const oldAngles = new Map((p.locations || []).map((l) => [l.id, l.angles || []]))
    for (const k of ['name', 'logline', 'aspect', 'targetSeconds', 'projectType', 'episodeCount', 'episodeSeconds', 'productionLanguage', 'language', 'languages', 'look', 'craft', 'cast', 'locations', 'props', 'step', 'story']) if (patch[k] !== undefined) p[k] = patch[k]
    if (!['film', 'song', 'series'].includes(p.projectType || 'film')) throw new Error('Project type is film, song or series.')
    p.projectType ||= 'film'
    if (!(Number(p.targetSeconds) > 0)) throw new Error('Target duration must be greater than zero.')
    p.episodeCount = Math.max(1, Math.floor(Number(p.episodeCount) || 1))
    if (p.episodeSeconds != null && !(Number(p.episodeSeconds) > 0)) throw new Error('Episode duration must be greater than zero, or empty.')
    p.productionLanguage = String(p.productionLanguage || 'English').trim() || 'English'
    p.language = String(p.language || 'English').trim() || 'English'
    p.languages = [...new Set((Array.isArray(p.languages) ? p.languages : [p.language]).map((language) => String(language || '').trim()).filter(Boolean))]
    if (!p.languages.includes(p.language)) p.languages.unshift(p.language)
    // the film's own models and speed (GitHub #34): picture: a picture family id or 'auto'; speed: a preset or null
    if (patch.settings !== undefined) {
      const s = { ...(p.settings || {}), ...(patch.settings || {}) }
      if (s.speed != null && !isSpeed(s.speed)) throw new Error(`speed must be one of ${SPEED_IDS.join(', ')}, or null for each shot's own.`)
      if (s.video != null && !['h3', 'ltx'].includes(s.video)) throw new Error('video must be h3 or ltx.')
      p.settings = { picture: typeof s.picture === 'string' && s.picture ? s.picture : 'auto', speed: s.speed || null, video: s.video || 'h3' }
    }
    if (!ASPECTS[p.aspect]) throw new Error(`aspect must be ${Object.keys(ASPECTS).join(', ')}.`)
    if (!STEPS.includes(p.step || 'idea')) throw new Error(`step must be ${STEPS.join(', ')}.`)
    // a place keeps its drawn angles when the new list doesn't give them
    p.locations = (p.locations || []).map((l) => ({ id: l.id || id6(), name: l.name || 'Location', description: l.description || '', prompt: l.prompt || '', pictures: l.pictures || [], angles: l.angles || oldAngles.get(l.id) || [] }))
    // outfit: what they wear in this film, in every sketch and shot of them (GitHub #37)
    p.cast = (p.cast || []).map((c) => ({ ...(c.id ? { id: c.id } : {}), ...(c.characterId ? { characterId: c.characterId, as: c.as, face: c.face || null } : { as: c.as, characterId: null, description: c.description || '', face: c.face || null }), ...(String(c.outfit || '').trim() ? { outfit: String(c.outfit).trim() } : {}), ...(String(c.voiceNote || '').trim() ? { voiceNote: String(c.voiceNote).trim() } : {}) }))
    p.props = (p.props || []).map((l) => ({ id: l.id || id6(), name: l.name || 'Prop', description: l.description || '', pictures: l.pictures || [] }))
    // a changed outfit: their sketches redraw, and their shot prompts were written for the old clothes
    const changed = p.cast.filter((c) => (oldOutfits.get(first(c.as)) || '') !== (c.outfit || '')).map((c) => first(c.as))
    if (changed.length) this.markOutfitShots(p, changed)
    return this.write(p)
  }
  // Shots that show or hear these people (first names): their sketches marked to redraw, their prompts to write again.
  markOutfitShots(p, names) {
    const presetNames = (c) => [c.as, this.character(c.characterId)?.name].filter(Boolean).map(first)
    const all = new Set(p.cast.filter((c) => names.includes(first(c.as))).flatMap(presetNames))
    for (const sc of p.scenes || [])
      for (const sh of sc.shots || [])
        if ([sh.speaker, ...(sh.characters || []), this.character(sh.character)?.name].some((n) => n && all.has(first(n)))) {
          if (sh.sketch || sh.sketchSet) sh.sketchStale = true
          if (sh.prompt) sh.outfitStale = true
        }
  }
  // The shots written before an outfit changed (outfitStale), written again with it. Returns how many.
  // Also the shots written for the other video model (a film switched between H3 and LTX 2.5).
  async rewriteOutfitShots(id) {
    const p = this.get(id)
    const todo = p.scenes.flatMap((sc) => sc.shots.filter((sh) => sh.outfitStale || this.writtenForOther(p, sh)).map((sh) => [sc.id, sh.id]))
    const cpu = await this.studio().gpuBusy().catch(() => false)
    let n = 0
    for (const [sid, shid] of todo) if (await this.writeShotPrompt(id, sid, shid, { cpu }).then(() => true, () => false)) n++
    return { rewritten: n, of: todo.length }
  }

  // A shot whose prompt was written for the other video model: H3 reads sections and tags, LTX one paragraph.
  writtenForOther(p, sh) {
    return !!String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== videoOf(p)
  }

  // ---------- outfits (GitHub #37) ----------
  // Everyone in the film (who speaks, plus the cast), as names.
  roles(p) {
    const speakers = [...new Set((p.scenes || []).flatMap((s) => (s.elements || []).filter((e) => e.type === 'dialogue').map((e) => e.who)))]
    return [...speakers, ...(p.cast || []).filter((c) => !speakers.some((s) => first(s) === first(c.as))).map((c) => c.as)].filter(Boolean)
  }
  // The writer, as the film's costume designer, gives everyone one outfit for the film from the script, so the same
  // clothes are drawn in every sketch and filmed in every shot. Fills only empty outfits unless redo.
  async writeOutfits(id, { redo = false, cpu } = {}) {
    let p = this.get(id)
    const roles = this.roles(p)
    const want = roles.filter((r) => redo || !this.outfitOf(p, r))
    if (!want.length) return { written: 0, outfits: [] }
    const who = roles.map((r) => {
      const c = p.cast.find((x) => first(x.as) === first(r))
      const ch = c?.characterId ? this.character(c.characterId) : null
      return `- ${r}${ch ? ` (played by ${ch.name}${ch.description ? `: ${ch.description}` : ''})` : c?.description ? `: ${c.description}` : ''}${this.outfitOf(p, r) && !want.includes(r) ? ` (already wears: ${this.outfitOf(p, r)})` : ''}`
    })
    const script = (p.scenes || []).map((s) => `${s.heading || s.location || ''}\n${sceneText(s)}`).join('\n\n').slice(0, 14000)
    const system = `You are a film's costume designer. For each person listed, write what they wear in this film in one line: the specific garments, their colours and materials, and anything they always carry or wear (glasses, a watch, a bag), from the script and what's known about them, so an AI video model draws exactly the same clothes in every shot. Concrete and visual, 8 to 24 words, no brand names, no other people's names, nothing about their face or body. Fit the story, the place, the weather and the time. If their clothes change during the script, describe what they wear first.`
    const user = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, lookWords(p.look) ? `Look: ${lookWords(p.look)}` : '', `People (write an outfit for: ${want.join(', ')}):`, ...who, '', `Script:\n${script}`].filter(Boolean).join('\n')
    const schema = { type: 'object', properties: { people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', maxLength: 60 }, outfit: { type: 'string', maxLength: 240 } }, required: ['name', 'outfit'] } } }, required: ['people'] }
    const out = await askWriter(this.writer(), { system, user, schema, cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)), temperature: 0.4 })
    const got = new Map((out?.people || []).filter((x) => String(x?.outfit || '').trim()).map((x) => [first(x.name), String(x.outfit).trim().replace(/\s+/g, ' ')]))
    const written = []
    p = this.get(id)
    const cast = [...p.cast]
    for (const r of want) {
      const o = got.get(first(r))
      if (!o) continue
      const i = cast.findIndex((c) => first(c.as) === first(r))
      if (i >= 0) cast[i] = { ...cast[i], outfit: o }
      else cast.push({ as: r, characterId: null, description: '', face: null, outfit: o })
      written.push({ name: r, outfit: o })
    }
    if (written.length) this.update(id, { cast })
    return { written: written.length, outfits: written }
  }


  // ---------- the written details beyond shots ----------
  // Hermes writes a visual description for every cast member who doesn't have one (the made-up people no preset
  // plays), in one call — the "character prompt" shown in Cast and fed into every shot of them.
  async writeCastPrompts(id, { redo = false, cpu } = {}) {
    let p = this.get(id)
    const want = p.cast.filter((c) => (redo || !String(c.description || '').trim()) && !c.characterId).map((c) => c.as)
    if (!want.length) return { written: 0 }
    const script = (p.scenes || []).map((s) => `${s.heading || s.location || ''}\n${sceneText(s)}`).join('\n\n').slice(0, 12000)
    const system = `You are a film's casting director writing a visual character sheet for an AI video model. For each person listed, describe how they LOOK in one or two concrete sentences: apparent age, build, face, hair, and the overall impression of their clothes (the exact outfit is handled separately). Stay consistent with the script: who they are, where they are, the weather and the time. No backstory, no other people's names.`
    const user = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, `People (describe: ${want.join(', ')}):`, '', `Script:\n${script}`].filter(Boolean).join('\n')
    const schema = { type: 'object', properties: { people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', maxLength: 60 }, description: { type: 'string', maxLength: 300 } }, required: ['name', 'description'] } } }, required: ['people'] }
    const out = await askWriter(this.writer(), { system, user, schema, cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)), temperature: 0.5 })
    const got = new Map((out?.people || []).filter((x) => String(x?.description || '').trim()).map((x) => [first(x.name), String(x.description).trim().replace(/\s+/g, ' ')]))
    p = this.get(id)
    const cast = p.cast.map((c) => {
      const d = got.get(first(c.as))
      return d && !c.characterId ? { ...c, description: d } : c
    })
    const written = [...got.keys()].length
    if (written) this.update(id, { cast })
    return { written }
  }

  // Hermes writes an establishing-shot prompt for every place that doesn't have one, in one call: the wide
  // "where we are" shot a film opens a location on. Stored on the location; addEstablishingShots() uses it.
  async writeEnvironmentPrompts(id, { redo = false, cpu } = {}) {
    let p = this.get(id)
    const want = (p.locations || []).filter((l) => redo || !String(l.prompt || '').trim())
    if (!want.length) return { written: 0 }
    const script = (p.scenes || []).map((s) => `${s.heading || s.location || ''}\n${sceneText(s)}`).join('\n\n').slice(0, 12000)
    const system = `You write establishing shots for an AI video model: one 5-second wide shot that shows a place and its mood, in the exact prompt format below. integrated_multimodal_description: starts with [Shot 1] Live-action, cinematic, then the wide framing, the place and what's in it, the light, the weather and time of day, and one slow camera move. Then a blank line and overall_soundscape: with the place's own sounds. No people unless the script insists. Keep it under 120 words.\nExample:\nintegrated_multimodal_description:\n[Shot 1] Live-action, cinematic. Wide shot of a small stone lighthouse keeper's room at night: round rain-streaked windows, a brass lamp on a wooden desk, charts pinned to the curved wall, the beam sweeping past outside. Warm amber lamplight against cool blue darkness. The camera pushes in very slowly.\n\noverall_soundscape:\nSteady rain on glass, distant waves, the lamp's soft mechanical turn.`
    const user = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, lookWords(p.look) ? `Look: ${lookWords(p.look)}` : '', `Places (write one establishing shot for: ${want.map((l) => l.name).join(', ')}):`, ...want.map((l) => `- ${l.name}${l.description ? `: ${l.description}` : ''}`), '', `Script:\n${script}`].filter(Boolean).join('\n')
    const schema = { type: 'object', properties: { places: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', maxLength: 80 }, prompt: { type: 'string', maxLength: 1200 } }, required: ['name', 'prompt'] } } }, required: ['places'] }
    const out = await askWriter(this.writer(), { system, user, schema, cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)), temperature: 0.5 })
    const got = new Map((out?.places || []).filter((x) => String(x?.prompt || '').trim()).map((x) => [String(x.name).trim().toLowerCase(), String(x.prompt).trim()]))
    // the writer's name for a place can differ a little ("The Kitchen Table"); match loosely
    const pick = (name) => {
      const n = String(name || '').trim().toLowerCase()
      return got.get(n) || [...got.entries()].find(([k]) => (k.length > 3 && n.includes(k)) || (n.length > 3 && k.includes(n)))?.[1]
    }
    p = this.get(id)
    let written = 0
    const locations = (p.locations || []).map((l) => {
      const pr = pick(l.name)
      if (!pr) return l
      written++
      return { ...l, prompt: pr }
    })
    if (written) this.update(id, { locations })
    return { written }
  }

  // Puts each place's written establishing shot at the head of the scenes set there that lack one. Run
  // writeEnvironmentPrompts first; idempotent (a scene with an established shot is left alone).
  addEstablishingShots(id) {
    const p = this.get(id)
    const locs = new Map((p.locations || []).filter((l) => String(l.prompt || '').trim()).map((l) => [String(l.name || '').trim().toLowerCase(), l]))
    let added = 0
    const scenes = (p.scenes || []).map((sc) => {
      if ((sc.shots || []).some((s) => s.established)) return sc
      const loc = locs.get(String(sc.location || '').trim().toLowerCase())
      if (!loc) return sc
      const shot = {
        id: id6(),
        action: `Wide establishing shot of ${loc.name}${loc.description ? `: ${String(loc.description).replace(/[.\s]+$/, '')}` : ''}.`,
        staging: '',
        camera: 'Wide, slow push in',
        ends: '',
        characters: [],
        speaker: '',
        line: '',
        seconds: 5,
        prompt: loc.prompt,
        promptFor: 'h3',
        established: true,
        projectId: null,
        voiceLine: null
      }
      added++
      return { ...sc, shots: [shot, ...(sc.shots || [])] }
    })
    if (added) this.write({ ...p, scenes })
    return { added }
  }

  // ---------- script ----------
  // New script text: scenes are re-read from it. Scenes that already have shots keep them when their heading
  // is unchanged, so editing one scene doesn't throw away the others.
  setScript(id, text) {
    const p = this.get(id)
    return this.write(Object.assign(p, this.parsed(p, text)))
  }
  parsed(p, text) {
    const s = parseScript(text)
    const old = new Map((p.scenes || []).map((x) => [x.heading, x]))
    const scenes = s.scenes.map((sc) => {
      const prev = old.get(sc.heading)
      const same = prev && JSON.stringify(prev.elements) === JSON.stringify(sc.elements)
      return { id: prev?.id || id6(), heading: sc.heading, location: sc.location, time: sc.time, elements: sc.elements, shots: same ? prev.shots : [], stale: !!prev && !same && prev.shots.length > 0, actId: prev?.actId || p.acts?.[0]?.id }
    })
    // the cast: any speaker who matches a character preset joins it, and so does a preset named in the action
    const presets = this.studio().characters()
    const cast = [...(p.cast || [])]
    const firstName = (n) => n.split(/\s+/)[0].toLowerCase()
    for (const who of s.speakers) {
      const c = presets.find((x) => firstName(x.name) === firstName(who))
      if (c && !cast.some((x) => x.characterId === c.id)) cast.push({ characterId: c.id, as: who })
    }
    const action = s.scenes.flatMap((sc) => sc.elements.filter((e) => e.type === 'action').map((e) => e.text)).join('\n')
    // (only for a first script, so someone taken out of the cast stays out when the script is edited)
    for (const c of (p.scenes || []).length ? [] : presets) {
      const name = c.name.split(/\s+/)[0]
      if (name.length > 1 && !cast.some((x) => x.characterId === c.id) && new RegExp(`\\b${name.replace(/[^\w]/g, '')}\\b`).test(action)) cast.push({ characterId: c.id, as: name })
    }
    // locations from the headings
    const locations = [...(p.locations || [])]
    for (const sc of scenes) if (sc.location && !locations.some((l) => l.name.toLowerCase() === sc.location.toLowerCase())) locations.push({ id: id6(), name: sc.location, description: '', pictures: [] })
    return { script: { text, updatedAt: now() }, scenes, cast, locations, ...(s.title && (!p.name || p.name === 'Untitled film') ? { name: s.title } : {}) }
  }

  // A first draft of the script from the idea (the logline, or idea), the cast and the target length, by the
  // local writer. It replaces the script, so the page asks before writing over one.
  async writeScript(id, opts = {}) {
    if (this.writing.has(id)) throw new Error('The script is already being written.')
    this.writing.add(id)
    this.onChange(id)
    try {
      return await this.draftScript(id, opts)
    } finally {
      this.writing.delete(id)
      this.onChange(id)
    }
  }
  async draftScript(id, { idea } = {}) {
    const p = this.get(id)
    const brief = String(idea || p.logline || '').trim()
    if (!brief) throw new Error('Say what the film is about first.')
    const castNames = p.cast.map((c) => this.character(c.characterId)?.name || c.as).filter(Boolean)
    const beats = Math.max(3, Math.round(p.targetSeconds / 4))
    const user = [
      `Idea: ${brief}`,
      p.name && p.name !== 'Untitled film' ? `Title: ${p.name}` : '',
      castNames.length ? `Cast: ${castNames.join(', ')}` : '',
      `Beats: exactly ${beats} in all, for about ${p.targetSeconds} seconds of film.`,
      lookWords(p.look) ? `Look: ${lookWords(p.look)}` : ''
    ]
      .filter(Boolean)
      .join('\n')
    const out = await askWriter(this.writer(), { system: SCRIPT_RULES, user, schema: scriptSchema(beats), cpu: await this.studio().gpuBusy().catch(() => false), temperature: 0.6 })
    if (p.name && p.name !== 'Untitled film') out.title = ''
    const q = this.setScript(id, scriptText(out))
    // the writer's one line on each place fills a place the person hasn't described yet
    const looks = new Map((out.scenes || []).filter((s) => s.place && s.looks?.trim()).map((s) => [String(s.place).trim().toLowerCase(), s.looks.trim()]))
    if (!q.locations.some((l) => !l.description && looks.has(l.name.toLowerCase()))) return q
    return this.write({ ...q, locations: q.locations.map((l) => (l.description ? l : { ...l, description: looks.get(l.name.toLowerCase()) || '' })) })
  }

  // ---------- breakdown ----------
  // Breaks every scene without shots (or all of them, with redo) into shots and writes each shot's H3 prompt.
  // Runs in the background; progress is in production.breakdown. Returns at once.
  breakDown(id, { redo = false, sceneIds = null, sketch = false } = {}) {
    if (this.running.has(id)) throw new Error('This project is already being broken down.')
    const p = this.get(id)
    if (!p.scenes.length) throw new Error('Add the script first.')
    const todo = p.scenes.filter((s) => (sceneIds ? sceneIds.includes(s.id) : redo || !s.shots.length || s.stale)).map((s) => s.id)
    if (!todo.length) throw new Error('Every scene already has shots. Pass redo to break them down again.')
    p.breakdown = { state: 'running', scenes: todo.length, scenesDone: 0, shots: 0, shotsDone: 0, error: null, at: now() }
    this.write(p)
    this.onChange(id)
    const run = this.runBreakdown(id, todo, { sketch })
      // a project deleted mid-run is gone: the run stops at its next read, and there is no file left to
      // write the error note to — patching here would throw "No project" as an unhandled rejection
      .catch((err) => fs.existsSync(this.file(id)) && this.patch(id, (q) => (q.breakdown = { ...q.breakdown, state: 'error', error: err.message })))
      .finally(() => this.running.delete(id))
    this.running.set(id, run)
    return this.get(id)
  }
  patch(id, fn) {
    const p = this.get(id)
    fn(p)
    this.write(p)
    this.onChange(id)
    return p
  }
  operate(id, operation) {
    const p = this.get(id)
    if (operation?.expectedRevision !== undefined && Number(operation.expectedRevision) !== Number(p.revision || 1)) throw writeConflict('story', id, operation.expectedRevision, p.revision || 1)
    applyStoryOperation(p, operation)
    this.write(p)
    this.onChange(id)
    return p
  }
  // With sketch, the new shots' storyboard stills are queued before the breakdown counts as done.
  async runBreakdown(id, sceneIds, { sketch = false } = {}) {
    const cpu = await this.studio().gpuBusy().catch(() => false)
    // everyone gets an outfit before the first prompt is written (one the person typed is kept)
    await this.writeOutfits(id, { cpu }).catch(() => null)
    // then the written details: a visual description for every cast member without one, and an
    // establishing-shot prompt for every place without one (failures don't stop the breakdown)
    await this.writeCastPrompts(id, { cpu }).catch(() => null)
    await this.writeEnvironmentPrompts(id, { cpu }).catch(() => null)
    for (const sid of sceneIds) {
      const p = this.get(id)
      const sc = p.scenes.find((s) => s.id === sid)
      if (!sc) continue
      const { shots, sceneNo, cut, added } = await this.planSceneBlock(p, sc, { cpu })
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sid)
        if (t) Object.assign(t, { shots, stale: false })
        q.breakdown.scenesDone++
        q.breakdown.shots += shots.length
        if (cut) q.breakdown.cutScenes = [...(q.breakdown.cutScenes || []), sceneNo]
        if (added) q.breakdown.restoredLines = (q.breakdown.restoredLines || 0) + added
      })
      // a shot whose prompt can't be written is left to write again from its drawer; the rest carry on
      for (const sh of shots) {
        const failed = await this.writeShotPrompt(id, sid, sh.id, { cpu }).then(
          () => false,
          () => true
        )
        this.patch(id, (q) => {
          q.breakdown.shotsDone++
          if (failed) q.breakdown.promptErrors = (q.breakdown.promptErrors || 0) + 1
        })
      }
    }
    const sketchError = sketch ? await this.sketch(id).then(() => null, (err) => err.message) : null
    this.patch(id, (q) => (q.breakdown = { ...q.breakdown, state: 'done', sketchError, at: now() }))
  }

  // Plan one scene's shots with the writer, exactly as Break it down plans them, but without
  // touching the production: the shots come back for review and the caller decides what to
  // keep (Weft and other MCP agents plan scene by scene this way; a person edits then saves).
  async planScene(id, sceneId, { cpu } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    if (!sc) throw new Error('No such scene.')
    const busy = cpu ?? (await this.studio().gpuBusy().catch(() => false))
    return this.planSceneBlock(p, sc, { cpu: busy })
  }

  // The writer call behind one scene's shots, shared by the breakdown and planScene.
  // Returns the shot objects the breakdown would store, ready to review or patch in.
  async planSceneBlock(p, sc, { cpu }) {
    const castNames = p.cast.map((c) => this.character(c.characterId)?.name).filter(Boolean)
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    // the scene's share of the film's length, by how much script it has
    const size = (s) => sceneText(s).length
    const share = Math.max(6, Math.round((p.targetSeconds * size(sc)) / Math.max(1, p.scenes.reduce((n, s) => n + size(s), 0))))
    const head = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, castNames.length ? `Cast: ${castNames.join(', ')}` : '', loc?.description ? `${loc.name}: ${loc.description}` : '', lookWords(p.look) ? `Look: ${lookWords(p.look)}` : '']
    // a coverage plan (Slate's): exactly its shots, in its order, each named by its slot
    const plan = sc.coverage?.shots?.length ? sc.coverage : null
    const people = [...new Set(p.cast.map((c) => this.character(c.characterId)?.name?.split(/\s+/)[0] || c.as).filter(Boolean))]
    // A long scene (a 5-minute film can be one scene of several minutes) is planned in parts of about a minute,
    // each carrying on from where the last ended, and each answer may hold only as many shots as its seconds
    // allow, so a small local writer can't loop until it's cut off. An answer cut off anyway keeps the shots it
    // finished, and the board says so (GitHub #27). A coverage plan is planned whole.
    const parts = plan ? [{ text: sceneText(sc), seconds: share }] : sceneParts(sc, share)
    const out = { shots: [], _cut: false }
    for (const [k, part] of parts.entries()) {
      const where = parts.length > 1 ? [`This is part ${k + 1} of ${parts.length} of the scene: plan the shots for this part only.`, out.shots.length ? `It opens as the previous part ended: ${out.shots[out.shots.length - 1].ends || out.shots[out.shots.length - 1].action}` : ''] : []
      const user = [...head, ...where, `Seconds for this ${parts.length > 1 ? 'part' : 'scene'}: about ${part.seconds} (${Math.max(1, Math.round(part.seconds / 6))} shots or so).`, `Scene:\n${part.text}`].filter(Boolean).join('\n')
      const schema = plan ? SHOT_SCHEMA : shotSchemaFor(part.seconds)
      const long = part.seconds > 60
      const got = await askWriter(this.writer(), { system: plan ? `${SHOT_RULES}\n\n${coverageRules(plan, { people })}` : SHOT_RULES, user, schema, cpu, ctx: long ? 24576 : 16384, maxTokens: long ? 14000 : 8000, salvage: true })
      const planned = (got.shots || []).filter((s) => s && String(s.action || '').trim())
      // every line of the part's script in a shot (a coverage plan keeps its own slots)
      const kept = plan ? { shots: planned, added: 0 } : keepLines(planned, part.elements)
      out.shots.push(...kept.shots)
      out.added = (out.added || 0) + kept.added
      if (got._cut) out._cut = true
    }
    if (plan) out.shots = out.shots.slice(0, plan.shots.length)
    const sceneNo = p.scenes.findIndex((s) => s.id === sc.id) + 1
    if (!out.shots.length) throw new Error(`The writer gave no shots for scene ${sceneNo}. Try again, or pick another writer in Settings → Prompt writer.`)
    const seenEnds = new Set()
    for (const s of out.shots) {
      const e = String(s.ends || '').trim().toLowerCase().replace(/\s+/g, ' ')
      if (e && seenEnds.has(e)) s.ends = ''
      else if (e) seenEnds.add(e)
    }
    const shots = (out.shots || []).map((s, k) => ({
      id: id6(),
      action: String(s.action || '').trim(),
      staging: String(s.staging || '').trim(),
      camera: String(s.camera || '').trim(),
      ends: String(s.ends || '').trim(),
      characters: (s.characters || []).map(String),
      // the writer sometimes copies a cue's "(to herself)" or "(V.O.)" into the name
      speaker: String(s.speaker || '').replace(/\s*\(.*?\)\s*/g, ' ').trim(),
      line: String(s.line || '').trim(),
      seconds: Math.min(10, Math.max(3, Math.round(Number(s.seconds) || 5))),
      prompt: '',
      character: this.mainCharacter(p, s),
      projectId: null,
      voiceLine: null,
      intent: cleanIntent(s.intent),
      ...(plan?.shots[k] ? { slot: plan.shots[k].slot } : {})
    }))
    return { shots, sceneNo, cut: out._cut, added: out.added || 0 }
  }

  character(cid) {
    return this.studio().characters().find((c) => c.id === cid) || null
  }
  // The people on screen in a shot who have a face picture: the shot's own character first, then anyone else it
  // names who is in the cast, then made-up people with a face (three at most: a shot of a man, his dog and a bird
  // drew the man from nothing with two), as [{ ch, face, made }].
  onScreen(p, sh) {
    const names = [...(sh.speaker ? [sh.speaker] : []), ...(sh.characters || [])]
    const ids = [sh.character, ...names.map((n) => p.cast.find((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n)))?.characterId)]
    const presets = [...new Set(ids.filter((x) => x && x !== 'none'))].map((cid) => ({ ch: this.character(cid), face: this.facePicture(this.character(cid)), made: false })).filter((x) => x.ch && x.face)
    const made = [...new Map(names.map((n) => this.madeUp(p, n)).filter((c) => c?.face && fs.existsSync(c.face)).map((c) => [first(c.as), c])).values()]
      .filter((c) => !presets.some((x) => first(x.ch.name) === first(c.as)))
      .map((c) => ({ ch: { id: `made:${first(c.as)}`, name: nameCase(c.as) }, face: c.face, made: true }))
    return [...presets, ...made].slice(0, 3)
  }
  // A made-up person's cast entry (someone no character preset plays), or null.
  madeUp(p, name) {
    return (p.cast || []).find((c) => !c.characterId && first(c.as) === first(name)) || null
  }
  // A film shot's preview settings: the film's speed preset (Create's presets), else the app's default (the saved
  // first-render size, else 0.4 MP).
  speedFor(p) {
    return isSpeed(p?.settings?.speed) ? { speed: p.settings.speed } : {}
  }
  // What someone wears in this film (their cast entry's outfit, found by role or by the preset's name), or ''.
  outfitOf(p, name) {
    if (!name) return ''
    const c = (p.cast || []).find((x) => first(x.as) === first(name) || (x.characterId && first(this.character(x.characterId)?.name) === first(name)))
    return String(c?.outfit || '').trim()
  }
  // [name, outfit] for each named person who has one, without repeats.
  outfitsFor(p, names) {
    const seen = new Set()
    return names.filter(Boolean).map((n) => [n, this.outfitOf(p, n)]).filter(([n, o]) => o && !seen.has(first(n)) && seen.add(first(n)))
  }
  // Everyone a set of shots shows or hears who no character preset plays: the people to draw faces for.
  madeUpRoles(p, shots) {
    const presets = this.studio().characters()
    const played = (n) => p.cast.some((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n))) || presets.some((c) => first(c.name) === first(n))
    const roles = new Map()
    for (const sh of shots) for (const n of [sh.speaker, ...(sh.characters || [])]) if (n && first(n).length > 1 && !played(n) && !roles.has(first(n))) roles.set(first(n), n)
    return [...roles.values()]
  }
  // A character's face picture: its own, else the ready-made catalogue's.
  facePicture(ch) {
    if (!ch) return null
    const own = ch.picture && fs.existsSync(ch.picture) ? ch.picture : null
    const ready = own ? null : this.catalog()?.entries?.().find((c) => c.id === ch.id)
    const file = own || (ready?.picture ? path.join(this.catalog().dir, ready.picture) : null)
    return file && fs.existsSync(file) ? file : null
  }
  // The shot's character preset: the speaker's, else the first person on screen who is in the cast.
  mainCharacter(p, s) {
    const match = (name) => p.cast.find((c) => {
      const ch = this.character(c.characterId)
      const first = (x) => String(x || '').split(/\s+/)[0].toLowerCase()
      return ch && (first(ch.name) === first(name) || first(c.as) === first(name))
    })
    const c = match(s.speaker) || (s.characters || []).map(match).find(Boolean)
    return c?.characterId || 'none'
  }

  // The shot in plain words, exactly as the writer gets it: location, continuity, looks, outfits, action,
  // staging, camera, the line and the look. Create's "What happens" box shows these same words (createRequest),
  // so a film shot opened there is 100% prefilled.
  shotIdea(p, sc, sh) {
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    const others = sh.characters.filter((n) => n.split(/\s+/)[0].toLowerCase() !== (this.character(sh.character)?.name || '').split(/\s+/)[0].toLowerCase())
    const before = sc.shots[sc.shots.findIndex((s) => s.id === sh.id) - 1]
    const dot = (t) => String(t).trim().replace(/[.\s]+$/, '') + '.'
    // a made-up person's looks go in every shot of them, so the words agree with their drawn face
    const looks = [...new Set([sh.speaker, ...sh.characters].filter(Boolean))].map((n) => this.madeUp(p, n)).filter((c) => c?.description)
    return [
      loc ? `${loc.name}${sc.time ? `, ${sc.time.toLowerCase()}` : ''}${loc.description ? `: ${loc.description}` : ''}.` : sc.heading,
      sh.continues && before ? 'This carries straight on from the previous shot as one unbroken take: no cut, the same camera.' : '',
      before?.ends ? `It opens as the previous shot ended: ${dot(before.ends)}` : '',
      looks.length ? looks.map((c) => `${c.as}: ${dot(c.description)}`).join(' ') : '',
      // what each person wears, the same in every shot of the film (the clothes changed from shot to shot, GitHub #37)
      ...this.outfitsFor(p, [sh.speaker, ...sh.characters, this.character(sh.character)?.name]).map(([n, o]) => `${n} wears ${o.replace(/[.\s]+$/, '')}, exactly the same as in every other shot.`),
      sh.action,
      sh.staging ? `Staging: ${dot(sh.staging)}` : '',
      sh.camera ? `Camera: ${sh.camera}.` : '',
      sh.ends ? `It ends with: ${dot(sh.ends)}` : '',
      others.length ? `Also in the shot: ${others.join(', ')}.` : '',
      sh.line ? `${sh.speaker || 'They'} says exactly these words: "${sh.line}"` : 'No one speaks.',
      lookWords(p.look) ? `Look: ${lookWords(p.look).replace(/[.\s]+$/, '')}.` : '',
      'It is one continuous take with no cuts: write a single [Shot 1].'
    ]
      .filter(Boolean)
      .join(' ')
  }

  // One shot's H3 prompt from its description, by the local writer (with the shot's character).
  async writeShotPrompt(id, sceneId, shotId, { cpu } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    const idea = this.shotIdea(p, sc, sh)
    const ch = this.character(sh.character)
    const w = this.writer()
    // an LTX 2.5 film: one plain paragraph in LTX's style, opening on the shot's sketch when it has one (ltx.js)
    if (videoOf(p) === LTX) {
      const sketch = sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
      const said = await writeLtx({ writer: w, idea: idea.replace(' It is one continuous take with no cuts: write a single [Shot 1].', ' It is one continuous take with no cuts.'), mode: sketch ? 'frames' : 'text', seconds: sh.seconds, frames: sketch ? [sketch] : [], cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)) })
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
        if (t) (remember(t, 'written again'), (t.prompt = said), (t.promptFor = LTX), delete t.outfitStale)
      })
      return said
    }
    if (isStoryBuilderFilm(p)) {
      const seconds = sh.voiceLine ? Math.min(15, Math.max(sh.seconds, Math.ceil(sh.voiceLine.duration + 0.5))) : sh.seconds
      const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
      const sketch = sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
      const guide = sh.guidance && fs.existsSync(sh.guidance) ? sh.guidance : null
      const timelineBeats = buildTimelineBeats(sh, { defaultSeconds: seconds })
      const contract = normalizeContractFields(sh)
      let validBeats = timelineBeats
      try {
        validBeats = cleanBeats(timelineBeats, seconds, { motionStyle: contract.motion_style })
      } catch {
        validBeats = timelineBeats.filter((b) => Number(b.to) - Number(b.from) >= 0.5)
      }
      const refs = collectStoryBuilderReferences({
        film: p,
        scene: sc,
        shot: sh,
        beats: validBeats,
        sketch,
        room: placePicture(loc, sh),
        location: loc,
        video: guide,
        videoKind: guide ? 'guidance' : null,
        characterOf: (cid) => this.character(cid),
        facePictureOf: (c) => this.facePicture(c)
      })
      const refMode = refs.media.length > 0 ? 'reference' : sketch ? 'frames' : 'text'
      const refMedia = refs.media.map(({ kind, file, roleHint }) => ({ kind, file, ...(roleHint ? { roleHint } : {}) }))
      const detailedIdea = buildStoryBuilderWriterIdea({ baseIdea: idea, refs, beats: validBeats, shot: sh })
      const busy = cpu ?? (await this.studio().gpuBusy().catch(() => false))
      const written = isHarness(w.engine)
        ? await writeHarness({ engine: w.engine, model: w.model, idea: detailedIdea, mode: refMode, seconds, character: ch, media: refMedia, beats: validBeats })
        : await writeLocal({ idea: detailedIdea, mode: refMode, seconds, character: ch, media: refMedia, beats: validBeats, model: this.model(), cpu: busy })
      const prompt = oneTake(withLine(written, ch && first(ch.name) === first(sh.speaker) ? '{char}' : sh.speaker, sh.line))
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
        if (t) (remember(t, 'written again'), (t.prompt = prompt), (t.promptFor = 'h3'), delete t.outfitStale)
      })
      return prompt
    }
    const written =
      isHarness(w.engine)
        ? await writeHarness({ engine: w.engine, model: w.model, idea, mode: 'text', seconds: sh.seconds, character: ch })
        : await writeLocal({ idea, mode: 'text', seconds: sh.seconds, character: ch, model: this.model(), cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)) })
    const prompt = oneTake(withLine(written, ch && first(ch.name) === first(sh.speaker) ? '{char}' : sh.speaker, sh.line))
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      if (t) (remember(t, 'written again'), (t.prompt = prompt), (t.promptFor = 'h3'), delete t.outfitStale)
    })
    return prompt
  }

  // ---------- film craft (filmcraft.js, after Sam Wasserman's Slate) ----------
  // A scene's coverage plan: { id, label, shots: [{ slot, size, angle, movement, intent, promptGuidance }] } from
  // Slate's list (the caller looks it up), or null for the planner's own choice. The scene's shots are planned again.
  setCoverage(id, sceneId, plan) {
    return this.patch(id, (p) => {
      const sc = p.scenes.find((s) => s.id === sceneId)
      if (!sc) throw new Error('No such scene.')
      sc.coverage = plan?.shots?.length ? { id: plan.id, label: plan.label, shots: plan.shots } : null
      if (sc.shots.length) sc.stale = true
    })
  }
  // The film's shot list: 'md' or 'csv'.
  shotList(id, format = 'md', { prompts } = {}) {
    const p = this.get(id)
    const q = { ...p, scenes: p.scenes.map((sc) => ({ ...sc, coverage: sc.coverage?.label || '' })) }
    return format === 'csv' ? shotListCsv(q, { prompts: prompts ?? true }) : shotListMarkdown(q, { prompts: !!prompts })
  }
  shotContext(p, sc, sh) {
    return { film: [p.name, p.logline].filter(Boolean).join('. '), scene: sc.heading || sc.location || '', look: lookWords(p.look), spec: [sh.slot, sh.camera, `${sh.seconds} s`].filter(Boolean).join(', ') }
  }
  // A director's note or one of Tighten, Enrich, Distill, Stronger shot, New angle on a shot's prompt, with the
  // person's writer. The old prompt goes into the shot's history (Undo). Returns { prompt, reply, missing }.
  async reworkShot(id, sceneId, shotId, { tool = 'note', note = '', keep = [] } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    const r = await rewritePrompt(this.writer(), { prompt: sh.prompt, tool, note, context: { ...this.shotContext(p, sc, sh), keep }, cpu: await this.studio().gpuBusy().catch(() => false) })
    this.setShotPrompt(id, sceneId, shotId, r.prompt, tool === 'note' ? `note: ${note.slice(0, 60)}` : tool)
    return r
  }
  async shotVariants(id, sceneId, shotId) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    return promptVariants(this.writer(), { prompt: sh.prompt, context: this.shotContext(p, sc, sh), cpu: await this.studio().gpuBusy().catch(() => false) })
  }
  // A new prompt for a shot, the old one kept in its history; why says what made it.
  setShotPrompt(id, sceneId, shotId, prompt, why = 'edited') {
    return this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      if (!t) throw new Error('No such shot.')
      if (String(prompt) === t.prompt) return
      remember(t, why)
      t.prompt = String(prompt)
    })
  }
  // Puts a prompt from the shot's history back (the current one goes into the history in its place).
  restoreShotPrompt(id, sceneId, shotId, index = 0) {
    return this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      const h = t?.history?.[index]
      if (!h) throw new Error('Nothing to go back to.')
      t.history.splice(index, 1)
      remember(t, 'before going back')
      t.prompt = h.prompt
    })
  }
  // A script supervisor's read of a scene's shots; kept on the scene as continuity { issues, at, writer }.
  async checkContinuity(id, sceneId) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    if (!sc) throw new Error('No such scene.')
    const i = p.scenes.indexOf(sc)
    const shots = sc.shots.map((sh, j) => ({ name: `${i + 1}.${j + 1}`, prompt: sh.prompt, action: sh.action, staging: sh.staging, ends: sh.ends }))
    // the shots' current sketches, as pictures (Claude Code and Codex see up to 12, the local writer 6)
    const sees = await writerSees(this.writer())
    const drawn = sees ? sc.shots.map((sh, j) => ({ shot: `${i + 1}.${j + 1}`, file: sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null })).filter((x) => x.file) : []
    const cap = isHarness(this.writer()?.engine) ? 12 : 6
    const sketches = []
    for (const x of drawn.slice(0, cap)) sketches.push({ shot: x.shot, data: await jpegOf({ file: x.file }) })
    const issues = await continuityCheck(this.writer(), { scene: sc.heading || sc.location || '', look: lookWords(p.look), shots, cpu: await this.studio().gpuBusy().catch(() => false), sketches })
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)
      if (t) t.continuity = { issues, at: now(), writer: this.writer()?.engine || 'local', sketches: sketches.length, sketchesDrawn: drawn.length }
    })
    return issues
  }

  // The grammar read (grammar.js): the deterministic checks always, the writer's advice when asked (it
  // costs a writer call). Kept on the scene as grammar { findings, intentional, at, writer? }.
  async checkGrammar(id, sceneId, { advice = true } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    if (!sc) throw new Error('No such scene.')
    const i = p.scenes.indexOf(sc)
    const shots = sc.shots.map((sh, j) => ({
      name: `${i + 1}.${j + 1}`,
      seconds: sh.seconds,
      prompt: sh.prompt,
      action: sh.action,
      staging: sh.staging,
      ends: sh.ends,
      stage: sh.stage,
      beats: sh.beats,
      intent: sh.intent,
      overrides: sh.overrides
    }))
    const det = grammarCheck({ heading: sc.heading || sc.location || '', shots })
    let findings = det.findings
    let writer = null
    if (advice && shots.filter((s) => String(s.prompt || s.action || '').trim()).length >= 2) {
      writer = this.writer()?.engine || 'local'
      const overrides = Object.fromEntries([...det.intentional, ...(sc.grammar?.intentional || [])].map((f) => [f.code, f.note || 'intentional']))
      const advised = await grammarAdvise(this.writer(), {
        scene: sc.heading || sc.location || '',
        look: lookWords(p.look),
        shots,
        overrides,
        cpu: await this.studio().gpuBusy().catch(() => false)
      })
      findings = [...findings, ...advised]
    }
    const out = { findings, intentional: det.intentional, at: now(), writer }
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)
      if (t) t.grammar = out
    })
    return out
  }

  // Mark a grammar finding intentional on every shot it names (or, with empty names, take the mark back
  // scene-wide); returns the fresh deterministic read so the window can show it without another writer call.
  grammarOverride(id, sceneId, code, names = [], note = '') {
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)
      if (!t) return
      const i = q.scenes.indexOf(t)
      t.shots.forEach((sh, j) => {
        const name = `${i + 1}.${j + 1}`
        if (names.includes(name)) sh.overrides = { ...(sh.overrides || {}), [code]: note || 'intentional' }
        else if (sh.overrides && code in sh.overrides) {
          const rest = { ...sh.overrides }
          delete rest[code]
          sh.overrides = rest
        }
      })
    })
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const i = p.scenes.indexOf(sc)
    return grammarCheck({
      heading: sc.heading || sc.location || '',
      shots: sc.shots.map((sh, j) => ({ name: `${i + 1}.${j + 1}`, seconds: sh.seconds, prompt: sh.prompt, action: sh.action, staging: sh.staging, ends: sh.ends, stage: sh.stage, beats: sh.beats, intent: sh.intent, overrides: sh.overrides }))
    })
  }

  // The planning assistant (planner.js) for one shot: the brief goes to the writer with the shot's current
  // contract (and prompt) as fixed ground; the proposal comes back as a diff for the director to approve,
  // then editShot applies it (beats, motion_style, intent, locks are whitelisted there). ask is injectable.
  async planShotContract(id, sceneId, shotId, { brief, locked = [], ask } = {}) {
    const { sh } = this.find(this.get(id), shotId)
    if (!sh) throw new Error('No such shot.')
    const current = { beats: sh.beats || [], motion_style: sh.motion_style || null, intent: sh.intent || null, locks: sh.locks || null }
    return planContract(
      this.writer(),
      { brief, seconds: sh.seconds, prompt: sh.prompt, current, locked, cpu: await this.studio().gpuBusy().catch(() => false) },
      ask ? { ask } : {}
    )
  }

  // ---------- previz ----------
  // The Prev step: which shots need a cheap draft — a prompt, not cut, and no usable takes nor any on the way.
  // Shots that failed are wanted again (a retry); shots already rendering are left alone.
  previzWanted(p, sceneId = null) {
    const scenes = sceneId ? p.scenes.filter((s) => s.id === sceneId) : p.scenes
    const out = []
    for (const sc of scenes)
      for (const [i, sh] of sc.shots.entries()) {
        if (sh.cut || !String(sh.prompt || '').trim()) continue
        if (!['ready', 'error'].includes(this.shotState(sh).status)) continue
        if (sh.continues && !['pick', 'finished', 'finishing'].includes(this.shotState(sc.shots[i - 1] || {}).status)) continue
        out.push(sh.id)
      }
    return out
  }
  // One draft take per wanted shot (0.4 MP, single take — the cut is judged, not admired).
  async previzDrafts(id, sceneId = null) {
    const p = this.get(id)
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    const ids = this.previzWanted(p, sceneId)
    return ids.length ? this.filmShots(id, ids, { draft: true, previews: 1 }) : []
  }
  // Finalize: every shot with takes that isn't cut and isn't finished or finishing yet.
  finalizeWanted(p) {
    const out = []
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (sh.cut) continue
        const st = this.shotState(sh)
        if (st.status === 'pick') out.push({ shot: sh.id, candidate: st.picked || 1 })
      }
    return out
  }
  // The finalize sweep: finish them one at a time (each finish is a job of its own; onShot reports progress).
  async finalizeFilm(id, { onShot = () => {} } = {}) {
    const started = []
    for (const want of this.finalizeWanted(this.get(id))) {
      const r = await this.finish(id, want.shot, want.candidate).then(
        (job) => ({ shot: want.shot, job: job.id }),
        (e) => ({ shot: want.shot, error: e.message })
      )
      started.push(r)
      onShot(r)
    }
    return started
  }

  // ---------- shots ----------
  // Change a shot (any of action, staging, camera, ends, characters, speaker, line, seconds, prompt, character,
  // animatorNotes), add one after another (add: { after }), remove one, or move one (move: -1 | 1).
  editShot(id, sceneId, shotId, patch = {}) {
    return this.patch(id, (p) => {
      const sc = p.scenes.find((s) => s.id === sceneId)
      if (!sc) throw new Error('No such scene.')
      const i = sc.shots.findIndex((s) => s.id === shotId)
      if (patch.remove) {
        if (i < 0) throw new Error('No such shot.')
        sc.shots.splice(i, 1)
        return
      }
      if (patch.add) {
        const prev = i >= 0 ? sc.shots[i] : sc.shots.at(-1)
        // a hand-added shot starts where the scene is: it opens as the shot before it ended, with the same people
        const sh = { id: id6(), action: patch.action || '', staging: patch.staging ?? (prev?.ends || prev?.staging || ''), camera: patch.camera || '', ends: patch.ends || '', characters: patch.characters ?? [...(prev?.characters || [])], speaker: patch.speaker || '', line: patch.line || '', animatorNotes: patch.animatorNotes || '', seconds: patch.seconds || 5, prompt: patch.prompt || '', character: patch.character || 'none', projectId: null, voiceLine: null }
        sc.shots.splice(i < 0 ? sc.shots.length : i + 1, 0, sh)
        return
      }
      if (i < 0) throw new Error('No such shot.')
      if (patch.move) {
        const j = i + Math.sign(patch.move)
        if (j >= 0 && j < sc.shots.length) [sc.shots[i], sc.shots[j]] = [sc.shots[j], sc.shots[i]]
        return
      }
      const sh = sc.shots[i]
      // a sketch drawn before the action, staging or camera changed would start the shot from the old picture
      // (a seated pair stood up mid-take when the board had them standing), so it's set aside until redrawn
      const looks = ['action', 'staging', 'camera', 'stage'].some((k) => patch[k] !== undefined && JSON.stringify(patch[k]) !== JSON.stringify(sh[k] ?? null))
      if (looks && (sh.sketch || sh.sketchSet)) sh.sketchStale = true
      if (patch.prompt !== undefined && patch.prompt !== sh.prompt) remember(sh, patch.why || 'edited')
      for (const k of ['action', 'staging', 'camera', 'ends', 'characters', 'speaker', 'line', 'animatorNotes', 'seconds', 'prompt', 'character', 'stage', 'continues', 'overrides', 'intent', 'locks', 'motion_style', 'beats', 'cut']) if (patch[k] !== undefined) sh[k] = patch[k]
      // a seed of the shot's own: every Film it starts from it (null: a new one each time)
      if (patch.seed !== undefined) sh.seed = patch.seed === null || patch.seed === '' ? null : Math.max(0, Math.floor(Number(patch.seed)) || 0)
      // its place in the film's schedule (the Plan view): { start, end } as YYYY-MM-DD days, or null
      if (patch.plan !== undefined) sh.plan = planDays(patch.plan)
      if (sh.continues && i === 0) sh.continues = false // the first shot of a scene has nothing to carry on from
      // a staging board's plan becomes the shot's words, unless the words were given too
      if (patch.stage) {
        const f = stageFields(patch.stage)
        if (patch.staging === undefined) sh.staging = f.staging
        if (patch.camera === undefined) sh.camera = f.camera
      }
      if (patch.line !== undefined || patch.character !== undefined) sh.voiceLine = null
      sh.seconds = Math.min(15, Math.max(1, Number(sh.seconds) || 5))
    })
  }
  find(p, shotId) {
    for (const sc of p.scenes) {
      const sh = sc.shots.find((s) => s.id === shotId)
      if (sh) return { sc, sh }
    }
    throw new Error(`No shot ${shotId}.`)
  }
  // The board's selection removed in one write (their renders stay in Shots and the Library, as with editShot's remove).
  removeShots(id, shotIds) {
    const wanted = new Set(shotIds)
    return this.patch(id, (p) => {
      for (const sc of p.scenes) sc.shots = sc.shots.filter((sh) => !wanted.has(sh.id))
    })
  }
  // A scene changed from Story-refine: its heading/place/time, added after another scene (add), removed
  // (remove: its shots go with it; anything filmed stays in Shots and the Library), or moved (move: -1 | 1).
  editScene(id, sceneId, patch = {}) {
    return this.patch(id, (p) => {
      const i = p.scenes.findIndex((s) => s.id === sceneId)
      if (patch.add) {
        // a new scene joins the act of the scene it follows (patch.actId picks another), so acts stay blocks;
        // patch.before inserts ahead of the anchor instead (filling an empty act from the dashboard)
        const actId = p.acts.some((a) => a.id === patch.actId) ? patch.actId : i >= 0 ? p.scenes[i].actId : p.acts[0]?.id
        const sc = { id: id6(), heading: String(patch.heading || 'INT. NEW SCENE - DAY'), location: String(patch.location || ''), time: String(patch.time || 'DAY'), elements: [], shots: [], actId }
        p.scenes.splice(i < 0 ? p.scenes.length : patch.before ? i : i + 1, 0, sc)
        return
      }
      if (i < 0) throw new Error('No such scene.')
      if (patch.remove) {
        p.scenes.splice(i, 1)
        return
      }
      if (patch.move) {
        const j = i + Math.sign(patch.move)
        if (j >= 0 && j < p.scenes.length) {
          ;[p.scenes[i], p.scenes[j]] = [p.scenes[j], p.scenes[i]]
          // across an act boundary the scene joins the act it moved into, so acts stay blocks
          p.scenes[j].actId = p.scenes[i].actId
        }
        return
      }
      const sc = p.scenes[i]
      for (const k of ['heading', 'location', 'time', 'animatorNotes']) if (patch[k] !== undefined) sc[k] = String(patch[k])
      // assigning an act moves the scene to the end of that act's block, so the story's order and the
      // acts never disagree; an empty act's block starts after the nearest earlier act that has scenes
      if (patch.actId !== undefined && p.acts.some((a) => a.id === patch.actId) && patch.actId !== sc.actId) {
        sc.actId = patch.actId
        p.scenes.splice(i, 1)
        const ai = p.acts.findIndex((a) => a.id === patch.actId)
        let at = -1
        for (let k = ai; k >= 0 && at < 0; k--) {
          const id = p.acts[k].id
          for (let j = p.scenes.length - 1; j >= 0; j--)
            if (p.scenes[j].actId === id) {
              at = j
              break
            }
        }
        p.scenes.splice(at + 1, 0, sc)
      }
      // a scene's own scheduled span (the Plan view); without one its dates derive from its shots
      if (patch.plan !== undefined) sc.plan = planDays(patch.plan)
    })
  }
  // The whole film scheduled at once (the Plan view's Auto-plan): shots in script order, perDay of them on each
  // day from start (default today), each shot taking one day. clear: every planned date goes instead.
  autoPlan(id, { start = null, perDay = 20, clear = false, by = 'script' } = {}) {
    if (clear)
      return this.patch(id, (p) => {
        for (const sc of p.scenes) {
          delete sc.plan
          for (const sh of sc.shots) delete sh.plan
        }
      })
    const day0 = isoDay(start) || new Date().toISOString().slice(0, 10)
    const per = Math.floor(Number(perDay))
    if (!(per >= 1 && per <= 500)) throw new Error('Shots a day: 1 to 500.')
    return this.patch(id, (p) => {
      // by 'stripboard': setups back to back (the stripboard's order), so a company move happens once
      // per setup, not once per scene; by 'script': plain script order
      const scenes = by === 'stripboard' ? stripOrderedScenes(p) : p.scenes
      let n = 0
      for (const sc of scenes)
        for (const sh of sc.shots) {
          const d = new Date(new Date(`${day0}T00:00:00Z`).getTime() + Math.floor(n / per) * 86400000).toISOString().slice(0, 10)
          sh.plan = { start: d, end: d }
          n++
        }
    })
  }

  // The shot's guidance video (a render from Blender, attached from the Blender page or the board): Film it
  // sends it as <Video 1> and H3 follows its camera move and blocking. null clears it (back to sketch/prompt).
  setShotGuidance(id, shotId, file = null) {
    return this.patch(id, (q) => {
      const { sh } = this.find(q, shotId)
      if (file && !fs.existsSync(file)) throw new Error('That video isn’t there.')
      if (file) sh.guidance = file
      else delete sh.guidance
    })
  }

  // The shot's line in its character's voice (for lip-sync): the file becomes the shot's voice line.
  // again: a new take with fresh seeds (the voice keeps a take per seed, so the same seed gives the same take).
  async speak(id, shotId, { again = false } = {}) {
    const p = this.get(id)
    const { sh } = this.find(p, shotId)
    if (!sh.line) throw new Error('This shot has no line to say.')
    const voiceId = this.character(sh.character)?.voiceId
    if (!voiceId) throw new Error('Give this character a voice on the Characters page first.')
    const v = this.voices()
    if (!v) throw new Error('Voices need Techlit Studio on this PC.')
    // the voice can drop a word from a short line, so each take is read back and said again (up to 3 seeds)
    // until every word is there; the most complete take is kept
    let best = null
    const from = again ? 3000 + Math.floor(Math.random() * 1e6) : null
    for (const seed of from == null ? [null, 1001, 2002] : [from, from + 1, from + 2]) {
      const line = await v.speak({ voiceId, text: sh.line, seed })
      const heard = await v.transcribe(line.file).catch(() => null)
      const score = heard == null ? 1 : wordMatch(sh.line, heard)
      if (!best || score > best.score) best = { line, score, heard }
      if (score >= 0.99) break
    }
    const { line } = best
    this.patch(id, (q) => (this.find(q, shotId).sh.voiceLine = { file: line.file, text: line.text, duration: line.duration, heard: best.heard }))
    return line
  }
  // A recording of the line (the person's own voice, an actor, a take from elsewhere) becomes the shot's voice
  // line, so the shot lip-syncs to it. Whisper reads it back when the voice engine is set up; a shot with no line
  // yet takes the words it heard.
  async useRecording(id, shotId, file) {
    if (!file || !fs.existsSync(file)) throw new Error('Pick a sound file.')
    const ffmpeg = this.edits?.ffmpeg
    if (!ffmpeg) throw new Error('Recordings need Techlit Studio on this PC.')
    const dir = path.join(this.dir, 'lines')
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, `${id}_${shotId}_${Date.now()}.wav`)
    await this.edits.run(['-y', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out])
    const { duration } = await probe(this.edits.ffprobe, out)
    if (!duration || duration > 14.5) {
      fs.rmSync(out, { force: true })
      throw new Error(duration ? `The recording is ${duration.toFixed(1)} s; a shot holds 14 s at most. Trim it in the media editor first.` : 'That file has no sound.')
    }
    const heard = this.voices() ? await this.voices().transcribe(out).catch(() => null) : null
    const { sh } = this.find(this.get(id), shotId)
    const line = sh.line || String(heard || '').trim()
    const ch = this.character(sh.character)
    this.patch(id, (q) => {
      const t = this.find(q, shotId).sh
      t.voiceLine = { file: out, text: line, duration, heard, recorded: path.basename(file) }
      // a new line goes into the prompt's <d> too, so H3 mouths these words
      if (!sh.line && line) Object.assign(t, { line, prompt: t.prompt ? withLine(t.prompt, ch && (!t.speaker || first(ch.name) === first(t.speaker)) ? '{char}' : t.speaker || 'Someone', line) : t.prompt })
    })
    return { file: out, duration, heard, line }
  }

  // ---------- storyboard sketches ----------
  // A still per shot (all shots without one, or shotIds, or every shot with redo), in a hand-drawn sketch or
  // low-quality 3D previz style. An exact model pick overrides the automatic editor/drawer selection.
  // via: 'runpod-h3' draws the panels on the RunPod cloud with MiniMax H3 Image (the Settings → Sketches pick
  // 'h3image-runpod' does the same); uncensored mode routes there inside Images whatever is picked.
  async sketch(id, { shotIds = null, redo = false, model = null, style = 'sketch', via = null } = {}) {
    if (!SKETCH_STYLES[style]) throw new Error(`Unknown sketch style "${style}".`)
    let p = this.get(id)
    let { images, editor, drawer, st } = await this.pictureModels('Sketches', p, { via })
    if (model) {
      const family = st.families.find((f) => f.models?.includes(model))
      if (!family?.ready) throw new Error(`The image model "${model}" is not ready. Choose another or set it up in Settings → Setup.`)
      editor = family.edit ? { ...family, models: [model] } : null
      drawer = { ...family, models: [model] }
    }
    const todo = (sc) => sc.shots.filter((sh) => (shotIds ? shotIds.includes(sh.id) : redo || !(sh.sketch || sh.sketchSet)))
    // a place with no photo gets one drawn first (it shows on Cast and places), or each sketch makes up its own room
    if (editor)
      for (const sc of p.scenes) {
        const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
        if (!loc || !todo(sc).length || loc.pictures.some((f) => fs.existsSync(f))) continue
        const file = await this.drawPlace(images, drawer, p, loc, sc).catch(() => null)
        if (file) p = this.patch(id, (q) => (q.locations.find((l) => l.id === loc.id).pictures = [file]))
      }
    // so does everyone no character preset plays: one drawn face, kept in every sketch and shot of them
    // (a made-up keeper had a different face in each shot of "Last Watch")
    if (editor)
      for (const role of this.madeUpRoles(p, p.scenes.flatMap(todo))) {
        if (this.madeUp(p, role)?.face && fs.existsSync(this.madeUp(p, role).face)) continue
        await this.drawFace(id, role).catch(() => null)
        p = this.get(id)
      }
    const made = []
    for (const sc of p.scenes)
      for (const [i, sh] of sc.shots.entries()) {
        if (!todo(sc).includes(sh)) continue
        const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
        const people = editor ? this.onScreen(p, sh) : []
        const place = placePicture(loc, sh)
        const refs = editor ? [...people.map((x) => x.face), place].filter(Boolean) : []
        const prompt =
          `${SKETCH_STYLES[style]} ${sketchPrompt({ action: sh.action, camera: sh.camera, place: loc?.name || sc.location, time: sc.time, description: loc?.description, look: p.look?.notes, faces: people.map((x) => x.ch.name), staging: sh.staging, outfits: this.outfitsFor(p, [...people.map((x) => x.ch.name), sh.speaker, ...(sh.characters || [])]) })}` +
          (place && refs.length ? ` The place looks like picture ${refs.length}.` : '')
        const fam = refs.length ? editor : drawer
        const rec = await images.create({ mode: refs.length ? 'edit' : 'generate', model: fam.models[0], prompt, aspect: p.aspect, megapixels: style === 'previz' ? 0.4 : 0.5, count: 1, refs, keepAspect: true, name: `${p.name} · ${sc.location || 'scene'} · ${i + 1}`, tag: `film:${p.id}` })
        this.patch(id, (q) => Object.assign(this.find(q, sh.id).sh, { sketchSet: rec.id, sketch: null, sketchStale: false }))
        made.push({ shot: sh.id, set: rec.id })
      }
    return made
  }
  // This PC's picture models: editor (Flux.2 or Flux 3 Klein, which keep a face, a place and the film's frame) and
  // drawer (any model that draws from words).
  // p: the film; its settings.picture picks the model (GitHub #34). An editing model draws every sketch that keeps
  // a face or a place; a model that only draws from words draws them from words (faces are then not kept).
  // opts.via: 'runpod-h3' answers from (and draws on) the person's RunPod cloud with MiniMax H3 Image.
  async pictureModels(what, p = null, { via = null } = {}) {
    let images = this.images()
    if (!images) throw new Error(`${what} need Techlit Studio on this PC.`)
    // the film's own pick first, else the app-wide one (Settings → Sketches: GPT Image, MiniMax H3 Image, …)
    const filmPick = p?.settings?.picture && p.settings.picture !== 'auto' ? p.settings.picture : null
    const appPick = !filmPick && this.sketchPicture() && this.sketchPicture() !== 'auto' ? this.sketchPicture() : null
    let pick = filmPick || appPick
    // 'h3image-runpod' (Settings → Sketches, or a film's Draw with) is H3 Image drawn on the RunPod cloud
    if (pick === 'h3image-runpod') {
      via = 'runpod-h3'
      pick = 'h3image'
    }
    if (images.pick) images = images.pick({ via })
    const st = await images.status()
    const families = st.families || []
    const gpt = families.find((x) => x.id === 'gptimage')
    if (pick) {
      let fam = families.find((x) => x.id === pick)
      // a GPT model picked by name (Settings → Sketches lists them): the GPT Image family drawing with that one
      if (!fam && gptModelOk(pick) && gpt) fam = { ...gpt, models: [pick, ...(gpt.models || []).filter((m) => m !== pick)] }
      if (!fam) throw new Error(filmPick ? `The film's picture model "${pick}" isn't one Techlit Studio knows. Pick another in the film's settings.` : `The sketch picture model "${pick}" isn't one Techlit Studio knows. Pick another in Settings → Sketches.`)
      if (!fam.ready || !fam.models.length) {
        // a ComfyUI family while ComfyUI is down: say that, not "isn't set up" (an API family has its own status)
        if (st.error && !fam.engine) throw new Error(`${st.error} ${fam.label || pick} draws there. Start ComfyUI, or draw the panels with GPT Image (API) in Settings → Sketches.`)
        throw new Error(filmPick ? `${fam.label || pick} isn't set up on this PC, and this film draws with it. Set it up in Settings → Setup, or pick another picture model in the film's settings.` : `${fam.label || pick} isn't set up on this PC, and Settings → Sketches draws every panel with it. Set it up, or pick another there.`)
      }
      return { images, editor: fam.edit ? fam : null, drawer: fam, st, picked: fam }
    }
    // auto: the local families, which draw in ComfyUI (H3 Image included, last: big and slow, but in the H3 look)
    if (st.error) throw new Error(gpt?.ready ? `${st.error} Or draw the panels with GPT Image (API), no ComfyUI needed: Settings → Sketches.` : st.error)
    const ready = (ids, edit) => ids.map((f) => families.find((x) => x.id === f && x.ready && x.models.length && (!edit || x.edit))).find(Boolean)
    const editor = ready(['flux2', 'flux3', 'h3image'], true)
    const drawer = ready(['flux2', 'zimage', 'flux3', 'krea2', 'qwen21', 'moss', 'h3image'], false)
    if (!drawer) throw new Error(`${what} need a picture model. Set one up in Settings → Setup (Flux.2 Klein or Z-Image Turbo).`)
    return { images, editor, drawer, st }
  }
  // Waits for a picture set (about 20 s) and returns its first file.
  async picture(images, rec, what) {
    for (const end = Date.now() + 600e3; Date.now() < end; await new Promise((r) => setTimeout(r, 2000))) {
      const r = await images.get(rec.id)
      if (r.files?.length) return r.files[0]
      if (['error', 'cancelled'].includes(r.status)) throw new Error(r.error || `The ${what} failed.`)
    }
    throw new Error(`The ${what} took too long.`)
  }
  // Draws the empty place in the film's frame and waits for it. Returns the picture file.
  async drawPlace(images, fam, p, loc, sc) {
    const rec = await images.create({ mode: 'generate', model: fam.models[0], prompt: placePrompt({ place: loc.name, time: sc.time, description: loc.description, look: p.look?.notes }), aspect: p.aspect, megapixels: 0.5, count: 1, name: `${p.name} · ${loc.name}`, tag: `film:${p.id}` })
    return this.picture(images, rec, 'place picture')
  }
  // The "Generate all backgrounds" button on Cast and places: draws every place that has no picture yet (all of
  // them again with redo), the same picture sketching would draw, so the sets can be made before the board.
  // A real photo uploaded for a place always wins; a place no scene names is drawn without a time of day.
  async drawPlaces(id, { redo = false } = {}) {
    let p = this.get(id)
    const { images, drawer } = await this.pictureModels('Places', p)
    let drawn = 0
    for (const loc of p.locations) {
      if (!redo && (loc.pictures || []).some((f) => fs.existsSync(f))) continue
      const sc = p.scenes.find((s) => String(s.location || '').toLowerCase() === loc.name.toLowerCase()) || {}
      const file = await this.drawPlace(images, drawer, p, loc, sc).catch(() => null)
      if (!file) continue
      drawn++
      p = this.patch(id, (q) => {
        const l = q.locations.find((x) => x.id === loc.id)
        l.pictures = [file, ...l.pictures.filter((f) => f !== file)]
      })
    }
    return { drawn, places: (p.locations || []).length }
  }
  // Draws a face for someone no character preset plays (from their description, if the person gave one) and keeps
  // it on their cast entry ({ as, characterId: null, description, face }). again: a new face.
  async drawFace(id, role, { again = false } = {}) {
    const p = this.get(id)
    const { images, drawer } = await this.pictureModels('Faces', p)
    const entry = this.madeUp(p, role) || { as: role, characterId: null, description: '', face: null }
    if (entry.face && fs.existsSync(entry.face) && !again) return entry
    const rec = await images.create({ mode: 'generate', model: drawer.models[0], prompt: facePrompt({ role: entry.as, description: entry.description, look: p.look?.notes, outfit: entry.outfit }), aspect: '3:4', megapixels: 0.5, count: 1, seed: again ? Math.floor(Math.random() * 1e9) : null, name: `${p.name} · ${entry.as}`, tag: `film:${p.id}` })
    const face = await this.picture(images, rec, 'face')
    const q = this.patch(id, (x) => {
      const old = this.madeUp(x, role)
      if (old) old.face = face
      else x.cast.push({ ...entry, face })
      // their shots' sketches were drawn with the old face (or none)
      for (const sc of x.scenes) for (const sh of sc.shots) if ((sh.sketch || sh.sketchSet) && [sh.speaker, ...(sh.characters || [])].some((n) => first(n) === first(role))) sh.sketchStale = true
    })
    return this.madeUp(q, role)
  }
  // The person's own picture as a made-up role's face (concept art, a reference sheet, a photo of an actor who
  // agreed): copied into the film's faces/ folder and kept on their cast entry, like a drawn face. Their existing
  // sketches are marked to redraw.
  useFace(id, role, file) {
    if (!file || !fs.existsSync(file)) throw new Error('Pick a picture of their face.')
    if (!/\.(png|jpe?g|webp)$/i.test(file)) throw new Error('Use a PNG, JPEG or WebP picture.')
    const p = this.get(id)
    const entry = this.madeUp(p, role) || { as: role, characterId: null, description: '', face: null }
    const dir = path.join(this.dir, 'faces')
    fs.mkdirSync(dir, { recursive: true })
    const face = path.join(dir, `${id}_${first(entry.as).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'face'}_${Date.now()}_${id6()}${path.extname(file).toLowerCase()}`)
    fs.copyFileSync(file, face)
    const q = this.patch(id, (x) => {
      const old = this.madeUp(x, role)
      if (old) old.face = face
      else x.cast.push({ ...entry, face })
      for (const sc of x.scenes) for (const sh of sc.shots) if ((sh.sketch || sh.sketchSet) && [sh.speaker, ...(sh.characters || [])].some((n) => first(n) === first(role))) sh.sketchStale = true
    })
    return this.madeUp(q, role)
  }
  // More views of a place, drawn from its photo with the QMA camera angles LoRA (see ANGLES): quarter, side and wide.
  // Sketches and shots then take the view that suits their camera (placePicture).
  async drawAngles(id, locationId, { views = Object.keys(ANGLES) } = {}) {
    const { images, st } = await this.pictureModels('Angles')
    const qwen = st.families.find((f) => f.id === 'qwen21' && f.ready && f.edit && f.models.length)
    const info = await this.studio().comfy.objectInfo('LoraLoaderModelOnly').catch(() => null)
    const field = info?.LoraLoaderModelOnly?.input?.required?.lora_name
    const lora = (field?.[1]?.options || field?.[0] || []).find((n) => /qwen-image-2\.1-qma-camera-angles/i.test(n))
    if (!qwen || !lora) throw new Error('More angles need Qwen Image 2.1 and the QMA camera angles LoRA. Get them in Settings → Setup.')
    const model = qwen.models.find((m) => !/[-_]UC[-_]/i.test(m)) || qwen.models[0]
    const p = this.get(id)
    const loc = p.locations.find((l) => l.id === locationId)
    if (!loc) throw new Error('No such place.')
    const photo = loc.pictures.find((f) => fs.existsSync(f))
    if (!photo) throw new Error('Add or draw a photo of the place first; the angles are drawn from it.')
    const angles = []
    // the LoRA card's settings: strength 1, 30 steps, CFG 3, about 1 MP (about 50 s a view on the 4090)
    for (const view of views.filter((v) => ANGLES[v])) {
      const rec = await images.create({ mode: 'edit', model, prompt: ANGLES[view], loras: [{ name: lora, strength: 1 }], refs: [photo], megapixels: 1, steps: 30, cfg: 3, count: 1, seed: 42, name: `${p.name} · ${loc.name} · ${view}`, tag: `film:${p.id}` })
      angles.push({ view, file: await this.picture(images, rec, `${view} view`), from: photo })
    }
    const q = this.patch(id, (x) => {
      const l = x.locations.find((y) => y.id === locationId)
      l.angles = [...(l.angles || []).filter((a) => !angles.some((b) => b.view === a.view)), ...angles]
    })
    return q.locations.find((l) => l.id === locationId)
  }
  // A shot's finished sketch becomes its picture (shot.sketch); a failed one is dropped so it can be redone.
  async refreshSketches(p) {
    const images = this.images()
    if (!images) return p
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (!sh.sketchSet || sh.sketch) continue
        const rec = await images.get(sh.sketchSet).catch(() => null)
        if (!rec || ['error', 'cancelled'].includes(rec.status)) {
          this.patch(p.id, (q) => (this.find(q, sh.id).sh.sketchSet = null))
          sh.sketchSet = null
        } else if (rec.files?.length) {
          this.patch(p.id, (q) => (this.find(q, sh.id).sh.sketch = rec.files[0]))
          sh.sketch = rec.files[0]
        } else sh.sketching = rec.status === 'running' ? 'drawing' : 'waiting'
      }
    return p
  }

  // Hunts previews for a shot (an ordinary Techlit Studio shot: it shows in Shots too).
  // With voice (the default), a line its character has a voice for is said first, so the shot lip-syncs to it;
  // if the voice engine can't, the shot renders with H3's own voice. With fromSketch (the default) a shot that
  // has a sketch opens exactly on it (Frames mode), so the film keeps the storyboard's framing and faces.
  async render(id, shotId, opts = {}) {
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    const { sh } = this.find(this.get(id), shotId)
    if (!sh.prompt.trim()) throw new Error('This shot has no prompt yet. Write it first.')
    return (await this.filmShots(id, [shotId], opts))[0]
  }
  // A line its character has a voice for is said first (voice), while the shot shows "Saying the line".
  needsLine(sh, voice = true) {
    return voice && !!sh.line && !sh.voiceLine && !!this.character(sh.character)?.voiceId && !!this.voices()
  }
  // Every line is said before any shot renders: a render stops the voice engine to free the GPU, so saying
  // and rendering in turn would load the voice models again for every shot. Until then the shots show as
  // speaking or queued, and a second Film it is refused.
  async filmShots(id, shotIds, { voice = true, ...opts } = {}) {
    const run = { speaking: null, waiting: new Set(shotIds) }
    this.filming.set(id, run)
    this.onChange(id)
    try {
      for (const shotId of shotIds) {
        // LTX 2.5 speaks the words in its prompt itself, so nothing is said first
        if (videoOf(this.get(id)) === LTX || !this.needsLine(this.find(this.get(id), shotId).sh, voice)) continue
        run.speaking = shotId
        this.onChange(id)
        await this.speak(id, shotId).catch(() => {}) // without the voice engine, H3 voices the line itself
      }
      run.speaking = null
      const jobs = []
      for (const shotId of shotIds) {
        jobs.push(await this.queueShot(id, shotId, opts))
        run.waiting.delete(shotId)
      }
      return jobs
    } finally {
      this.filming.delete(id)
      this.onChange(id)
    }
  }
  // A shot's previews, as Film it sends them.
  async queueShot(id, shotId, opts = {}) {
    const { input, filmed } = await this.shotRequest(id, shotId, opts)
    const job = await this.studio().generatePreviews(input)
    this.patch(id, (q) => Object.assign(this.find(q, shotId).sh, filmed))
    return job
  }
  // What Film it sends for a shot (generatePreviews' input) and what the shot records once it's sent. The shot gets
  // its project (in Shots) here if it has none yet.
  // The shot's Shot Contract (contract.js): what the shot means and how its moments are timed. plan.js
  // compiles it into the prompt and the take review judges the take against it, exactly as on a Create
  // request. A shot without a contract renders as it always did.
  contractFor(sh) {
    if (!sh.intent && !sh.locks && !sh.beats?.length && !sh.motion_style) return {}
    return {
      ...(sh.intent ? { intent: sh.intent } : {}),
      ...(sh.locks ? { locks: sh.locks } : {}),
      ...(sh.motion_style ? { motion_style: sh.motion_style } : {}),
      ...(sh.beats?.length ? { beats: sh.beats } : {})
    }
  }

  ensureShotProject(id, shotId) {
    const film = this.get(id)
    const { sc, sh } = this.find(film, shotId)
    if (sh.projectId) {
      try {
        this.studio().getProject(sh.projectId)
        return sh.projectId
      } catch {}
    }
    const n = sc.shots.indexOf(sh) + 1
    const project = this.studio().createProject(`${film.name} · ${sc.location || sc.heading} · ${n}`, null, null, null, { id: film.id, name: film.name })
    this.patch(id, (q) => (this.find(q, shotId).sh.projectId = project.id))
    return project.id
  }

  async shotRequest(id, shotId, { previews, seed, fromSketch = true, room: useRoom = true, previs: usePrevis = true, draft = false, allRefs = false } = {}) {
    const studio = this.studio()
    const p = this.get(id)
    const { sc, sh } = this.find(p, shotId)
    const projectId = this.ensureShotProject(id, shotId)
    // an LTX 2.5 film (GitHub #34): words, or the sketch as the first frame; no LoRAs, faces or voice lines
    if (videoOf(p) === LTX) {
      const sketch = fromSketch && sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
      const spec = isSpeed(p.settings?.speed) ? SPEEDS[p.settings.speed] : null
      return {
        input: { projectId, engine: LTX, mode: sketch ? 'frames' : 'text', prompt: sh.prompt, media: sketch ? [{ kind: 'picture', file: sketch }] : [], character: 'none', aspect: p.aspect, seconds: sh.seconds, previews: previews ?? spec?.previews ?? 2, seed: seed ?? shotSeed(sh) },
        filmed: { filmedFrom: sketch ? 'sketch' : 'prompt', previs: null }
      }
    }
    const said = oneTake(sh.line ? sh.prompt : withSilence(sh.prompt))
    previews = previews ?? (this.speedFor(p).speed ? undefined : 3)
    if (sh.continues) return this.continuedRequest(p, sc, sh, { projectId, said, previews, seed, draft })
    const seconds = sh.voiceLine ? Math.min(15, Math.max(sh.seconds, Math.ceil(sh.voiceLine.duration + 0.5))) : sh.seconds
    // previz drafts render small: the cut is judged, not admired
    const draftSize = draft ? { megapixels: 0.4 } : {}
    const sketch = fromSketch && sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
    // with a picture of the place too, reference to video keeps the room the same however the camera moves
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    const room = sketch && useRoom ? placePicture(loc, sh) : null
    // a guidance video (the shot rendered in Blender, attached from the Blender page) takes the previs slot:
    // H3 follows its camera move and blocking instead of a grey previs built from the staging board
    const guide = sh.guidance && fs.existsSync(sh.guidance) ? sh.guidance : null
    // a staged shot whose camera arcs films from its previs: H3 follows a previs's arc and barely arcs from words
    // (other moves and walks do as well from the staging words, and faster)
    const moving = usePrevis && !guide && needsPrevis(sh.stage)
    const clip = moving && this.previs() ? await this.previs().make({ stage: sh.stage, seconds, aspect: p.aspect, name: `${p.name} ${sc.shots.indexOf(sh) + 1}` }).catch(() => null) : null
    const video = guide || clip?.file || null
    // StoryBuilder-imported films (preproduction packages) AND Open in Create requests for films that have
    // cast faces, location pictures, prop pictures, guidance/previs videos, or voice audio: attach all
    // available references in Ref2VA mode, carry normalized beats, and build a detailed body-movement prompt.
    const timelineBeats = buildTimelineBeats(sh, { defaultSeconds: seconds })
    const contract = normalizeContractFields(sh)
    let validBeats = timelineBeats
    try {
      validBeats = cleanBeats(timelineBeats, seconds, { motionStyle: contract.motion_style })
    } catch {
      validBeats = timelineBeats.filter((b) => Number(b.to) - Number(b.from) >= 0.5)
    }
    const candidateRefs = (isStoryBuilderFilm(p) || allRefs)
      ? collectStoryBuilderReferences({
          film: p,
          scene: sc,
          shot: sh,
          beats: validBeats,
          sketch,
          room: useRoom ? placePicture(loc, sh) : null,
          location: loc,
          video,
          videoKind: guide ? 'guidance' : clip ? 'previs' : null,
          characterOf: (cid) => this.character(cid),
          facePictureOf: (ch) => this.facePicture(ch)
        })
      : null
    const hasNonSketchRefs = Boolean(candidateRefs && (
      candidateRefs.pictures.some((pic) => pic.role !== 'sketch' && pic.role !== 'beatImage') ||
      candidateRefs.videos.length > 0 ||
      candidateRefs.audios.length > 0
    ))
    if (isStoryBuilderFilm(p) || (allRefs && hasNonSketchRefs)) {
      const refs = candidateRefs
      const useRef2VA = refs.media.length > 0
      const prompt = useRef2VA
        ? buildStoryBuilderRef2VAPrompt({
            film: p,
            scene: sc,
            shot: sh,
            beats: validBeats,
            refs,
            outside: isOutside(sc),
            motionStyle: contract.motion_style
          })
        : buildStoryBuilderTextPrompt({
            film: p,
            scene: sc,
            shot: sh,
            beats: validBeats,
            motionStyle: contract.motion_style
          })
      const cleanMedia = refs.media.map(({ kind, file, hasAudio }) => ({
        kind,
        file,
        ...(hasAudio !== undefined ? { hasAudio } : {})
      }))
      const input = {
        projectId,
        mode: useRef2VA ? 'reference' : sketch ? 'frames' : 'text',
        prompt,
        media: cleanMedia,
        character: sh.character || 'none',
        seconds,
        aspect: p.aspect,
        ...this.speedFor(p),
        ...draftSize,
        previews,
        extraLoras: p.look?.loras || [],
        voiceLine: sh.voiceLine?.file || null,
        seed: seed ?? shotSeed(sh),
        ...this.contractFor(sh),
        ...(contract.intent ? { intent: contract.intent } : {}),
        ...(contract.locks ? { locks: contract.locks } : {}),
        ...(contract.motion_style ? { motion_style: contract.motion_style } : {}),
        ...(validBeats.length ? { beats: validBeats } : {})
      }
      return { input, filmed: { filmedFrom: sketch ? 'sketch' : 'prompt', previs: clip?.file || null, guidance: guide }, storyBuilderRefs: refs }
    }

    // the shot's character comes from its LoRA; anyone else in the cast on screen comes from their face picture, and
    // a made-up person's drawn face always comes along (References mode), or H3 makes up a new face each shot
    const faces = this.onScreen(p, sh).filter((x) => x.ch.id !== sh.character)
    const reference = room || video || faces.some((x) => x.made)
    const others = reference ? faces : []
    const input = {
      projectId,
      mode: reference ? 'reference' : sketch ? 'frames' : 'text',
      prompt: reference ? withRoom(said, { place: loc?.name, description: loc?.description, people: others.map((x) => x.ch.name.split(/\s+/)[0]), outfits: Object.fromEntries(others.map((x) => [first(x.ch.name), this.outfitOf(p, x.ch.name)])), sketch: !!sketch, room: !!room, previs: clip ? sh.stage : null, guide: !!guide, outside: isOutside(sc) }) : sketch ? asFirstFrame(said) : said,
      media: reference
        ? [...(sketch ? [{ kind: 'picture', file: sketch }] : []), ...(room ? [{ kind: 'picture', file: room }] : []), ...others.map((x) => ({ kind: 'picture', file: x.face })), ...(video ? [{ kind: 'video', file: video, hasAudio: false }] : [])]
        : sketch
          ? [{ kind: 'picture', file: sketch }]
          : [],
      character: sh.character || 'none',
      seconds,
      aspect: p.aspect,
      ...this.speedFor(p),
      ...draftSize,
      previews,
      extraLoras: p.look?.loras || [],
      voiceLine: sh.voiceLine?.file || null,
      seed: seed ?? shotSeed(sh),
      ...this.contractFor(sh)
    }
    return { input, filmed: { filmedFrom: sketch ? 'sketch' : 'prompt', previs: clip?.file || null, guidance: guide } }
  }
  // A continuous shot carries straight on from the previous shot's take (its finished take, else the picked or first
  // preview) as one unbroken take: Continue mode from that take's last 4 seconds. Its takes open with a replay of
  // the previous take, which the cut leaves out (roughCut).
  async continuedRequest(p, sc, sh, { projectId, said, previews, seed, draft = false }) {
    const n = sc.shots.indexOf(sh)
    const prev = sc.shots[n - 1]
    if (!prev) throw new Error('The first shot of a scene has nothing to carry on from.')
    const st = this.shotState(prev)
    const take = st.final || st.candidates?.find((c) => c.n === (st.picked || 1)) || st.candidates?.[0]
    if (!take) throw new Error(`Film shot ${n} first: shot ${n + 1} carries straight on from its take.`)
    const file = await this.localCopy(take)
    const info = await probe(this.edits.ffprobe, file)
    const dir = path.join(this.dir, 'continue')
    fs.mkdirSync(dir, { recursive: true })
    const src = path.join(dir, `${p.id}_${sh.id}_${Date.now()}.mp4`)
    const silent = info.hasAudio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
    await this.edits.run(['-y', '-ss', String(Math.max(0, info.duration - 4)), '-i', file, ...silent, '-map', '0:v:0', '-map', info.hasAudio ? '0:a:0' : '1:a:0', '-r', '24', '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-shortest', src])
    const cut = await probe(this.edits.ffprobe, src)
    const input = {
      projectId,
      mode: 'continue',
      prompt: said,
      character: sh.character || 'none',
      // Continue counts its 22-frame overlap inside the length (H3 stops at 15 s)
      seconds: Math.min(15, +(sh.seconds + CONTINUE_OVERLAP).toFixed(2)),
      overlapFrames: 22,
      aspect: p.aspect,
      ...this.speedFor(p),
      ...(draft ? { megapixels: 0.4 } : {}),
      previews,
      extraLoras: p.look?.loras || [],
      seed: seed ?? shotSeed(sh),
      media: [{ kind: 'video', file: src, duration: cut.duration, width: cut.width, height: cut.height, hasAudio: true }],
      ...this.contractFor(sh)
    }
    return { input, filmed: { filmedFrom: 'continue', previs: null } }
  }

  // GitHub #35: a film shot opened in Create with everything Film it would send (mode, prompt with its references,
  // the sketch, the place, the faces, character, LoRAs, length, shape, speed, seed and voice line), so every one of
  // Create's controls can change it. Create renders into the shot's own project, so its takes are the film shot's
  // takes (Pick a take, the rough cut): nothing has to be sent back. Its line is said first, as Film it does.
  async createRequest(id, shotId, { voice = true, ...opts } = {}) {
    const film = this.get(id)
    const { sh } = this.find(film, shotId)
    const hasStoryContent = isStoryBuilderFilm(film) && (String(sh.action || '').trim() || sh.beats?.length)
    if (!String(sh.prompt || '').trim() && !hasStoryContent) throw new Error('This shot has no prompt yet: write it first.')
    if (this.needsLine(sh, voice)) await this.speak(id, shotId).catch(() => {})
    const { input, filmed, storyBuilderRefs } = await this.shotRequest(id, shotId, { ...opts, allRefs: true })
    const p = this.get(id)
    const { sc, sh: cur } = this.find(p, shotId)
    this.patch(id, (q) => Object.assign(this.find(q, shotId).sh, filmed))
    const { projectId, ...request } = applySpeed(input)
    const project = this.studio().getProject(projectId)
    const baseIdea = this.shotIdea(p, sc, cur)
    const idea = storyBuilderRefs
      ? buildStoryBuilderWriterIdea({ baseIdea, refs: storyBuilderRefs, beats: input.beats || [], shot: cur })
      : baseIdea
    return {
      request: { ...request, prompt: input.prompt },
      asked: {
        prompt: input.prompt,
        mode: input.mode,
        media: (input.media || []).map((m, idx) => ({
          kind: m.kind,
          file: m.file,
          ...(storyBuilderRefs?.media?.[idx]?.roleHint ? { roleHint: storyBuilderRefs.media[idx].roleHint } : {})
        })),
        voiceLine: input.voiceLine || null,
        engine: 'h3',
        ...(input.beats?.length ? { beats: input.beats } : {}),
        ...(input.intent ? { intent: input.intent } : {}),
        ...(input.locks ? { locks: input.locks } : {}),
        ...(input.motion_style ? { motion_style: input.motion_style } : {}),
        ...(input.camera ? { camera: input.camera } : {})
      },
      // the shot's plain words, for Create's "What happens" box: a film shot opens there 100% prefilled
      idea,
      projectId,
      projectName: project?.name || '',
      from: 'film',
      film: { id, name: p.name, sceneId: sc.id, shotId: cur.id, scene: p.scenes.indexOf(sc) + 1, shot: sc.shots.indexOf(cur) + 1 }
    }
  }
  // Previews for every shot in a scene (or, with no sceneId, the whole film) that has a prompt and nothing
  // rendered yet.
  async renderScene(id, sceneId, opts = {}) {
    const p = this.get(id)
    const scenes = sceneId ? p.scenes.filter((s) => s.id === sceneId) : p.scenes
    if (!scenes.length) throw new Error('No such scene.')
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    // a continuous shot waits until the shot before it has a take to carry on from
    const hasTake = (sh) => !!sh?.projectId && ['pick', 'finished', 'finishing'].includes(this.shotState(sh).status)
    const ids = scenes.flatMap((sc) => sc.shots.filter((sh, i) => !sh.cut && sh.prompt.trim() && !sh.projectId && (!sh.continues || hasTake(sc.shots[i - 1]))).map((sh) => sh.id))
    return ids.length ? this.filmShots(id, ids, opts) : []
  }
  // Previews for the board's selection, across scenes: every picked shot with a prompt that isn't in flight
  // (a picked shot with takes is filmed again, as the drawer's Film again does). A continuous shot still waits
  // for the take before it.
  async renderShots(id, shotIds, opts = {}) {
    const p = this.get(id)
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    const wanted = new Set(shotIds)
    const busy = new Set(['speaking', 'queued', 'rendering', 'finishing'])
    const hasTake = (sh) => !!sh?.projectId && ['pick', 'finished', 'finishing'].includes(this.shotState(sh).status)
    const ids = p.scenes.flatMap((sc) => sc.shots.filter((sh, i) => wanted.has(sh.id) && !sh.cut && sh.prompt.trim() && !busy.has(this.shotState(sh).status) && (!sh.continues || hasTake(sc.shots[i - 1]))).map((sh) => sh.id))
    return ids.length ? this.filmShots(id, ids, opts) : []
  }
  // Finishes preview n of the shot's latest hunt (2 MP; with the voice line as its sound when it has one).
  // Finishes at the film's speed preset when it has one (Balanced: 1 MP + RTX 2x), else 2 MP; megapixels and
  // upscale2x given win.
  async finish(id, shotId, candidate = 1, { megapixels, upscale2x } = {}) {
    const p = this.get(id)
    const f = isSpeed(p.settings?.speed) ? finishFor(p.settings.speed) : { megapixels: 2, upscale2x: false }
    megapixels = megapixels ?? f.megapixels
    upscale2x = upscale2x ?? f.upscale2x
    const { sh } = this.find(p, shotId)
    const st = this.shotState(sh)
    if (!st.previewsJob || st.previewsStatus !== 'success') throw new Error('Render its previews first.')
    const job = await this.studio().finishCandidate({ jobId: st.previewsJob, candidate: Number(candidate), megapixels, upscale2x, fps: 0, audio: sh.voiceLine ? 'voice' : 'pass' })
    this.onChange(id)
    return job
  }

  // Where a shot is: its newest ordinary hunt, finish or completed Director workflow, read from the shot's jobs.
  shotState(sh) {
    if (!sh.projectId) return { status: sh.prompt ? 'ready' : 'draft' }
    const studio = this.studio()
    let jobs = []
    try {
      jobs = studio.listJobs(sh.projectId)
    } catch {
      return { status: sh.prompt ? 'ready' : 'draft' }
    }
    const last = (kind) => jobs.filter((j) => j.kind === kind).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
    const pv = last('previews')
    // a finish counts only for the newest hunt: new takes mean the shot is being redone, so an older finished take
    // (still in Shots) no longer stands for it in the cut or as what a one-take shot carries on from
    const fin = [last('finish'), last('muse')].filter((f) => f && (!pv || f.parent === pv.id || String(f.createdAt) > String(pv.createdAt))).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
    const out = { previewsJob: pv?.id || null, previewsStatus: pv?.status || null, finishJob: fin?.id || null, finishStatus: fin?.status || null }
    out.candidates = pv?.status === 'success' ? (pv.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ n: o.candidate, url: o.url, path: o.path })) : []
    const finalOut = fin?.status === 'success' ? (fin.outputs || []).find((o) => o.kind === 'final') || (fin.outputs || []).find((o) => /before_dlss$/.test(o.kind)) : null
    if (finalOut) out.final = { url: finalOut.url, path: finalOut.path }
    if (fin && fin.parent === pv?.id) out.picked = fin.plan?.finish?.candidate || null
    out.status = finalOut ? 'finished' : fin && !DONE.includes(fin.status) ? 'finishing' : pv && !DONE.includes(pv.status) ? 'rendering' : pv?.status === 'success' ? 'pick' : pv?.status === 'error' || fin?.status === 'error' ? 'error' : 'ready'
    out.error = fin?.status === 'error' ? fin.error : pv?.status === 'error' ? pv.error : null
    return out
  }
  // Moves unfinished jobs on (asks ComfyUI) and returns the production with each shot's state.
  async view(id) {
    const p = await this.refreshSketches(this.get(id))
    const studio = this.studio()
    for (const sc of p.scenes)
      for (const sh of sc.shots)
        if (sh.projectId) {
          // a shot whose project was deleted from the Library must not take the whole film down with it:
          // shotState already reads it as not filmed, and Film it gives it a fresh project
          let jobs = []
          try {
            jobs = studio.listJobs(sh.projectId)
          } catch {
            continue
          }
          for (const j of jobs) if (!DONE.includes(j.status)) await studio.refreshJob(j.id).catch(() => {})
        }
    const run = this.filming.get(id)
    const stateOf = (sh) => (run?.speaking === sh.id ? { status: 'speaking' } : run?.waiting.has(sh.id) && !sh.projectId ? { status: 'queued' } : this.shotState(sh))
    const scenes = p.scenes.map((sc) => ({ ...sc, breakdown: sc.breakdown ? { ...sc.breakdown, stale: breakdownStale(sc) } : sc.breakdown, shots: sc.shots.map((sh) => ({ ...sh, state: stateOf(sh) })) }))
    const all = scenes.flatMap((s) => s.shots)
    const count = (st) => all.filter((s) => s.state.status === st).length
    return {
      ...p,
      step: p.step || (all.length ? 'board' : p.scenes.length ? 'cast' : 'idea'),
      writing: this.writing.has(id),
      filming: run ? { speaking: run.speaking, waiting: run.waiting.size } : null,
      scenes,
      totals: { shots: all.length, seconds: all.reduce((n, s) => n + s.seconds, 0), finished: count('finished'), pick: count('pick'), rendering: count('rendering') + count('finishing') + count('speaking') + count('queued'), speaking: count('speaking') + count('queued'), ready: count('ready'), draft: count('draft'), sketched: all.filter((s) => s.sketch).length, sketching: all.filter((s) => s.sketchSet && !s.sketch).length }
    }
  }

  // ---------- the cut ----------
  // Every shot in script order on V1 of the project's edit (made the first time; V1 is replaced on a rebuild,
  // other tracks stay): the finished take, else the picked or first preview. Returns { editId, placed, missing }.
  async roughCut(id) {
    const v = await this.view(id)
    let e
    try {
      e = v.editId ? this.edits.get(v.editId) : null
    } catch {
      e = null
    }
    if (!e) e = this.edits.create(`${v.name} · rough cut`)
    e.settings = { ...e.settings, format: FORMAT_FOR[v.aspect] || '1080p', fps: 24 }
    const media = { ...e.media }
    const ops = [...e.clips.filter((c) => c.track === 'V1').map((c) => ({ op: 'remove_clip', clip: c.id }))]
    const missing = []
    let at = 0
    let placed = 0
    for (const sc of v.scenes)
      for (const sh of sc.shots) {
        if (sh.cut) continue // removed in the Prev step: never in the cut, never counted missing
        const st = sh.state
        const src = st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === (st.picked || 1)) || st.candidates[0] : null)
        if (!src) {
          missing.push({ scene: sc.heading, shot: sh.id, status: st.status })
          continue
        }
        const file = await this.localCopy(src)
        let m = Object.values(media).find((x) => x.path === file)
        if (!m) {
          m = await this.edits.addMedia(file, { type: 'iv', label: `${sc.location || sc.heading} · ${sh.action.slice(0, 40)}`, production: v.id })
          media[m.id] = m
        }
        // a continuous shot opens with a replay of the previous take: its previews repeat the last 23 frames, its
        // finished take ("continued") the whole 4 s source. Either way the new footage is the preview's length less
        // those 23 frames, so the cut keeps that much from the end.
        let from = 0
        if (sh.filmedFrom === 'continue' && st.candidates?.length) {
          const pv = await probe(this.edits.ffprobe, await this.localCopy(st.candidates[0])).catch(() => null)
          const fresh = pv?.duration ? pv.duration - CONTINUE_OVERLAP : 0
          if (fresh > 0.5 && fresh < m.duration) from = +(m.duration - fresh).toFixed(3)
        }
        ops.push({ op: 'add_clip', media: m.id, track: 'V1', start: at, in: from, out: m.duration })
        at += m.duration - from
        placed++
      }
    const r = applyOps({ ...e, media }, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    this.edits.write(e)
    this.patch(id, (q) => (q.editId = e.id))
    return { editId: e.id, placed, missing, seconds: +at.toFixed(2) }
  }

  // ---------- the animatic ----------
  // The storyboard played as a film before anything is filmed: each sketch held for its shot's length with a slow
  // push-in, the shot's line in its voice where it has one (said first with voice, when the voice engine is set up),
  // and the words on screen. A shot with no sketch shows its action on a dark card. Saved in the app data's
  // productions\animatics and kept on the production as animatic { file, seconds, shots, at }.
  async animatic(id, { voice = false } = {}) {
    if (!this.edits?.ffmpeg) throw new Error('The animatic needs Techlit Studio on this PC.')
    if (voice) for (const sc of this.get(id).scenes) for (const sh of sc.shots) if (this.needsLine(sh)) await this.speak(id, sh.id).catch(() => {})
    const p = this.get(id)
    const plan = animaticPlan(p.scenes)
    if (!plan.length) throw new Error('Plan the storyboard first.')
    const [w, h] = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960] }[p.aspect] || [1280, 720]
    const dir = path.join(this.dir, 'animatics', p.id)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    const font = String(this.edits.fontFile || '').replace(/\\/g, '/').replace(/:/g, '\\:')
    const parts = []
    for (const [k, s] of plan.entries()) {
      const out = path.join(dir, `${String(k).padStart(3, '0')}.mp4`)
      const frames = Math.round(s.seconds * 24)
      // words on screen go through text files, so quotes and colons need no escaping
      const words = path.join(dir, `${k}.txt`)
      fs.writeFileSync(words, wrap(s.line || (s.sketch ? '' : s.action), Math.round(w / 26)))
      const label = path.join(dir, `${k}l.txt`)
      fs.writeFileSync(label, `${s.n}`)
      const text = (file, size, y, box) => `drawtext=fontfile='${font}':textfile='${file.replace(/\\/g, '/').replace(/:/g, '\\:')}':fontsize=${size}:fontcolor=white:x=(w-text_w)/2:y=${y}:line_spacing=6${box ? ':box=1:boxcolor=black@0.55:boxborderw=14' : ''}`
      const picture = s.sketch && fs.existsSync(s.sketch) ? ['-loop', '1', '-i', s.sketch] : ['-f', 'lavfi', '-i', `color=c=0x15171c:s=${w}x${h}:r=24`]
      const sound = s.voice && fs.existsSync(s.voice) ? ['-i', s.voice] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
      const push = s.sketch ? `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},zoompan=z='min(1+0.06*on/${frames},1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=24,` : ''
      const vf = `${push}${text(label, Math.round(h / 24), 'h/30', true).replace(':x=(w-text_w)/2', ':x=w/40')},${text(words, Math.round(h / (s.sketch ? 22 : 16)), s.sketch ? 'h-text_h-h/14' : '(h-text_h)/2', !!s.sketch)},format=yuv420p`
      await this.edits.run(['-y', ...picture, ...sound, '-filter_complex', `[0:v]${vf}[v];[1:a]aresample=48000,apad[a]`, '-map', '[v]', '-map', '[a]', '-t', String(s.seconds), '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ac', '2', '-ar', '48000', out])
      parts.push(out)
    }
    const list = path.join(dir, 'parts.txt')
    fs.writeFileSync(list, parts.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'))
    const file = path.join(this.dir, 'animatics', `${p.id}.mp4`)
    await this.edits.run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', file])
    fs.rmSync(dir, { recursive: true, force: true })
    const seconds = +plan.reduce((n, s) => n + s.seconds, 0).toFixed(2)
    const animatic = { file, seconds, shots: plan.length, sketched: plan.filter((s) => s.sketch).length, voiced: plan.filter((s) => s.voice).length, at: now() }
    this.patch(id, (q) => (q.animatic = animatic))
    return { ...animatic, plan }
  }
}

// Words broken into lines of about n characters, for text drawn on the animatic.
function wrap(text, n) {
  const lines = []
  let line = ''
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > n) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines.join('\n')
}
