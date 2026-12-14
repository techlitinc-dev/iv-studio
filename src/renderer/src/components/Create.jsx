import { useEffect, useMemo, useRef, useState } from 'react'
import { useSelection } from '../selection'
import { ask } from './Confirm'
import RecordLine from './RecordLine'
import { SHOT_MARKS, STATE_NAME } from '../../../service/shotstatus'
import { ANGLES, cameraText, cleanCamera, MOVEMENTS, PACES, SHOT_SIZES } from '../../../service/camera'
import { MOTION_PRINCIPLES, MOTION_STYLES, motionPhrase, motionTags } from '../../../service/contract'
import Stage from './Stage'
import QuickBar, { showBelow } from './AudioQuick'
import { sendIdea } from './PromptWriter'
import { MediaEditor, MediaTile } from './MediaEditor'
import PromptWriter from './PromptWriter'
import { LoraPicker, LoraThumb, loraTitle, useYours } from './Loras'
import Findings from './Findings'
import { MentionBox, MentionNotes, PlaceDialog } from './Mentions'
import { blocking, lintPrompt } from '../../../service/lint'
import { fileUrl } from './edit/model'
import { AspectGlyph, DropIcon, StepHead } from './CreateKit'
import { pretty as refmodTitle, RefModIcon, RefModPicker } from './CharacterSources'
import { lintSeedance } from '../../../service/seedlint'
import { confirmSpend, dollars } from './ComfyAccount'
import { SpeedRow } from './Speed'
import { finishFor, previewFor, savedPreviewMp, savedSpeed, speedOf } from '../../../service/speed'
import Starters from './Starters'
import { CinemaChips, CinemaPicker, PromptTools, useSlate } from './CraftKit'
import { withSetups, withoutSetups } from '../../../service/setuptext'
import { cleanForm } from '../../../service/createform'
import { starterById, starterForm } from '../starters'
import TemplateBar from './Templates'
import SavedShotsBar from './SavedShots'
import { PromptDiff } from './Compare'
import { showFor } from '../../../service/bible'
import { PICTURE_ROLES, REFMOD_ROLES } from '../../../service/lookbrief'

// the preview pass's tested sampler and scheduler (plan.js DEFAULTS)
const SAMPLER_DEFAULT = 'er_sde'
const SCHEDULER_DEFAULT = 'beta'
// the speed preset the form's preview size, steps and takes match (service/speed.js), or null (Custom)
const finishLabel = (f) => `${f.megapixels} MP${f.upscale2x ? ' + 2x' : ''}`
const speedOfForm = (f) => speedOf({ megapixels: f.megapixels, steps: f.steps, previews: f.previews })

// [id, label, hint, the hint in plain words (Simple words)]
const MODES = [
  ['text', 'Text', 'Just the prompt.', 'Describe it in words; nothing else needed.'],
  ['reference', 'References', 'Pictures, videos or audio guide the shot. Name them <Picture 1>, <Video 1>, <Audio 1>.', 'Your own pictures, clips or sounds steer the shot. Call them <Picture 1>, <Video 1>, <Audio 1> in your words.'],
  ['frames', 'First / last frame', 'The clip opens on picture 1 and, optionally, ends on picture 2.', 'The video starts on your picture, and can end on a second one.'],
  ['continue', 'Continue a video', 'Carries a clip on from its last frames. Hunt takes, then finish the whole video at full size.', 'Picks up where a video ends and keeps it going.']
]
const ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
const PREVIEW_MP = [0.3, 0.4, 0.6, 0.8]
// Preview quality: the turbo add-on Techlit Studio uses (DMAD) was trained for 4 steps; Standard gives it 8. A finish
// re-uses the picked preview's latent, so the 2 MP pass is the same either way.
const QUALITY = [
  [4, 'Draft', '4 steps: about 40% quicker previews, a touch softer. Good for hunting.'],
  [8, 'Standard', '8 steps: the default.']
]

const TEMPLATE = `integrated_multimodal_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. A medium close-up of {char}, a woman wearing ___, ___. The camera is handheld, a gentle sway. {char} (S1) ___, then says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

const REF_TEMPLATE = `subject_definitions: <Subject 1> is {char}, a woman. <Subject 2> is the ___ from <Picture 1>.

retention_analysis: <Picture 1>: reference - the location keeps ___; the camera position follows the description.

detailed_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. In the ___ from <Picture 1>. {char} is wearing ___. {char} (S1) ___ and says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

// Seedance 2.5 (Comfy credits): references are @image1, @video1, @audio1 in attach order; plain sentences.
const SEEDANCE_TEMPLATE = `{char}, a woman in her late twenties wearing ___, ___ in ___. Cinematic and realistic, ___ light.

One continuous medium shot, ___ camera.
0-2 seconds: ___. End state: ___.
2-5 seconds: ___. Dialogue language: American English. {char} says quietly: "___" End state: ___.

Audio: ___.

Pure video, no subtitles, no on-screen text, no background music.`
const TIERS = [
  ['draft', 'Draft · 480p', 'Quick and cheap to hunt with. Finish the one you pick at 1080p with Seedance, or free on this PC.'],
  ['flash480', 'Flash · 480p', 'Seedance 2.5 Flash: cheaper and quicker than Draft. Its takes are finished already (they can’t go up to 1080p with Seedance).'],
  ['flash720', 'Flash · 720p', 'Seedance 2.5 Flash at 720p: cheaper than 720p, final straight away.'],
  ['720p', '720p', 'Final quality straight away.'],
  ['1080p', '1080p', 'Final quality, full HD.']
]
// Seedance's own words for the mode cards
const SD_HINTS = {
  text: 'Just the prompt. A character comes along as their face picture.',
  reference: 'Up to 30 pictures, 10 clips and 10 sounds. Name them @image1, @video1, @audio1.',
  frames: 'Opens on picture 1 and, optionally, lands on picture 2.',
  continue: 'Carries a clip on for the length you set. One take.'
}
const ENGINES = [
  ['h3', 'MiniMax H3', 'On this PC · free'],
  ['ltx', 'LTX 2.5', 'On this PC · free · quick'],
  ['seedance', 'Seedance 2.5', 'Comfy credits · priced first']
]
// LTX 2.5 (service/ltx.js): words, or a first (and last) frame; no characters, LoRAs or voice lines
const LX_HINTS = {
  text: 'Just the prompt, in one plain paragraph.',
  frames: 'Opens on picture 1 and, optionally, lands on picture 2. Keeps a person the same through their picture.'
}
const LTX_TEMPLATE = 'A 3D animated short in a warm, soft style. A ___ in ___, ___ light. ___ happens, step by step. The camera slowly ___. We hear ___, and ___ says, "___".'

const base = (p) => p.split(/[\\/]/).pop()
// A new shot's form (New, and what Create opens on before anything is remembered)
const FRESH_FORM = {
  projectId: null, // set when editing a shot's run: the new run joins that shot
  projectName: '',
  engine: 'h3', // 'h3' (this PC) or 'seedance' (Comfy credits)
  variant: 'h3', // with engine 'h3': 'h3' (MiniMax H3) or 'pika' (Pika H3 Flex: its adapter + six-step schedule)
  fast: false, // with variant 'pika': SelfLift two-stage sampling + sol-attn sparse attention + the Sol VAE
  tier: 'draft',
  audio: true,
  mode: 'text',
  character: 'none',
  with: [], // others in the shot (GitHub #30): they come along as their face pictures (cast.js withCast)
  prompt: '',
  aspect: '16:9',
  megapixels: 0.4,
  seconds: 5,
  previews: 3,
  seed: 4242,
  steps: 8,
  sampler: SAMPLER_DEFAULT,
  scheduler: SCHEDULER_DEFAULT,
  media: [],
  overlapFrames: 22,
  voiceLine: null,
  refmods: [],
  retention: 1,
  extraLoras: [],
  beats: [], // timed beats (beats.js): the shot directed moment by moment, compiled into the prompt
  motion_style: 'live_action', // the Motion and Performance style (contract.js): how the principles read
  intent: null, // the Shot Contract's intent (contract.js): why the shot exists and what changes in it
  locks: null, // the Shot Contract's locks: what holds across the take (contract.js)
  camera: null, // the structured camera pick (camera.js): size, angle, movement, pace
  enhance: false, // the prompt enhancer (promptenhance.js): natural motion & cinematic texture, added at render time
  enhanceStrength: 'full' // 'light': a touch, not a rewrite
}
const MAX_BEATS = 5 // beats.js MAX_BEATS
// the parts of a form a speed preset sets; they don't count as a change of setup
const SPEED_KEYS = ['megapixels', 'steps', 'previews']
const setupOf = (f) => JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => !['projectId', 'projectName', 'voiceItem', ...SPEED_KEYS].includes(k)).map(([k, v]) => [k, k === 'media' ? (v || []).map((m) => m.path) : v])))
const FRESH_SETUP = setupOf(FRESH_FORM)
// The first <d>[Language] …</d> in a prompt takes the spoken words; a prompt without one is left alone.
const DIALOGUE = /<d>\[([^\]]+)\][^<]*<\/d>/
const withLine = (prompt, text) => {
  const m = DIALOGUE.exec(prompt)
  return m ? prompt.replace(m[0], `<d>[${m[1]}] ${text}</d>`) : prompt
}

