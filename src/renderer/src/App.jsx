import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { selectionFor } from './selection'
import { setSimpleWords } from './words'
import { applyA11y } from './a11y'
import { gpuReady, gpuOff, tick, chime, failNote } from './sound'
import { SetupPill } from './components/SetupProgress'
import { AgentPill, useAgentRun } from './components/AgentRun'
import ChatPanel, { ChatButton, useChat } from './components/ChatPanel'
import { spotTour } from './tours'
import { CharacterList, CharacterTrainer } from './components/Characters'
import Create from './components/Create'
import { sendIdea } from './components/PromptWriter'
import tlMark from './assets/tl-mark.svg'
import tlMarkClosed from './assets/tl-mark-closed.svg'
import { ConfirmHost, ask } from './components/Confirm'
import CloudModels from './components/CloudModels'
import { H3TermsHost } from './components/H3Terms'
import Library from './components/Library'
import Cloud, { PodMeter } from './components/Cloud'
import LocalComfy from './components/LocalComfy'
import StartComfy from './components/StartComfy'
import SystemMeter from './components/SystemMeter'
import { BalanceChip } from './components/ComfyAccount'
import { EditEditor, EditList } from './components/Edit'
import { SequenceEditor, SequenceList } from './components/Sequences'
import Settings from './components/Settings'
import { ShinobiList, ShinobiProject } from './components/Shinobi'
import Replace from './components/Replace'
import Reel from './components/Reel'
import MusicVideo from './components/MusicVideo'
import Keyframes from './components/Keyframes'
import LipSync from './components/LipSync'
import Previz from './components/Previz'
import Blender from './components/Blender'
import BlenderMcpDashboard from './components/BlenderMcpDashboard'
import DirectorPage from './components/Director'
import MuseEditor from './components/MuseEditor'
import OvernightQueue from './components/OvernightQueue'
import StoryExplorer from './components/StoryExplorer'
import StoryBuilder from './components/StoryBuilder'
import LookDev from './components/LookDev'
import Flows from './components/Flows'
import AnimalCam from './components/AnimalCam'
import Effects from './components/Effects'
import Workflows from './components/Workflows'
import { LinesPage, VoicesPage } from './components/Voices'
import { MusicPage } from './components/Music'
import { SoundsPage } from './components/Sounds'
import AudioHome from './components/AudioHome'
import MediaLibrary from './components/MediaLibrary'
import Dashboard from './components/Dashboard'
import TourHost from './components/Tour'
import { unseenNews } from './news'
import { ProjectPage, ProjectsList } from './components/Projects'
import StoryMap from './components/StoryMap'
import SetupWizard from './components/SetupWizard'
import TopMenu from './components/TopMenu'
import { LorasPage } from './components/Loras'
import Setup from './components/Setup'
import Images from './components/Images'
import { CreateKind } from './components/CreateKit'
import Shot from './components/Shot'
import Welcome from './components/Welcome'
import CloudWizard from './components/CloudWizard'
import { SizzleList, SizzleProject } from './components/Sizzle'
import { RebuildList, RebuildProject } from './components/Rebuild'
import { NavIcon } from './components/NavIcons'

const Animator = lazy(() => import('./components/Animator'))

// The sidebar's two halves, switched at its foot (Visual | Audio; the visual half's id is still 'video').
// Characters and Settings are in both; the Library (everything made, page 'media') sits above the switch and
// belongs to neither. Setup is a tab of Settings.
const SECTIONS = {
  video: [
    ['home', 'Dashboard'],
    ['create', 'Create'],
    ['previz', 'Previz'],
    ['director', 'Director'],
    ['animator', '3D Rigging'],
    ['blender', 'Blender'],
    ['blender-mcp', 'Blender MCP'],
    ['queue', 'Render queue'],
    ['projects', 'Projects'],
    ['storybuilder', 'Story Builder'],
    ['lookdev', 'Look Dev'],
    ['story', 'Story explorer'],
    ['library', 'Shots'],
    ['edits', 'Edit'],
    ['workflows', 'Workflows'],
    ['characters', 'Characters'],
    ['loras', 'LoRAs'],
    ['local-comfy', 'Local ComfyUI'],
    ['cloud', 'Cloud'],
    ['settings', 'Settings']
  ],
  audio: [
    ['audio', 'Audio'],
    ['voices', 'Voices'],
    ['lines', 'Lines'],
    ['music', 'Music'],
    ['sounds', 'Sounds'],
    ['characters', 'Characters'],
    ['settings', 'Settings']
  ]
}
const SUBPAGES = { settings: ['setup'], library: ['shot'], projects: ['project', 'storymap'], edits: ['edit'], characters: ['character'], workflows: ['sequences', 'sequence', 'lipsync', 'flows', 'shinobi', 'shinobi-film', 'replace', 'reel', 'musicvideo', 'keyframes', 'animalcam', 'effects', 'sizzle', 'sizzle-project', 'rebuild', 'rebuild-project'] }
const savedSection = () => {
  try {
    return localStorage.getItem('iv.section') === 'audio' ? 'audio' : 'video'
  } catch {
    return 'video'
  }
}