export default function Create({ setup, characters, notify, openShot, go, openMuseWorkflow, openMuseBrowser, openMuseLocal, incomingLine, clearIncomingLine, incomingLora, clearIncomingLora, incomingPicture, clearIncomingPicture, incomingLookdev, clearIncomingLookdev, incomingCharacter, clearIncomingCharacter, incomingRun, clearIncomingRun, kindSwitch }) {
  // the speed preset saved in Settings → Your PC (service/speed.js)
  const [savedId, setSavedId] = useState('quality')
  const [form, setForm] = useState(() => structuredClone(FRESH_FORM))

  const [advanced, setAdvanced] = useState(false)
  const [pickingRefmod, setPickingRefmod] = useState(false)
  // the samplers and schedulers this ComfyUI offers, read when Advanced first opens
  const [samplers, setSamplers] = useState(null)
  useEffect(() => {
    if (advanced && !samplers) window.ivstudio.samplers().then(setSamplers, () => setSamplers({ samplers: [], schedulers: [] }))
  }, [advanced])
  // the defaults Check my PC chose for this computer (Settings → Your PC); a fresh form only
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => {
      // the saved speed preset (Settings → Your PC, picked by Check my PC) sets a fresh form's size, steps and takes
      const id = savedSpeed(s)
      setSavedId(id)
      // and the saved first-render size (Settings → Your PC → First renders) its preview size
      const mp = savedPreviewMp(s)
      setForm((f) => (f.projectId || f.megapixels !== 0.4 || f.steps !== 8 || f.previews !== 3 ? f : { ...f, ...previewFor(id), ...(mp ? { megapixels: mp } : {}) }))
    }, () => {})
  }, [])
  // faces: a character's own picture, else its ready-made picture from the catalog (as on Characters)
  const [catalog, setCatalog] = useState([])
  useEffect(() => {
    window.ivstudio.characters.catalog?.().then(setCatalog, () => {})
  }, [])
  const faceOf = (c) => c?.picture || catalog.find((x) => x.id === c?.id)?.picture || null
  // ComfyUI's LoRA names, so the character note can say when a LoRA isn't there
  const [loraNames, setLoraNames] = useState([])
  useEffect(() => {
    window.ivstudio.characters.loras?.().then((l) => setLoraNames(l || []), () => {})
  }, [])
  // the Seedance qualities this ComfyUI can make (Flash needs a ComfyUI newer than 0.45.0); all until it answers
  const [tiersHere, setTiersHere] = useState(null)
  useEffect(() => {
    window.ivstudio.render.seedanceTiers?.().then((t) => setTiersHere(t?.length ? t : null), () => {})
  }, [])
  const tiersShown = TIERS.filter(([id]) => !tiersHere || tiersHere.includes(id) || form.tier === id)
  // @ mentions: the cast and places a prompt can name (cast.js), and the new-place dialog with what to do after it
  const [members, setMembers] = useState([])
  const [newPlace, setNewPlace] = useState(null)
  // the Cinematography picker (CraftKit): the setups whose phrases are in the prompt
  const [cinema, setCinema] = useState([])
  const [cinemaOpen, setCinemaOpen] = useState(false)
  const slate = useSlate()
  useEffect(() => {
    window.ivstudio.cast.list().then(setMembers, () => setMembers([]))
  }, [characters])
  const [plan, setPlan] = useState(null)
  const [planError, setPlanError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [filmCtx, setFilmCtx] = useState(null)
  const openMuse = (scope) => {
    if (!filmCtx || !openMuseWorkflow) return
    openMuseWorkflow({ filmId: filmCtx.filmId, sceneId: filmCtx.sceneId, shotId: scope === 'shot' ? filmCtx.shotId : null })
  }
  const browseMuse = (scope) => {
    if (!filmCtx || !openMuseBrowser) return
    openMuseBrowser({ filmId: filmCtx.filmId, sceneId: filmCtx.sceneId, shotId: scope === 'shot' ? filmCtx.shotId : null })
  }
  const localMuse = (scope) => {
    if (!filmCtx || !openMuseLocal) return
    openMuseLocal({ filmId: filmCtx.filmId, sceneId: filmCtx.sceneId, shotId: scope === 'shot' ? filmCtx.shotId : null })
  }
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  // Per-film Create setups (createsetups.js, Tushar's plan): the setup saved against this shot, approved when
  // final. The gate compares the live form against the approved snapshot — change anything and the shot must be
  // re-approved before it renders or a Director workflow is built from it.
  const setupKeyOf = (f) => {
    try {
      return JSON.stringify(cleanForm(f))
    } catch {
      return JSON.stringify({ prompt: f.prompt, seconds: f.seconds, media: (f.media || []).map((m) => m.path) })
    }
  }
  const [setups, setSetups] = useState(null)
  const reloadSetups = () => {
    if (filmCtx?.filmId) window.ivstudio.createSetups.get(filmCtx.filmId).then(setSetups, () => setSetups(null))
    else setSetups(null)
  }
  useEffect(() => {
    reloadSetups()
  }, [filmCtx?.filmId])
  const gated = !!(filmCtx?.filmId && filmCtx?.shotId)
  const gateEntry = gated ? setups?.shots?.[filmCtx.shotId] : null
  const gate = !gated ? 'open' : !gateEntry?.approved ? 'draft' : gateEntry.runKey === setupKeyOf(form) ? 'approved' : 'stale'
  const [approving, setApproving] = useState(false)
  const approveSetup = async () => {
    if (!gated || approving) return null
    setApproving(true)
    try {
      const entry = await window.ivstudio.createSetups.approve(filmCtx.filmId, filmCtx.sceneId, filmCtx.shotId, form)
      setSetups((s) => ({ scenes: s?.scenes || {}, shots: { ...(s?.shots || {}), [filmCtx.shotId]: entry } }))
      notify(`Setup approved for scene ${filmCtx.sceneN}, shot ${filmCtx.shotN}. Renders and the Director workflow use this snapshot; change anything and approve again.`, 'info')
      return entry
    } finally {
      setApproving(false)
    }
  }
  const saveSceneDefault = async () => {
    if (!filmCtx?.filmId) return
    await window.ivstudio.createSetups.saveScene(filmCtx.filmId, filmCtx.sceneId, form)
    notify(`Saved as the default setup for scene ${filmCtx.sceneN}. Its shots inherit it until approved on their own.`, 'info')
  }
  const approveSceneSetup = async () => {
    if (!filmCtx?.filmId || approving) return
    setApproving(true)
    try {
      await window.ivstudio.createSetups.approveScene(filmCtx.filmId, filmCtx.sceneId, form)
      notify(`Scene ${filmCtx.sceneN} setup approved. Every shot in this scene without its own setup inherits it for Overnight and Director workflows.`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setApproving(false)
    }
  }
  const openOvernight = () => {
    if (!filmCtx?.filmId) return
    window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'queue', section: 'video', queueMode: 'approved', queueFilmId: `project:${filmCtx.filmId}` } }))
  }

  // Create's memory (src/service/createmem.js): Create opens set up as it was last left or run, unless something
  // was sent here to start from (a run to edit, a line, a starter...). Every change is kept; New empties the form.
  const [last, setLast] = useState(null) // the remembered setup's note, while the form is still that setup
  const memReady = useRef(false)
  const openedOn = useRef(null)
  const formNow = useRef(form)
  formNow.current = form
  // files probed again for their tiles; ones that are gone are left out
  const withInfo = async (list) =>
    (
      await Promise.all(
        (list || []).map((m) =>
          window.ivstudio.media.probe(m.path).then(
            (info) => ({ ...m, info }),
            () => null
          )
        )
      )
    ).filter(Boolean)
  const filled = async (saved) => {
    const media = saved.media ? await withInfo(saved.media) : undefined
    const voice = saved.voiceLine ? (await withInfo([{ kind: 'audio', path: saved.voiceLine }]))[0] || null : saved.voiceLine === undefined ? undefined : null
    const known = (id) => !characters?.length || characters.some((c) => c.id === id)
    return {
      ...saved,
      ...(media ? { media } : {}),
      ...(voice !== undefined ? { voiceLine: voice?.path || null, voiceItem: voice } : {}),
      ...(saved.character && !known(saved.character) ? { character: 'none' } : {}),
      ...(saved.with ? { with: saved.with.filter(known) } : {})
    }
  }
  useEffect(() => {
    let live = true
    window.ivstudio.createMemory
      .get('video')
      .then(async (m) => {
        const saved = m.last?.form
        if (saved && setupOf({ ...FRESH_FORM, ...saved }) !== FRESH_SETUP) {
          const patch = await filled(saved)
          if (live && setupOf(formNow.current) === FRESH_SETUP && !formNow.current.projectId) {
            const next = { ...structuredClone(FRESH_FORM), ...patch, projectId: null, projectName: '' }
            openedOn.current = setupOf(next)
            setForm(next)
            setLast(m.last)
          }
        }
      })
      .catch(() => {})
      .finally(() => (memReady.current = true))
    return () => (live = false)
  }, [])
  useEffect(() => {
    if (!memReady.current) return
    if (last && setupOf(form) !== openedOn.current) setLast(null)
    const t = setTimeout(() => window.ivstudio.createMemory.saveLast('video', form).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [form])
  function startNew() {
    setFilmCtx(null)
    setForm({ ...structuredClone(FRESH_FORM), ...previewFor(savedId) })
    setStarter(null)
    setLast(null)
  }
  // a template: everything set up, with the prompt and the media only when asked for
  const pickTemplate = (f, { prompt, media }) => {
    const { projectId, projectName, voiceItem, ...rest } = f
    if (!prompt) delete rest.prompt
    if (!media) (delete rest.media, delete rest.voiceLine)
    return rest
  }
  async function applyTemplate(t) {
    setFilmCtx(null)
    const patch = await filled(t.form)
    setForm((f) => ({ ...f, ...patch, ...(!t.form.media && patch.mode !== f.mode ? { media: [] } : {}) }))
    setStarter(null)
  }
  // a saved shot (savedshots.js) loads whole: every setting back, as a new shot (no run to join)
  async function loadSavedShot(shot) {
    setFilmCtx(null)
    const patch = await filled(shot.form)
    setForm({ ...structuredClone(FRESH_FORM), ...patch, projectId: null, projectName: '' })
    setStarter(null)
    notify(`Loaded "${shot.name}" — every setting is back. Save shot under the same name keeps it updated.`, 'info')
  }
  // the enhancer's preview (promptenhance.js): the same pass the render runs when the toggle is on, with the
  // full brief (media roles, stacked LoRAs, RefMods, beats) and reference frames so Hermes sees what you attached
  const [enhancing, setEnhancing] = useState(false)
  const [enhancePreview, setEnhancePreview] = useState(null)
  const [writerEngine, setWriterEngine] = useState('local')
  useEffect(() => {
    window.ivstudio.prompts.status().then((s) => setWriterEngine(s?.engine || 'local'), () => {})
  }, [])
  const writerLabel = { hermes: 'Hermes', claude: 'Claude', codex: 'ChatGPT' }[writerEngine] || 'the prompt writer'
  async function previewEnhance() {
    setEnhancing(true)
    try {
      const r = await window.ivstudio.prompts.enhance({
        ...form,
        character: charName || null,
        hasCharPlaceholder: !!char,
        media: form.media.map((m) => ({ kind: m.kind, file: m.path, ...(m.softMouth ? { softMouth: true } : {}), ...(m.previs ? { previs: true } : {}), ...(m.role ? { role: m.role } : {}), ...(m.roleHint ? { roleHint: m.roleHint } : {}), ...(m.lookdev ? { lookdev: m.lookdev } : {}) })),
        strength: form.enhanceStrength
      })
      setEnhancePreview({ before: form.prompt, after: r.prompt, reply: r.reply, warnings: r.warnings || [], loraNotes: r.loraNotes || [], valid: r.valid !== false })
      if (r.visionWarning) notify(r.visionWarning, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setEnhancing(false)
    }
  }
  const engineName = (id) => ENGINES.find(([e]) => e === id)?.[1] || 'MiniMax H3'
  const templateSummary = (f) =>
    [f.engine === 'h3' && f.variant === 'pika' ? `Pika H3 Flex${f.fast ? ' · fast' : ''}` : engineName(f.engine), MODES.find(([id]) => id === f.mode)?.[1], characters?.find?.((c) => c.id === f.character)?.name, f.aspect, f.seconds && `${f.seconds} s`, f.extraLoras?.length && `${f.extraLoras.length} LoRA${f.extraLoras.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ')
  // an iv:go with a mode (App.jsx) can open Create on that mode
  useEffect(() => {
    const go = (e) => e.detail?.create === 'video' && e.detail.mode && set({ mode: e.detail.mode, media: [] })
    window.addEventListener('iv:learn', go)
    return () => window.removeEventListener('iv:learn', go)
  }, [])

  useEffect(() => {
    // a picked character that was deleted falls back to None (the default)
    if (form.character !== 'none' && !characters.some((c) => c.id === form.character)) set({ character: 'none' })
    if (form.with?.some((id) => !characters.some((c) => c.id === id))) set({ with: form.with.filter((id) => characters.some((c) => c.id === id)) })
  }, [characters])

  const request = useMemo(() => {
    const { projectId, projectName, voiceItem, ...r } = form
    // a Continue shot made here hunts takes and gets the full finish (plan.js continueFull)
    return { ...r, ...(r.mode === 'continue' && r.engine !== 'seedance' ? { continueFull: true } : {}), speed: speedOfForm(form) || undefined, character: r.character ?? 'none', with: r.engine === 'seedance' ? undefined : (r.with || []).filter((id) => id !== r.character), media: r.media.map((m) => ({ kind: m.kind, file: m.path, ...(m.softMouth ? { softMouth: true } : {}), ...(m.previs ? { previs: true } : {}), ...(m.role ? { role: m.role } : {}), ...(m.roleHint ? { roleHint: m.roleHint } : {}), ...(m.lookdev ? { lookdev: m.lookdev } : {}) })) }
  }, [form])
  const speed = request.speed || null
  // a Custom shot finishes like the saved preset (the Finish panel's default too)
  const finishSpeed = speed || savedId

  const sd = form.engine === 'seedance'
  const lx = form.engine === 'ltx'
  // H3's own controls (LoRAs, RefMods, speed presets, the checker...) show for H3 only
  const h3 = !sd && !lx
  // the length each model makes: H3 1-15 s, LTX 2-20 s, Seedance 4-30 s
  const lenMin = sd ? 4 : lx ? 2 : 1
  const lenMax = sd ? 30 : lx ? 20 : 15
  // for the chat: how this shot is set up so far (selection.js); the prompt's own words stay here
  const charName = characters?.find?.((c) => c.id === form.character)?.name
  useSelection(
    'create',
    { setup: `${sd ? 'Seedance 2.5' : lx ? 'LTX 2.5' : form.variant === 'pika' ? `Pika H3 Flex${form.fast ? ' fast' : ''}` : 'MiniMax H3'}, ${form.mode} mode, ${charName || 'no character'}${h3 && form.with?.length ? ` with ${form.with.map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean).join(', ')}` : ''}, ${form.aspect}, ${form.seconds} s, ${form.media.length} reference${form.media.length === 1 ? '' : 's'}${form.extraLoras.length ? `, ${form.extraLoras.length} LoRA${form.extraLoras.length === 1 ? '' : 's'}` : ''}, prompt ${form.prompt.trim() ? `${form.prompt.trim().split(/\s+/).length} words` : 'empty'}` },
    [form.engine, form.variant, form.fast, form.mode, form.character, (form.with || []).join(','), form.aspect, form.seconds, form.media.length, form.extraLoras.length, form.prompt.length > 0, Math.round(form.prompt.length / 40)]
  )
  // the shot has a spoken line (or a voice line): a reference video's mouth can't be softened then (softmouth.js)
  const talks = !!form.voiceLine || /<d>[\s\S]*?\S[\s\S]*?<\/d>/.test(form.prompt || '')
  // Seedance: what the hunt would cost, from ComfyUI's own price for each take (pricing.js)
  const [price, setPrice] = useState(null)
  // the quick bar's idea, handed to the prompt writer below when Write it for me is pressed
  const [quickIdea, setQuickIdea] = useState('')
  // how long this hunt will take here, from this machine's own renders (src/service/timing.js)
  const [eta, setEta] = useState(null)
  useEffect(() => {
    if (!sd) return setPrice(null)
    let live = true
    const t = setTimeout(() => {
      window.ivstudio.render
        .price({ ...request, prompt: request.prompt || 'x' })
        .then((p) => live && setPrice(p))
        .catch(() => live && setPrice(null))
    }, 250)
    return () => ((live = false), clearTimeout(t))
  }, [request, sd])

  useEffect(() => {
    let live = true
    const probe = { ...request, prompt: request.prompt || 'x' }
    window.ivstudio.render
      .plan(probe, finishFor(request.speed || savedId, { upscale2x: setup?.caps?.upscale2x !== false }))
      .then((p) => live && (setPlan(p), setPlanError(null)))
      .catch((err) => live && (setPlan(null), setPlanError(err.message)))
    return () => {
      live = false
    }
  }, [request, savedId])

  // The manifest panel's pre-flight (preflight.js): files gone from this PC, LoRAs no folder has, heavy
  // stacking, lines too long for the shot — debounced like the price
  const [pre, setPre] = useState([])
  useEffect(() => {
    let live = true
    const t = setTimeout(
      () =>
        window.ivstudio.render
          .preflight(request)
          .then((x) => live && setPre(x))
          .catch(() => live && setPre([])),
      300
    )
    return () => ((live = false), clearTimeout(t))
  }, [request])

  // The shot's director marks and manual label (shotstatus.js), kept on its project record
  const [mark, setMark] = useState(null)
  const [label, setLabel] = useState('')
  useEffect(() => {
    let live = true
    if (!form.projectId) {
      setMark(null)
      setLabel('')
      return
    }
    window.ivstudio.projects
      .get(form.projectId)
      .then(({ project }) => live && (setMark(project?.status || null), setLabel(project?.label || '')))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [form.projectId])
  async function pickMark(m) {
    const next = mark === m ? null : m
    setMark(next)
    await window.ivstudio.projects.setStatus(form.projectId, next).catch(() => setMark(mark))
  }
  async function saveLabel() {
    const p = await window.ivstudio.projects.setLabel(form.projectId, label).catch(() => null)
    if (p) setLabel(p.label || '')
  }

  async function addMedia(kind) {
    addFiles((await window.ivstudio.files.pick(kind)).map((path) => ({ kind, path })))
  }
  // Adds [{kind, path}] in one update (so several kinds dropped at once all land), each probed for the tile.
  async function addFiles(list) {
    if (!list.length) return
    const added = await Promise.all(list.map(async (m) => ({ ...m, info: await window.ivstudio.media.probe(m.path).catch(() => null) })))
    setForm((f) => {
      const limit = f.mode === 'frames' ? (f.keyframes ? 6 : 2) : f.mode === 'continue' ? 1 : 12
      return { ...f, media: [...(f.mode === 'continue' ? [] : f.media), ...added].slice(0, limit) }
    })
  }

  // A line spoken in the character's voice (here, or from Audio > Lines) becomes the voice line, and its
  // words go into the prompt's dialogue so H3 says what it lip-syncs. A song from Audio > Music becomes the
  // voice line as it is.
  const [say, setSay] = useState('')
  const [speaking, setSpeaking] = useState(false)
  async function takeLine(line) {
    const info = await window.ivstudio.media.probe(line.file).catch(() => null)
    // a song (Music): it becomes what the character sings to; the prompt is the person's to write
    if (line.kind === 'music') {
      set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info } })
      notify(`"${line.name}" is the voice line now. Click its tile to trim it to the shot, and say in the prompt that they sing.`, 'info')
      return
    }
    const prompt = withLine(form.prompt.trim() ? form.prompt : form.mode === 'reference' ? REF_TEMPLATE : TEMPLATE, line.text)
    set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info }, prompt })
    if (!DIALOGUE.test(prompt)) notify('The line is the voice line now. Put the same words in the prompt, inside <d>[English] …</d>.', 'info')
  }
  async function speakLine() {
    setSpeaking(true)
    try {
      await takeLine(await window.ivstudio.voices.speak({ voiceId: char.voiceId, text: say }))
      setSay('')
    } catch (err) {
      notify(err.message)
    } finally {
      setSpeaking(false)
    }
  }
  useEffect(() => {
    if (!incomingLine) return
    takeLine(incomingLine)
    clearIncomingLine?.()
  }, [incomingLine])
  // "Edit and run again" from a shot: its run as written (mentions and local files), to change and render into that shot
  useEffect(() => {
    if (!incomingRun) return
    setFilmCtx(null)
    const { request: q, asked, projectId, projectName } = incomingRun
    const media = (asked?.media || q.media || []).map((m) => ({
      kind: m.kind,
      path: m.file || m.path,
      ...(m.softMouth ? { softMouth: true } : {}),
      ...(m.roleHint ? { roleHint: m.roleHint } : {}),
      ...(m.role ? { role: m.role } : {}),
      ...(m.previs ? { previs: true } : {}),
      ...(m.lookdev ? { lookdev: m.lookdev } : {})
    }))
    setForm((f) => ({
      ...f,
      projectId,
      projectName,
      mode: asked?.mode || q.mode,
      keyframes: q.keyframes || null,
      engine: asked?.engine || q.engine || 'h3',
      variant: q.variant || 'h3',
      fast: q.fast || false,
      tier: asked?.tier || q.tier || f.tier,
      audio: asked?.audio ?? q.audio ?? true,
      character: q.character ?? 'none',
      with: asked?.with || q.with || [],
      prompt: asked?.prompt ?? q.prompt,
      aspect: q.aspect || f.aspect,
      megapixels: q.megapixels || f.megapixels,
      seconds: q.seconds || f.seconds,
      previews: q.previews || f.previews,
      seed: q.seed ?? f.seed,
      steps: q.steps || f.steps,
      sampler: q.sampler || SAMPLER_DEFAULT,
      scheduler: q.scheduler || SCHEDULER_DEFAULT,
      overlapFrames: q.overlapFrames || f.overlapFrames,
      refmods: q.refmods || [],
      retention: q.retention ?? 1,
      extraLoras: q.extraLoras || [],
      enhance: q.enhance ?? false,
      enhanceStrength: q.enhanceStrength === 'light' ? 'light' : 'full',
      beats: asked?.beats || q.beats || [],
      motion_style: asked?.motion_style || q.motion_style || 'live_action',
      intent: asked?.intent ?? q.intent ?? null,
      locks: asked?.locks ?? q.locks ?? null,
      camera: asked?.camera ?? q.camera ?? null,
      voiceLine: asked?.voiceLine || null,
      voiceItem: asked?.voiceLine ? { kind: 'audio', path: asked.voiceLine } : null,
      media
    }))
    media.forEach((m, i) => window.ivstudio.media.probe(m.path).then((info) => setForm((f) => ({ ...f, media: f.media.map((x, j) => (j === i && x.path === m.path ? { ...x, info } : x)) })), () => {}))
    // from a finished version (Continue from this, or its last frame): a new shot that starts where it ended
    if (incomingRun.from === 'continue') notify('A new shot that carries the finished version on. Say what happens next, or let Write it for me look at its last frame.', 'info')
    else if (incomingRun.from === 'frames') notify('A new shot that opens on the last frame. Say what happens next, or let Write it for me look at it.', 'info')
    else if (incomingRun.from === 'film' && incomingRun.film) {
      // remember the film scene this shot belongs to, so the page can open the scene's Director workflow
      const { id, name, sceneId, shotId, scene, shot } = incomingRun.film
      if (sceneId) setFilmCtx({ filmId: id, filmName: name, sceneId, shotId, sceneN: scene, shotN: shot })
      else window.ivstudio.productions
        .get(id)
        .then((p) => setFilmCtx((p?.scenes?.[scene - 1]?.id ? { filmId: id, filmName: name, sceneId: p.scenes[scene - 1].id, shotId, sceneN: scene, shotN: shot } : null)), () => setFilmCtx(null))
      notify(`Scene ${incomingRun.film.scene}, shot ${incomingRun.film.shot} of ${incomingRun.film.name} — What happens and the prompt are filled from the story, with everything Film it would use. Change anything and hunt: the takes go back to the film's storyboard.`, 'info')
    }
    clearIncomingRun?.()
  }, [incomingRun])
  // Start from an example (starters.js): the row on this page, or the welcome wizard's "Make your first shot"
  const [starter, setStarter] = useState(null)
  const applyStarter = (s) => {
    setFilmCtx(null)
    setForm((f) => ({ ...f, ...starterForm(s) }))
    setStarter(s.id)
  }
  const promptNow = useRef('')
  promptNow.current = form.prompt
  useEffect(() => {
    const pick = (e) => {
      const s = starterById(e.detail?.id)
      // never over words someone has already written
      if (s && !promptNow.current.trim()) applyStarter(s)
    }
    window.addEventListener('iv:starter', pick)
    return () => window.removeEventListener('iv:starter', pick)
  }, [])
  // "New shot" with a character from the dashboard
  useEffect(() => {
    if (!incomingCharacter) return
    set({ character: incomingCharacter, with: [] })
    clearIncomingCharacter?.()
  }, [incomingCharacter])

  // The LoRA tray: each LoRA as its picture with a strength slider. A LoRA's trigger words go into the
  // prompt when it's added (the shot's first description), unless the person turned that off for it.
  const [picking, setPicking] = useState(false)
  const [yours, , reloadYours] = useYours()
  const loraInfo = (name) => yours?.find((x) => x.name === name)
  function addLora({ name, words = [], title, strength: suggested }) {
    if (form.extraLoras.some((l) => l.name === name)) return notify(`${title || loraTitle(name)} is already in the shot.`, 'info')
    const info = loraInfo(name)
    // the person's own setting, else the strength a Recommended LoRA suggests, else 1
    const strength = info?.prefs?.strength ?? suggested ?? 1
    const auto = info?.prefs?.autoTrigger !== false
    const add = auto ? words.filter((w) => w && !form.prompt.includes(w)) : []
    const prompt = add.length ? (/\[Shot 1\] /.test(form.prompt) ? form.prompt.replace('[Shot 1] ', `[Shot 1] ${add.join(', ')}. `) : `${add.join(', ')}. ${form.prompt}`) : form.prompt
    set({ extraLoras: [...form.extraLoras, { name, strength }], prompt })
    if (add.length) notify(`Added ${title || loraTitle(name)} and its trigger words (${add.join(', ')}) to the prompt.`, 'info')
    setPicking(false)
    reloadYours()
  }
  useEffect(() => {
    if (!incomingLora) return
    addLora(incomingLora)
    clearIncomingLora?.()
  }, [incomingLora])
  // a picture from Create -> Image or LookDev (Use as first frame): the shot opens on it, as its first frame
  useEffect(() => {
    if (!incomingPicture) return
    const file = typeof incomingPicture === 'string' ? incomingPicture : incomingPicture.file
    const lookDna = typeof incomingPicture === 'object' ? incomingPicture.lookDna : null
    if (!file) return clearIncomingPicture?.()
    set({ mode: 'frames', media: [], keyframes: null })
    addFiles([{ kind: 'picture', path: file, ...(lookDna ? { lookdev: { file, lookDna } } : {}) }])
    clearIncomingPicture?.()
  }, [incomingPicture])

  // a LookDev picture (Send as reference) or a shot's approved LookDev frames (one-take keyframes):
  // appended with LookDev provenance and Look DNA; the rest of the form stays as it is.
  useEffect(() => {
    if (!incomingLookdev) return
    const payload = typeof incomingLookdev === 'string' ? { files: [incomingLookdev] } : incomingLookdev
    const files = payload.files || (payload.file ? [payload.file] : [])
    if (!files.length) return clearIncomingLookdev?.()
    const isKeyframes = Array.isArray(payload.files) && payload.files.length >= 2 && payload.keyframes
    if (!isKeyframes && (formNow.current.mode === 'frames' || formNow.current.mode === 'continue')) {
      notify('The LookDev picture was not attached — Create is in Frames or Continue mode. Switch to References to use it.', 'info')
      clearIncomingLookdev?.()
      return
    }
    const roleHint = isKeyframes
      ? 'approved look development keyframe: match its exact character appearance, environment, materials, lighting and colour palette at this frame position'
      : 'approved look development frame: final character appearance, environment, materials, lighting and colour palette'
    const items = files.map((file) => ({ kind: 'picture', path: file, lookdev: { file, ...(payload.lookDna ? { lookDna: payload.lookDna } : {}) }, role: 'look_frame', roleHint }))
    Promise.all(items.map((m) => window.ivstudio.media.probe(m.path).catch(() => null))).then((infos) => {
      setForm((f) => ({
        ...f,
        mode: isKeyframes ? 'frames' : f.mode === 'text' ? 'reference' : f.mode,
        ...(isKeyframes ? { keyframes: payload.keyframes } : {}),
        media: [...(isKeyframes ? [] : f.media), ...items.map((m, i) => ({ ...m, ...(infos[i] ? { info: infos[i] } : {}) }))].slice(0, 12)
      }))
    })
    notify(isKeyframes ? `${files.length} approved LookDev frames attached as one-take keyframes — press Enhance with writer to direct the transitions.` : 'LookDev picture added as a reference. Approve the setup again to render with it.', 'info')
    clearIncomingLookdev?.()
  }, [incomingLookdev])

  // a microphone take (RecordLine) becomes the voice line like a picked recording
  async function useRecording(file) {
    const info = await window.ivstudio.media.probe(file).catch(() => null)
    set({ voiceLine: file, voiceItem: { kind: 'audio', path: file, info } })
  }
  // …and can go again: only takes made here (the recordings folder) are deleted from the disk
  async function deleteRecording() {
    const ok = await ask({ title: 'Delete this recording?', message: 'The file is removed from this PC. Shots already rendered keep their video; any shot still using it as its voice line loses it.', confirm: 'Delete', danger: true })
    if (!ok) return
    await window.ivstudio.voices.deleteRecording(form.voiceLine).catch((err) => notify(err.message))
    set({ voiceLine: null, voiceItem: null })
  }
  async function pickVoice() {
    const [file] = await window.ivstudio.files.pick('audio')
    if (file) set({ voiceLine: file, voiceItem: { kind: 'audio', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) } })
  }

  // Files dropped on the references area, sorted by kind; the mode decides which kinds it takes.
  const [dragOver, setDragOver] = useState(false)
  function dropMedia(e) {
    e.preventDefault()
    setDragOver(false)
    const kindOf = (p) => (/\.(png|jpe?g|webp|bmp)$/i.test(p) ? 'picture' : /\.(mp4|mov|webm|mkv|m4v)$/i.test(p) ? 'video' : /\.(wav|mp3|flac|m4a|ogg|aac)$/i.test(p) ? 'audio' : null)
    const allowed = form.mode === 'frames' ? ['picture'] : form.mode === 'continue' ? ['video'] : ['picture', 'video', 'audio']
    const paths = [...e.dataTransfer.files].map((f) => window.ivstudio.media.pathFor(f)).filter(Boolean)
    const fit = paths.filter((p) => allowed.includes(kindOf(p)))
    if (fit.length < paths.length) notify(`This mode takes ${allowed.map((k) => `${k}s`).join(', ')}; the other files were left out.`)
    addFiles(fit.map((path) => ({ kind: kindOf(path), path })))
  }

  // The media editor: which reference is open (an index into media, or 'voice').
  const [editing, setEditing] = useState(null)
  const editItem = editing === 'voice' ? form.voiceItem || { kind: 'audio', path: form.voiceLine } : form.media[editing]
  const editHint = {
    frames: `Frames are stretched to the shot's size (${form.aspect}). Crop to "Shot" so nothing gets squashed.`,
    continue: 'The shot carries on from the last frames you keep: trim where the clip should hand over.',
    reference: 'Keep only what the shot should use. Shorter references are quicker.'
  }
  function applyEdit(next) {
    if (editing === 'voice') set({ voiceLine: next.path, voiceItem: next })
    else set({ media: form.media.map((m, j) => (j === editing ? next : m)) })
    setEditing(null)
  }
  const mediaLabel = (m, i) => (m.previs ? 'Previz · camera & blocking' : form.mode === 'frames' ? (i === 0 ? 'First frame' : 'Last frame') : form.mode === 'continue' ? 'Source video' : `<${m.kind[0].toUpperCase() + m.kind.slice(1)} ${form.media.filter((x, j) => x.kind === m.kind && j <= i).length}>`)

  // An uploaded previz (Tushar's plan): a video reference marked previs, so renders and Director workflows know
  // it leads the references for its camera move and blocking; "Rewrite from previs" has the prompt writer fold
  // that into the prompt, shown as a diff to accept — never overwriting the prompt silently.
  const previsClip = (form.media || []).find((m) => m.previs) || null
  async function addPrevis() {
    const [file] = await window.ivstudio.files.pick('video')
    if (!file) return
    if (form.mode !== 'reference') set({ mode: 'reference', media: form.media.filter((m) => m.kind === 'picture') })
    addFiles([{ kind: 'video', path: file, previs: true }])
    notify('Previz attached as <Video 1>. Rewrite the prompt so the shot follows its camera move and blocking.', 'info')
  }
  const [rewrite, setRewrite] = useState(null)
  const [rewriting, setRewriting] = useState(false)
  async function rewriteFromPrevis() {
    setRewriting(true)
    try {
      const r = await window.ivstudio.prompts.previzRewrite({
        prompt: form.prompt,
        seconds: form.seconds,
        mode: form.mode,
        previs: previsClip?.path,
        media: form.media.map((m) => ({ kind: m.kind, file: m.path, ...(m.previs ? { previs: true } : {}), ...(m.role ? { role: m.role } : {}), ...(m.roleHint ? { roleHint: m.roleHint } : {}) }))
      })
      setRewrite({ before: form.prompt, after: r.prompt })
    } catch (err) {
      notify(err.message)
    } finally {
      setRewriting(false)
    }
  }

  // Seedance makes 4 to 30 seconds, H3 1 to 15: the length is kept inside the new engine's range
  function switchEngine(engine) {
    setForm((f) => {
      // LTX makes text and first/last-frame shots only
      const mode = engine === 'ltx' && !['text', 'frames'].includes(f.mode) ? 'text' : f.mode
      const seconds = engine === 'seedance' ? Math.min(30, Math.max(4, Math.round(f.seconds))) : engine === 'ltx' ? Math.min(20, Math.max(2, Math.round(f.seconds))) : Math.min(15, f.seconds)
      return { ...f, engine, mode, seconds, ...(mode !== f.mode ? { media: [] } : {}) }
    })
  }

  // Timed beats: the first pair splits the shot in two; another beat starts where the last ends
  const [beatOpen, setBeatOpen] = useState({}) // which beats show their detail fields (dialogue, expression, …)
  const beatHasMore = (b) => !!(b.dialogue || b.expression || b.lighting || b.sound || b.framing || b.eyeline || b.motion_principles?.length)
  const styleTags = motionTags(form.motion_style) // the motion principles this shot's style has (contract.js)
  const startBeats = () => {
    const half = Math.round(form.seconds) / 2
    set({ beats: [{ from: 0, to: half, camera: '', action: '' }, { from: half, to: form.seconds, camera: '', action: '' }] })
  }
  const addBeat = () => {
    const from = Math.min(form.beats[form.beats.length - 1]?.to ?? 0, form.seconds)
    set({ beats: [...form.beats, { from, to: Math.min(form.seconds, from + 2), camera: '', action: '' }] })
  }
  const setBeat = (i, patch) => set({ beats: form.beats.map((b, j) => (j === i ? { ...b, ...patch } : b)) })
  // the motion style (contract.js): switching takes the new style's principles and drops the ones it doesn't have
  const setMotionStyle = (style) =>
    set({
      motion_style: style,
      beats: form.beats.map((b) => (b.motion_principles?.length ? { ...b, motion_principles: b.motion_principles.filter((p) => motionTags(style).includes(p)) } : b))
    })
  // the planning assistant (planner.js): a plain-words brief in, a proposed Shot Contract out — a diff to approve
  const [planBrief, setPlanBrief] = useState('')
  const [proposal, setProposal] = useState(null)
  const [planning, setPlanning] = useState(false)
  const planIt = async () => {
    setPlanning(true)
    try {
      const r = await window.ivstudio.planner.plan({ brief: planBrief, seconds: form.seconds, prompt: form.prompt, current: { beats: form.beats, motion_style: form.motion_style, intent: form.intent, locks: form.locks }, locked: [] })
      setProposal(r)
    } catch (e) {
      notify(e.message)
    }
    setPlanning(false)
  }
  const usePlan = () => {
    set({ beats: proposal.contract.beats, motion_style: proposal.contract.motion_style, intent: proposal.contract.intent, locks: proposal.contract.locks })
    setProposal(null)
  }
  // The camera pick (camera.js): one field at a time, tidied — picking nothing left is no camera at all
  const setCam = (f, v) => set({ camera: cleanCamera({ ...(form.camera || {}), [f]: v || undefined }) })

  async function hunt() {
    // the approval gate (Tushar's plan): a film shot renders only from an approved setup. Approving is part of
    // the button, so "Approve to film" snapshots exactly what runs; change anything later and it asks again.
    if (gated && gate !== 'approved') {
      try {
        await approveSetup()
      } catch (err) {
        notify(err.message)
        return
      }
    }
    setBusy(true)
    try {
      let spend
      if (sd) {
        const p = await window.ivstudio.render.price(request)
        spend = await confirmSpend(p, { what: `${r?.previews || 1} Seedance take${r?.previews > 1 ? 's' : ''}` })
        if (!spend) return
      }
      const job = await window.ivstudio.render.previews({ ...request, projectId: form.projectId || undefined, projectName: form.projectName || undefined, ...(spend ? { spend } : {}) })
      // the last run: Create opens on it next time
      window.ivstudio.createMemory.saveLast('video', form, { ran: true }).catch(() => {})
      notify(job.note || 'Previews started. You can keep working; they appear here as they finish.', 'info')
      openShot(job.projectId)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  const char = characters.find((c) => c.id === form.character)
  // "Who's in it" (GitHub #30): the first one picked leads (their LoRA carries them); clicking more adds them to the
  // shot, and clicking a picked one takes them out (the next one picked leads). Seedance takes one character.
  const pickCast = (id) => {
    if (sd) return set({ character: id, with: [] })
    const others = form.with || []
    if (form.character === id) return set({ character: others[0] || 'none', with: others.slice(1) })
    if (others.includes(id)) return set({ with: others.filter((x) => x !== id) })
    if (form.character === 'none' || !characters.some((c) => c.id === form.character)) return set({ character: id })
    set({ with: [...others, id] })
  }
  // The prompt checker (src/service/lint.js) on every edit; its errors hold back the hunt unless rendered anyway.
  // Seedance's references, in the order the graph attaches them (seedance.js): the person's own, then the
  // character's face, then the voice line
  const sdRefs = useMemo(() => {
    const face = form.mode !== 'frames' && char && faceOf(char) ? 1 : 0
    const n = (k) => form.media.filter((m) => m.kind === k).length
    const voice = form.voiceLine && form.mode !== 'frames' ? 1 : 0
    // the face and the voice line get their role lines from Techlit Studio when the prompt leaves them out
    const auto = [face && `@image${n('picture') + 1}`, voice && `@audio${n('audio') + 1}`].filter(Boolean)
    return { pictures: Array(n('picture') + face).fill(0), videos: Array(n('video')).fill(0), audios: Array(n('audio') + voice).fill(0), auto }
  }, [form.media, form.mode, form.voiceLine, char, catalog])
  const findings = useMemo(
    () => (!form.prompt.trim() ? [] : sd ? lintSeedance(form.prompt, { mode: form.mode, seconds: form.seconds, refs: sdRefs, auto: sdRefs.auto }) : lx ? [] : lintPrompt(form.prompt, { mode: form.mode, seconds: form.seconds, media: form.media, character: char ? { name: char.name, trigger: char.trigger } : null, voiceLine: form.voiceLine, mentions: members.map((m) => m.handle) })),
    [form.prompt, form.mode, form.seconds, form.media, form.voiceLine, char, members, sd, sdRefs]
  )
  const errors = blocking(findings)
  const [anyway, setAnyway] = useState(false)
  useEffect(() => setAnyway(false), [form.prompt])
  const r = plan?.resolved
  useEffect(() => {
    if (sd || !r?.width || !r?.frames) return setEta(null)
    let alive = true
    const fps = r.fps || 24
    window.ivstudio.timing
      .estimate({ kind: 'previews', megapixels: (r.width * r.height) / 1e6, seconds: r.frames / fps, fps, previews: r.previews, steps: form.variant === 'pika' ? 6 : form.steps })
      .then((e) => alive && setEta(e), () => alive && setEta(null))
    return () => (alive = false)
  }, [sd, r?.width, r?.height, r?.frames, r?.previews, form.steps, form.variant, form.fast])
  const comfyOk = setup?.items?.some((i) => i.id === 'comfyui' && i.status === 'ok')
  const blocked = setup && (sd ? !comfyOk : !setup.ready)

  // the step numbers: "What it builds on" only shows for modes that take media
  const steps = form.mode === 'text' ? { who: 2, what: 3, shape: 4 } : { who: 2, media: 3, what: 4, shape: 5 }
  const modeLabel = MODES.find(([id]) => id === form.mode)?.[1]
  const counts = ['picture', 'video', 'audio'].map((k) => [k, form.media.filter((m) => m.kind === k).length]).filter(([, n]) => n)
  const priceText = sd && price?.paid ? (price.max - price.min > 0.005 ? `up to ${dollars(price.max)}` : `about ${dollars(price.max)}`) : ''
  const huntLabel = busy ? 'Starting…' : gated && gate !== 'approved' ? (gate === 'stale' ? 'Re-approve to film' : 'Approve to film') : errors.length && !anyway ? `Fix ${errors.length} error${errors.length > 1 ? 's' : ''} first` : sd ? `Hunt ${r?.previews || ''} take${r?.previews > 1 ? 's' : ''}${priceText ? ` · ${priceText}` : ''}` : `Hunt ${r?.previews || ''} preview${r?.previews > 1 ? 's' : ''}`
  const canHunt = !(busy || !form.prompt.trim() || !r || blocked || (errors.length > 0 && !anyway))

  return (
    <div className="create create-v2">
      <Stage effect="sparks" art="create" title="Create" kicker="New shot">
        {/* the idea goes to the prompt writer under What happens, which writes the shot's prompt */}
        <QuickBar
          label="Your idea"
          placeholder="Your idea in plain words: who, where, what happens…"
          value={quickIdea}
          onChange={setQuickIdea}
          goLabel="Write it for me"
          disabled={!quickIdea.trim()}
          onGo={() => (sendIdea(quickIdea, true), setQuickIdea(''), showBelow('.create .writer'))}
        />
      </Stage>
      {kindSwitch}

      <TemplateBar
        kind="video"
        form={form}
        pick={pickTemplate}
        apply={applyTemplate}
        onNew={startNew}
        fresh={setupOf(form) === FRESH_SETUP && !form.projectId}
        last={last}
        summary={templateSummary}
        hasPrompt={!!form.prompt.trim()}
        hasMedia={form.media.length > 0 || !!form.voiceLine}
        mediaWord="the pictures, clips and voice line"
        notify={notify}
      />
      <SavedShotsBar form={form} suggest={form.prompt.trim().split(/\s+/).slice(0, 6).join(' ')} onLoad={loadSavedShot} notify={notify} />

      {form.projectId && (
        <p className="notice editing-run">
          Editing a run of <b>{form.projectName}</b>: the new run joins that shot, next to the others.{' '}
          <button className="link-btn" onClick={() => (setFilmCtx(null), set({ projectId: null, projectName: '' }))}>
            Make it a new shot instead
          </button>
        </p>
      )}

      {filmCtx && (
        <div className="notice editing-run">
          <div className="editing-run-head">
            <span>This shot is scene {filmCtx.sceneN}, shot {filmCtx.shotN} of <b>{filmCtx.filmName}</b>.</span>
            {gated && <span className={`setup-chip ${gate}`}>{gate === 'approved' ? '✓ setup approved' : gate === 'stale' ? 'parameters changed since approval' : 'setup not approved'}</span>}
          </div>
          {gated && (
            <div className="editing-run-actions">
              {gate !== 'approved' ? (
                <>
                  <button className="btn btn-primary approve-setup-btn" disabled={approving} onClick={() => approveSetup().catch((err) => notify(err.message))}>
                    {approving ? 'Approving…' : gate === 'stale' ? 'Re-approve setup' : 'Approve setup'}
                  </button>
                  <span className="dim small">
                    {gate === 'stale'
                      ? 'You changed this shot after approving it. Re-approve to save the new version — no GPU needed.'
                      : 'Saves this setup on this PC (no GPU needed) and unlocks offline editing and Overnight.'}
                  </span>
                </>
              ) : (
                <span className="dim small">Approved setup v{gateEntry.version}. Change any setting above to edit the shot, then re-approve to save a new version.</span>
              )}
              <div className="editing-run-scene-actions">
                <button className="link-btn" onClick={saveSceneDefault}>Save as scene default</button>
                <button className="link-btn" disabled={approving} title="Approve this form for the whole scene: every shot in the scene without its own setup inherits it in Overnight runs and Director workflows." onClick={approveSceneSetup}>Approve whole scene</button>
              </div>
            </div>
          )}
          <div className="editing-run-links">
            {filmCtx.shotId && (
              <>
                <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => browseMuse('shot')}>Shot in ComfyUI ↗</button>
                <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => localMuse('shot')}>Local ComfyUI</button>
                <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => openMuse('shot')}>Edit shot offline</button>
              </>
            )}
            <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => browseMuse('scene')}>Scene in ComfyUI ↗</button>
            <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => localMuse('scene')}>Local ComfyUI</button>
            <button className="link-btn" disabled={gated && gate !== 'approved'} title={gated && gate !== 'approved' ? 'Approve the setup first — the Director workflow is built from the approved parameters, never a draft.' : undefined} onClick={() => openMuse('scene')}>Edit scene offline</button>
            <button className="link-btn editing-run-overnight" title="Open Render queue in Approved overnight mode for this film — pick an act and render every approved shot and scene." onClick={openOvernight}>Overnight queue →</button>
          </div>
        </div>
      )}

      {blocked && (
        <p className="notice">
          ComfyUI isn't ready yet.{' '}
          <button className="link-btn" onClick={() => go('setup')}>
            Open Setup
          </button>
        </p>
      )}

      <div className="create-layout">
        <div className="create-steps">
          <section className="create-step">
            <StepHead n={1} title="What kind of shot" sub={lx ? 'LTX 2.5, on this PC: quick takes with sound, good for cartoons and animation. It starts from words, or from a first frame (and a last).' : sd ? 'Seedance 2.5 renders on your Comfy.org credits, through ComfyUI. It starts from words, your references, a first frame, or a clip to carry on.' : 'How H3 starts: from words, from your pictures and clips, from a first frame, or carrying a video on.'} subPlain={sd ? 'Seedance makes the video online and uses your Comfy credits. Start from words, your own pictures or clips, a first picture, or a video to carry on.' : 'Pick how the video starts: from words, from your own pictures and clips, from a first picture, or carrying on a video.'} />
            <div className="engine-switch" role="radiogroup" aria-label="Model">
              {ENGINES.map(([id, label, note]) => (
                <button key={id} role="radio" aria-checked={form.engine === id} className={`engine-card ${form.engine === id ? 'on' : ''}`} onClick={() => switchEngine(id)}>
                  <span className="engine-name">{label}</span>
                  <span className="dim small mono">{note}</span>
                </button>
              ))}
            </div>
            <div className="mode-cards create-modes">
              {MODES.filter(([id]) => !lx || LX_HINTS[id]).map(([id, label, hint, plain]) => (
                <button key={id} className={`mode-card ${form.mode === id ? 'on' : ''}`} onClick={() => set({ mode: id, media: [] })}>
                  <ModeIcon id={id} />
                  <span className="mode-name">{label}</span>
                  <span className="dim small" data-plain={sd || lx ? undefined : plain}>
                    {sd ? SD_HINTS[id] : lx ? LX_HINTS[id] : hint}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="create-step">
            <StepHead n={steps.who} title="Who's in it" sub={sd ? 'A character comes along as their face picture, so Seedance keeps their look.' : 'A character keeps the same face and voice in every shot. LoRAs add a look, a style or a move; RefMods bring a saved look, voice or place.'} subPlain={sd ? 'Pick a character and their face comes along, so they look the same.' : 'Pick a character and they keep the same face and voice in every shot. Looks add a style or a kind of movement; reference packs bring a saved face, voice or place.'} />
            {lx && <p className="dim small engine-note">LTX 2.5 has no character LoRAs. To keep a person the same, start from a first frame of them (First / last frame).</p>}
            {!lx && (
            <div className="cast-picker" role="group" aria-label="Characters">
              {characters.map((c) => {
                const main = form.character === c.id
                const also = !sd && (form.with || []).includes(c.id)
                return (
                  <button key={c.id} aria-pressed={main || also} className={`cast-chip ${main || also ? 'on' : ''} ${also ? 'also' : ''}`} title={main && !sd ? `${c.name} leads the shot` : also ? `${c.name} comes along as their face picture` : undefined} onClick={() => pickCast(c.id)}>
                    <span className="cast-chip-face">{faceOf(c) ? <img src={fileUrl(faceOf(c))} alt="" /> : c.name.slice(0, 1)}</span>
                    <span className="cast-chip-name">{c.name.split(' ')[0]}</span>
                    {main && !sd && form.with?.length > 0 && <span className="cast-chip-tag mono">lead</span>}
                  </button>
                )
              })}
              <button aria-pressed={form.character === 'none' && !form.with?.length} className={`cast-chip none ${form.character === 'none' && !form.with?.length ? 'on' : ''}`} onClick={() => set({ character: 'none', with: [] })}>
                <span className="cast-chip-face">∅</span>
                <span className="cast-chip-name">Nobody</span>
              </button>
            </div>
            )}
            {h3 && characters.length > 1 && !form.with?.length && <p className="dim small engine-note" data-plain="Click more than one to put them in the shot together.">Click more than one character to put them in the shot together.</p>}
            {h3 && form.with?.length > 0 && <CastNote lead={char} others={form.with.map((id) => characters.find((c) => c.id === id)).filter(Boolean)} mode={form.mode} faceOf={faceOf} />}
            {sd && <p className="dim small engine-note">Seedance takes a character as their pictures (face, three-quarter and full body) and their look in words. LoRAs and RefMods are for H3 only.</p>}
            {/* what the picked model gets of the character, from their bible (bible.js) */}
            {!lx && char && (() => {
              const s = showFor(sd ? 'seedance' : 'h3', char, { exists: (l) => !loraNames.length || loraNames.some((x) => x.replace(/\\/g, '/').toLowerCase() === String(l).replace(/\\/g, '/').toLowerCase()) })
              return (
                <p className={`small engine-note bible-uses ${s.way === 'words' ? 'pink' : ''}`}>
                  <span className="mono">Uses: {s.label}</span>
                  {s.note && <span className="dim"> · {s.note}</span>}
                </p>
              )
            })()}
            {h3 && (
            <>
            <div className="create-field">
              <span className="create-label mono">Version</span>
              <div className="segmented">
                {[
                  ['h3', 'MiniMax H3'],
                  ['pika', 'Pika H3 Flex']
                ].map(([v, l]) => (
                  <button key={v} className={form.variant === v ? 'on' : ''} onClick={() => set({ variant: v })}>
                    {l}
                  </button>
                ))}
              </div>
              {form.variant === 'pika' && (
                <span className="dim small">Pika's adapter on the same H3 pipeline: six-step takes, 2–4× faster, tuned for character consistency. Takes use Pika's fixed schedule, so the Steps and sampler choices don't apply. The adapter (about 4 GB) downloads once in Settings → Setup; your cloud storage fetches it on first use.</span>
              )}
            </div>
            {form.variant === 'pika' && (
            <div className="create-field">
              <span className="create-label mono">Render</span>
              <div className="segmented">
                {[
                  [false, 'Standard'],
                  [true, 'Fast']
                ].map(([v, l]) => (
                  <button key={l} className={!!form.fast === v ? 'on' : ''} onClick={() => set({ fast: v })}>
                    {l}
                  </button>
                ))}
              </div>
              {form.fast ? (
                <span className="dim small">The tutorial's speed stack: SelfLift two-stage sampling, sol-attn sparse attention and the experimental Sol VAE — about 30 s for a 5-second take on a 4090-class card. Needs the SelfLift node pack and the Sol VAE (Settings → Setup, about 2 GB); your cloud pod takes one longer reinstall when this update first wakes it.</span>
              ) : (
                <span className="dim small">Pika's released six-step schedule on plain H3 attention.</span>
              )}
            </div>
            )}
            <div className="create-field">
              <span className="create-label mono">LoRAs</span>
              <div className="lora-tray">
                {form.extraLoras.map((l, i) => {
                  const info = loraInfo(l.name)
                  return (
                    <div key={l.name} className="lora-chip">
                      <LoraThumb className="small" preview={info?.prefs?.picture ? { file: info.prefs.picture, type: 'image' } : info?.civitai?.preview} label={loraTitle(l.name)} mature={info?.civitai?.mature} />
                      <div className="lora-chip-body">
                        <span className="lora-chip-name" title={l.name}>
                          {info?.civitai?.name || loraTitle(l.name)}
                        </span>
                        <div className="lora-chip-strength">
                          <input type="range" min={0} max={1.5} step={0.05} value={l.strength} onChange={(e) => set({ extraLoras: form.extraLoras.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) })} />
                          <span className="mono small">{Number(l.strength).toFixed(2)}</span>
                        </div>
                      </div>
                      <button className="lora-chip-x" title="Take it out of the shot" onClick={() => set({ extraLoras: form.extraLoras.filter((_, j) => j !== i) })}>
                        ×
                      </button>
                    </div>
                  )
                })}
                <button className="lora-add" onClick={() => setPicking(true)}>
                  + Add LoRA
                </button>
              </div>
            </div>
            {picking && <LoraPicker notify={notify} go={go} onClose={() => setPicking(false)} onPick={addLora} />}
            <div className="create-field">
              <span className="create-label mono">RefMods</span>
              <div className="lora-tray refmod-tray">
                {form.refmods.map((m, i) => (
                  <div key={m.name} className="lora-chip refmod-chip">
                    <span className="refmod-chip-icon" aria-hidden="true">
                      <RefModIcon />
                    </span>
                    <div className="lora-chip-body">
                      <span className="lora-chip-name" title={m.name}>
                        {refmodTitle(m.name)}
                      </span>
                      <div className="lora-chip-strength">
                        <input type="range" min={0} max={1} step={0.05} value={m.strength} aria-label={`${refmodTitle(m.name)} strength`} onChange={(e) => set({ refmods: form.refmods.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) })} />
                        <span className="mono small">{Number(m.strength).toFixed(2)}</span>
                      </div>
                      <div className="lora-chip-strength">
                        <select value={m.role || 'auto'} aria-label={`${refmodTitle(m.name)} role`} title="What this RefMod supplies (<RefMod N>)" onChange={(e) => set({ refmods: form.refmods.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })}>
                          {REFMOD_ROLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </select>
                        <input value={m.note || ''} placeholder="Note for Hermes (e.g. bus stop shelter)" aria-label={`${refmodTitle(m.name)} note`} onChange={(e) => set({ refmods: form.refmods.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} />
                      </div>
                    </div>
                    <button className="lora-chip-x" title="Take it out of the shot" onClick={() => set({ refmods: form.refmods.filter((_, j) => j !== i) })}>
                      ×
                    </button>
                  </div>
                ))}
                {form.refmods.length < 8 && (
                  <button className="lora-add" onClick={() => setPickingRefmod(true)}>
                    + Add RefMod
                  </button>
                )}
              </div>
              {form.refmods.length > 0 && (
                <div className="create-field inline refmod-retention">
                  <span className="create-label mono">Retention</span>
                  <div className="segmented">
                    {[
                      [1, 'Full'],
                      [0.7, 'Partial'],
                      [0.4, 'Style']
                    ].map(([v, l]) => (
                      <button key={v} className={form.retention === v ? 'on' : ''} onClick={() => set({ retention: v })}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <span className="dim small">Saved references: a character's look or voice, a place, a style. Best with References mode.</span>
            </div>
            </>
            )}
            {pickingRefmod && (
              <RefModPicker
                onClose={() => setPickingRefmod(false)}
                onPick={({ name }) => {
                  if (!form.refmods.some((m) => m.name === name)) set({ refmods: [...form.refmods, { name, strength: 1, copies: 1 }].slice(0, 8) })
                  setPickingRefmod(false)
                }}
              />
            )}
          </section>

          {form.mode !== 'text' && (
            <section className="create-step">
              <StepHead
                n={steps.media}
                title={form.mode === 'frames' ? 'The frames' : form.mode === 'continue' ? 'The video to carry on' : 'What it builds on'}
                sub={form.mode === 'frames' ? 'The first frame, and a last frame if the clip should land on one.' : form.mode === 'continue' ? 'The clip to continue. 24 fps works best.' : sd ? 'A place, an outfit, a voice, a camera move: name each one in the prompt as @image1, @video1, @audio1 and say what to take from it.' : 'A place, an outfit, a voice: name them in the prompt as <Picture 1>, <Video 1>, <Audio 1>.'}
              />
              <div className={`media create-drop ${dragOver ? 'drag-over' : ''} ${form.media.length ? 'filled' : ''}`} onDragOver={(e) => (e.preventDefault(), setDragOver(true))} onDragLeave={() => setDragOver(false)} onDrop={dropMedia}>
                {form.media.length > 0 ? (
                  <div className="media-tiles">
                    {form.media.map((m, i) => (
                      <MediaTile
                        key={`${i}:${m.path}`}
                        item={m}
                        label={mediaLabel(m, i)}
                        onEdit={() => setEditing(i)}
                        onRemove={() => set({ media: form.media.filter((_, j) => j !== i) })}
                        extra={
                          form.mode === 'reference' && !sd ? (
                            <>
                              {m.kind === 'picture' && (
                                <label className="soft-mouth small" title="What this picture supplies. Hermes uses it to give each reference one job and keep a face photo's backdrop out of the scene.">
                                  Role{' '}
                                  <select
                                    value={m.role || 'auto'}
                                    aria-label={`Role for <Picture ${form.media.filter((x, j) => x.kind === 'picture' && j <= i).length}>`}
                                    onChange={(e) => {
                                      const role = e.target.value
                                      set({ media: form.media.map((x, j) => (j === i ? { ...x, role, roleHint: role === 'auto' ? undefined : `${role.replace(/_/g, ' ')} reference` } : x)) })
                                    }}
                                  >
                                    {m.role === 'look_frame' && <option value="look_frame">LookDev frame</option>}
                                    {PICTURE_ROLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                                  </select>
                                </label>
                              )}
                              {m.kind === 'video' && (
                                <label className="soft-mouth small" title={talks ? 'This shot has a spoken line, so the mouth has to move: soft mouth is off.' : 'Blurs the mouths in this video before H3 sees it, so the new face doesn’t mouth the words spoken in it. H3 can copy the blur into the first second; trim it in Edit. Needs the face models (Characters).'}>
                                  <input type="checkbox" disabled={talks} checked={!!m.softMouth && !talks} onChange={(e) => set({ media: form.media.map((x, j) => (j === i ? { ...x, softMouth: e.target.checked } : x)) })} />
                                  Soft mouth{talks ? ' (off: the shot speaks)' : ''}
                                </label>
                              )}
                            </>
                          ) : null
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="create-drop-empty">
                    <DropIcon />
                    <span>Drop {form.mode === 'frames' ? 'pictures' : form.mode === 'continue' ? 'a clip' : 'pictures, clips or sound'} here</span>
                  </div>
                )}
                <div className="media-actions">
                  {(form.mode === 'frames' || form.mode === 'reference') && (
                    <button className="btn btn-small" onClick={() => addMedia('picture')}>
                      + Picture
                    </button>
                  )}
                  {(form.mode === 'continue' || form.mode === 'reference') && (
                    <button className="btn btn-small" onClick={() => addMedia('video')}>
                      + Video
                    </button>
                  )}
                  {h3 && form.mode === 'reference' && !previsClip && (
                    <button className="btn btn-small" onClick={addPrevis} title="A previsualization from Blender (or anywhere): the shot follows its camera move and blocking, never its look.">
                      + Previz video
                    </button>
                  )}
                  {form.mode === 'reference' && (
                    <button className="btn btn-small" onClick={() => addMedia('audio')}>
                      + Audio
                    </button>
                  )}
                  {form.media.length > 0 && <span className="dim small">Click one to crop or trim it; the original isn't changed.</span>}
                </div>
              </div>
              {form.mode === 'continue' && !sd && (
                <div className="create-field inline">
                  <span className="create-label mono">Overlap frames</span>
                  <div className="segmented">
                    {[5, 22, 39, 56].map((n) => (
                      <button key={n} className={form.overlapFrames === n ? 'on' : ''} onClick={() => set({ overlapFrames: n })}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="dim small mode-writer-hint">
                ✦ The idea and the prompt write themselves — <b>Write it for me</b> {form.media.some((m) => m.kind === 'picture' || m.kind === 'video') ? `looks at ${form.mode === 'continue' ? 'the last frame' : 'them'} and writes what it sees` : 'invents the idea from your character and writes the prompt from it'}.
              </p>
            </section>
          )}

          {h3 && !form.projectId && (!form.prompt.trim() || starter) && <Starters onPick={applyStarter} current={starter} />}
          <section className="create-step">
            <StepHead n={steps.what} title="What happens" sub={sd ? 'Who, what happens, where, the camera and the sound, in plain sentences. Give every reference a job.' : 'Clothes, place, camera, action and the lines. Never the face or voice: the character carries those.'} subPlain={sd ? 'Say who is there, what happens, where, how the camera moves and what we hear. Say what each of your pictures is for.' : 'Describe the clothes, the place, the camera, what happens and what is said. Skip the face and voice: the character already has those.'} />
            <PromptWriter
              listen
              autoIdea
              context={{ engine: form.engine, mode: form.mode, seconds: form.seconds, aspect: form.aspect, character: form.character ?? 'none', with: sd ? [] : form.with || [], media: form.media.map((m) => ({ kind: m.kind, file: m.path, ...(m.roleHint ? { roleHint: m.roleHint } : {}) })), beats: form.beats || [], voiceLine: form.voiceLine || null }}
              current={form.prompt}
              names={char ? [char.name, ...characters.filter((c) => c.id !== char.id).map((c) => c.name), 'Someone'] : ['Someone', ...characters.map((c) => c.name)]}
              onPrevis={(clip) => {
                // a previs is a video reference: References mode keeps the pictures (Text has none)
                if (form.mode !== 'reference') set({ mode: 'reference', media: form.media.filter((m) => m.kind === 'picture') })
                addFiles([{ kind: 'video', path: clip.file }])
              }}
              onWritten={(prompt) => set({ prompt: sd ? prompt : withSetups(prompt, cinema) })}
              notify={notify}
              go={go}
            />
            <div className="prompt-head">
              <span className="create-label mono">
                Prompt {char && <span className="dim">· write <code>{'{char}'}</code> for {char.name.split(' ')[0]}</span>}
              </span>
              {h3 && previsClip && (
                <button className="link-btn mono" disabled={rewriting || !form.prompt.trim()} title={form.prompt.trim() ? 'The prompt writer (Settings → Prompt writer) rewrites the prompt so the shot follows the previz’s camera move and blocking — shown as a diff to accept.' : 'Write the prompt first, then have the writer fold the previz in.'} onClick={rewriteFromPrevis}>
                  {rewriting ? 'Rewriting… (the writer is working)' : 'Rewrite from previs'}
                </button>
              )}
              {h3 && (
                <button
                  className="link-btn mono"
                  disabled={enhancing || !form.prompt.trim()}
                  title={`${writerLabel} looks at your references, LoRAs, RefMods, camera and beats, and proposes an enhanced prompt as a diff — nothing changes until you accept.`}
                  onClick={previewEnhance}
                >
                  {enhancing ? 'Enhancing…' : `Enhance with ${writerLabel === 'the prompt writer' ? 'writer' : writerLabel}`}
                </button>
              )}
              <button className="link-btn mono" onClick={() => set({ prompt: sd ? SEEDANCE_TEMPLATE : lx ? LTX_TEMPLATE : form.mode === 'reference' ? REF_TEMPLATE : TEMPLATE })}>
                Insert template
              </button>
            </div>
            {rewrite && (
              <div className="enhance-preview">
                <p className="small dim">The writer folded the previz in — the shot follows its camera move and blocking. Accept to replace the prompt:</p>
                <PromptDiff before={rewrite.before} after={rewrite.after} />
                <div className="beat-actions">
                  <button className="btn btn-small" onClick={() => (set({ prompt: rewrite.after }), setRewrite(null))}>Use this prompt</button>
                  <button className="link-btn mono small" onClick={() => setRewrite(null)}>Dismiss</button>
                </div>
              </div>
            )}
            <MentionBox
              className="prompt"
              rows={9}
              value={form.prompt}
              members={members}
              onNewPlace={(then) => setNewPlace(() => then)}
              placeholder="Describe the shot: clothes, place, camera, action and the lines. Type @ for your cast and places."
              onChange={(prompt) => set({ prompt })}
            />
            <MentionNotes notes={plan?.notes} />
            {form.prompt.trim() && <Findings findings={findings} onFix={(prompt) => set({ prompt })} />}
            <div className="create-field enhance-field" data-tour="create-enhance">
              <label className="check small">
                <input type="checkbox" checked={!!form.enhance} onChange={(e) => (set({ enhance: e.target.checked }), setEnhancePreview(null))} />
                <span>
                  Enhance the prompt — natural motion in the surroundings, natural body motion, cinematic texture. The writer adds it when the shot renders; your words stay the shot’s own (the enhanced version shows as “As rendered”).
                </span>
              </label>
              {form.enhance && form.prompt.trim() && (
                <>
                  <span className="segmented enhance-strength" role="group" aria-label="Enhancement strength">
                    <button className={form.enhanceStrength !== 'light' ? 'on' : ''} onClick={() => set({ enhanceStrength: 'full' })} title="The full pass: body movement, surroundings and cinematic texture">
                      Full
                    </button>
                    <button className={form.enhanceStrength === 'light' ? 'on' : ''} onClick={() => set({ enhanceStrength: 'light' })} title="A touch: one sentence of movement, one of atmosphere, close to your words">
                      Light
                    </button>
                  </span>
                  <button className="link-btn mono small" disabled={enhancing} onClick={previewEnhance}>
                    {enhancing ? 'Enhancing… (the writer is working)' : 'Preview the enhancement'}
                  </button>
                </>
              )}
              {enhancePreview && (
                <div className="enhance-preview">
                  {enhancePreview.reply && <p className="small dim">{enhancePreview.reply}</p>}
                  <PromptDiff before={enhancePreview.before} after={enhancePreview.after} />
                  {enhancePreview.loraNotes?.length > 0 && (
                    <p className="small dim">LoRAs: {enhancePreview.loraNotes.map((l) => `${l.name} — ${l.note}`).join(' · ')}</p>
                  )}
                  {enhancePreview.warnings?.length > 0 && (
                    <ul className="small pink">
                      {enhancePreview.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  )}
                  <div className="beat-actions">
                    <button
                      className="btn btn-small"
                      disabled={!enhancePreview.valid}
                      title={enhancePreview.valid ? 'Replace the prompt with the enhanced version (Undo stays in the writer history)' : 'This rewrite dropped required words or tags — keep your prompt or try again.'}
                      onClick={() => {
                        set({ prompt: withSetups(enhancePreview.after, cinema.filter((c) => !enhancePreview.after.includes(c.snippet))) })
                        setEnhancePreview(null)
                        notify('Enhanced prompt applied.', 'info')
                      }}
                    >
                      Use this prompt
                    </button>
                    <button className="link-btn mono small" onClick={() => setEnhancePreview(null)}>
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="create-field" data-tour="create-beats">
              <span className="create-label mono">Timeline</span>
              {form.beats.length === 0 ? (
                <div className="beat-empty">
                  <button className="btn btn-small" onClick={startBeats}>
                    + Time the beats
                  </button>
                  <span className="dim small">Direct the shot moment by moment: up to {MAX_BEATS} beats, each with its camera and action — and, under detail, its framing, eyeline, dialogue, expression, lighting, sound and motion principles — compiled into the prompt. Character, look and camera direction stay locked across beats.</span>
                </div>
              ) : (
                <div className="beat-list">
                  <div className="beat-actions motion-style">
                    <span className="dim small">Movement</span>
                    <select value={form.motion_style} onChange={(e) => setMotionStyle(e.target.value)} aria-label="Movement style" title={MOTION_STYLES[form.motion_style]?.mode}>
                      {Object.entries(MOTION_STYLES).map(([id, s]) => (
                        <option key={id} value={id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <span className="dim small">how the per-beat Motion picks play</span>
                  </div>
                  {form.beats.map((b, i) => {
                    const more = beatOpen[i] ?? beatHasMore(b)
                    return (
                      <div key={i} className="beat-row">
                        <span className="beat-times mono small">
                          <input type="number" min={0} max={form.seconds} step={0.5} value={b.from} aria-label={`Beat ${i + 1} starts (seconds)`} onChange={(e) => setBeat(i, { from: Number(e.target.value) })} />
                          –
                          <input type="number" min={0} max={form.seconds} step={0.5} value={b.to} aria-label={`Beat ${i + 1} ends (seconds)`} onChange={(e) => setBeat(i, { to: Number(e.target.value) })} />
                          s
                        </span>
                        <input className="beat-camera" value={b.camera} placeholder="Shot size and camera: wide, slow dolly in…" onChange={(e) => setBeat(i, { camera: e.target.value })} />
                        <input className="beat-action" value={b.action} placeholder="What happens: she reaches for the string…" onChange={(e) => setBeat(i, { action: e.target.value })} />
                        <button className={`link-btn mono small beat-detail-toggle ${more ? 'pink' : ''}`} title="This beat's dialogue, expression, lighting and sound" aria-expanded={more} onClick={() => setBeatOpen({ ...beatOpen, [i]: !more })}>
                          {more ? '▾' : '▸'} detail
                        </button>
                        <button className="lora-chip-x" title="Take this beat out" aria-label={`Remove beat ${i + 1}`} onClick={() => set({ beats: form.beats.filter((_, j) => j !== i) })}>
                          ×
                        </button>
                        {more && (
                          <div className="beat-more">
                            <div className="beat-more-line">
                              <select value={b.framing || ''} onChange={(e) => setBeat(i, { framing: e.target.value || undefined })} aria-label={`Beat ${i + 1} framing`}>
                                <option value="">Framing: none picked</option>
                                {Object.entries(SHOT_SIZES).map(([id, label]) => (
                                  <option key={id} value={id}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                              <input value={b.eyeline || ''} placeholder="Eyeline: what she looks at — the kite string, the door" onChange={(e) => setBeat(i, { eyeline: e.target.value })} />
                            </div>
                            <div className="voice-picker motion-chips" role="group" aria-label={`Beat ${i + 1} motion principles`}>
                              {styleTags.map((id) => {
                                const on = (b.motion_principles || []).includes(id)
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    className={`voice-chip ${on ? 'on' : ''}`}
                                    title={motionPhrase(id, form.motion_style)}
                                    onClick={() => setBeat(i, { motion_principles: on ? (b.motion_principles || []).filter((x) => x !== id) : [...(b.motion_principles || []), id].slice(0, 4) })}
                                  >
                                    <span className="voice-chip-name">{MOTION_PRINCIPLES[id].label}</span>
                                  </button>
                                )
                              })}
                            </div>
                            <input value={b.dialogue || ''} placeholder="Dialogue: the exact line, any language" onChange={(e) => setBeat(i, { dialogue: e.target.value })} />
                            <input value={b.expression || ''} placeholder="Expression: doubt hardening into resolve" onChange={(e) => setBeat(i, { expression: e.target.value })} />
                            <input value={b.lighting || ''} placeholder="Lighting or atmosphere: dusk deepens, a lamp flickers on" onChange={(e) => setBeat(i, { lighting: e.target.value })} />
                            <input value={b.sound || ''} placeholder="Sound: rain on tin, a distant bell" onChange={(e) => setBeat(i, { sound: e.target.value })} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <div className="beat-actions">
                    {form.beats.length < MAX_BEATS && (
                      <button className="btn btn-small" onClick={addBeat}>
                        + Add beat
                      </button>
                    )}
                    <button className="link-btn mono small" onClick={() => set({ beats: [] })}>
                      Clear the timeline
                    </button>
                  </div>
                </div>
              )}
              <div className="beat-actions plan-it">
                <input value={planBrief} placeholder="Or direct it in plain words — 'she crosses the yard, sees the gate standing open, decides to go in' — and plan the beats" onChange={(e) => setPlanBrief(e.target.value)} aria-label="Directing brief for the planner" />
                <button className="btn btn-small" disabled={planning || !planBrief.trim()} title="The planning assistant (Settings → Prompt writer) proposes a Shot Contract — beats, motion, intent, locks — as a diff to approve. It fills gaps; it never changes locked fields." onClick={planIt}>
                  {planning ? 'Planning…' : 'Plan it'}
                </button>
              </div>
              {proposal && (
                <div className="plan-proposal">
                  <p className="small">{proposal.reply}</p>
                  <ul className="plan-diff">
                    {proposal.changed.length ? (
                      proposal.changed.map((d, i) => (
                        <li key={i} className="small">
                          <span className="mono dim small">{d.where}</span> {d.before} → {d.after}
                        </li>
                      ))
                    ) : (
                      <li className="small dim">The plan matches what is already directed.</li>
                    )}
                  </ul>
                  <div className="beat-actions">
                    <button className="btn btn-small" onClick={usePlan}>
                      Use this plan
                    </button>
                    <button className="link-btn mono small" onClick={() => setProposal(null)}>
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="create-field" data-tour="create-camera">
              <span className="create-label mono">Camera</span>
              <div className="camera-row">
                {[
                  ['size', 'Shot size', SHOT_SIZES],
                  ['angle', 'Angle', ANGLES],
                  ['movement', 'Movement', MOVEMENTS],
                  ['pace', 'Pace', PACES]
                ].map(([f, label, list]) => (
                  <select
                    key={f}
                    value={form.camera?.[f] || ''}
                    aria-label={`Camera ${label.toLowerCase()}`}
                    disabled={f === 'pace' && (!form.camera?.movement || form.camera.movement === 'static')}
                    onChange={(e) => setCam(f, e.target.value)}
                  >
                    <option value="">{label}</option>
                    {Object.entries(list).map(([id, text]) => (
                      <option key={id} value={id}>
                        {f === 'size' || f === 'movement' ? text : `${label}: ${text}`}
                      </option>
                    ))}
                  </select>
                ))}
                {form.camera && (
                  <button className="link-btn mono small" onClick={() => set({ camera: null })}>
                    Clear
                  </button>
                )}
              </div>
              {cameraText(form.camera) && <p className="dim small camera-line">“{cameraText(form.camera)}.” — the sentence the model reads first</p>}
            </div>
            {h3 && (
              <div className="create-craft" data-tour="create-craft">
                <CinemaChips
                  value={cinema}
                  onChange={(next) => (set({ prompt: withSetups(withoutSetups(form.prompt, cinema.filter((c) => !next.some((n) => n.id === c.id))), next) }), setCinema(next))}
                  onOpen={() => setCinemaOpen(true)}
                />
                <PromptTools
                  prompt={form.prompt}
                  writer={slate?.writer}
                  run={async ({ tool, note }) => {
                    const r = await window.ivstudio.craft.rewrite({ prompt: form.prompt, tool, note, context: { spec: `${form.seconds} s, ${form.mode} mode, ${form.aspect}` } })
                    set({ prompt: r.prompt })
                    return r
                  }}
                  variants={() => window.ivstudio.craft.variants({ prompt: form.prompt, context: { spec: `${form.seconds} s, ${form.mode} mode, ${form.aspect}` } })}
                  onUse={(prompt) => set({ prompt })}
                />
              </div>
            )}
            {cinemaOpen && (
              <CinemaPicker
                value={cinema}
                onChange={(next) => (set({ prompt: withSetups(withoutSetups(form.prompt, cinema.filter((c) => !next.some((n) => n.id === c.id))), next) }), setCinema(next))}
                onClose={() => setCinemaOpen(false)}
              />
            )}
            {newPlace && (
              <PlaceDialog
                notify={notify}
                onClose={() => setNewPlace(null)}
                onSaved={(place, list) => {
                  setMembers(list)
                  setNewPlace(null)
                  if (place) newPlace(place)
                }}
              />
            )}

            {!lx && (
            <div className="create-voice">
              <div className="create-voice-head">
                <span className="create-label mono">Voice line</span>
                <span className="dim small">
                  {sd ? 'Optional. A recording Seedance uses as the voice and the words (it goes along as an @audio reference).' : char?.voiceId ? `Optional. Speak a line in ${char.name.split(' ')[0]}'s voice, or add a recording; the words go into the prompt.` : char ? `Optional. Give ${char.name.split(' ')[0]} a voice under Audio › Voices to speak lines here.` : 'Optional. A recording H3 lip-syncs to; write the same words in the prompt.'}
                </span>
              </div>
              <div className="voice-control">
                {form.voiceLine ? (
                  <>
                    <MediaTile item={form.voiceItem || { kind: 'audio', path: form.voiceLine }} label="Lip-sync" onEdit={() => setEditing('voice')} onRemove={() => set({ voiceLine: null, voiceItem: null })} />
                    {/[\\/]recordings[\\/]/.test(form.voiceLine) && (
                      <button className="link-btn mono small danger" onClick={deleteRecording} title="Remove the file from this PC (the × only takes it out of this shot)">
                        Delete the recording
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {char?.voiceId && (
                      <div className="speak-line">
                        <input value={say} placeholder={`What ${char.name.split(' ')[0]} says`} onChange={(e) => setSay(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && say.trim() && !speaking && speakLine()} />
                        <button className="btn btn-small btn-primary" disabled={!say.trim() || speaking} onClick={speakLine}>
                          {speaking ? 'Speaking… (up to a minute the first time)' : 'Speak it'}
                        </button>
                      </div>
                    )}
                    <button className="btn btn-small" onClick={pickVoice}>
                      {sd ? '+ Voice recording' : '+ Recording to lip-sync'}
                    </button>
                    <RecordLine notify={notify} onDone={useRecording} />
                  </>
                )}
              </div>
            </div>
            )}
          </section>

          <section className="create-step">
            <StepHead n={steps.shape} title="Shape and size" sub={sd ? 'Hunt with cheap Draft takes, then finish the one you pick. Or render 720p or 1080p takes straight away.' : 'The previews are small and quick; the one you pick is finished at full size.'} subPlain={sd ? 'Try a few cheap rough takes first, then finish the one you like. Or make sharp 720p or 1080p takes straight away.' : 'You get a few small, quick versions first. The one you like is then made again at full size.'} />
            <div className="aspect-tiles" role="radiogroup" aria-label="Aspect ratio">
              {ASPECTS.map((a) => (
                <button key={a} role="radio" aria-checked={form.aspect === a} className={`aspect-tile ${form.aspect === a ? 'on' : ''}`} onClick={() => set({ aspect: a })}>
                  <AspectGlyph a={a} />
                  <span className="mono">{a}</span>
                </button>
              ))}
            </div>
            <div className="create-field">
              <span className="create-label mono">
                Length <span className="create-value">{form.seconds} s</span>
              </span>
              <div className="length-slider">
                <input type="range" min={lenMin} max={lenMax} step={sd || lx ? 1 : 0.5} value={form.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} aria-label="Length in seconds" />
                <div className="length-marks mono" aria-hidden="true">
                  {(sd ? [4, 10, 20, 30] : lx ? [2, 5, 10, 20] : [1, 5, 10, 15]).map((s) => (
                    <span key={s} style={{ left: `${((s - lenMin) / (lenMax - lenMin)) * 100}%` }}>
                      {s}s
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {sd && (
              <div className="create-grid">
                <div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {tiersShown.map(([id, label, hint]) => (
                      <button key={id} className={form.tier === id ? 'on' : ''} onClick={() => set({ tier: id })} title={hint}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="dim small">
                    {TIERS.find(([id]) => id === form.tier)?.[2]}
                    {tiersHere && !tiersHere.includes('flash480') && ' Seedance 2.5 Flash comes with a newer ComfyUI (Settings → Setup → Updates).'}
                  </span>
                </div>
                {form.mode !== 'continue' && (
                  <div className="create-field">
                    <span className="create-label mono">Takes</span>
                    <div className="segmented">
                      {[1, 2, 3].map((n) => (
                        <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="create-field">
                  <span className="create-label mono">Sound</span>
                  <div className="segmented">
                    {[
                      [true, 'With sound'],
                      [false, 'Silent']
                    ].map(([v, l]) => (
                      <button key={l} className={form.audio === v ? 'on' : ''} onClick={() => set({ audio: v })}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="create-field">
                  <span className="create-label mono">Price</span>
                  <span className="sd-price">{price ? price.label : 'Working it out…'}</span>
                  <span className="dim small">ComfyUI’s own price, on your Comfy.org credits. You confirm before anything runs.</span>
                </div>
              </div>
            )}
            {h3 && <SpeedRow value={speed} onPick={(id) => set(previewFor(id))} />}
            {h3 && (
            <div className="create-grid">
              <div className="create-field">
                <span className="create-label mono">Preview size</span>
                <div className="segmented">
                  {PREVIEW_MP.map((mp) => (
                    <button key={mp} className={form.megapixels === mp ? 'on' : ''} onClick={() => set({ megapixels: mp })}>
                      {mp} MP
                    </button>
                  ))}
                </div>
              </div>
              <div className="create-field">
                <span className="create-label mono">Previews</span>
                <div className="segmented">
                  {[1, 2, 3].map((n) => (
                    <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="create-field">
                <span className="create-label mono">Quality</span>
                <div className="segmented">
                  {QUALITY.map(([steps, label]) => (
                    <button key={steps} className={form.steps === steps ? 'on' : ''} onClick={() => set({ steps })} title={QUALITY.find(([s]) => s === steps)?.[2]}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="dim small">{QUALITY.find(([s]) => s === form.steps)?.[2] || `${form.steps} steps (set under Advanced)`}</span>
              </div>
              <div className="create-field">
                <span className="create-label mono">Seed</span>
                <div className="seed">
                  <input type="number" value={form.seed} onChange={(e) => set({ seed: Math.max(0, Number(e.target.value) || 0) })} aria-label="Seed" />
                  <button className="seed-roll" onClick={() => set({ seed: Math.floor(Math.random() * 1e9) })} title="A new seed" aria-label="A new seed">
                    ⟳
                  </button>
                </div>
              </div>
            </div>
            )}
            <div className="create-field">
              <span className="create-label mono">
                Shot name <span className="dim">· optional</span>
              </span>
              <input className="shot-name-input" value={form.projectName} placeholder="e.g. Tess car rant" onChange={(e) => set({ projectName: e.target.value })} />
            </div>

            {h3 && (
            <div className={`more-settings ${advanced ? 'open' : ''}`}>
              <button type="button" className="more-settings-toggle mono" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
                {advanced ? '−' : '+'} Advanced: steps, sampler, scheduler
                <span className="dim">{[form.steps !== 8 && form.steps !== 4 && `${form.steps} steps`, form.sampler !== SAMPLER_DEFAULT && form.sampler, form.scheduler !== SCHEDULER_DEFAULT && form.scheduler].filter(Boolean).join(' · ')}</span>
              </button>
              {advanced && (
                <div className="more-settings-body adv-grid">
                  <div className="create-field inline">
                    <span className="create-label mono">Steps</span>
                    <input className="mini" type="number" min={4} max={20} value={form.steps} onChange={(e) => set({ steps: Number(e.target.value) || 8 })} />
                  </div>
                  <div className="create-field inline">
                    <span className="create-label mono">Sampler</span>
                    <select value={form.sampler} onChange={(e) => set({ sampler: e.target.value })} aria-label="Sampler">
                      {[...new Set([form.sampler, ...(samplers?.samplers || [])])].map((n) => (
                        <option key={n} value={n}>
                          {n}
                          {n === SAMPLER_DEFAULT ? ' (default)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="create-field inline">
                    <span className="create-label mono">Scheduler</span>
                    <select value={form.scheduler} onChange={(e) => set({ scheduler: e.target.value })} aria-label="Scheduler">
                      {[...new Set([form.scheduler, ...(samplers?.schedulers || [])])].map((n) => (
                        <option key={n} value={n}>
                          {n}
                          {n === SCHEDULER_DEFAULT ? ' (default)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="dim small adv-note">
                    For the previews. {samplers && !samplers.samplers.length ? 'Start ComfyUI to see every choice. ' : ''}er_sde with beta is what Techlit Studio is tuned on; the full-size finish keeps its own refine settings.
                    {form.variant === 'pika' && ' Pika H3 Flex keeps its own released six-step schedule (lcm with Pika’s sigmas), whatever is chosen here.'}
                    {(form.sampler !== SAMPLER_DEFAULT || form.scheduler !== SCHEDULER_DEFAULT) && (
                      <>
                        {' '}
                        <button className="link-btn" onClick={() => set({ sampler: SAMPLER_DEFAULT, scheduler: SCHEDULER_DEFAULT })}>
                          Back to the defaults
                        </button>
                      </>
                    )}
                  </p>
                </div>
              )}
            </div>
            )}
          </section>
        </div>

        {/* Your shot: the frame in its shape, what will render, and the button. Pinned while the steps scroll. */}
        <aside className="shot-card" aria-label="Your shot">
          <div className="shot-card-head mono">
            <span>Your shot</span>
            <span className="dim">{sd ? `Seedance · ${modeLabel}` : modeLabel}</span>
          </div>
          <ShotFrame aspect={form.aspect} media={form.media} mode={form.mode} char={char} face={faceOf(char)} seconds={form.seconds} />
          <div className="shot-time" aria-hidden="true">
            {Array.from({ length: 15 }, (_, i) => (
              <span key={i} className={i < Math.ceil((form.seconds * 15) / (sd ? 30 : 15)) ? 'on' : ''} />
            ))}
          </div>
          <dl className="shot-facts">
            <div>
              <dt>Who</dt>
              <dd>
                {char ? char.name : 'Nobody in particular'}
                {h3 && form.with?.length > 0 ? ` with ${form.with.map((id) => characters.find((c) => c.id === id)?.name.split(' ')[0]).filter(Boolean).join(', ')}` : ''}
              </dd>
            </div>
            {h3 && form.extraLoras.length > 0 && (
              <div>
                <dt>LoRAs</dt>
                <dd>{form.extraLoras.map((l) => loraInfo(l.name)?.civitai?.name || loraTitle(l.name)).join(', ')}</dd>
              </div>
            )}
            {form.mode !== 'text' && (
              <div>
                <dt>{form.mode === 'frames' ? 'Frames' : form.mode === 'continue' ? 'Source' : 'References'}</dt>
                <dd>{counts.length || form.refmods.length ? [...counts, ...(form.refmods.length ? [['RefMod', form.refmods.length]] : [])].map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ') : <span className="pink">none yet</span>}</dd>
              </div>
            )}
            <div>
              <dt>Voice line</dt>
              <dd>{form.voiceLine ? base(form.voiceLine) : 'None'}</dd>
            </div>
            {(() => {
              const dna = form.media.find((m) => m.lookdev?.lookDna)?.lookdev?.lookDna
              if (!dna) return null
              return (
                <div>
                  <dt>Look DNA</dt>
                  <dd>
                    {!!dna.palette?.length && (
                      <span className="ld-swatches" style={{ marginRight: 6 }}>
                        {dna.palette.map((c) => <i key={c} className="ld-swatch" style={{ background: c }} title={c} />)}
                      </span>
                    )}
                    <span className="small dim">{[dna.summary, dna.lighting].filter(Boolean).join(' · ') || 'From Look Development'}</span>
                  </dd>
                </div>
              )
            })()}
            {r ? (
              <>
                <div>
                  <dt>{sd ? 'Takes' : 'Previews'}</dt>
                  <dd>
                    {r.previews} × {r.width}×{r.height} · {r.seconds} s
                  </dd>
                </div>
                <div>
                  <dt>Finish</dt>
                  <dd>
                    {lx ? `LTX's own 2× upscale → ${plan.finish.width}×${plan.finish.height}` : sd ? (r.draft ? `1080p with Seedance, or on this PC` : 'the take you pick, as it is') : `${finishLabel(finishFor(finishSpeed, { upscale2x: setup?.caps?.upscale2x !== false }))} → ${plan.finish.width}×${plan.finish.height}`}
                  </dd>
                </div>
                {sd && (
                  <div>
                    <dt>Price</dt>
                    <dd>{price ? price.label : '…'}</dd>
                  </div>
                )}
              </>
            ) : null}
            <div>
              <dt>Quality</dt>
              <dd>{sd ? `${TIERS.find(([id]) => id === form.tier)?.[1]} · ${form.audio ? 'with sound' : 'silent'}` : form.variant === 'pika' ? `6 steps (Pika schedule) · seed ${form.seed}` : `${QUALITY.find(([s]) => s === form.steps)?.[1] || `${form.steps} steps`} · seed ${form.seed}`}</dd>
            </div>
          </dl>
          <details className="manifest" data-tour="create-manifest">
            <summary className="mono small">
              Shot manifest{' '}
              {pre.some((i) => i.level === 'error') ? <span className="pink">· needs fixing</span> : pre.length ? <span className="dim">· {pre.length} note{pre.length > 1 ? 's' : ''}</span> : <span className="dim">· checked</span>}
            </summary>
            <dl className="manifest-rows small">
              <div>
                <dt>Engine</dt>
                <dd>
                  {sd ? 'Seedance 2.5' : lx ? 'LTX 2.5' : form.variant === 'pika' ? `Pika H3 Flex${form.fast ? ' · fast' : ''}` : 'MiniMax H3'}
                  {plan?.mode && plan.mode !== form.mode ? ' · renders in References mode' : ''}
                </dd>
              </div>
              <div>
                <dt>Shape</dt>
                <dd>
                  {form.aspect} · {r ? `${r.width}×${r.height}` : `${form.megapixels} MP`} · {form.seconds} s
                </dd>
              </div>
              <div>
                <dt>Takes</dt>
                <dd>
                  {r?.previews ?? form.previews} preview{(r?.previews ?? form.previews) > 1 ? 's' : ''}, the pick finished at full size
                </dd>
              </div>
              <div>
                <dt>Seed</dt>
                <dd className="mono">
                  {form.seed} · {form.variant === 'pika' ? (form.fast ? '6 steps · euler / beta (SelfLift)' : '6 steps · lcm / Pika sigmas') : `${form.steps} steps · ${form.sampler} / ${form.scheduler}`}
                </dd>
              </div>
              <div>
                <dt>Camera</dt>
                <dd>{cameraText(form.camera) || 'not directed: the prompt’s own words decide'}</dd>
              </div>
              <div>
                <dt>Character</dt>
                <dd>{char ? `${char.name}${char.lora ? ' · their LoRA' : ''}` : 'none'}</dd>
              </div>
              {form.extraLoras.length > 0 && (
                <div>
                  <dt>LoRAs</dt>
                  <dd>{form.extraLoras.map((l) => `${loraTitle(l.name)} @ ${Number(l.strength).toFixed(2)}`).join(', ')}</dd>
                </div>
              )}
              {form.refmods.length > 0 && (
                <div>
                  <dt>RefMods</dt>
                  <dd>{form.refmods.map((m) => m.name).join(', ')}</dd>
                </div>
              )}
              <div>
                <dt>Timeline</dt>
                <dd>{form.beats.length ? `${form.beats.length} beats · ${form.beats.map((b) => `${b.from}–${b.to}s`).join(', ')}${form.beats.some((b) => b.motion_principles?.length) ? ` · ${MOTION_STYLES[form.motion_style]?.label}` : ''}` : 'none: one brief for the whole shot'}{form.intent?.purpose ? ` · ${form.intent.purpose}` : ''}</dd>
              </div>
              <div>
                <dt>References</dt>
                <dd>{form.media.length ? form.media.map((m) => m.kind).join(', ') : 'none'}</dd>
              </div>
              <div>
                <dt>Voice line</dt>
                <dd>{form.voiceLine ? 'yes' : 'no'}</dd>
              </div>
            </dl>
            {plan?.compiled && (
              <>
                <p className="mono small dim manifest-label">What the model reads{form.beats.length ? ' (your prompt + the compiled timeline)' : ''}</p>
                <pre className="manifest-prompt small">{plan.compiled}</pre>
              </>
            )}
            {pre.length > 0 && (
              <ul className="manifest-issues small">
                {pre.map((i, x) => (
                  <li key={x} className={i.level === 'error' ? 'pink' : 'dim'}>
                    {i.text}
                  </li>
                ))}
              </ul>
            )}
          </details>
          {form.projectId && (
            <div className="mark-row">
              <span className="mono small dim">Marks</span>
              {SHOT_MARKS.map((m) => (
                <button
                  key={m}
                  className={`mark-chip mono small ${mark === m ? 'on' : ''}`}
                  aria-pressed={mark === m}
                  title={{ ready: 'The setup is final: ready for the server', approved: 'The take is chosen; this shot is done creatively', locked: 'Hands off: no re-renders or restyles' }[m]}
                  onClick={() => pickMark(m)}
                >
                  {STATE_NAME[m]}
                </button>
              ))}
              <input className="label-input mono small" value={label} placeholder="Label: SC_04_SH_03A" aria-label="Shot label" onChange={(e) => setLabel(e.target.value)} onBlur={saveLabel} onKeyDown={(e) => e.key === 'Enter' && saveLabel()} />
            </div>
          )}
          {!r && planError && <p className="shot-card-error small">{planError}</p>}
          {h3 && plan?.mode && plan.mode !== form.mode && <p className="dim small">Renders in References mode, for the @ pictures.</p>}
          {errors.length > 0 && !anyway && (
            <button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
              Render anyway
            </button>
          )}
          {eta?.line && <p className="eta-line small dim">{eta.line}</p>}
          <button className="btn btn-primary shot-card-go" disabled={!canHunt} onClick={hunt}>
            {huntLabel}
          </button>
        </aside>
      </div>

      {/* Narrow windows: the same, as a bar at the bottom of the window. */}
      <section className="go-dock create-dock">
        <div className="go-info">
          {r ? (
            <>
              <span className="mono">
                {r.previews} {sd ? 'take' : 'preview'}{r.previews > 1 ? 's' : ''} · {r.width} × {r.height} · {r.seconds} s · {sd ? 'Seedance 2.5' : form.variant === 'pika' ? `Pika H3 Flex${form.fast ? ' · fast' : ''}` : r.model}
                {h3 && plan.mode && plan.mode !== form.mode ? ' · References (for the @ pictures)' : ''}
              </span>
              <span className="mono dim">{sd ? (price ? price.label : 'Working out the price…') : lx ? `${r.frames} frames · finish with LTX's 2× upscale → ${plan.finish.width} × ${plan.finish.height}` : `${r.frames} frames · finish at ${finishLabel(finishFor(finishSpeed, { upscale2x: setup?.caps?.upscale2x !== false }))} → ${plan.finish.width} × ${plan.finish.height}`}</span>
            </>
          ) : (
            <span className="mono pink">{planError}</span>
          )}
        </div>
        {errors.length > 0 && !anyway && (
          <button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
            Render anyway
          </button>
        )}
        <button className="btn btn-primary" disabled={!canHunt} onClick={hunt}>
          {huntLabel}
        </button>
      </section>
      {editItem && <MediaEditor item={editItem} shotAspect={form.aspect} hint={editing === 'voice' ? 'Keep just the line to lip-sync. Write the same words in the prompt.' : editHint[form.mode]} onApply={applyEdit} onClose={() => setEditing(null)} notify={notify} />}
    </div>
  )
}

// Line icons for the four modes.
function ModeIcon({ id }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }
  return (
    <svg className="mode-icon" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      {id === 'text' && (
        <g {...p}>
          <path d="M7 9h18M16 9v15M11 24h10" />
        </g>
      )}
      {id === 'reference' && (
        <g {...p}>
          <rect x="5" y="8" width="15" height="12" rx="1.5" />
          <rect x="12" y="13" width="15" height="12" rx="1.5" />
          <circle cx="17" cy="18" r="1.6" />
          <path d="M13 24l4-3.5 3 2.5 3-2 3 3" />
        </g>
      )}
      {id === 'frames' && (
        <g {...p}>
          <rect x="4" y="10" width="9" height="12" rx="1" />
          <rect x="19" y="10" width="9" height="12" rx="1" />
          <path d="M14.5 16h3M16 14.5l1.5 1.5-1.5 1.5" />
        </g>
      )}
      {id === 'continue' && (
        <g {...p}>
          <rect x="4" y="9" width="14" height="14" rx="1.5" />
          <path d="M7 9v14M15 9v14" />
          <path d="M21 16h7M25 13l3 3-3 3" />
        </g>
      )}
    </svg>
  )
}

// The shot in its shape, with what it starts from inside: the first frame or picture, the source clip, or the
// character's face; the shape changes as the aspect does.
function ShotFrame({ aspect, media, mode, char, face, seconds }) {
  const [w, h] = aspect.split(':').map(Number)
  const pic = media.find((m) => m.kind === 'picture')
  const vid = media.find((m) => m.kind === 'video')
  const src = pic ? fileUrl(pic.path) : null
  return (
    <div className="shot-frame-wrap">
      <div className="shot-frame" style={{ aspectRatio: `${w} / ${h}`, '--ar': w / h }}>
        {src ? (
          <img src={src} alt="" />
        ) : vid ? (
          <video src={`${fileUrl(vid.path)}#t=1`} muted preload="metadata" />
        ) : face ? (
          <img className="face" src={fileUrl(face)} alt="" />
        ) : (
          <span className="shot-frame-empty mono">{aspect}</span>
        )}
        {(() => {
          const tag = mode === 'frames' && pic ? 'First frame' : mode === 'continue' && vid ? 'Carries on' : char ? char.name.split(' ')[0] : null
          return tag && <span className="shot-frame-tag mono">{tag}</span>
        })()}
        <span className="shot-frame-len mono">{seconds} s</span>
      </div>
    </div>
  )
}

// Who leads and who comes along, under "Who's in it" (GitHub #30).
function CastNote({ lead, others, mode, faceOf }) {
  const first = (c) => c.name.split(' ')[0]
  const list = (cs) => (cs.length > 1 ? `${cs.slice(0, -1).map(first).join(', ')} and ${first(cs[cs.length - 1])}` : first(cs[0]))
  const faceless = others.filter((c) => !faceOf(c))
  const pictured = others.filter((c) => faceOf(c))
  return (
    <p className="dim small engine-note cast-note">
      {lead ? `${first(lead)} leads, with their trained look. ` : ''}
      {pictured.length > 0 && (mode === 'frames' || mode === 'continue' ? `${list(pictured)} ${pictured.length > 1 ? 'are' : 'is'} written as words: ${mode === 'frames' ? 'First / last frame' : 'Continue'} mode can't attach their pictures. Use References mode to keep their look. ` : `${list(pictured)} ${pictured.length > 1 ? 'come' : 'comes'} along as ${pictured.length > 1 ? 'their face pictures' : 'their face picture'}, so the shot renders in References mode. `)}
      {faceless.length > 0 && `${list(faceless)} ${faceless.length > 1 ? 'have' : 'has'} no face picture, so H3 will imagine them.`}
    </p>
  )
}