export default function App() {
  const [section, setSection] = useState(savedSection)
  // Create makes a video (a shot) or an image; the choice is remembered
  const [createKind, setCreateKind] = useState(() => {
    try {
      return localStorage.getItem('iv.createKind') === 'image' ? 'image' : 'video'
    } catch {
      return 'video'
    }
  })
  const pickCreateKind = (kind) => {
    setCreateKind(kind)
    try {
      localStorage.setItem('iv.createKind', kind)
    } catch {}
  }
  const [page, setPage] = useState(() => (savedSection() === 'audio' ? 'audio' : 'home'))  // the Dashboard's agent run, for the title bar's pill while it works (AgentRun.jsx)
  const agentStatus = useAgentRun()
  // the chat panel with the person's own agent (ChatPanel.jsx); open or closed is remembered
  const [chatStatus, reloadChat] = useChat()
  const [chatOpen, setChatOpen] = useState(() => {
    try {
      return localStorage.getItem('iv.chatOpen') === '1'
    } catch {
      return false
    }
  })
  // the chat popped out into its own window (ChatWindow.jsx): the title-bar button brings that window forward
  const [chatPopped, setChatPopped] = useState(false)
  const poppedRef = useRef(false)
  poppedRef.current = chatPopped
  useEffect(() => {
    window.ivstudio.chat.popped().then(setChatPopped, () => {})
    const offPop = window.ivstudio.chat.onPopped((on) => setChatPopped(!!on))
    // put back in the app from its own window: the panel opens here
    const offDock = window.ivstudio.chat.onDocked(() => {
      poppedRef.current = false
      setChatPopped(false)
      toggleChat(true)
    })
    return () => (offPop(), offDock())
  }, [])
  const toggleChat = (on) => {
    if (on && poppedRef.current) {
      window.ivstudio.chat.popout().catch(() => {})
      return
    }
    setChatOpen(on)
    try {
      localStorage.setItem('iv.chatOpen', on ? '1' : '0')
    } catch {}
    if (on) reloadChat()
  }
  // a question from a button elsewhere ("Ask Claude Code to fix it", ChatPanel askAgent): open the chat and hand it over
  const [chatAsk, setChatAsk] = useState(null)
  useEffect(() => {
    const openChat = () => toggleChat(true)
    window.addEventListener('iv:chat', openChat)
    const onAsk = (e) => {
      // with the chat in its own window, the question goes there
      if (poppedRef.current) return void window.ivstudio.chat.forwardAsk(e.detail).catch(() => {})
      setChatAsk({ ...e.detail, at: Date.now() })
      toggleChat(true)
    }
    window.addEventListener('iv:ask', onAsk)
    // "show me where" from the chat (show_in_app): a one-step tour that goes to the page and lights the part up
    const offShow = window.ivstudio.chat.onShow((show) => {
      const tour = spotTour(show || {})
      // a step that lights a menu item (the Library step) needs the top menu open to find its target
      if (tour && JSON.stringify(tour).includes('.nav')) setMenuOpen(true)
      if (tour) window.dispatchEvent(new CustomEvent('iv:tour', { detail: tour }))
    })
    return () => (window.removeEventListener('iv:ask', onAsk), window.removeEventListener('iv:chat', openChat), offShow())
  }, [])
  // a spoken line or a song on its way to Create's voice line (Lines or Music > Use in a shot)
  const [lineForCreate, setLineForCreate] = useState(null)
  // a LoRA on its way to Create's LoRA tray (LoRAs > Use in a shot)
  const [loraForCreate, setLoraForCreate] = useState(null)
  const [loraForImage, setLoraForImage] = useState(null)
  const [pictureForImage, setPictureForImage] = useState(null)
  // a picture from Create -> Image on its way to a shot's first frame (Use in a shot)
  const [pictureForCreate, setPictureForCreate] = useState(null)
  // a LookDev picture on its way to Create's video side as a reference (the form stays as it is)
  const [lookdevForCreate, setLookdevForCreate] = useState(null)
  // a character picked on the dashboard (New shot with them)
  const [characterForCreate, setCharacterForCreate] = useState(null)
  // a shot's run on its way back to Create to be edited and run again in the same shot
  const [runForCreate, setRunForCreate] = useState(null)
  const [museIntent, setMuseIntent] = useState(null)
  const openMuseWorkflow = (target) => {
    setMuseIntent({ ...target, returnPage: page })
    switchSection('video')
    setPage('muse-workflow')
  }
  const openMuseBrowser = async (target) => {
    try {
      await window.ivstudio.muse.openBrowser(target)
      notify('The Director workflow opened in ComfyUI in your browser.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  const openMuseLocal = async (target) => {
    notify('Preparing the local ComfyUI editor. The first setup installs CPU-only ComfyUI and its node packs, with no model downloads.', 'info')
    try {
      await window.ivstudio.muse.openLocal(target)
      notify('The preset opened in your local ComfyUI browser. Save there, then queue it or generate it on RunPod.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  // a film shot on its way to Previz, 100% prefilled from the story (Previz this video)
  const [shotForPreviz, setShotForPreviz] = useState(null)
  const [blenderIntent, setBlenderIntent] = useState(null)
  const openBlender = ({ filmId = null, sceneId = null } = {}) => {
    setBlenderIntent({ filmId, sceneId })
    switchSection('video')
    setPage('blender')
  }
  const [projectId, setProjectId] = useState(null)
  const [sequenceId, setSequenceId] = useState(null)
  const [sequenceFocus, setSequenceFocus] = useState(null)
  const [productionId, setProductionId] = useState(null) // the open Project
  const [storyMapOf, setStoryMapOf] = useState(null) // the open mindmap: { kind: feature|production|song, id }
  const [editId, setEditId] = useState(null)
  const [trainingId, setTrainingId] = useState(null)
  const [shinobiId, setShinobiId] = useState(null)
  const [setup, setSetup] = useState(null)
  const [checking, setChecking] = useState(false)
  const [characters, setCharacters] = useState([])
  const [info, setInfo] = useState(null)
  const [toast, setToast] = useState(null)
  const [jobs, setJobs] = useState({})
  const toastTimer = useRef(null)
  // The editor's full-screen workspace hides the title bar and sidebar; leaving the editor ends it.
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (page !== 'edit' && focus) {
      setFocus(false)
      window.ivstudio.edits.fullScreen(false).catch(() => {})
    }
  }, [page])

  const notify = useCallback((text, kind = 'error') => {
    setToast({ text, kind })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 7000)
  }, [])

  // the cloud setup ending (on any page): a message, and the notification's click opens the Cloud page
  useEffect(() => {
    let sounds = true
    window.ivstudio.settings.get().then((s) => (sounds = s.soundEffects !== false), () => {})
    const offDone = window.ivstudio.cloud.onSetupDone?.((d) => {
      notify(`${d.title}. ${d.body}`, d.ok ? 'ok' : 'error')
      // the GPU is configured and running: say so with a rising figure (the queue's own end chime is separate)
      if (d.ok && sounds) gpuReady()
    })
    // the render queue shut the cloud GPU down when it ended
    const offGpuOff = window.ivstudio.cloud.onGpuOff?.((d) => {
      notify(d.body, 'info')
      if (sounds) gpuOff()
    })
    const offOpen = window.ivstudio.cloud.onOpen?.(() => setPage('cloud'))
    return () => (offDone?.(), offGpuOff?.(), offOpen?.())
  }, [notify])

  // the render queue's sounds and its done message, from any page (the queue page itself only shows progress):
  // a tick as each video lands, a low note when one fails, the chime and a note when the night is done
  useEffect(() => {
    let prevDone = 0
    let prevFailed = 0
    let wasRunning = false
    const off = window.ivstudio.renderQueue.onState(async (s) => {
      const sounds = (await window.ivstudio.settings.get().catch(() => null))?.soundEffects !== false
      if (s.running && s.done > prevDone && sounds) tick()
      if (s.running && s.failed > prevFailed && sounds) failNote()
      prevDone = s.running ? s.done : 0
      prevFailed = s.running ? s.failed : 0
      if (wasRunning && !s.running && s.finishedAt && !s.cancelled) {
        if (sounds) chime()
        notify(`The queue is done: ${s.done} of ${s.total} shot${s.total === 1 ? '' : 's'} rendered${s.failed ? `, ${s.failed} failed` : ''}.`, s.failed ? 'error' : 'info')
      }
      wasRunning = s.running
    })
    return off
  }, [notify])

  const recheck = useCallback(async () => {
    setChecking(true)
    try {
      setSetup(await window.ivstudio.setup.check())
    } catch (err) {
      setSetup({ ready: false, items: [{ id: 'comfyui', label: 'ComfyUI', status: 'missing', detail: err.message }] })
    } finally {
      setChecking(false)
    }
  }, [])

  // ComfyUI was running but too busy to answer (loading a model, rendering): look again shortly by itself
  const comfyBusy = setup?.items?.some((i) => i.id === 'comfyui' && i.busy)
  useEffect(() => {
    if (!comfyBusy) return
    const t = setTimeout(recheck, 10000)
    return () => clearTimeout(t)
  }, [comfyBusy, setup, recheck])

  useEffect(() => {
    recheck()
    window.ivstudio.characters.list().then(setCharacters)
    window.ivstudio.app.info().then(setInfo)
    return window.ivstudio.jobs.onUpdate((job) => setJobs((all) => ({ ...all, [job.id]: job })))
  }, [recheck])


  const openShinobi = (id) => {
    setShinobiId(id)
    setPage('shinobi-film')
  }
  const [sizzleId, setSizzleId] = useState(null)
  const openSizzle = (id) => {
    setSizzleId(id)
    switchSection('video')
    setPage('sizzle-project')
  }
  const [rebuildId, setRebuildId] = useState(null)
  const openRebuild = (id) => {
    setRebuildId(id)
    switchSection('video')
    setPage('rebuild-project')
  }

  const openCharacter = (id) => {
    setTrainingId(id)
    setPage('character')
  }

  // Back and forward through the pages seen (the title bar's arrows, Alt+Left / Alt+Right, a mouse's side
  // buttons). Each step keeps the page, its sidebar half and what it had open (a shot, a film, an edit...).
  const here = { page, section, projectId, sequenceId, productionId, editId, trainingId, shinobiId, sizzleId, rebuildId, storyMapOf }
  const nav = useRef({ stack: [], at: -1, moving: false })
  const [navAt, setNavAt] = useState({ back: false, forward: false })
  const sameStep = (a, b) => !!a && !!b && Object.keys(here).every((k) => a[k] === b[k])
  useEffect(() => {
    const h = nav.current
    if (h.moving) h.moving = false
    else if (!sameStep(h.stack[h.at], here)) {
      h.stack = [...h.stack.slice(0, h.at + 1), here].slice(-60)
      h.at = h.stack.length - 1
    }
    setNavAt({ back: h.at > 0, forward: h.at < h.stack.length - 1 })
  }, [page, section, projectId, sequenceId, productionId, editId, trainingId, shinobiId, sizzleId, rebuildId, storyMapOf])
  const step = (by) => {
    const h = nav.current
    const to = h.stack[h.at + by]
    if (!to) return
    h.at += by
    h.moving = true
    if (to.section !== section) {
      setSection(to.section)
      try {
        localStorage.setItem('iv.section', to.section)
      } catch {}
    }
    setProjectId(to.projectId)
    setSequenceId(to.sequenceId)
    setProductionId(to.productionId)
    setEditId(to.editId)
    setTrainingId(to.trainingId)
    setShinobiId(to.shinobiId)
    setSizzleId(to.sizzleId)
    setRebuildId(to.rebuildId)
    setStoryMapOf(to.storyMapOf || null)
    setPage(to.page)
    if (sameStep(to, here)) h.moving = false
  }
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    const key = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowLeft') (e.preventDefault(), stepRef.current(-1))
      else if (e.key === 'ArrowRight') (e.preventDefault(), stepRef.current(1))
    }
    // a mouse's back (3) and forward (4) side buttons
    const mouse = (e) => {
      if (e.button === 3) (e.preventDefault(), stepRef.current(-1))
      else if (e.button === 4) (e.preventDefault(), stepRef.current(1))
    }
    window.addEventListener('keydown', key)
    window.addEventListener('mouseup', mouse)
    return () => (window.removeEventListener('keydown', key), window.removeEventListener('mouseup', mouse))
  }, [])

  // The sidebar became the titlebar's top menu (components/TopMenu.jsx): one dropdown with both halves' pages.
  const [menuOpen, setMenuOpen] = useState(false)
  const menuBtnRef = useRef(null)
  // First run: the setup wizard collects the Kimi/RunPod/(OpenAI) keys once (components/SetupWizard.jsx)
  const [setupWizard, setSetupWizard] = useState(false)
  useEffect(() => {
    if (!info) return
    let off = false
    const ask = () =>
      window.ivstudio.settings
        .get()
        .then((s) => {
          if (off) return
          try {
            if (localStorage.getItem('iv.setupWizard') === 'done') return
            // only a studio with no render engine at all — the OpenAI key is optional, so it never re-opens for
            // a missing one, and "Set up later" (which marks done) dismisses it for good
            if (!s.hasRunpodKey) setSetupWizard(true)
          } catch {}
        })
        .catch(() => {})
    ask()
    const again = setTimeout(ask, 4000) // the bridge can be a beat slow on a cold start
    return () => {
      off = true
      clearTimeout(again)
    }
  }, [info])
  const goMenu = (sec, pg) => {
    if (sec !== section) switchSection(sec)
    setPage(pg)
    setMenuOpen(false)
  }

  const switchSection = (next) => {
    if (next === section) return
    setSection(next)
    try {
      localStorage.setItem('iv.section', next)
    } catch {}
    if (page !== 'media' && !SECTIONS[next].some(([id]) => id === page || SUBPAGES[id]?.includes(page))) setPage(SECTIONS[next][0][0])
  }
  // Shots, Sequences and Edit are on the Video side; the Library and Music open them from anywhere
  const openShot = (id) => {
    setProjectId(id)
    switchSection('video')
    setPage('shot')
  }
  const openProject = (id) => {
    setProductionId(id)
    switchSection('video')
    setPage('project')
  }
  // the story explorer (StoryMap.jsx): anything as a mindmap — a feature, a short film, a song
  const openStoryMap = (kind, id) => {
    setStoryMapOf({ kind, id })
    switchSection('video')
    setPage('storymap')
  }
  // focus: { runId, prompt } — open on the shot a run belongs to, optionally with a revised prompt to edit
  const openSequence = (id, focus = null) => {
    setSequenceFocus(focus)
    setSequenceId(id)
    switchSection('video')
    setPage('sequence')
  }
  // The dashboard's quick-start cards, and "New shot" with one of the cast.
  const startTool = (id) => {
    const to = (sect, pg) => (switchSection(sect), setPage(pg))
    if (id === 'shot' || id === 'picture') return (pickCreateKind(id === 'shot' ? 'video' : 'image'), to('video', 'create'))
    if (id === 'hermes') return (window.ivstudio.settings.set({ chatEngine: 'hermes' }).catch(() => {}), void window.dispatchEvent(new CustomEvent('iv:chat')))
    if (id === 'music') return to('audio', 'music')
    if (id === 'line') return to('audio', 'lines')
    if (id === 'sequence') return to('video', 'sequences')
    if (id === 'film') return to('video', 'projects')
    if (id === 'edit') return to('video', 'edits')
    if (id === 'sizzle') return to('video', 'sizzle')
    if (id === 'character') return to('video', 'characters')
  }
  const startShotWith = (characterId) => {
    setCharacterForCreate(characterId)
    startTool('shot')
  }
  // A render-queue item opens the page it belongs to.
  const openQueued = (item) => {
    if (item.sequenceId) return openSequence(item.sequenceId)
    if (['previews', 'finish'].includes(item.kind) && item.projectId) return openShot(item.projectId)
    if (item.kind?.startsWith('picture')) {
      pickCreateKind('image')
      switchSection('video')
      return setPage('create')
    }
    if (item.kind === 'music' || item.kind === 'sound') {
      switchSection('audio')
      return setPage(item.kind === 'sound' ? 'sounds' : 'music')
    }
    if (item.kind === 'replace') {
      switchSection('video')
      return setPage('replace')
    }
  }
  const openEdit = (id) => {
    setEditId(id)
    switchSection('video')
    setPage('edit')
  }
  const pictureToShot = (file) => {
    setPictureForCreate(file)
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // a LoRA for a picture model goes to Create -> Image (that model's tray); H3's to the shot tray
  const addLoraToCreate = (lora) => {
    const picture = lora.family && lora.family !== 'h3'
    if (picture) setLoraForImage(lora)
    else setLoraForCreate(lora)
    pickCreateKind(picture ? 'image' : 'video')
    switchSection('video')
    setPage('create')
  }
  // prompt: a revised prompt (a take review's) to start from instead of the run's own
  // A run of a sequence's shot-by-shot project is edited in the sequence, so the new render stays that shot's.
  const editRun = (run, project, prompt) => {
    if (project.sequenceId) return openSequence(project.sequenceId, { runId: run.id, prompt: prompt || null })
    setRunForCreate({ request: run.plan.request, asked: prompt ? { ...(run.plan.asked || {}), prompt } : run.plan.asked, projectId: project.id, projectName: project.name })
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // GitHub #35: a film shot opened in Create with everything Film it would send; Create renders into the shot's
  // own project, so the takes land back on the film's storyboard. Its plain words fill "What happens" too (no
  // writing: the shot's prompt comes along already written), so the form is 100% prefilled from the story.
  const filmShotToCreate = (r) => {
    if (r?.idea) sendIdea(r.idea, false)
    setRunForCreate(r)
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // A film shot opened in Previz with everything the story knows: its plain words, length, shape and first
  // frame prefill the page (Previz this video, next to Open in Create).
  const filmShotToPreviz = (r) => {
    setShotForPreviz(r)
    switchSection('video')
    setPage('previz')
  }
  // A new shot that starts where a finished version ends: Continue mode with the version as its source video, or
  // Frames mode with its last frame as the first frame. The run's character, LoRAs, shape, size and length come
  // along; the prompt starts empty, because it says what happens next (Write it for me looks at the last frame).
  const shotFromVersion = (run, how, file) => {
    const q = run.plan?.request || {}
    const media = how === 'continue' ? [{ kind: 'video', path: file }] : [{ kind: 'picture', path: file }]
    setRunForCreate({ request: { ...q, mode: how === 'continue' ? 'continue' : 'frames', media, prompt: '' }, asked: null, projectId: null, projectName: '', from: how })
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // A Blender previz back in Create as a video reference (the Blender page's "Use as reference"): References
  // mode with the clip attached, so H3 follows its staging, camera and timing.
  const videoToCreate = (file, prompt = '') => {
    setRunForCreate({ request: { mode: 'reference', media: [{ kind: 'video', path: file }], prompt }, asked: null, projectId: null, projectName: '', from: 'blender' })
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // a picture (a version's last frame) to change in Create -> Image's Edit
  const pictureToEdit = (file) => {
    setPictureForImage(file)
    pickCreateKind('image')
    switchSection('video')
    setPage('create')
  }
  // Go to a page from outside App's props (an iv:go event): the page, its sidebar half, and Create's switch and
  // mode (which reach Create and Image through the iv:learn event, once they've opened).
  const learnGo = (to) => {
    // a bare page name ('cloud') is a page too: reading .page off a string set the page to nothing (a blank page)
    if (typeof to === 'string') to = { page: to }
    if (!to?.page) return
    switchSection(to.section || 'video')
    if (to.create) pickCreateKind(to.create)
    setPage(to.page)
    if (to.mode || to.queueMode) setTimeout(() => window.dispatchEvent(new CustomEvent('iv:learn', { detail: to })), 250)
  }
  const [seenNews, setSeenNews] = useState(() => {
    try {
      return localStorage.getItem('iv.seenNews')
    } catch {
      return null
    }
  })
  useEffect(() => {
    const go = (e) => learnGo(e.detail)
    window.addEventListener('iv:go', go)
    return () => window.removeEventListener('iv:go', go)
  })
  const markNewsSeen = (version) => {
    setSeenNews(version)
    try {
      localStorage.setItem('iv.seenNews', version)
    } catch {}
  }
  // the editor's "Remake this clip": Replace opens with that stretch of the clip
  const [replaceSeed, setReplaceSeed] = useState(null)
  const remakeClip = (seed) => {
    setReplaceSeed({ ...seed, at: Date.now() })
    setPage('replace')
  }
  const sendToCreate = (line) => {
    setLineForCreate(line)
    switchSection('video')
    setPage('create')
  }
  // A LookDev picture joins Create's video side as a reference: the form is not reset (unlike a run handoff);
  // Create appends it to the references and the approval gate marks the setup changed.
  const lookdevRefToCreate = (fileOrPayload) => {
    setLookdevForCreate(fileOrPayload)
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }

  const ready = setup?.ready
  // the welcome wizard: on first launch, and again from Settings → Check my PC (the iv:welcome event)
  const [welcome, setWelcome] = useState(null)
  const [cloudWiz, setCloudWiz] = useState(false)
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => (setSimpleWords(s.plainWords), applyA11y(s), !s.onboarded && setWelcome('first')), () => {})
    // Simple words (words.js) and Settings → Accessibility (a11y.js), whenever the settings change (Settings, Check my PC)
    const words = () => window.ivstudio.settings.get().then((s) => (setSimpleWords(s.plainWords), applyA11y(s)), () => {})
    window.addEventListener('iv:settings', words)
    const open = () => setWelcome('again')
    window.addEventListener('iv:welcome', open)
    // the cloud setup wizard: from Check my PC and the Cloud page
    const cloud = () => setCloudWiz(true)
    window.addEventListener('iv:cloud-wizard', cloud)
    return () => (window.removeEventListener('iv:welcome', open), window.removeEventListener('iv:cloud-wizard', cloud), window.removeEventListener('iv:settings', words))
  }, [])
  const ctx = { setup, caps: setup?.caps, remote: !!setup?.remote, ownCloud: !!setup?.remote && !setup?.hosted, recheck, checking, characters, setCharacters, notify, openShot, editRun, filmShotToCreate, filmShotToPreviz, openSequence, openProject, openStoryMap, openEdit, openCharacter, openShinobi, jobs, setJobs, info, go: setPage, openBlender, blenderIntent, openMuseWorkflow, openMuseBrowser, openMuseLocal, sendToCreate, addLoraToCreate, pictureToShot, shotFromVersion, videoToCreate, pictureToEdit, focus, setFocus, openSizzle, openRebuild, openSetupWizard: () => setSetupWizard(true), remakeClip, replaceSeed, lookdevRefToCreate }
  const missing = setup?.items?.filter((i) => i.status === 'missing').length || 0
  // ComfyUI on this PC isn't there: the title bar offers to start it (not when it's running but busy)
  const comfyDown = !setup?.remote && setup?.items?.some((i) => i.id === 'comfyui' && i.status !== 'ok' && !i.busy)

  // Incognito: a private set of everything made, switched by restarting (see main's BASE / DATA). The eye
  // art closes while it's on. The title bar's switch is the Uncensored mode instead (below) unless this run
  // actually started in Incognito, in which case the old switch stays so the private space can be left.
  const incognito = !!info?.incognito
  async function switchIncognito() {
    const ok = await ask(
      incognito
        ? { title: 'Leave Incognito?', message: 'Techlit Studio restarts into your normal shots, edits, songs and voices. Everything made in Incognito stays where it is, hidden, until you switch back. Its renders are also cleared from ComfyUI’s history.', confirm: 'Leave Incognito' }
        : { title: 'Go Incognito?', message: 'Techlit Studio restarts into a separate, private space. Shots, sequences, edits, songs, voices, characters and exports made there never show in the normal app, and nothing normal shows there. Your characters and voices come along; settings and models are shared. Renders save into the Incognito folder in Settings → Folders (output\\Techlit Private unless you change it).', confirm: 'Go Incognito' }
    )
    if (!ok) return
    try {
      await window.ivstudio.incognito.set(!incognito)
    } catch (err) {
      notify(err.message)
    }
  }

  // Uncensored mode (the title-bar switch, in the Incognito button's place): every picture — Create images,
  // storyboard beats, sketches — is drawn by MiniMax H3 Image on the person's own RunPod cloud GPU, whatever
  // model a page picked. A setting, not a restart: the next picture made follows it.
  const uncensored = !!info?.uncensored
  async function switchUncensored() {
    if (!uncensored) {
      const ok = await ask({
        title: 'Turn Uncensored mode on?',
        message: 'Every picture Techlit Studio makes — Create images, storyboard beats and sketches — will be drawn by MiniMax H3 Image on your own RunPod cloud GPU, whatever model a page picked. Your RunPod cloud keeps its own rules: the GPU bills while it’s up, and a picture needs the cloud GPU started (the Cloud page’s Start).',
        confirm: 'Turn on'
      })
      if (!ok) return
    }
    try {
      const s = await window.ivstudio.settings.set({ uncensored: !uncensored })
      setInfo((i) => ({ ...i, uncensored: !!s?.uncensored }))
      notify(s?.uncensored ? 'Uncensored mode is on: every picture is drawn by MiniMax H3 Image on your RunPod cloud.' : 'Uncensored mode is off.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }

  // what the chat is told about the page (agentchat.js contextLine); with the chat in its own window, this page and
  // the selection on it (selection.js) go to the main process as they change, for messages sent from there
  const chatContext = { page, section, projectId: page === 'shot' ? projectId : null, productionId: page === 'project' ? productionId : null, sequenceId: page === 'sequence' ? sequenceId : null, editId: page === 'edit' ? editId : null, sizzleId: page === 'sizzle-project' ? sizzleId : null, rebuildId: page === 'rebuild-project' ? rebuildId : null, shinobiId: page === 'shinobi-film' ? shinobiId : null, trainingId: page === 'character' ? trainingId : null }
  const ctxKey = JSON.stringify(chatContext)
  useEffect(() => {
    if (!chatPopped) return
    const push = () => window.ivstudio.chat.setContext({ ...chatContext, selection: selectionFor(chatContext.page) }).catch(() => {})
    push()
    window.addEventListener('iv:selection', push)
    return () => window.removeEventListener('iv:selection', push)
  }, [ctxKey, chatPopped])
  // a link in the chat or its Activity tab (ActivityLog.jsx openOf), here or from the chat's own window
  const openRef = (kind, id) => {
    if (kind === 'shot') return openShot(id)
    if (kind === 'edit') return openEdit(id)
    if (kind === 'film') return openProject(id)
    if (kind === 'sequence') return openSequence(id)
    if (kind === 'character') return openCharacter(id)
    if (kind === 'sizzle') return openSizzle(id)
    if (kind === 'rebuild') return openRebuild(id)
    if (kind === 'shinobi') return openShinobi(id)
    if (kind === 'queue') return (switchSection('video'), setPage('queue'))
    if (kind === 'shots') return (switchSection('video'), setPage('library'))
    if (kind === 'images') return (pickCreateKind('image'), switchSection('video'), setPage('create'))
    if (['music', 'lines', 'voices'].includes(kind)) return (switchSection('audio'), setPage(kind))
  }
  const openRefNow = useRef(openRef)
  openRefNow.current = openRef
  useEffect(() => window.ivstudio.chat.onOpenInApp((w) => w?.kind && openRefNow.current(w.kind, w.id)), [])
  return (
    <div className={`app ${incognito ? 'incognito' : ''} ${focus && page === 'edit' ? 'app-focus' : ''} ${info?.platform === 'darwin' ? 'mac' : ''} ${chatOpen && !chatPopped ? 'chat-on' : ''}`}>
      <header className="titlebar">
        <img className="brand-logo" src={incognito ? tlMarkClosed : tlMark} alt="DD'S Techlit AI Solutions" />
        <div className="nav-arrows">
          <span className="menu-anchor" ref={menuBtnRef}>
            <button className={`nav-arrow menu-arrow ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Menu" title="Menu">
              <NavIcon id="sidebar" className="nav-arrow-icon" />
            </button>
            {menuOpen && (
              <TopMenu
                page={page}
                section={section}
                sections={SECTIONS}
                subpages={SUBPAGES}
                missing={missing}
                notify={notify}
                website={info?.links?.website || 'https://infinitevariance.ai'}
                queueRemote={!!setup?.remote}
                openQueued={openQueued}
                onGo={goMenu}
                onClose={(back) => {
                  setMenuOpen(false)
                  if (back) menuBtnRef.current?.querySelector('button')?.focus()
                }}
              />
            )}
          </span>
          <button className="nav-arrow" onClick={() => step(-1)} disabled={!navAt.back} aria-label="Back" title="Back (Alt+Left)">
            <NavIcon id="back" className="nav-arrow-icon" />
          </button>
          <button className="nav-arrow" onClick={() => step(1)} disabled={!navAt.forward} aria-label="Forward" title="Forward (Alt+Right)">
            <NavIcon id="forward" className="nav-arrow-icon" />
          </button>
        </div>
        <span className="mono brand-text">DD'S Techlit</span>
        <span className="mono dim brand-text">/ Studio</span>
        {info?.testCopy && (
          <span className="mono test-copy">
            Test copy<span className="test-copy-more"> · separate data</span>
          </span>
        )}
        {info && incognito && (
          <button className={`incognito-switch mono ${incognito ? 'on' : ''}`} aria-pressed={incognito} onClick={switchIncognito} title={incognito ? 'Leave Incognito (restarts Techlit Studio)' : 'Go Incognito: a private space (restarts Techlit Studio)'}>
            {/* the Techlit mark: open in the normal space, shut in Incognito */}
            <svg className="incognito-eye" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {incognito ? (
                <>
                  <path d="M2.5 10.5c2.6 3.4 5.8 5 9.5 5s6.9-1.6 9.5-5" />
                  <path d="M5.5 13.6l-1.6 2.2M9.4 15.2l-.7 2.6M14.6 15.2l.7 2.6M18.5 13.6l1.6 2.2" />
                </>
              ) : (
                <>
                  <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" />
                  <circle cx="12" cy="12" r="3.2" />
                  <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
                </>
              )}
            </svg>
            <span className="incognito-label">Incognito</span>
            <span className="incognito-state">{incognito ? 'On' : 'Off'}</span>
          </button>
        )}
        {info && !incognito && (
          <button className={`incognito-switch mono uncensored-switch ${uncensored ? 'on' : ''}`} aria-pressed={uncensored} onClick={switchUncensored} title={uncensored ? 'Uncensored mode is on: every picture is drawn by MiniMax H3 Image on your RunPod cloud. Click to turn it off.' : 'Uncensored mode: draw every picture with MiniMax H3 Image on your RunPod cloud GPU'}>
            {/* a flame: the uncensored mode, where nothing on screen is held back */}
            <svg className="incognito-eye" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
            </svg>
            <span className="incognito-label">Uncensored</span>
            <span className="incognito-state">{uncensored ? 'On' : 'Off'}</span>
          </button>
        )}
        <AgentPill status={agentStatus} onOpen={() => window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'home', section: 'video' } }))} />
        <ChatButton open={chatOpen && !chatPopped} popped={chatPopped} busy={!!chatStatus?.chat?.busy} onClick={() => toggleChat(!chatOpen)} />
        <div className={`engine-badge ${setup ? (ready ? 'ready' : 'error') : ''}`}>
          <span className="dot" />
          {setup?.remote && <span className="mono cloud-badge">Cloud</span>}
          <span className="mono">{!setup ? 'Checking ComfyUI' : ready ? 'ComfyUI ready' : `${missing} to fix`}</span>
          {comfyDown && info?.platform === 'darwin' && (
            <button className="btn btn-small engine-start" onClick={() => setPage('cloud')} title="Shots need an NVIDIA GPU: render them on your RunPod or Modal account, or on Comfy Cloud">
              Use the cloud
            </button>
          )}
          {/* on a Mac the cloud comes first; Start ComfyUI stays on Settings → Setup */}
          {comfyDown && info?.platform !== 'darwin' && <StartComfy notify={notify} recheck={recheck} className="btn btn-small engine-start" />}
          <SetupPill onOpen={() => setPage('cloud')} />
          {setup?.remote ? <PodMeter onOpen={() => setPage('cloud')} notify={notify} /> : setup && (
            <>
              <SystemMeter notify={notify} />
              <PodMeter floating onOpen={() => setPage('cloud')} notify={notify} />
            </>
          )}
          <BalanceChip />
        </div>
      </header>
      {/* keyed by page: each page change remounts it, so the themed page-in animation plays (studio.css .page-anim) */}
      <main key={page} className={`page page-anim ${page === 'edit' ? 'page-editor' : ''} ${page === 'animator' ? 'page-animator' : ''}`}>
        {page === 'home' && <Dashboard {...ctx} start={startTool} startShotWith={startShotWith} news={unseenNews(info?.version, seenNews)} dismissNews={() => markNewsSeen(info?.version)} />}
        {page === 'create' &&
          (createKind === 'image' ? (
            <Images {...ctx} kindSwitch={<CreateKind kind={createKind} onKind={pickCreateKind} />} incomingLora={loraForImage} clearIncomingLora={() => setLoraForImage(null)} incomingPicture={pictureForImage} clearIncomingPicture={() => setPictureForImage(null)} />
          ) : (
            <Create {...ctx} kindSwitch={<CreateKind kind={createKind} onKind={pickCreateKind} />} incomingLine={lineForCreate} clearIncomingLine={() => setLineForCreate(null)} incomingLora={loraForCreate} clearIncomingLora={() => setLoraForCreate(null)} incomingPicture={pictureForCreate} clearIncomingPicture={() => setPictureForCreate(null)} incomingLookdev={lookdevForCreate} clearIncomingLookdev={() => setLookdevForCreate(null)} incomingCharacter={characterForCreate} clearIncomingCharacter={() => setCharacterForCreate(null)} incomingRun={runForCreate} clearIncomingRun={() => setRunForCreate(null)} />
          ))}
        {page === 'loras' && <LorasPage {...ctx} />}
        {page === 'audio' && <AudioHome {...ctx} />}
        {page === 'voices' && <VoicesPage {...ctx} />}
        {page === 'lines' && <LinesPage {...ctx} />}
        {page === 'music' && <MusicPage {...ctx} />}
        {page === 'sounds' && <SoundsPage {...ctx} />}
        {page === 'media' && <MediaLibrary {...ctx} />}
        {page === 'library' && <Library {...ctx} />}
        {page === 'shot' && projectId && <Shot key={projectId} projectId={projectId} {...ctx} />}
        {page === 'projects' && <ProjectsList {...ctx} />}
        {page === 'storybuilder' && <StoryBuilder {...ctx} />}
        {page === 'lookdev' && <LookDev {...ctx} />}
        {page === 'storymap' && storyMapOf && <StoryMap key={`${storyMapOf.kind}:${storyMapOf.id}`} kind={storyMapOf.kind} id={storyMapOf.id} {...ctx} />}
        {page === 'project' && productionId && <ProjectPage key={productionId} productionId={productionId} {...ctx} />}
        {page === 'sequences' && <SequenceList {...ctx} />}
        {page === 'lipsync' && <LipSync {...ctx} />}
        {page === 'flows' && <Flows {...ctx} />}
        {page === 'sequence' && sequenceId && <SequenceEditor key={sequenceId} sequenceId={sequenceId} {...ctx} shotFocus={sequenceFocus} clearShotFocus={() => setSequenceFocus(null)} />}
        {page === 'edits' && <EditList {...ctx} />}
        {page === 'edit' && editId && <EditEditor key={editId} editId={editId} {...ctx} />}
        {page === 'workflows' && <Workflows {...ctx} />}
        {page === 'local-comfy' && <LocalComfy {...ctx} />}
        {page === 'replace' && <Replace {...ctx} />}
        {page === 'reel' && <Reel {...ctx} />}
        {page === 'musicvideo' && <MusicVideo {...ctx} />}
        {page === 'keyframes' && <Keyframes {...ctx} />}
        {page === 'animalcam' && <AnimalCam {...ctx} />}
        {page === 'effects' && <Effects {...ctx} />}
        {page === 'previz' && <Previz {...ctx} incomingShot={shotForPreviz} clearIncomingShot={() => setShotForPreviz(null)} />}
        {page === 'animator' && <Suspense fallback={<div className="page"><p className="dim">Loading 3D rigging…</p></div>}><Animator /></Suspense>}
        {page === 'blender' && <Blender {...ctx} />}
        {page === 'blender-mcp' && <BlenderMcpDashboard {...ctx} />}
        {page === 'director' && <DirectorPage {...ctx} />}
        {page === 'muse-workflow' && museIntent && <MuseEditor key={`${museIntent.filmId}:${museIntent.sceneId}:${museIntent.shotId || ''}`} target={museIntent} {...ctx} />}
        {page === 'queue' && <OvernightQueue {...ctx} />}
        {page === 'story' && <StoryExplorer {...ctx} />}
        {page === 'shinobi' && <ShinobiList {...ctx} />}
        {page === 'sizzle' && <SizzleList {...ctx} />}
        {page === 'sizzle-project' && sizzleId && <SizzleProject key={sizzleId} sizzleId={sizzleId} {...ctx} />}
        {page === 'rebuild' && <RebuildList {...ctx} />}
        {page === 'rebuild-project' && rebuildId && <RebuildProject key={rebuildId} rebuildId={rebuildId} {...ctx} />}
        {page === 'shinobi-film' && shinobiId && <ShinobiProject key={shinobiId} projectId={shinobiId} {...ctx} />}
        {page === 'characters' && <CharacterList {...ctx} startShotWith={startShotWith} />}
        {page === 'character' && trainingId && <CharacterTrainer key={trainingId} trainingId={trainingId} {...ctx} />}
        {page === 'setup' && <Setup {...ctx} />}
        {page === 'cloud' && <Cloud {...ctx} />}
        {page === 'settings' && <Settings {...ctx} />}
      </main>
      {setupWizard && <SetupWizard go={setPage} notify={notify} onClose={() => setSetupWizard(false)} />}
      {chatOpen && !chatPopped && (
        <ChatPanel
          status={chatStatus}
          reload={reloadChat}
          onClose={() => toggleChat(false)}
          context={chatContext}
          go={setPage}
          notify={notify}
          ask={chatAsk}
          clearAsk={() => setChatAsk(null)}
          openShot={openShot}
          openRef={openRef}
        />
      )}
      <ConfirmHost />
      <CloudModels />
      <H3TermsHost />
      {cloudWiz && <CloudWizard onClose={() => (setCloudWiz(false), recheck?.(), window.dispatchEvent(new CustomEvent('iv:cloud-changed')))} notify={notify} recheck={recheck} info={info} />}
      <TourHost notify={notify} />
      {welcome && <Welcome first={welcome === 'first'} onClose={() => (setWelcome(null), recheck?.())} go={setPage} notify={notify} />}
      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
