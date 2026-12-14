import { workspaceHost } from '../service/iv-workspace-host.js'

import { CreateMemory } from '../service/createmem'
import { CreateSetups } from '../service/createsetups'
import { receiveStudio } from '../service/iv-workspace-import.js'
import { isHarness } from '../service/harness.js'
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerSaveBlocker, protocol, safeStorage, screen, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { comfyFolders, dataLocation, incognitoDir, readSettings, resourcesDir, videosFolderOf, PROMPT_WRITERS, writerFor, writerOf, writeSettings } from '../service/paths'
import { chooseTarget, copyData, discardCopy, freeBytes, listData, movableEntries, oldCopy, removeOldCopy, verifyCopy, writePointer } from '../service/datafolder'
import { codexWindow, EXTRA_BIN, findHarnesses, harnessStatus } from '../service/harness'
import { AGENT_NAMES, startAgentRun } from '../service/agentrun'
import { ACTIVITY_FOLDER, markUndone, pruneActivity, readActivity } from '../service/activity'
import { AGENT_INFO, openSignIn, runInstall, signedIn } from '../service/agentinstall'
import { findHermes } from '../service/hermesacp'
import { applyChatEvent, applyUsage, spokenText as spoken, ATTACH_EXTENSIONS, attachmentOf, listChats, loadChat, MAX_ATTACH, newChat, pruneChats, saveChat, startChatTurn, undoEditChange, withAttachments } from '../service/agentchat'
import { pasteMessage, skillMarkdown, readGuide } from '../service/agent'
import { Cloud, GPUS, MODAL_VERSION } from '../service/cloud'
import { SetupProgress, about } from '../service/setupprogress'
import { RunPod, GPUS as RUNPOD_GPUS, VOLUME_PER_GB_MONTH } from '../service/runpod'
import { CLOUD_BUDGET_DEFAULTS, CloudSpend, cloudBudgetCheck, cloudBudgetOf, cloudSpendByDay, cloudSpentToday, readCloudLedger } from '../service/cloudspend'
import { CloudPrep, cloudCatalog, roomOnVolume, snapshotFiles } from '../service/cloudprep'
import { CloudVoiceEngine } from '../service/cloudvoice'
import { MODEL_GROUPS, recommend, scanHardware } from '../service/hardware'
import { isSpeed, savedPreviewMp } from '../service/speed'
import { comboOptions } from '../service/setup'
import { managerReq } from '../service/comfyupdate'
import { comfyHome, comfyProcesses, comfyUp, findComfyElsewhere, findLaunchers, isComfyFolder, isLocalUrl, launch as launchComfy, launcherFor, launchersIn, noteLaunch, recentLaunch, sameComfy, STOPPED_WAITING, stopComfy, waitDown, waitUp } from '../service/comfylauncher'
import { ComfyInstaller, checkFolder, latestAsset, pickBuild, suggestFolder } from '../service/comfyinstall'
import { createHash, randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { Edits, FORMATS, LOUDNESS } from '../service/edits'
import { EditGen } from '../service/editgen'
import { Productions } from '../service/productions'
import { CustomFlows } from '../service/customflows'
import { Features, migrateFeatures } from '../service/feature'
import { storyTree } from '../service/storymap'
import { Reels } from '../service/reel'
import { MusicVideos } from '../service/musicvideo'
import { Keyframes } from '../service/keyframes'
import { AnimalCams } from '../service/animalcam'
import { Cutouts } from '../service/cutout'
import { Reframes } from '../service/reframe'
import { DesignComfy } from '../service/designcomfy'
import { offeredFx, CLIP_FX, FreefieldApps } from '../service/freefield'
import { ClayPreviz } from '../service/claypreviz'
import { Blender } from '../service/blender'
import { BlenderMcp } from '../service/blenderMcp'
import { Storyboards } from '../service/storyboard'
import { LookDev } from '../service/lookdev'
import { Preproductions } from '../service/preproduction'
import { buildReviewDocument } from '../service/review-document'
import { writeReviewPdf } from '../service/review-pdf'
import { writeReviewHtmlSite } from '../service/review-html'
import { doodActs, runBreakdown, stripboard } from '../service/breakdown'
import { RenderQueue, estimate as queueEstimate } from '../service/renderqueue'
import { SavedShots } from '../service/savedshots'
import { enhanceVideoPrompt } from '../service/promptenhance'
import { buildShotLookBrief } from '../service/lookbrief'
import { enhanceImagePrompt } from '../service/imageenhance'
import { rewritePrevisPrompt } from '../service/previzrewrite'
import { DEFAULT_TRACKS } from '../service/timeline'
import { SCENE_KINDS, SIZZLE_FORMATS, Sizzles } from '../service/sizzle'
import { initUpdater, updateState, MANUAL as UPDATE_MANUAL } from './updater'
import { AppUpdate } from '../service/appupdate'
import { MediaTools } from '../service/media'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { ModelInstaller, hfLoginFrom, setSavedHfToken } from '../service/models'
import { CONTEXT_IR_PRICE, imagesFor, jpegOf, localChat, localWriterModel, normalizeOllamaUrl, ollamaExe, ollamaIsLocal, ollamaStatus, pullModel, setOllamaSource, unloadOllama } from '../service/prompter'
import { normalizeApiBase, openaiStatus, parseHeaders, setLlmSource } from '../service/llm'
import { askWriter, loadSlate, lookbook, promptVariants, rewritePrompt, writerName } from '../service/filmcraft'
import { planContract } from '../service/planner'
import { Studio } from '../service/studio'
import { cleanStretchFile, Ranker } from '../service/ranking'
import { exportInterchange } from '../service/interchange'
import { RECOMMENDED, recommendedManifest, recommendedOnDisk } from '../service/recommended'
import { Turnarounds } from '../service/turnaround'
import { Describer } from '../service/describe'
import { SoftMouth } from '../service/softmouth'
import { Reviewer } from '../service/review'
import { Previs } from '../service/previs'
import { SceneBuilder } from '../service/scenebuilder'
import { Director } from '../service/director'
import { findFizgig, LOCAL_TRAIN, RUNPOD_TRAIN_GPUS, SCENES, TALKS, TRAIN_DEFAULTS, TRAIN_GPUS, Trainings } from '../service/training'
import { Shinobi } from '../service/shinobi'
import { CharacterCatalog } from '../service/characters'
import { Replace, RESOLUTIONS, MAX_CHARACTERS, DEFAULT_TONE, OPENJUTSU } from '../service/replace'
import { CREDIT as REMAKE_CREDIT, Remake } from '../service/remake'
import { rebuildHost, RemakeVoice, VoiceSwap } from '../service/remakevoice'
import { lintPrompt } from '../service/lint'
import { ABUSE_EMAIL, acceptance, H3_LICENSE_URL, H3_RULES, H3_TERMS_DECLINED, H3_TERMS_NEEDED, H3_TERMS_VERSION, REPORT_URL, setH3Gate, termsAccepted } from '../service/terms'
import { Reader } from '../service/reader'
import { Rebuilds } from '../service/rebuild'
import { Voices } from '../service/voices'
import { ACE_KEYS, monoDecoder, Music, MUSIC_DEFAULTS, MUSIC_ENGINES, REMIX } from '../service/music'
import { SOUND_ENGINE, SOUND_KINDS, SOUND_LIMITS, Sounds } from '../service/sounds'
import { Images } from '../service/images'
import { RefMods } from '../service/refmods'
import { Civitai, CIVITAI_SITES, LORA_FAMILIES, LORA_SORTS, LORA_TAGS } from '../service/civitai'
import { preflight } from '../service/preflight'
import { shotState } from '../service/shotstatus'
import { Comfy } from '../service/comfy'
import { DMAD_LORA, MUSE_EXAMPLE_URL, buildSceneWorkflow, locateScene, segmentText } from '../service/muse'
import { MuseWorkflows, validateMuseWorkflow } from '../service/museworkflows'
import { museGraphToApi } from '../service/museapi'
import { afterPrompt, getBalance } from '../service/comfyaccount'
import { budgetOf, readLedger, spentToday, startSpendDesk, todayLabel } from '../service/spending'
import { listRecipes, removeRecipe } from '../service/recipes'
import { Batches, batchReport, batchState } from '../service/batches'
import { makeDailies } from '../service/dailies'
import { infoFor, priceGraph } from '../service/pricing'
import { checkKey as checkComfyCloudKey, COMFY_CLOUD, summarise as summariseComfyCloud } from '../service/comfycloud'
import { Usage } from '../service/usage'
import { createNewsletter, fileStore, NEWSLETTER_PAGE } from '../service/newsletter'
import { estimate, estimateLine, samples, shapeOfPlan } from '../service/timing'

// An app opened from Finder gets a short PATH (/usr/bin:/bin:/usr/sbin:/sbin), so the tools Techlit Studio runs (Claude
// Code, Codex, Ollama, git) and what they need (node) would not be found; add the usual install folders.
if (process.platform === 'darwin') process.env.PATH = [...new Set([...String(process.env.PATH || '').split(':'), ...EXTRA_BIN()].filter(Boolean))].join(':')
// Where the data folder is (paths.js): IV_STUDIO_DATA, a "data" folder beside Techlit Studio.exe (the portable zip),
// the folder it was moved to in Settings, or the default. A portable copy keeps the window's own files there too,
// so it leaves nothing behind in %APPDATA%.
const LOCATION = dataLocation()
const PORTABLE = LOCATION.source === 'portable'
if (process.env.IV_STUDIO_USER_DATA) app.setPath('userData', process.env.IV_STUDIO_USER_DATA)
else if (PORTABLE) app.setPath('userData', path.join(LOCATION.dir, 'browser'))
if (!app.requestSingleInstanceLock()) {
  console.error('Techlit Studio is already running; this copy quits.')
  app.quit()
}
// ComfyUI refuses cross-site browser requests, so the window loads outputs through ivmedia://view?...,
// which the main process fetches from ComfyUI's /view (Range passed through so videos can seek).
// The editor plays local media through ivfile://local/?p=<path> (seekable, any media file on this PC).
protocol.registerSchemesAsPrivileged([
  { scheme: 'ivmedia', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
  { scheme: 'ivfile', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
])
const MEDIA_FILE = /\.(mp4|mov|webm|mkv|m4v|wav|mp3|m4a|flac|ogg|aac|png|jpe?g|webp|bmp)$/i
const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', aac: 'audio/aac', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp' }
function serveFile(req) {
  const file = new URL(req.url).searchParams.get('p')
  if (!file || !MEDIA_FILE.test(file) || !fs.existsSync(file)) return new Response('Not found', { status: 404 })
  const size = fs.statSync(file).size
  const type = MIME[file.split('.').pop().toLowerCase()] || 'application/octet-stream'
  // The window's page is another origin; it reads files with fetch() too (the media editor's waveform).
  const cors = { 'Access-Control-Allow-Origin': '*' }
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '')
  if (!range) return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { ...cors, 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } })
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
    status: 206,
    headers: { ...cors, 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' }
  })
}

const BG = '#100c0e'
// A copy started with its own user data (testing beside the installed app) says so everywhere.
const TEST_COPY = !!process.env.IV_STUDIO_USER_DATA
// Where Claude Code and Codex are looked for, and where Install puts them: this account's home, or in a test copy a
// throwaway one (IV_STUDIO_TEST_HOME). extra is what the installer and the agents get to point them there.
function agentHome() {
  const home = TEST_COPY && process.env.IV_STUDIO_TEST_HOME
  if (!home) return { home: os.homedir(), env: process.env, extra: {} }
  const extra = { USERPROFILE: home, HOME: home, LOCALAPPDATA: path.join(home, 'AppData', 'Local'), APPDATA: path.join(home, 'AppData', 'Roaming'), CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') }
  return { home, env: { ...process.env, ...extra, PATH: '' }, extra }
}
const agentsFound = () => {
  const { env, home } = agentHome()
  return findHarnesses(env, home)
}
const agentsStatus = () => {
  const { env, home } = agentHome()
  return harnessStatus(env, home)
}
// Settings and keys live in BASE. Everything made lives in DATA: BASE itself, or BASE\incognito while
// Incognito is on (see incognitoDir). The switch takes a restart, so one run never mixes the two.
// A moved data folder that isn't there (its drive unplugged) is asked about first thing (below); until then
// this run reads the default folder and writes nothing.
const BASE = LOCATION.missing ? LOCATION.defaultDir : LOCATION.dir
// the writer's Ollama: Settings → Prompt writer → Ollama address (prompter.js)
setOllamaSource(() => readSettings(BASE).ollamaUrl)
const INCOGNITO = !!readSettings(BASE).incognito
const DATA = INCOGNITO ? incognitoDir(BASE) : BASE
let ivWorkspace
let pendingWorkspaceArgs = process.argv
// The Director's 3D stage (and 3D Rigging) need WebGL: on PCs with a blocked or missing GPU driver,
// let Chromium draw it in software instead of showing a black viewport.
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('enable-unsafe-swiftshader')
app.on('open-url',(event,url)=>{event.preventDefault();pendingWorkspaceArgs=[url];ivWorkspace?.capture([url])})
// Downloads and exports: Videos\Techlit Studio, or a folder inside the Incognito data
const videosDir = () => videosFolderOf(readSettings(BASE), { incognito: INCOGNITO, dataDir: DATA, videos: app.getPath('videos') })
// Cloud renders brought home (studio.bringHome): <Finished videos>/Cloud renders/<ComfyUI's subfolder>/<file>
const cloudHomeDir = () => path.join(videosDir(), 'Cloud renders')
let win = null
let studio = null
// Settings → Accessibility → Text size: the whole window scales, like browser zoom
const TEXT_SIZES = { normal: 1, large: 1.15, larger: 1.3 }
let refitZoom = () => {}
let stopWatch = null
let stopCloudPodsOnQuit = null // set with the cloud handlers: deletes RunPod pods, so quitting never leaves one billing
let installer = null
let recInstaller = null // the Recommended LoRAs shelf (recommended.js), into this PC's ComfyUI
let turnarounds = null // turnaround sheets (turnaround.js)
let describer = null // Library search by what's in a file (describe.js)
let softMouth = null // a reference video's mouths blurred (softmouth.js)
let trainings = null
let replace = null
let remake = null
let catalog = null
let voices = null
let music = null
let sounds = null
let images = null
let civitai = null
let blender = null // the Blender round trip (blender.js), set up with the film services it reads
let runpodWake = null // starts a RunPod pod when the last one idled off (set up with the cloud handlers)
let modalGate = null // refuses Modal requests that would boot a container on their own (set up with the cloud handlers)
let cloudPrepFor = null // (provider, comfy) => the CloudPrep for the person's own cloud (set up with the cloud handlers)
let cloudVoice = null // () => the voice engine on the person's own cloud while rendering there, else null (cloud handlers)
const pending = new Set() // job ids the window is waiting on
// Opt-in usage counting (src/service/usage.js): a render is counted when the window's watch sees it start and
// finish. Jobs that were already over when they were first seen (an old shot opened again) are never counted.
let usage = null
const OVER = ['success', 'error', 'cancelled']
const countedStarts = new Set()
const usageKind = (kind) => (String(kind).startsWith('picture') ? 'image' : String(kind).includes('sequence') ? 'sequence' : kind)
function noteJob(before, job) {
  if (!usage || !job?.id || OVER.includes(before)) return
  if (!countedStarts.has(job.id)) {
    countedStarts.add(job.id)
    if (Date.now() - Date.parse(job.createdAt) < 10 * 60 * 1000) usage.count('render_started', usageKind(job.kind))
  }
  if (job.status === 'success') {
    usage.count('render_finished', usageKind(job.kind))
    usage.flush()
  }
}
let ranker = null // ranks finished previews (ranking.js), set up with the services it reads
let reviewer = null // reviews a take against its brief (review.js)

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  // the chat popped out into its own window (openChatWindow) hears everything too; it only listens for the chat's
  if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send(channel, payload)
  // so do the story-refine windows (openStoryWindow): a scene edited there reloads the board here, and back
  for (const w of storyWins.values()) if (!w.isDestroyed()) w.webContents.send(channel, payload)
}

// ---------- story-refine windows ----------
// One per film (StoryRefine.jsx at #story-refine/<id>): the scenes and shots as a writing surface, editing the
// same production JSON through the same IPC as the main window; productions:changed keeps both in step.
const storyWins = new Map()
function openStoryWindow(productionId) {
  const open = storyWins.get(productionId)
  if (open && !open.isDestroyed()) {
    open.show()
    open.focus()
    return
  }
  const b = readSettings(BASE).storyWindow || {}
  const w = new BrowserWindow({
    width: b.width || 1180,
    height: b.height || 820,
    ...(Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {}),
    minWidth: 760,
    minHeight: 480,
    show: false,
    backgroundColor: BG,
    title: 'Techlit Studio · Story refine',
    icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png'),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: BG, symbolColor: '#f1ede5', height: 40 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  storyWins.set(productionId, w)
  w.webContents.on('will-navigate', (e, url) => {
    if (url !== w.webContents.getURL()) e.preventDefault()
  })
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  w.once('ready-to-show', () => w.show())
  w.on('close', () => {
    try {
      writeSettings({ storyWindow: w.getBounds() }, BASE)
    } catch {}
  })
  w.on('closed', () => storyWins.delete(productionId))
  if (process.env.ELECTRON_RENDERER_URL) w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#story-refine/${productionId}`)
  else w.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: `story-refine/${productionId}` })
}

// ---------- the chat in its own window ----------
// The same renderer, opened at #chat, shows only the chat (ChatWindow.jsx). The chat itself lives here in the main
// process, so both windows show the same conversation. The main window keeps telling this process what page and
// selection it's on (chat:setContext), which a message from the popped-out window is sent with.
let chatWin = null
let chatContext = null
// set by Put back in the app: once the chat's window has really closed, the main window opens its panel
let dockAfterClose = false
function openChatWindow() {
  if (chatWin && !chatWin.isDestroyed()) {
    chatWin.show()
    chatWin.focus()
    return
  }
  const b = readSettings(BASE).chatWindow || {}
  chatWin = new BrowserWindow({
    width: b.width || 460,
    height: b.height || 780,
    ...(Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {}),
    minWidth: 360,
    minHeight: 480,
    show: false,
    backgroundColor: BG,
    title: 'Techlit Studio · Chat',
    icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png'),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: BG, symbolColor: '#f1ede5', height: 40 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  // put it back exactly where it was: setBounds mirrors the getBounds saved on close (the constructor's size reads
  // the frame differently on Windows, so the window crept a little each time), and only on a screen that's still there
  if (Number.isFinite(b.x) && Number.isFinite(b.y) && b.width && b.height) {
    const area = screen.getDisplayMatching(b).workArea
    const visible = b.x < area.x + area.width - 80 && b.x + b.width > area.x + 80 && b.y >= area.y - 10 && b.y < area.y + area.height - 80
    if (visible) chatWin.setBounds(b)
  }
  chatWin.webContents.on('will-navigate', (e, url) => {
    if (url !== chatWin.webContents.getURL()) e.preventDefault()
  })
  chatWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  chatWin.once('ready-to-show', () => chatWin?.show())
  chatWin.on('close', () => {
    try {
      writeSettings({ chatWindow: chatWin.getBounds() }, BASE)
    } catch {}
  })
  chatWin.on('closed', () => {
    chatWin = null
    send('chat:popped', false)
    if (dockAfterClose && win && !win.isDestroyed()) {
      win.webContents.send('chat:docked', true)
      win.show()
      win.focus()
    }
    dockAfterClose = false
  })
  if (process.env.ELECTRON_RENDERER_URL) chatWin.loadURL(`${process.env.ELECTRON_RENDERER_URL}#chat`)
  else chatWin.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: 'chat' })
  send('chat:popped', true)
}

// Secrets at rest (the Comfy.org key, the cloud token) are encrypted with Windows' per-user key.
const seal = (text) => (text ? safeStorage.encryptString(text).toString('base64') : null)
const unseal = (enc) => {
  if (!enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}
// the OpenAI-compatible prompt writer (llm.js): its address and model, with the key and headers unsealed here
const llmOf = (s) => {
  let headers = {}
  try {
    headers = parseHeaders(unseal(s.openaiHeaders) || '')
  } catch {}
  return { provider: s.promptEngine === 'openai' ? 'openai' : 'ollama', url: s.openaiUrl, model: s.openaiModel, vision: !!s.openaiVision, key: unseal(s.openaiKey) || unseal(s.openaiAltKey) || '', headers }
}
setLlmSource(() => llmOf(readSettings(BASE)))

// Comfy Cloud takes the person's Comfy API key: its own, else the Comfy.org key saved for the paid prompt writer
// (both come from platform.comfy.org).
const comfyCloudKey = (s = readSettings(BASE)) => unseal(s.comfyCloudKey) || unseal(s.comfyApiKey)

function makeStudio() {
  stopWatch?.()
  const s = readSettings(BASE)
  const onRunPod = s.target === 'cloud' && s.cloudProvider === 'runpod'
  const onComfyCloud = s.target === 'cloud' && s.cloudProvider === 'comfycloud'
  // a RunPod pod's address changes with every pod; until one is up the waker (below) starts one on first use
  const cloud = onComfyCloud
    ? { comfyUrl: COMFY_CLOUD, comfyApiKey: comfyCloudKey(s) }
    : onRunPod
    ? { comfyUrl: s.runpod?.url || 'https://iv-studio-pod-asleep.proxy.runpod.net', comfyToken: unseal(s.runpodToken) }
    : s.target === 'cloud' && s.cloud?.url
      ? { comfyUrl: s.cloud.url, comfyToken: unseal(s.cloudToken) }
      : { comfyUrl: s.comfyUrl }
  studio = new Studio({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), models: s.models, ...cloud })
  studio.livePreview = () => !!readSettings(BASE).livePreview
  // Settings → Your PC → First renders: the size every hunt uses when it names none of its own
  studio.previewSize = () => savedPreviewMp(readSettings(BASE))
  if (onRunPod) studio.comfy.waker = () => runpodWake?.()
  // Modal boots a container on any request to its address: with no auto-start, only a person-started GPU or a
  // running cloud task (setup) may pass (the gate itself is defined with the cloud handlers)
  if (s.target === 'cloud' && (s.cloudProvider || 'modal') === 'modal') studio.comfy.gate = () => modalGate?.()
  // the prompt enhancer (promptenhance.js): Create's "Enhance" toggle and the queue's saved shots both come
  // through generatePreviews, so the pass lives here, on the writer picked in Settings → Prompt writer
  studio.buildLookBrief = (form) => buildShotLookBrief({ form, characters: studio.characters(), loraLibrary: civitai?.library?.() || null, recommended: RECOMMENDED })
  studio.enhanceImages = (media, mode) => imagesFor(media, mode)
  studio.promptEnhance = (asked) => enhanceVideoPrompt(asked, { writer: writerOf(readSettings(BASE)), gpuBusy: () => studio.gpuBusy?.() })
  // the person's own cloud: model lists without a GPU, and a render's models and LoRAs put there first (cloudprep.js)
  if (s.target === 'cloud' && (onRunPod || ((s.cloudProvider || 'modal') === 'modal' && s.cloud?.url))) {
    const comfy = studio.comfy
    let prep = null
    const get = () => (prep ||= cloudPrepFor?.(onRunPod ? 'runpod' : 'modal', comfy) || null)
    comfy.prep = { objectInfo: (cls) => (get() ? get().objectInfo(cls) : comfy.realObjectInfo(cls)), prepare: (g) => get()?.prepare(g) }
  }
  studio.comfy.folders = comfyFolders(s, INCOGNITO)
  if (trainings) trainings.studio = studio
  if (replace) replace.studio = studio
  if (remake) remake.studio = studio
  if (catalog) catalog.studio = studio
  if (music) music.studio = studio
  if (sounds) sounds.studio = studio
  if (images) images.studio = studio
  // LoRAs live on this PC's ComfyUI, also when renders go to the cloud
  if (civitai) civitai.comfy = new Comfy(s.comfyUrl)
  // nothing of Techlit Studio's own holds the GPU while ComfyUI renders (see Studio.makeRoom)
  studio.beforeRender = () => (describer?.pause(), voices?.release())
  // Seedance and other partner nodes: the person's Comfy.org key, read when a render needs it (never sent to the window)
  studio.partnerKey = () => unseal(readSettings(BASE).comfyApiKey)
  // soft mouth on video references (softmouth.js), with Shinobi's Python and the face models
  studio.softMouth = (file) => (softMouth ? softMouth.make(file) : Promise.reject(new Error('Soft mouth isn’t ready yet.')))
  if (!installer?.running) installer = new ModelInstaller({ comfy: studio.comfy, manifest: studio.manifest, onUpdate: (u) => send('models:update', u) })
  if (!recInstaller?.running) recInstaller = new ModelInstaller({ comfy: new Comfy(s.comfyUrl), manifest: recommendedManifest(), onUpdate: (u) => send('recommended:update', u) })
  stopWatch = studio.watch((msg) => {
    if (msg.type === 'progress' || msg.type === 'executing' || msg.type === 'execution_success' || msg.type === 'execution_error') pump()
    // a live preview step: to the window, keyed by the prompt (the shot page and the queue match it to their job)
    if (msg.type === 'iv_live') send('jobs:live', msg.data)
  })
}

// Refresh every job the window is watching and push the new state; finished jobs stop being watched.
let pumping = false
async function pump() {
  if (pumping) return
  pumping = true
  try {
    for (const id of [...pending]) {
      try {
        let before = null
        try {
          before = studio.getJob(id).status
        } catch {}
        const job = await studio.refreshJob(id)
        noteJob(before, job)
        send('jobs:update', job)
        if (['success', 'error', 'cancelled'].includes(job.status)) pending.delete(id)
        // a finished cloud render downloads to this PC right away, so it plays with the pod off
        if (job.status === 'success' && job.where === 'cloud') send('jobs:update', await studio.bringHome(id, cloudHomeDir()))
        // a SeedVR2 finish starts its enhance step (Studio.refreshJob): watch that too
        if (job.enhanceJob && !pending.has(job.enhanceJob)) pending.add(job.enhanceJob)
        // finished previews are ranked in the background (ranking.js); the window hears when it's done
        if (job.kind === 'previews' && job.status === 'success' && !job.ranking && ranker) ranker.rank(id).then((r) => r && send('jobs:update', studio.publicJob(studio.getJob(id))), () => {})
      } catch (err) {
        send('jobs:update', { id, status: 'unknown', note: err.message })
      }
    }
  } finally {
    pumping = false
  }
}
setInterval(pump, 4000)

// Every finished cloud job's outputs onto this PC (studio.bringHome), for renders that finished while no pod
// was up to send them home. Runs in the background after a pod wakes; files the volume has lost are skipped.
async function bringHomeCloudJobs() {
  for (const p of studio.listProjects()) {
    if (p.trainingId) continue // a character training's test renders stay in the cloud
    for (const j of studio.listJobs(p.id)) {
      if (j.where !== 'cloud' || j.status !== 'success') continue
      if (!(j.outputs || []).some((o) => o.url && !(o.path && fs.existsSync(o.path)))) continue
      const updated = await studio.bringHome(j.id, cloudHomeDir()).catch(() => null)
      if (updated) send('jobs:update', updated)
    }
  }
}

function savedBounds() {
  const b = readSettings(BASE).window
  if (!b) return { width: 1380, height: 900 }
  const visible = screen.getAllDisplays().some((d) => b.x < d.workArea.x + d.workArea.width - 100 && b.x + b.width > d.workArea.x + 100)
  return visible ? b : { width: b.width, height: b.height }
}

function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(),
    minWidth: 1100,
    minHeight: 720,
    show: false,
    backgroundColor: BG,
    title: TEST_COPY ? 'Techlit Studio (TEST COPY)' : 'Techlit Studio',
    icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png'),
    titleBarStyle: 'hidden',
    // Windows and Linux draw their window buttons on the right over the bar; a Mac its traffic lights on the
    // left, centred in the 40 px bar (the bar leaves room for them)
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: BG, symbolColor: '#f1ede5', height: 40 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => win.show())
  // A window whose page crashed, or whose graphics process did (seen as a blank window on a low-end PC), loads
  // itself again instead of staying blank; at most once in 30 s, so a crash that repeats doesn't loop. Each one is
  // noted in logs\window.log in the data folder.
  let reloadedAt = 0
  const note = (line) => {
    try {
      fs.mkdirSync(path.join(BASE, 'logs'), { recursive: true })
      fs.appendFileSync(path.join(BASE, 'logs', 'window.log'), `${new Date().toISOString()} ${line}\n`)
    } catch {}
  }
  const recover = (why) => {
    note(why)
    if (!win || win.isDestroyed() || Date.now() - reloadedAt < 30000) return
    reloadedAt = Date.now()
    setTimeout(() => win && !win.isDestroyed() && win.webContents.reload(), 600)
  }
  win.webContents.on('render-process-gone', (_e, d) => d.reason !== 'clean-exit' && recover(`page gone: ${d.reason} (exit ${d.exitCode}); reloading`))
  win.webContents.on('unresponsive', () => note('page not responding'))
  win.webContents.on('responsive', () => note('page responding again'))
  if (!createWindow.watching) {
    createWindow.watching = true
    app.on('child-process-gone', (_e, d) => d.type === 'GPU' && d.reason !== 'clean-exit' && recover(`graphics process gone: ${d.reason} (exit ${d.exitCode}); reloading`))
  }
  // A bigger window gets a bigger interface, so a full-screen window on a large monitor isn't a small laptop-sized
  // layout in one corner. Pages are laid out for about 1600 x 1000; past that everything scales up together (like
  // browser zoom, so the layout's own breakpoints still apply), to 150% at most.
  let zoomTimer = null
  // Ctrl/Cmd + and − zoom the whole UI in and out (like browser zoom) on top of the fitted size; Ctrl/Cmd 0
  // returns to the fitted size. Numpad +/− work too.
  let userZoom = 1
  const fitZoom = () => {
    if (!win || win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    // Settings → Accessibility → Text size scales on top
    const scale = TEXT_SIZES[readSettings(BASE).textSize] || 1
    const z = Math.round(Math.min(3, Math.max(0.5, Math.min(1.5, Math.max(1, Math.min(w / 1600, h / 1000))) * scale * userZoom)) * 20) / 20
    if (Math.abs(win.webContents.getZoomFactor() - z) < 0.01) return
    win.webContents.setZoomFactor(z)
    // the window buttons are drawn by the system over the 40 px bar: keep them the bar's (scaled) height
    try {
      if (process.platform === 'darwin') win.setWindowButtonPosition({ x: 14, y: Math.round(20 * z - 7) })
      else win.setTitleBarOverlay({ color: BG, symbolColor: '#f1ede5', height: Math.round(40 * z) })
    } catch {}
  }
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => (clearTimeout(zoomTimer), (zoomTimer = setTimeout(fitZoom, 120))))
  win.webContents.on('did-finish-load', fitZoom)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return
    if (input.key === '=' || input.key === '+') userZoom = Math.min(2, userZoom * 1.2)
    else if (input.key === '-' || input.key === '_') userZoom = Math.max(0.5, userZoom / 1.2)
    else if (input.key === '0') userZoom = 1
    else return
    e.preventDefault()
    fitZoom()
  })
  refitZoom = fitZoom
  if (TEST_COPY) win.on('page-title-updated', (e) => e.preventDefault())
  win.on('close', () => writeSettings({ window: win.getBounds() }, BASE))
  if (process.env.IV_STUDIO_SMOKE) smokeTest(win, process.env.IV_STUDIO_SMOKE)
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

// IV_STUDIO_SMOKE=<folder> (the Linux build check): once the window has loaded, opens each sidebar page, saves a
// picture of it and what the page said into the folder (smoke.json), then quits.
function smokeTest(w, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const errors = []
  w.webContents.on('console-message', (e) => e.level === 'error' && errors.push(e.message))
  w.webContents.on('render-process-gone', (_e, d) => errors.push(`renderer gone: ${d.reason}`))
  w.webContents.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const pages = []
    try {
      await wait(4000)
      const names = await w.webContents.executeJavaScript(`[...document.querySelectorAll('.nav .nav-item')].map((b) => b.textContent.trim())`)
      for (let i = 0; i <= names.length; i++) {
        if (i > 0) await w.webContents.executeJavaScript(`document.querySelectorAll('.nav .nav-item')[${i - 1}].click()`)
        await wait(1500)
        const name = i === 0 ? 'start' : names[i - 1]
        const text = await w.webContents.executeJavaScript(`document.querySelector('#root')?.innerText.length || 0`)
        fs.writeFileSync(path.join(dir, `${String(i).padStart(2, '0')}-${name.replace(/[^\w]+/g, '-')}.png`), (await w.webContents.capturePage()).toPNG())
        pages.push({ name, text })
      }
    } catch (err) {
      errors.push(`smoke: ${err.message}`)
    }
    fs.writeFileSync(path.join(dir, 'smoke.json'), JSON.stringify({ platform: process.platform, version: app.getVersion(), dataDir: DATA, dataSource: LOCATION.source, userData: app.getPath('userData'), mcp: mcpCommand(), pages, errors }, null, 2))
    app.exit(0)
  })
}

const localCopy = (file) => studio.localCopy(file, videosDir())

// Errors cross IPC as plain messages so the window can show them.
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await fn(...args) }
    } catch (err) {
      return { ok: false, error: err.message, errors: err.errors }
    }
  })
}

const KEY_STORE_MISSING = process.platform === 'win32' ? 'Windows encryption is not available, so the key cannot be stored safely.' : process.platform === 'darwin' ? 'The macOS Keychain is not available to Techlit Studio, so the key cannot be stored safely.' : 'No system keyring (GNOME Keyring or KWallet) is available, so the key cannot be stored safely.'

// On Linux without a keyring Electron falls back to a fixed built-in password ('basic_text'), which isn't safe.
const keysSafe = () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')

// How an agent starts the MCP server: this app's own binary in Node mode, on its bundled mcp.js. An AppImage runs
// from a new temporary folder each time, and its launcher may add --no-sandbox, which Node mode refuses, so its
// command is a small shell script in the data folder: it mounts the .AppImage, runs the binary inside in Node mode,
// and unmounts when the server ends. The app rewrites it on each start, so a moved AppImage is followed.
function mcpCommand() {
  if (process.env.APPIMAGE) {
    const starter = path.join(BASE, 'mcp-start.sh')
    const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`
    const text = [
      '#!/bin/sh',
      '# Written by Techlit Studio: starts its MCP server from the AppImage.',
      `APP=${q(process.env.APPIMAGE)}`,
      'out=$(mktemp)',
      '"$APP" --appimage-mount >"$out" </dev/null &',
      'mounter=$!',
      'trap \'kill $mounter 2>/dev/null; rm -f "$out"\' EXIT INT TERM',
      'i=0',
      'while [ ! -s "$out" ] && [ $i -lt 150 ]; do sleep 0.1; i=$((i + 1)); done',
      'dir=$(head -n 1 "$out")',
      '[ -n "$dir" ] || { echo "Techlit Studio: could not open $APP" >&2; exit 1; }',
      `ELECTRON_RUN_AS_NODE=1 "$dir/iv-studio" "$dir/resources/app.asar/out/main/mcp.js"`,
      ''
    ].join('\n')
    try {
      if (!fs.existsSync(starter) || fs.readFileSync(starter, 'utf8') !== text) fs.writeFileSync(starter, text, { mode: 0o755 })
    } catch {}
    return { command: '/bin/sh', args: [starter], env: {} }
  }
  const exe = process.execPath
  const script = app.isPackaged ? path.join(process.resourcesPath, 'app.asar', 'out', 'main', 'mcp.js') : path.join(app.getAppPath(), 'out', 'main', 'mcp.js')
  return { command: exe, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } }
}

// The data folder was moved to a drive that isn't there: try again (after plugging it in), use the default
// folder for this run, or quit. Returns false when Techlit Studio is restarting or quitting.
function missingDataFolder() {
  if (!LOCATION.missing) return true
  const r = dialog.showMessageBoxSync({
    type: 'warning',
    title: 'Techlit Studio',
    message: 'Techlit Studio can’t find its data folder',
    detail: `Your projects, voices and settings were moved to\n${LOCATION.dir}\nbut that folder isn’t there. If it’s on a drive that isn’t plugged in, connect it and press Try again.\n\nUse the default folder opens Techlit Studio with the data in ${LOCATION.defaultDir} for now; your moved data isn’t touched.`,
    buttons: ['Try again', 'Use the default folder', 'Quit'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  })
  if (r === 1) return true
  if (r === 0) app.relaunch()
  app.exit(0)
  return false
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  if (!missingDataFolder()) return
  makeStudio()
  protocol.handle('ivfile', serveFile)
  protocol.handle('ivmedia', (req) => {
    const u = new URL(req.url)
    if (u.hostname !== 'view') return new Response('Not found', { status: 404 })
    // a cloud render brought home (studio.bringHome) plays from this PC — pod asleep, or rendering on This PC
    if ((u.searchParams.get('type') || 'output') === 'output') {
      const parts = [...String(u.searchParams.get('subfolder') || '').replace(/\\/g, '/').split('/'), u.searchParams.get('filename') || ''].filter((p) => p && p !== '.' && p !== '..')
      const home = parts.length && path.join(cloudHomeDir(), ...parts)
      if (home && fs.existsSync(home) && fs.statSync(home).isFile()) return serveFile(new Request(`ivfile://local/?p=${encodeURIComponent(home)}`, { headers: req.headers }))
    }
    const range = req.headers.get('range')
    return fetch(`${studio.comfy.url}/view${u.search}`, { headers: studio.comfy.headers(range ? { Range: range } : {}) })
  })

  const links = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'links.json'), 'utf8'))
    } catch {
      return { website: 'https://infinitevariance.ai', modalSignup: null }
    }
  })()
  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, dataDir: DATA, dataSource: LOCATION.missing ? 'default' : LOCATION.source, portable: PORTABLE, mcp: mcpCommand(), testCopy: TEST_COPY, incognito: INCOGNITO, uncensored: !!readSettings(BASE).uncensored, links }))
  // The window never sees the Comfy.org or Civitai key, only whether one is saved.
  const publicSettings = (s) => {
    const { comfyApiKey, cloudToken, civitaiKey, runpodKey, runpodToken, comfyCloudKey: _ck, hfToken, openaiKey, openaiAltKey, openaiHeaders, imageApiKey, ...rest } = s
    return { ...rest, hasComfyKey: !!comfyApiKey, hasCloudToken: !!cloudToken, hasCivitaiKey: !!civitaiKey, hasRunpodKey: !!runpodKey, hasHfToken: !!hfToken, hasOpenaiKey: !!openaiKey, hasOpenaiAltKey: !!openaiAltKey, hasOpenaiHeaders: !!openaiHeaders, hasImageApiKey: !!imageApiKey }
  }
  const comfyKey = () => unseal(readSettings(BASE).comfyApiKey)
  // Anonymous usage counting and the cloud beta signup (usage.js): both off until the person says yes. A test copy
  // only ever sends to an address given to it (IV_STUDIO_USAGE_URL, IV_STUDIO_BETA_URL), never the real one.
  usage = new Usage({
    dataDir: BASE,
    version: app.getVersion(),
    platform: process.platform,
    settings: () => ({ ...readSettings(BASE), incognito: INCOGNITO }),
    save: (patch) => writeSettings(patch, BASE),
    links: TEST_COPY ? { usageUrl: process.env.IV_STUDIO_USAGE_URL, betaUrl: process.env.IV_STUDIO_BETA_URL } : links
  })
  handle('usage:status', () => usage.status())
  handle('usage:set', (on) => usage.setChoice(!!on))
  handle('usage:preview', () => usage.preview())
  handle('usage:joinBeta', (email) => usage.joinBeta(email))
  usage.count('app_opened')
  // The Techlit Newsletter (src/service/newsletter.js, shared by every IV app): sends only an address typed and joined,
  // keeps only the join date. A test copy only ever sends to IV_NEWSLETTER_URL (a local stand-in), never the live one.
  const newsletter = createNewsletter({
    app: 'iv-studio',
    version: app.getVersion(),
    store: fileStore(path.join(BASE, 'newsletter.json')),
    url: TEST_COPY ? process.env.IV_NEWSLETTER_URL || 'http://127.0.0.1:9/iv-newsletter' : undefined
  })
  handle('newsletter:status', () => newsletter.status())
  handle('newsletter:join', (input) => newsletter.join(input))
  handle('newsletter:closeCard', () => newsletter.closeCard())
  handle('newsletter:openPage', () => shell.openExternal(NEWSLETTER_PAGE))
  setTimeout(() => usage.flush(), 20000)
  setInterval(() => usage.flush(), 6 * 60 * 60 * 1000)
  // How long a hunt or a finish will take here, from this machine's own finished renders (timing.js).
  let timed = { at: 0, dir: null, history: [] }
  handle('timing:estimate', (want) => {
    const s = readSettings(BASE)
    const where = s.target === 'cloud' ? 'cloud' : 'local'
    const plan = shapeOfPlan({ ...(want || {}), where })
    if (!plan) return null
    const dir = path.join(DATA, 'jobs')
    if (Date.now() - timed.at > 30000 || timed.dir !== dir) {
      let jobs = []
      try {
        jobs = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.json'))
          .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
          .sort((a, b) => b.t - a.t)
          .slice(0, 200)
          .map(({ f }) => {
            try {
              return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
            } catch {
              return null
            }
          })
      } catch {}
      timed = { at: Date.now(), dir, history: samples(jobs) }
    }
    const provider = s.cloudProvider || 'modal'
    const perHour = where !== 'cloud' ? null : provider === 'runpod' ? RUNPOD_GPUS.find((g) => g.id === s.runpod?.gpu)?.perHour ?? s.runpod?.gpuPerHour ?? null : provider === 'modal' ? GPUS.find((g) => g.id === s.cloud?.gpu)?.perHour ?? null : null
    const e = estimate(plan, timed.history, { perHour })
    return e ? { ...e, where, line: estimateLine(e, { where }) } : null
  })
  handle('settings:get', () => publicSettings(readSettings(BASE)))
  handle('settings:setComfyKey', (key) => {
    const k = String(key || '').trim()
    if (k && !keysSafe()) throw new Error(KEY_STORE_MISSING)
    const saved = publicSettings(writeSettings({ comfyApiKey: seal(k) }, BASE))
    refreshAccount()
    return saved
  })
  // Settings → Prompt writer → OpenAI-compatible: { key?, headers? } ('' removes one). Headers are "Name: value" lines.
  handle('settings:setOpenaiSecrets', ({ key, headers } = {}) => {
    const patch = {}
    if (key !== undefined) {
      const k = String(key || '').trim()
      if (k && !keysSafe()) throw new Error(KEY_STORE_MISSING)
      patch.openaiKey = seal(k)
    }
    if (headers !== undefined) {
      const h = String(headers || '').trim()
      parseHeaders(h)
      if (h && !keysSafe()) throw new Error(KEY_STORE_MISSING)
      patch.openaiHeaders = seal(h)
    }
    return publicSettings(writeSettings(patch, BASE))
  })
  // The first-run wizard (SetupWizard.jsx): checks and stores the Kimi and optional OpenAI keys in one go.
  // Kimi doubles as the OpenAI-compatible writer and Hermes's model key, so it goes to both.
  handle('setup:wizardKeys', async ({ kimiKey = '', openaiKey = '' } = {}) => {
    const out = { kimi: false, openai: false, hermes: false }
    const k = String(kimiKey || '').trim()
    if (k) {
      const KIMI_URL = 'https://api.kimi.ai/coding/v1'
      const st = await openaiStatus({ provider: 'openai', url: KIMI_URL, model: 'kimi-for-coding', vision: false, key: k }).catch(() => null)
      if (!st?.ok) throw new Error(`Kimi refused this key (${st?.error || "it couldn't be reached"}). Check the key and try again.`)
      if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
      writeSettings({ openaiKey: seal(k), openaiUrl: KIMI_URL, openaiModel: 'kimi-for-coding' }, BASE)
      out.kimi = true
      // Hermes's own config: the same key becomes Hermes's model key (provider/base URL are set during install)
      const exe = findHermes()
      if (exe) {
        await new Promise((resolve) => execFile(exe, ['config', 'set', 'model.api_key', k], () => resolve()))
        out.hermes = true
      }
    }
    const o = String(openaiKey || '').trim()
    if (o) {
      if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
      writeSettings({ openaiAltKey: seal(o) }, BASE)
      out.openai = true
    }
    return out
  })
  handle('settings:setCivitaiKey', (key) => {
    const k = String(key || '').trim()
    if (k && !keysSafe()) throw new Error(KEY_STORE_MISSING)
    return publicSettings(writeSettings({ civitaiKey: seal(k) }, BASE))
  })
  // GPT Image's OpenAI API key (gptimages.js), sealed like the others
  handle('settings:setImageKey', (key) => {
    const k = String(key || '').trim()
    if (k && !keysSafe()) throw new Error(KEY_STORE_MISSING)
    return publicSettings(writeSettings({ imageApiKey: seal(k) }, BASE))
  })
  // ---------- Comfy.org account (credits for partner nodes) ----------
  // account: { hasKey, balance, error, checking }. The balance is read on open, on a click and after each paid run.
  let account = { hasKey: !!readSettings(BASE).comfyApiKey, balance: null, error: null, checking: false }
  // IV_STUDIO_COMFY_API points a test copy at a stand-in for api.comfy.org (test only).
  const accountApi = { base: process.env.IV_STUDIO_COMFY_API || undefined }
  const pushAccount = () => send('account:state', account)
  const refreshAccount = async () => {
    const key = comfyKey()
    if (!key) return (account = { hasKey: false, balance: null, error: null, checking: false }), pushAccount(), account
    account = { ...account, hasKey: true, checking: true }
    pushAccount()
    try {
      account = { hasKey: true, balance: await getBalance(key, accountApi), error: null, checking: false }
    } catch (e) {
      account = { ...account, hasKey: true, error: e.message, errorCode: e.code, checking: false }
    }
    pushAccount()
    return account
  }
  Comfy.onPaid = ({ comfy, promptId }) => afterPrompt(comfy, promptId, () => refreshAccount())
  handle('account:state', () => account)
  handle('account:refresh', () => refreshAccount())
  // A key is checked against Comfy.org before it's kept: a refused key isn't saved; with no answer it's kept.
  handle('account:setKey', async (key) => {
    const k = String(key || '').trim()
    if (!k) throw new Error('Paste your Comfy.org API key first.')
    if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
    let balance = null
    try {
      balance = await getBalance(k, accountApi)
    } catch (e) {
      if (e.code === 'bad_key') throw e
    }
    writeSettings({ comfyApiKey: seal(k) }, BASE)
    account = { hasKey: true, balance, error: balance ? null : 'Saved, but Comfy.org could not be reached to check it.', checking: false }
    pushAccount()
    return account
  })
  handle('account:clearKey', () => {
    writeSettings({ comfyApiKey: null }, BASE)
    account = { hasKey: false, balance: null, error: null, checking: false }
    pushAccount()
    return account
  })
  // What a graph would cost on the person's Comfy.org credits (for the confirm before a paid run).
  handle('account:price', async (graph) => priceGraph(graph, await infoFor(studio.comfy, graph)))
  setTimeout(() => readSettings(BASE).comfyApiKey && refreshAccount(), 3000)
  // ---------- edits (the timeline editor) ----------
  const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
  const edits = new Edits({
    dataDir: DATA,
    ffmpeg: unpacked(ffmpegStatic.ffmpegPath),
    ffprobe: unpacked(ffmpegStatic.ffprobePath),
    fontFile: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'fonts', 'BarlowCondensed-SemiBold.ttf')
  })
  // Reel: pictures and a song cut to the beat, as an edit (Workflows → Reel).
  const reels = new Reels({ dataDir: DATA, edits })
  handle('reels:make', (opts) => reels.make(opts))
  // Cut-outs: keep only who or what you name, see-through elsewhere (SAM 3.1 on this PC's ComfyUI).
  const cutouts = new Cutouts({ dataDir: DATA, studio: () => studio, edits })
  handle('cutouts:make', async (opts) => {
    await voices.release()
    const r = await cutouts.make(opts)
    return { ...r, media: await edits.addMedia(r.file, { type: 'cutout', from: opts.file, what: r.what }) }
  })
  // Clip effects and Workflows → Effects: Freefield's apps (freefield.js) on this PC's ComfyUI. A clip's own stretch
  // (start, length in its file) is cut out first, so the effect sees only what the timeline shows.
  const clipfx = new FreefieldApps({ resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), dataDir: DATA, studio: () => studio })
  handle('clipfx:meta', (fx) => (fx ? clipfx.meta(fx) : offeredFx().map((k) => clipfx.meta(k))))
  handle('clipfx:status', (fx) => (fx ? clipfx.status(fx) : clipfx.statusAll()))
  handle('clipfx:runs', () => clipfx.runs())
  handle('clipfx:deleteRun', (id) => clipfx.deleteRun(id))
  // a clip's own stretch (the edit's in point and length) as its own file, made once
  const clipStretch = async (file, start, length) => {
    if (!length || /\.(png|jpe?g|webp|bmp)$/i.test(file)) return file
    const dir = path.join(DATA, 'clipfx', '_sources')
    fs.mkdirSync(dir, { recursive: true })
    const src = path.join(dir, `${path.basename(file).replace(/\.[^.]+$/, '')}_${Math.round((start || 0) * 1000)}_${Math.round(length * 1000)}.mp4`)
    if (!fs.existsSync(src)) await edits.run(['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(start || 0), '-i', file, '-t', String(length), '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', src])
    return src
  }
  handle('clipfx:preview', async ({ fx = 'reshoot', file, start = null, length = null, values = {}, camera = null, size = null }) => {
    await voices.release()
    return clipfx.previewAngle({ fx, file: await clipStretch(file, start, length), values, camera, size, onProgress: (j) => send('clipfx:progress', { fx, preview: true, status: j.status, progress: j.progress }) })
  })
  handle('clipfx:live', (opts) => clipfx.liveAngle(opts))
  handle('clipfx:run', async ({ fx, file, last = null, start = null, length = null, values = {}, camera = null, size = null, name }) => {
    await voices.release()
    const src = await clipStretch(file, start, length)
    const r = await clipfx.run({ fx, file: src, last, values, camera, size, name, onProgress: (j) => send('clipfx:progress', { fx, status: j.status, progress: j.progress }) })
    const main = r.files.find((f) => f.kind === 'video') || r.files[0]
    return { ...r, media: main ? await edits.addMedia(main.file, { type: 'clipfx', fx, from: file, label: r.title }) : null }
  })
  // Workflows → Previz (claypreviz.js): a grey clay previz of a shot by LTX 2.5, then one take made real by H3.
  // Separate from Create's H3 flow; runs on this PC's ComfyUI or the person's own cloud.
  const claypreviz = new ClayPreviz({ dataDir: DATA, studio: () => studio, writer: () => writerOf(readSettings(BASE)) })
  handle('claypreviz:status', () => claypreviz.status())
  handle('claypreviz:runs', () => claypreviz.runs())
  handle('claypreviz:deleteRun', (id) => claypreviz.deleteRun(id))
  handle('claypreviz:write', (opts) => claypreviz.write(opts))
  handle('claypreviz:take', async (opts) => {
    await voices.release()
    return claypreviz.take({ ...opts, onProgress: (j) => send('claypreviz:progress', { status: j.status, progress: j.progress }) })
  })
  handle('claypreviz:realism', async (opts) => {
    await voices.release()
    return claypreviz.realism({ ...opts, onProgress: (j) => send('claypreviz:progress', { status: j.status, progress: j.progress }) })
  })
  // Design mode (designcomfy.js): a local, CPU-only ComfyUI for building workflows without a GPU or cloud
  // credits. It installs itself into the data folder on first use (about 1 GB, once) and opens the canvas
  // in the browser; what it makes runs on the pod unchanged.
  const design = new DesignComfy({
    dataDir: DATA,
    resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')),
    onProgress: (p) => send('design:progress', p)
  })
  // The model files RunPod has (or had at its last snapshot): the local cloud ledger, plus a live read when a
  // pod is already up. Never wakes or starts a GPU just to edit workflows locally.
  const runpodVolumeFiles = async () => {
    const s = readSettings(BASE)
    const files = new Set()
    if (s.runpod?.url || s.runpod?.volumeId) {
      const prep = cloudPrepFor?.('runpod')
      if (prep) {
        const ledger = prep.ledger()
        for (const f of Object.keys(ledger.files || {})) files.add(f)
        for (const f of Object.keys(ledger.uploads || {})) files.add(f)
        if (ledger.info) for (const f of snapshotFiles(ledger.info, cloudCatalogList)) files.add(f)
      }
      const url = s.runpod?.url
      if (s.target === 'cloud' && (s.cloudProvider || 'modal') === 'runpod' && url) {
        const health = await runpod.health(url).catch(() => null)
        if (health?.stage === 'ready') {
          const live = await fetch(`${url.replace(/\/$/, '')}/iv/files`, { headers: { Authorization: `Bearer ${runpodToken()}` }, signal: AbortSignal.timeout(8000) })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
          for (const f of Object.keys(live || {})) files.add(f)
        }
      }
    }
    const names = await localNames().catch(() => ({ loras: [] }))
    for (const name of names.loras || []) files.add(`loras/${String(name).replace(/\\/g, '/')}`)
    return [...files]
  }
  const syncDesignModels = async () => {
    const remoteFiles = await runpodVolumeFiles()
    const loraDir = (await localFolders('loras').catch(() => []))[0] || null
    return design.syncModelMirror({ remoteFiles, catalog: cloudCatalogList, localLoraDir: loraDir })
  }
  handle('design:status', () => design.status())
  handle('design:configure', async (patch) => {
    design.configure(patch)
    if ('mirrorModels' in patch) await syncDesignModels()
    return design.status()
  })
  handle('design:install', async ({ force = false } = {}) => {
    await design.install({ force, mirror: await runpodVolumeFiles().then((remoteFiles) => ({ remoteFiles, catalog: cloudCatalogList })) })
    await syncDesignModels()
    return design.status()
  })
  handle('design:syncModels', async () => {
    const r = await syncDesignModels()
    return { ...r, status: await design.status() }
  })
  handle('design:start', async () => {
    await syncDesignModels()
    const r = await design.ensure()
    if (r.url) await shell.openExternal(r.url)
    return design.status()
  })
  handle('design:open', async () => {
    const s = await design.status()
    if (s.url) await shell.openExternal(s.url)
    return s
  })
  handle('design:stop', async () => {
    design.stop()
    return design.status()
  })
  handle('design:reveal', () => shell.openPath(design.dir))
  // Reframe: a shot or picture in a new frame shape, with what lies beyond its edges drawn (H3 / Qwen outpaint).
  const reframes = new Reframes({ dataDir: DATA, studio: () => studio, edits, images: () => images })
  handle('reframes:make', async (opts) => {
    await voices.release()
    const r = /\.(png|jpe?g|webp|bmp)$/i.test(opts.file) ? await reframes.makePicture(opts) : await reframes.make(opts)
    return { ...r, media: await edits.addMedia(r.file, { type: 'reframe', from: opts.file, shape: r.shape }) }
  })
  // Crop and trim references before they go to H3 (Create's media editor).
  const mediaTools = new MediaTools({ dataDir: DATA, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe })
  // ---------- Audio: voices (Techlit Studio's own engine speaks: VoxCPM2 and Whisper in its data folder) ----------
  voices = new Voices({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), ffmpeg: edits.ffmpeg, onLog: (line) => send('voices:log', line), comfy: () => (readSettings(BASE).target === 'cloud' ? null : studio.comfy), cloud: () => cloudVoice?.() || null })
  handle('voices:status', () => voices.status())
  handle('voices:setup', () => voices.setup())
  handle('voices:list', async () => (await catalog?.attachVoices().catch(() => {}), voices.list()))
  handle('voices:design', (opts) => voices.design(opts))
  handle('voices:create', (opts) => voices.create(opts))
  handle('voices:update', (id, patch) => voices.update(id, patch))
  handle('voices:delete', (id) => {
    const r = voices.delete(id)
    studio.saveCharacters(studio.characters().map((c) => (c.voiceId === id ? { ...c, voiceId: null } : c)))
    return r
  })
  handle('voices:speak', (opts) => voices.speak(opts))
  handle('voices:lines', (voiceId) => voices.lines(voiceId))
  handle('voices:deleteLine', (id) => voices.deleteLine(id))
  handle('voices:transcribe', (file) => voices.transcribe(file))
  // The Create page's microphone take (RecordLine): webm from the window, kept as a mono wav the
  // voice-line and lip-sync paths read like any picked recording.
  handle('voices:saveRecording', async (buf) => {
    const dir = path.join(DATA, 'recordings')
    fs.mkdirSync(dir, { recursive: true })
    const at = Date.now()
    const webm = path.join(dir, `line-${at}.webm`)
    fs.writeFileSync(webm, Buffer.from(buf))
    const wav = path.join(dir, `line-${at}.wav`)
    await new Promise((resolve, reject) => execFile(edits.ffmpeg, ['-v', 'error', '-y', '-i', webm, '-ac', '1', wav], (err) => (err ? reject(new Error(`Couldn't save the recording: ${err.message}`)) : resolve())))
    fs.rmSync(webm, { force: true })
    return wav
  })
  // A microphone take the person no longer wants. Only files in the recordings folder go this way — a
  // picked file of their own is theirs to delete.
  handle('voices:deleteRecording', (file) => {
    const dir = path.resolve(DATA, 'recordings')
    const p = path.resolve(String(file || ''))
    if (!p.startsWith(dir + path.sep)) throw new Error('Only recordings made here can be deleted.')
    fs.rmSync(p, { force: true })
    return true
  })
  // ---------- Audio: music (MiniMax Music 3 and ACE-Step 1.5 on this PC's ComfyUI) ----------
  music = new Music({ studio, dataDir: DATA, probe: (f) => edits.probe(f), decode: monoDecoder((a) => edits.run(a)) })
  handle('music:meta', () => ({ engines: MUSIC_ENGINES, defaults: MUSIC_DEFAULTS, keys: ACE_KEYS, remix: REMIX }))
  handle('music:status', () => music.status())
  handle('music:create', async (opts) => {
    await voices.release()
    return music.create(opts)
  })
  handle('music:analyse', (opts) => music.analyse(opts))
  handle('music:remix', async (opts) => {
    await voices.release()
    return music.remix(opts)
  })
  handle('music:pickSong', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'A song to remix', properties: ['openFile'], filters: [{ name: 'Sound', extensions: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wma'] }] })
    return r.canceled ? null : r.filePaths[0]
  })
  handle('music:list', () => music.list())
  handle('music:get', (id) => music.get(id))
  handle('music:rename', (id, name) => music.rename(id, name))
  handle('music:cancel', (id) => music.cancel(id))
  handle('music:delete', (id) => music.delete(id))
  // A file onto the end of a track of an edit (A1 for music and lines, A2 for sound effects, V1 for video); no edit
  // id makes a new edit.
  const putOnEdit = async (file, name, editId, type) => {
    const e = editId ? edits.get(editId) : edits.create(name)
    const m = await edits.addMedia(file, { type, label: name })
    // sound effects on A2, under a song on A1
    const track = m.kind === 'audio' ? (type === 'sound' ? 'A2' : 'A1') : 'V1'
    const start = Math.max(0, ...e.clips.filter((c) => c.track === track).map((c) => c.start + (c.out - c.in)))
    const clip = { id: `c${m.id}`, track, media: m.id, start, in: 0, out: m.duration || 4, fadeIn: 0, fadeOut: 0, volume: 1, muted: false }
    return edits.save(e.id, { media: { ...e.media, [m.id]: m }, clips: [...e.clips, clip], expectedRevision: e.revision || 1 })
  }
  handle('music:toEdit', async (id, editId = null) => {
    const song = await music.get(id)
    if (!song.file) throw new Error('That song has not finished yet.')
    return putOnEdit(song.file, song.name, editId, 'music')
  })
  // ---------- Audio: sounds (Stable Audio 3 on this PC's ComfyUI) ----------
  sounds = new Sounds({ studio, dataDir: DATA, probe: (f) => edits.probe(f) })
  handle('sounds:meta', () => ({ kinds: SOUND_KINDS, limits: SOUND_LIMITS, engine: SOUND_ENGINE }))
  handle('sounds:status', () => sounds.status())
  handle('sounds:write', (opts) => sounds.write(opts))
  handle('sounds:create', async (opts) => {
    await voices.release()
    return sounds.create(opts)
  })
  handle('sounds:list', () => sounds.list())
  handle('sounds:rename', (id, name) => sounds.rename(id, name))
  handle('sounds:cancel', (id) => sounds.cancel(id))
  handle('sounds:delete', (id) => sounds.delete(id))
  handle('sounds:toEdit', async (id, take = 0, editId = null) => {
    const s = await sounds.get(id)
    const f = s.files?.[take]
    if (!f) throw new Error('That sound has not finished yet.')
    return putOnEdit(f.file, s.files.length > 1 ? `${s.name} (take ${take + 1})` : s.name, editId, 'sound')
  })
  // ---------- Create -> Image: pictures from the person's own image models ----------
  images = new Images({ studio, dataDir: DATA, imageKey: () => unseal(readSettings(BASE).imageApiKey), imageUrl: () => readSettings(BASE).imageApiUrl, imageModel: () => readSettings(BASE).imageApiModel || 'gpt-image-1-mini' })
  handle('images:status', async () => ({ ...(await images.status()), runpod: { setup: !!(readSettings(BASE).runpodKey && readSettings(BASE).runpod?.modelsAt) } }))
  handle('images:enhancePrompt', async (req) => {
    const st = await images.status().catch(() => null)
    const fam = (st?.families || []).find((f) => f.id === req.family) || (req.family === 'runpod-h3' ? { id: 'runpod-h3', label: 'MiniMax H3 Image (RunPod)', tips: null, noNegative: true } : null)
    const refs = (req.refs || []).filter(Boolean)
    const frames = []
    for (const [i, file] of refs.slice(0, 8).entries()) {
      try { frames.push({ name: `reference-${i + 1}.jpg`, data: await jpegOf({ file }), label: i === 0 && req.mode === 'edit' ? '<Picture 1> (the picture to edit)' : `<Picture ${i + 1}> (reference)` }) } catch {}
    }
    return enhanceImagePrompt({
      ...req,
      familyLabel: fam?.label || req.family,
      tips: fam?.tips || null,
      noNegative: fam?.noNegative ?? true,
      images: frames,
      loraLibrary: civitai?.library?.() || null
    }, { writer: writerOf(readSettings(BASE)), gpuBusy: () => studio.gpuBusy?.() })
  })
  handle('images:create', async (opts) => {
    await voices.release()
    return images.create(opts)
  })
  handle('images:list', () => images.list())
  // What GPT Image pictures cost on the person's OpenAI account (per film tag and in all), for the dashboards
  handle('images:gptSpend', () => images.gptSpend())
  handle('images:get', (id) => images.get(id))
  handle('images:cancel', (id) => images.cancel(id))
  handle('images:delete', (id) => images.delete(id))
  handle('images:toEdit', async (file, name, editId = null) => putOnEdit(file, name, editId, 'iv'))
  handle('images:toolsStatus', () => images.toolsStatus())
  handle('images:tool', async (opts) => {
    await voices.release()
    return images.tool(opts)
  })
  handle('images:saveMask', (dataUrl) => images.saveMask(dataUrl))
  handle('images:lastFrame', (opts) => images.lastFrame(opts))
  // ---------- LoRAs: Civitai's H3 LoRAs and the ones on this PC ----------
  civitai = new Civitai({ dataDir: DATA, comfy: new Comfy(readSettings(BASE).comfyUrl), key: () => unseal(readSettings(BASE).civitaiKey), mature: () => !!readSettings(BASE).civitaiMature, onProgress: (u) => send('loras:progress', u) })
  handle('loras:meta', () => ({ tags: LORA_TAGS, sorts: LORA_SORTS, families: LORA_FAMILIES, sites: CIVITAI_SITES, mature: !!readSettings(BASE).civitaiMature, hasKey: !!readSettings(BASE).civitaiKey }))
  handle('loras:search', (opts) => civitai.search(opts))
  handle('loras:model', (id) => civitai.model(id))
  handle('loras:download', (opts) => civitai.download(opts))
  handle('loras:downloads', () => civitai.downloadState())
  handle('loras:yours', () => civitai.yours())
  handle('loras:identify', (name) => civitai.identify(name))
  handle('loras:prefs', (name, patch) => civitai.setPrefs(name, patch))
  // the Recommended shelf: tested H3 LoRAs, pinned, downloaded by the same installer as Setup's models
  handle('loras:recommended', async () => {
    const names = await new Comfy(readSettings(BASE).comfyUrl).objectInfo('LoraLoaderModelOnly').then((i) => i.LoraLoaderModelOnly?.input?.required?.lora_name?.[0] || [], () => [])
    return { list: RECOMMENDED, onDisk: recommendedOnDisk(names), state: recInstaller.status() }
  })
  handle('loras:recommendedDownload', (id) => recInstaller.enqueue([id]))
  handle('loras:recommendedCancel', (id) => recInstaller.cancel(id))
  // turnaround sheets: five views of a character from one picture
  turnarounds = new Turnarounds({ dataDir: DATA, studio: () => studio })
  handle('turnaround:status', () => turnarounds.status())
  handle('turnaround:list', (characterId) => turnarounds.list(characterId))
  handle('turnaround:make', (opts) => turnarounds.make(opts))
  handle('turnaround:delete', (id) => turnarounds.remove(id))
  // ---------- Library: everything made in Techlit Studio, in one place ----------
  // every Library item; each video and picture carries its description (describe.js) when it has one
  const libraryItems = () => {
    const items = studio.library().map((i) => ({ ...i, type: 'video' }))
    for (const e of edits.list()) {
      for (const x of edits.get(e.id).exports || []) if (x.file && fs.existsSync(x.file)) items.push({ key: `export:${x.file}`, type: 'video', group: 'Edit exports', label: `${e.name} · ${x.format || ''} ${x.fps || ''} fps`.trim(), at: x.at, file: { path: x.file }, set: `edit:${e.id}`, setName: e.name, variant: `${x.format || 'Export'} · ${x.fps || ''} fps`, rank: 0, editId: e.id })
    }
    for (const s of music.all()) if (s.file && fs.existsSync(s.file)) items.push({ key: `music:${s.id}`, type: 'music', group: 'Music', label: s.name, detail: `${s.engine === 'minimax' ? 'MiniMax Music 3' : 'ACE-Step 1.5'}${s.instrumental ? ' · instrumental' : ''}`, duration: s.duration, at: s.finishedAt || s.createdAt, file: { path: s.file }, set: `music:${s.id}`, setName: s.name, variant: 'Song', rank: 0 })
    for (const r of clipfx.runs()) if (r.status === 'success') (r.files || []).forEach((f, i) => f.kind === 'video' && fs.existsSync(f.file) && items.push({ key: `clipfx:${r.id}:${i}`, type: 'video', group: 'Effects', label: r.title, detail: `${r.label} · ${f.label}`, at: r.finishedAt || r.createdAt, file: { path: f.file }, set: `clipfx:${r.id}`, setName: r.title, variant: f.label, rank: i }))
    for (const r of claypreviz.runs()) if (r.status === 'success') (r.files || []).forEach((f, i) => f.kind === 'video' && fs.existsSync(f.file) && items.push({ key: `claypreviz:${r.id}:${i}`, type: 'video', group: 'Previz', label: r.title, detail: `${r.kind === 'realism' ? 'Made real' : 'Clay take'} · ${f.label}`, at: r.finishedAt || r.createdAt, file: { path: f.file }, set: `claypreviz:${r.id}`, setName: r.title, variant: f.label, rank: i }))
    if (blender) for (const r of blender.runs()) if (!r.missing) items.push({ key: `blender:${r.id}`, type: 'video', group: 'Blender previz', label: r.title, detail: r.camera ? `Blender previz · ${r.camera.move} · ${r.camera.lens} lens` : 'Blender previz', at: r.createdAt, file: { path: r.file }, set: `blender:${r.bundleName || 'imports'}`, setName: r.bundleName || 'Imported', variant: r.label || 'Previz', rank: 0 })
    for (const s of sounds.all()) (s.files || []).forEach((f, i) => fs.existsSync(f.file) && items.push({ key: `sound:${s.id}:${i}`, type: 'music', group: 'Sounds', label: s.name, detail: `Sound · ${SOUND_KINDS.find((k) => k.id === s.kind)?.label || 'Sound'}`, duration: f.duration, at: s.finishedAt || s.createdAt, file: { path: f.file }, set: `sound:${s.id}`, setName: s.name, variant: s.files.length > 1 ? `Take ${i + 1}` : 'Sound', rank: i }))
    for (const r of images.all()) (r.files || []).forEach((f, i) => fs.existsSync(f) && items.push({ key: `image:${r.id}:${i}`, type: 'image', group: 'Images', label: r.name, detail: r.mode === 'frame' ? 'Last frame of a video' : `${r.familyLabel} · ${r.mode === 'edit' ? 'edit' : 'generate'}`, at: r.finishedAt || r.createdAt, file: { path: f }, set: `image:${r.id}`, setName: r.name, variant: `Picture ${i + 1}`, rank: i, imageId: r.id }))
    for (const l of voices.lines()) if (fs.existsSync(l.file)) items.push({ key: `line:${l.id}`, type: 'voice', group: 'Voice lines', label: l.text, detail: l.voice, duration: l.duration, at: l.createdAt, file: { path: l.file }, set: `line:${l.id}`, setName: l.text, variant: `Seed ${l.seed}`, rank: 0 })
    return items.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }
  handle('library:all', () => libraryItems().map((i) => (i.file?.path && describer ? { ...i, about: describer.about(i.file.path) } : i)))
  // Library search by what's in a file: the local writer describes new videos and pictures while nothing renders
  describer = new Describer({
    dataDir: DATA,
    ffmpeg: edits.ffmpeg,
    files: () => libraryItems().filter((i) => i.file?.path && fs.existsSync(i.file.path)).map((i) => ({ path: i.file.path, type: i.type })),
    idle: async () => {
      if (studio.comfy.remote) return true // renders run in the cloud; this PC's GPU is free
      const q = await studio.comfy.queue().catch(() => null)
      return !q || (!q.queue_running?.length && !q.queue_pending?.length)
    },
    enabled: () => readSettings(BASE).describeLibrary !== false,
    writer: () => localWriterModel(readSettings(BASE).ollamaModel || undefined),
    chat: localChat,
    onChange: (st) => send('library:describe', st)
  })
  describer.start()
  handle('library:describeStatus', () => describer.status())
  handle('library:toEdit', async (item, editId = null) => putOnEdit(await localCopy(item.file), item.label.slice(0, 60), editId, item.type === 'video' ? 'iv' : item.type))
  // ---------- characters: design, clips, training on Modal, pick ----------
  // ---------- Shinobi: the agent-driven editor (OpenKatana engine), and face likeness ----------
  const shinobi = new Shinobi({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), ffmpegDir: path.dirname(edits.ffmpeg), onLog: (line) => send('shinobi:log', line) })
  softMouth = new SoftMouth({ dataDir: DATA, ffmpeg: edits.ffmpeg, shinobi: () => shinobi, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  handle('softmouth:ready', () => softMouth.ready())
  handle('softmouth:make', (file) => softMouth.make(file))
  const briefFile = (id) => path.join(shinobi.projectDir(id), 'iv-brief.md')
  handle('shinobi:status', () => shinobi.status())
  handle('shinobi:install', () => shinobi.install())
  handle('shinobi:faceModels', () => shinobi.installFaceModels((p) => send('shinobi:faceProgress', p)))
  handle('shinobi:projects', () => shinobi.projects())
  handle('shinobi:delete', (id) => shinobi.deleteProject(id))
  handle('shinobi:project', (id) => ({ ...shinobi.project(id), brief: fs.existsSync(briefFile(id)) ? fs.readFileSync(briefFile(id), 'utf8') : '' }))
  handle('shinobi:create', (name) => shinobi.call('create_project', { name: name || 'Untitled film' }))
  handle('shinobi:saveBrief', (id, text) => fs.writeFileSync(briefFile(id), String(text)))
  // Files from a dialog, or Techlit Studio renders (library items); clips over 64 MB import fine through the engine.
  handle('shinobi:importFiles', async (id) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'wav', 'mp3', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp'] }] })
    for (const f of r.canceled ? [] : r.filePaths) await shinobi.call('import_media', { project_id: id, source: f, audio_only: false })
    return shinobi.project(id)
  })
  handle('shinobi:importRender', async (id, item) => {
    await shinobi.call('import_media', { project_id: id, source: await localCopy(item.file) })
    return shinobi.project(id)
  })
  handle('shinobi:importAudioOf', async (id, file) => {
    await shinobi.call('import_media', { project_id: id, source: file, audio_only: true })
    return shinobi.project(id)
  })
  handle('shinobi:presets', async () => (await shinobi.call('get_capabilities')).presets)
  handle('shinobi:call', (tool, args) => shinobi.call(tool, args))
  handle('shinobi:tools', () => shinobi.tools())
  // A new edit holding one video on V1 (a Shinobi or Replace result).
  const editWith = async (video, name, type) => {
    const e = edits.create(name || 'Untitled edit')
    const m = await edits.addMedia(video, { type, label: name })
    return edits.save(e.id, { media: { [m.id]: m }, clips: [{ id: 'c1', track: 'V1', media: m.id, start: 0, in: 0, out: m.duration || 4, fadeIn: 0, fadeOut: 0, volume: 1, muted: false }], expectedRevision: e.revision || 1 })
  }
  handle('shinobi:addToEdit', (video, name) => editWith(video, name || 'Shinobi cut', 'shinobi'))

  // ---------- Replace: swap people or objects in a video (OpenJutsu's workflows) ----------
  replace = new Replace({ studio, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), dataDir: DATA, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe })
  handle('replace:meta', () => ({ resolutions: RESOLUTIONS, maxCharacters: MAX_CHARACTERS, tone: DEFAULT_TONE, openjutsu: OPENJUTSU }))
  handle('replace:check', (mode) => replace.check(mode))
  handle('replace:run', (input) => replace.run({ ...input, character: input.characterId ? studio.characters().find((c) => c.id === input.characterId) : null }))
  handle('replace:history', () => replace.history())
  // Remake (remake.js): Replace's engine for swapping people and changing the scene
  remake = new Remake({ studio, images, faces: shinobi, dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, writer: () => writerOf(readSettings(BASE)) })
  replace.remake = remake
  // the voice swap (remakevoice.js): who goes in says the same words in their character's saved voice
  remake.voice = new RemakeVoice({ remake, voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  // Rebuild (rebuild.js): a video read into shots and remade. The agent tools (MCP) drive the plan; this page starts
  // one, shows where it is and gives the person's OKs. Built the way the MCP server builds it.
  const rebuilds = new Rebuilds({ dataDir: DATA, reader: new Reader({ ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, run: (a) => edits.run(a), runErr: (a) => edits.runErr(a), beatsOf: (f) => reels.beatsOf(f), voices }), studio, images, remake, edits, writer: () => writerOf(readSettings(BASE)), lint: lintPrompt, onLog: (line) => send('rebuild:log', line) })
  // the voice swap for a whole rebuild: the swapped-in person says the same words in their saved voice
  rebuilds.voice = new VoiceSwap({ host: rebuildHost(rebuilds), voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  const rebuildVoiceProgress = (id) => (u) => send('rebuild:voiceProgress', { id, ...u })
  const rebuildView = async (id) => {
    const r = rebuilds.get(id)
    return rebuilds.view(['rendering', 'ready'].includes(r.status) ? await rebuilds.refresh(id) : r)
  }
  handle('rebuild:list', () => rebuilds.list())
  handle('rebuild:get', (id) => rebuildView(id))
  handle('rebuild:pickVideo', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'A video to rebuild', properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv'] }] })
    return r.canceled ? null : r.filePaths[0]
  })
  handle('rebuild:read', async (opts) => rebuilds.view(await rebuilds.read(opts)))
  handle('rebuild:readWithWriter', async (id) => rebuilds.view(await rebuilds.readWithWriter(id)))
  handle('rebuild:approvePlan', (id) => rebuilds.view(rebuilds.approvePlan(id)))
  handle('rebuild:makeFrames', async (id) => rebuilds.view(await rebuilds.makeFrames(id)))
  handle('rebuild:approveFrames', (id) => rebuilds.view(rebuilds.approveFrames(id)))
  handle('rebuild:makeShots', async (id) => rebuilds.view(await rebuilds.makeShots(id)))
  handle('rebuild:pick', (id, index, candidate) => rebuilds.view(rebuilds.pick(id, index, candidate)))
  handle('rebuild:firstCut', (id) => rebuilds.firstCut(id))
  handle('rebuild:delete', (id) => rebuilds.remove(id))
  handle('rebuild:setVoice', (id, input) => rebuilds.view(rebuilds.setSwapVoice(id, input || {})))
  handle('rebuild:voice', async (id, opts = {}) => rebuilds.view(await rebuilds.makeVoice(id, { rehear: !!opts.rehear, onProgress: rebuildVoiceProgress(id) })))
  handle('rebuild:setPhrase', async (id, index, patch) => rebuilds.view(await rebuilds.setPhrase(id, index, patch, { onProgress: rebuildVoiceProgress(id) })))
  const presetOf = (id) => (id ? studio.characters().find((c) => c.id === id) || null : null)
  handle('remake:meta', () => ({ credit: REMAKE_CREDIT }))
  handle('remake:check', (kind) => remake.check(kind))
  handle('remake:prepare', (input) => remake.prepare(input))
  handle('remake:get', (id) => remake.get(id))
  handle('remake:paint', (id, input) => remake.paint(id, { ...input, onProgress: (u) => send('remake:progress', { id, ...u }) }))
  handle('remake:usePicture', (id, frame, file) => remake.usePicture(id, frame, file))
  handle('remake:setKeyframe', (id, frame, opts) => remake.setKeyframe(id, frame, opts))
  handle('remake:write', (id) => remake.write(id))
  handle('remake:setPrompt', (id, prompt) => remake.setPrompt(id, prompt))
  handle('remake:render', (id, opts = {}) => remake.render(id, { ...opts, character: presetOf(opts.characterId) }))
  const voiceProgress = (id) => (u) => send('remake:voiceProgress', { id, ...u })
  handle('remake:voice', (id, opts = {}) => remake.voice.make(id, { rehear: !!opts.rehear, onProgress: voiceProgress(id) }))
  handle('remake:setPhrase', (id, index, patch) => remake.voice.setPhrase(id, index, patch, { onProgress: voiceProgress(id) }))
  handle('remake:voiceStatus', () => ({ ...voices.status(), splitterReady: voices.splitterReady() }))
  handle('remake:setupSplitter', () => voices.setupSplitter())
  // who can go in: character presets with a face (their own or the ready-made catalogue's)
  const voiceOf = (id) => (id ? voices.list().find((v) => v.id === id) : null)
  handle('remake:faces', () =>
    studio
      .characters()
      .map((c) => ({ id: c.id, name: c.name, characterId: c.id, picture: studio.facePicture(c, resourcesDir(path.join(app.getAppPath(), 'resources'))), lora: !!c.lora, voiceId: voiceOf(c.voiceId)?.id || null, voiceName: voiceOf(c.voiceId)?.name || null, voiceNote: c.voiceNote || '' }))
      .filter((f) => f.picture)
  )
  handle('replace:toEdit', async (file, name) => editWith(await localCopy(file), name, 'replace'))
  // Trained characters' picked faces, as pictures for Replace.
  handle('replace:characterFaces', async () => {
    const out = []
    for (const t of trainings.list()) {
      if (!t.cover) continue
      try {
        out.push({ id: t.id, name: t.name, characterId: t.characterId, picture: await studio.localCopy(t.cover, path.join(DATA, 'trainings', t.id, 'stills')) })
      } catch {}
    }
    return out
  })

  trainings = new Trainings({
    shinobi,
    dataDir: DATA,
    resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')),
    studio,
    ffmpeg: edits.ffmpeg,
    ffprobe: edits.ffprobe,
    onLog: (line, id) => send('training:log', { id, line }),
    onChange: (id) => send('training:changed', { id }),
    voices
  })
  handle('training:meta', () => ({ gpus: TRAIN_GPUS, gpusBy: { modal: TRAIN_GPUS, runpod: RUNPOD_TRAIN_GPUS, local: [LOCAL_TRAIN] }, scenes: SCENES, talks: TALKS, trainDefaults: TRAIN_DEFAULTS }))
  // training on this PC: Fizgig's folder and the five H3 files
  handle('training:localCheck', async () => {
    const fiz = findFizgig(readSettings(BASE).fizgigFolder || '')
    let missing = null
    try {
      missing = (await trainings.localFiles()).missing
    } catch (err) {
      return { fizgig: fiz?.dir || null, missing: null, error: err.message }
    }
    return { fizgig: fiz?.dir || null, missing }
  })
  handle('training:chooseFizgig', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'The trainer’s folder', properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const fiz = findFizgig(r.filePaths[0])
    if (!fiz) throw new Error('That folder doesn’t have the trainer in it (with its venv). Pick the folder you put the trainer in.')
    writeSettings({ fizgigFolder: fiz.dir }, BASE)
    return fiz.dir
  })

  // ---------- Website sizzle: a web address in, a promo film out (captured site, storyboard, pieces, Shinobi) ----------
  const sizzles = new Sizzles({ dataDir: DATA, studio, music, voices, trainings, shinobi, onLog: (line) => send('sizzle:log', line) })
  handle('sizzle:meta', () => ({ formats: SIZZLE_FORMATS, kinds: SCENE_KINDS }))
  handle('sizzle:list', () => sizzles.list())
  handle('sizzle:create', (input) => sizzles.create(input))
  handle('sizzle:get', (id) => sizzles.refresh(id))
  handle('sizzle:savePlan', (id, plan) => sizzles.savePlan(id, plan))
  handle('sizzle:approve', (id) => sizzles.approve(id))
  handle('sizzle:makeAssets', (id) => sizzles.makeAssets(id))
  handle('sizzle:toShinobi', (id) => sizzles.toShinobi(id))
  handle('sizzle:firstCut', (id, opts) => sizzles.firstCut(id, opts))
  handle('sizzle:delete', (id) => sizzles.remove(id))
  handle('training:list', () => trainings.list())
  handle('training:create', (init) => trainings.create(init))
  handle('training:get', (id) => trainings.refresh(id))
  handle('training:save', (id, patch) => trainings.save(id, patch))
  handle('training:delete', (id) => trainings.remove(id))
  handle('training:designFaces', (id, opts) => trainings.designFaces(id, opts))
  handle('training:pickFace', (id, pick) => trainings.pickFace(id, pick))
  handle('training:designScenes', (id) => trainings.designScenes(id))
  handle('training:rerollStill', (id, stillId) => trainings.rerollStill(id, stillId))
  handle('training:pickStill', (id, stillId, pick) => trainings.pickStill(id, stillId, pick))
  handle('training:addStills', async (id, caption) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
    return r.canceled ? trainings.get(id) : trainings.addStills(id, r.filePaths, caption)
  })
  handle('training:addClips', async (id, caption) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v'] }] })
    return r.canceled ? trainings.get(id) : trainings.addClips(id, r.filePaths, caption)
  })
  handle('training:setCaption', (id, kind, itemId, text) => trainings.setCaption(id, kind, itemId, text))
  handle('training:removeItem', (id, kind, itemId) => trainings.removeItem(id, kind, itemId))
  handle('training:makeClips', (id, opts) => trainings.makeClips(id, opts))
  handle('training:remakeClips', (id, clipIds) => trainings.remakeClips(id, clipIds))
  handle('training:rank', (id, opts) => trainings.rank(id, opts))
  handle('training:keepClip', (id, clipId, keep) => trainings.keepClip(id, clipId, keep))
  handle('training:estimate', (id, opts) => trainings.estimateFor(trainings.get(id), opts))
  handle('training:buildDataset', (id) => trainings.buildDataset(id))
  handle('training:openDataset', async (id) => shell.openPath((await trainings.buildDataset(id)).dir))
  handle('training:start', (id, opts) => trainings.startTraining(id, opts))
  handle('training:check', (id) => trainings.checkTraining(id))
  handle('training:stop', (id) => trainings.stopTraining(id))
  handle('training:checkpoints', (id) => trainings.listCheckpoints(id))
  handle('training:fetch', (id, epochs) => trainings.fetchCheckpoints(id, epochs))
  handle('training:test', (id, opts) => trainings.testCheckpoints(id, opts))
  handle('training:adopt', (id, epoch) => trainings.adopt(id, epoch))
  handle('training:score', (id) => trainings.scoreCheckpoints(id))

  handle('media:probe', (file) => mediaTools.probe(file))
  handle('media:prepare', (opts) => mediaTools.prepare(opts))
  // a finished version on this PC as it is; a cloud render downloaded once (Continue from this)
  handle('media:localCopy', (file) => studio.localCopy(file, path.join(DATA, 'cache', 'versions')))
  handle('edits:meta', () => ({ tracks: DEFAULT_TRACKS, formats: FORMATS, loudness: LOUDNESS }))
  handle('edits:list', () => edits.list())
  handle('edits:get', (id) => edits.get(id))
  handle('edits:create', (name) => edits.create(name))
  // An agent (the MCP server) can change edits and Settings -> Models too: an open edit reloads in the
  // window, and renders pick up the models. Saves from the window itself are not echoed back.
  const ownWrites = new Map() // edit id -> updatedAt of the window's last save
  handle('edits:save', (id, patch) => {
    const e = edits.save(id, patch)
    ownWrites.set(id, e.updatedAt)
    return e
  })
  const settle = new Map()
  const later = (key, fn) => {
    clearTimeout(settle.get(key))
    settle.set(key, setTimeout(fn, 200))
  }
  fs.mkdirSync(edits.dir, { recursive: true })
  fs.watch(edits.dir, (_, name) => {
    if (!name?.endsWith('.json')) return
    const id = name.slice(0, -5)
    later(id, () => {
      let e
      try {
        e = edits.get(id)
      } catch {
        return
      }
      if (e.updatedAt === ownWrites.get(id)) return
      ownWrites.set(id, e.updatedAt)
      send('edits:changed', { id, updatedAt: e.updatedAt })
    })
  })
  fs.watch(BASE, (_, name) => {
    if (name === 'settings.json') later('settings', () => (studio.models = readSettings(BASE).models || {}))
    // a recipe the chat's agent saved (recipes.js): the Dashboard's buttons change at once
    if (name === 'recipes.json') later('recipes', () => send('recipes:changed', listRecipes(BASE)))
  })
  handle('recipes:list', () => listRecipes(BASE))
  handle('recipes:remove', (id) => (removeRecipe(BASE, String(id || '')), listRecipes(BASE)))
  handle('edits:delete', (id) => edits.remove(id))
  handle('edits:pickFiles', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'wav', 'mp3', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp'] }] })
    return Promise.all((r.canceled ? [] : r.filePaths).map((f) => edits.addMedia(f)))
  })
  handle('edits:library', () => studio.library())
  handle('edits:addOutput', async (item) => edits.addMedia(await localCopy(item.file), { type: 'iv', label: item.label }))
  handle('edits:export', (id) => edits.export(id, path.join(videosDir(), 'Edits'), (p) => send('edits:progress', { id, progress: p })))
  handle('edits:cancelExport', (id) => edits.cancelExport(id))
  // the timeline for Premiere, Resolve and Final Cut: XML, FCPXML and an EDL, with the media copied beside them, zipped
  handle('edits:interchange', (id, opts = {}) => exportInterchange(edits.get(id), path.join(videosDir(), 'Edits'), { zip: opts.zip !== false }))
  handle('edits:filmstrip', (file, duration) => edits.filmstrip(file, duration))
  handle('edits:peaks', (file) => edits.peaks(file))
  // New footage from inside an edit (extend, fill/bridge, retake): placeholders on the timeline until each lands.
  const editgen = new EditGen({ edits, studio: () => studio, localCopy, onChange: (id) => send('editgen:changed', { id, gens: editgen.view(id) }) })
  const genEdits = new Set(editgen.openEdits().map((x) => x.id))
  let genTick = 0
  setInterval(async () => {
    // an agent's MCP server can start generations too: look for edits with open ones every half minute
    if (++genTick % 8 === 0) for (const x of editgen.openEdits()) genEdits.add(x.id)
    for (const id of [...genEdits]) {
      try {
        await editgen.advance(id)
        send('editgen:changed', { id, gens: editgen.view(id) })
        if (!editgen.open(edits.get(id))) genEdits.delete(id)
      } catch {
        genEdits.delete(id)
      }
    }
  }, 4000)
  handle('editgen:list', (id) => (genEdits.add(id), editgen.view(id)))
  handle('editgen:prepare', (id, spec) => editgen.prepare(id, spec))
  handle('editgen:start', async (id, spec) => {
    const g = await editgen.start(id, spec)
    genEdits.add(id)
    return g
  })
  handle('editgen:pick', async (id, genId, n) => {
    const f = await editgen.pick(id, genId, n)
    genEdits.add(id)
    return f
  })
  handle('editgen:cancel', (id, genId) => editgen.cancel(id, genId))
  // ---------- Projects (a short film from script to rough cut) ----------
  const productions = new Productions({ dataDir: DATA, studio: () => studio, voices: () => voices, images: () => images, previs: () => previs, catalog: () => catalog, edits, localCopy, onChange: (id) => send('productions:changed', { id }), model: () => readSettings(BASE).ollamaModel || undefined, writer: () => writerOf(readSettings(BASE)), sketchPicture: () => readSettings(BASE).sketchPicture || 'auto' })
  // One-time: features become single projects with acts (feature.js migrateFeatures; the Features page is gone)
  try {
    const mig = migrateFeatures({ dataDir: DATA, productions, onLog: (line) => console.log(`[migrate] ${line}`) })
    if (mig.migrated) console.log(`[migrate] ${mig.migrated} feature${mig.migrated === 1 ? '' : 's'} moved into projects with acts.`)
  } catch (err) {
    console.error('[migrate] features → projects failed:', err.message)
  }
  const customFlows = new CustomFlows({ dataDir: DATA, studio: () => studio })
  // Feature films (feature.js): acts and sequences over the productions above, with the trailer (a Sizzle) and songs (Music)
  const features = new Features({ dataDir: DATA, productions: () => productions, edits: () => edits, studio: () => studio, writer: () => writerOf(readSettings(BASE)), onChange: (id) => send('features:changed', { id }) })
  // The overnight render queue (renderqueue.js): every pending shot of a film, one after another, with progress.
  // kind 'saved' renders the person's saved shots (savedshots.js) instead. When a run ends — done, failed or
  // cancelled — the cloud GPU is shut down (queueEnded, with the cloud handlers below), never left billing.
  const savedShots = new SavedShots({ dataDir: DATA })
  const renderQueue = new RenderQueue({ studio: () => studio, productions: () => productions, features: () => features, savedShots: () => savedShots, muse: () => museWorkflows, setups: () => createSetups, onEvent: (s) => send('renderqueue:state', s), onEnd: () => queueEnded(), file: path.join(DATA, 'render-queue.json') })
  handle('renderqueue:pending', (kind, id, mode = 'previz', speed = 'balanced', retakes = false, actId = null) => {
    const items = renderQueue.board(kind, id, mode, retakes, actId)
    return { items, acts: renderQueue.actsOf(kind, id), estimate: queueEstimate(items.filter((i) => i.queueable), speed, mode) }
  })
  handle('renderqueue:start', (opts) => renderQueue.start(opts))
  handle('renderqueue:approvedBoard', (filmId, opts) => renderQueue.approvedBoard(filmId, opts))
  handle('renderqueue:preflightApproved', async (opts) => {
    const names = await localNames().catch(() => ({ loras: [] }))
    const known = new Set((names.loras || []).map((n) => String(n).replace(/\\/g, '/')))
    const w = writerOf(readSettings(BASE))
    const writerStatus = async () => {
      if (isHarness(w.engine)) return agentsStatus()?.[w.engine]?.installed ? { ready: true, engine: w.engine } : { ready: false, engine: w.engine, error: `${w.engine} isn't installed` }
      if (readSettings(BASE).promptEngine === 'openai') {
        const st = await openaiStatus({ ...llmOf(readSettings(BASE)), provider: 'openai' }).catch((e) => ({ ok: false, error: e.message }))
        return st.ok ? { ready: true, engine: 'openai' } : { ready: false, engine: 'openai', error: st.error || "the OpenAI-compatible writer isn't answering" }
      }
      const st = await ollamaStatus()
      const model = w.model || readSettings(BASE).ollamaModel
      return st.running && (!model || st.models.some((m) => m.name === model)) ? { ready: true, engine: 'local' } : { ready: false, engine: 'local', error: st.running ? `the writer model ${model} isn't installed in Ollama` : "Ollama isn't answering" }
    }
    return renderQueue.preflightApproved(opts || {}, {
      fileExists: (f) => fs.existsSync(f),
      loraKnown: (n) => known.has(n) || cloudCatalogList.some((e) => e.root === 'loras' && e.rel === n),
      briefOf: (form) => studio.buildLookBrief(form),
      recommended: RECOMMENDED,
      writerStatus
    })
  })
  handle('renderqueue:startApproved', (opts) => renderQueue.startApproved(opts))
  handle('renderqueue:retryItems', (keys) => renderQueue.retryItems(keys))
  handle('renderqueue:removeItems', (keys) => renderQueue.removeItems(keys))
  handle('renderqueue:clear', () => renderQueue.clear())
  handle('renderqueue:museCatalog', () => renderQueue.museCatalog())
  // Up-front check before an overnight Director run: starts RunPod once, then for every queued workflow uploads
  // its local edit and references, runs CloudPrep (asking once for any missing models/space), and syncs the pod's
  // saved canvas copy — so nothing stops on a dialog while the person is asleep.
  handle('renderqueue:preflightMuse', async () => {
    try {
      const s = readSettings(BASE)
      if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Choose RunPod and Render on the cloud on the Cloud page first.')
      const state = renderQueue.state()
      if (state.opts?.kind !== 'muse' || !state.items.length) throw new Error('Pick at least one saved Director workflow first.')
      send('renderqueue:preflight', { state: 'waking', detail: 'Starting RunPod…' })
      studio.comfy.url = await wakeRunpod({ create: true })
      const schemas = await studio.comfy.realObjectInfo()
      const results = []
      for (const item of state.items) {
        const key = item.key || `${item.filmId || ''}:${item.shotId}`
        const shotId = item.workflowScope === 'shot' ? item.shotId : null
        send('renderqueue:preflight', { state: 'checking', key, title: item.title })
        try {
          const source = await museWorkflows.get({ filmId: item.filmId, sceneId: item.sceneId, shotId })
          const checked = validateMuseWorkflow(source)
          if (checked.issues.length) {
            results.push({ key, ok: false, issues: checked.issues })
            continue
          }
          const staged = await museWorkflows.stage(source, studio.comfy)
          const graph = museGraphToApi(staged, schemas, { manifest: studio.manifest, chosen: studio.models })
          await studio.comfy.prep?.prepare(graph)
          const base = studio.comfy.url.replace(/\/$/, '')
          const slug = museWorkflows.slug(item.filmId, item.sceneId, shotId)
          const address = `${base}/iv/flow?name=${encodeURIComponent(slug)}`
          const headers = { Authorization: `Bearer ${runpodToken()}` }
          const remote = await fetch(address, { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          if (!remote || (Number(source.revision) || 1) >= (Number(remote.revision) || 1)) {
            const gui = museWorkflows.remapForComfy(staged, schemas, { manifest: studio.manifest, chosen: studio.models })
            await fetch(address, { method: 'PUT', headers, body: JSON.stringify(gui) }).catch(() => {})
          }
          results.push({ key, ok: true, warnings: checked.warnings || [] })
        } catch (err) {
          results.push({ key, ok: false, issues: [err.message] })
        }
      }
      const next = renderQueue.recordPreflight(results)
      send('renderqueue:preflight', { state: 'done', ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length })
      return next
    } catch (err) {
      send('renderqueue:preflight', { state: 'error', detail: err.message })
      throw err
    }
  })
  handle('renderqueue:startPrepared', async () => {
    const s = readSettings(BASE)
    if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Choose RunPod and Render on the cloud on the Cloud page first.')
    if (!s.runpod?.url || (await runpod.health(s.runpod.url))?.stage !== 'ready') throw new Error('Start the RunPod GPU first, then start the prepared Director queue.')
    return renderQueue.startPrepared()
  })
  handle('renderqueue:cancel', () => renderQueue.cancel())
  handle('renderqueue:state', () => renderQueue.state())
  // the app closed mid-night: follow the jobs still on ComfyUI and run what's left; and failures only, again
  handle('renderqueue:resume', () => renderQueue.resume())
  handle('renderqueue:retry', () => renderQueue.retry())
  // Blender (blender.js): direct .blend scene export or a portable bundle, optional previz rendering,
  // and renders imported back as runs — the Blender page.
  blender = new Blender({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), films: () => productions, characters: () => studio.characters(), getExe: () => readSettings(BASE).blenderPath || null, saveExe: (p) => writeSettings({ blenderPath: p }, BASE), version: app.getVersion() })
  handle('blender:status', () => blender.status())
  handle('blender:chooseExe', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Blender', extensions: ['exe'] }] : [{ name: 'All files', extensions: ['*'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    return blender.chooseExe(r.filePaths[0])
  })
  handle('blender:export', (filmId, opts) => blender.exportFilm(filmId, opts))
  handle('blender:exportBlend', (filmId, opts) => blender.exportBlend(filmId, { ...opts, onProgress: (p) => send('blender:progress', p) }))
  handle('blender:build', (dir) => blender.build(dir, { onProgress: (p) => send('blender:progress', p) }))
  handle('blender:openGui', (dir) => blender.build(dir, { gui: true }))
  handle('blender:runs', () => blender.runs())
  handle('blender:sync', () => blender.sync())
  handle('blender:import', async (opts = {}) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Rendered videos', extensions: ['mp4', 'mov', 'webm', 'mkv'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    return blender.importFile(r.filePaths[0], '', opts)
  })
  handle('blender:deleteRun', (id) => blender.deleteRun(id))
  handle('blender:attachGuidance', (filmId, dir, opts) => blender.attachGuidance(filmId, dir, opts))
  handle('productions:setGuidance', (id, shotId, file) => productions.setShotGuidance(id, shotId, file))
  // The simple Blender link add-on has no connection: it drops renders + an attach flag in the bundle's
  // out/, and this watch attaches them as guidance videos (and tells the Blender page)
  blender.watchExports((e) => send('blender:changed', e))
  const blenderMcpProcess = new Blender({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), films: () => productions, characters: () => studio.characters(), getExe: () => readSettings(BASE).blenderPath || null, saveExe: (p) => writeSettings({ blenderPath: p }, BASE), version: app.getVersion(), exportsDir: path.join(DATA, 'blender', 'mcp-exports') })
  let blenderAwake = null
  const blenderMcp = new BlenderMcp({
    dataDir: DATA,
    blender: blenderMcpProcess,
    films: () => productions,
    designerReady: () => !!findHermes(),
    onChange: (operation) => send('blender-mcp:changed', operation),
    onEnvProgress: (progress) => send('blender-mcp:envProgress', progress),
    onPower: (active) => {
      if (active && blenderAwake === null) blenderAwake = powerSaveBlocker.start('prevent-app-suspension')
      if (!active && blenderAwake !== null) (powerSaveBlocker.stop(blenderAwake), (blenderAwake = null))
    }
  })
  handle('blender-mcp:start', (filmId, opts) => blenderMcp.start(filmId, opts))
  handle('blender-mcp:export-kit', (filmId, opts) => blenderMcp.exportAgentKit(filmId, opts))
  handle('blender-mcp:environments', (filmId) => blenderMcp.environments(filmId))
  handle('blender-mcp:build-environment', (filmId, location) => blenderMcp.buildEnvironment(filmId, location))
  handle('blender-mcp:use-environment', async (filmId, location) => {
    const r = await dialog.showOpenDialog(win, { title: `Choose the .blend to use as ${location}’s environment`, properties: ['openFile'], filters: [{ name: 'Blender scene', extensions: ['blend'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    return blenderMcp.useEnvironmentFile(filmId, location, r.filePaths[0])
  })
  handle('blender-mcp:remove-environment', (filmId, location) => blenderMcp.removeEnvironment(filmId, location))
  handle('blender-mcp:import-design', async (filmId) => {
    const r = await dialog.showOpenDialog(win, { title: 'Import a scene design from an external agent', properties: ['openFile'], filters: [{ name: 'Scene design', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    return blenderMcp.importDesign(filmId, r.filePaths[0])
  })
  handle('blender-mcp:get', (id, opts = null) => opts ? blenderMcp.read(id, opts) : blenderMcp.get(id))
  handle('blender-mcp:validate', (id, opts) => blenderMcp.validate(id, opts))
  handle('blender-mcp:list', (opts) => blenderMcp.list(opts))
  handle('blender-mcp:cancel', (id) => blenderMcp.cancel(id))
  handle('blender-mcp:resume', (id, opts) => blenderMcp.resume(id, opts))
  handle('blender-mcp:import', (id) => blenderMcp.importRenders(id))
  handle('blender-mcp:render-scene', (id, sceneId) => blenderMcp.renderScene(id, sceneId))
  handle('blender-mcp:delete', (id) => blenderMcp.remove(id))
  handle('blender-mcp:report', (id) => blenderMcp.get(id).report)
  handle('blender-mcp:open-report', (id) => { const report = blenderMcp.get(id).report; return report?.html ? shell.openPath(report.html) : '' })
  handle('blender-mcp:folders', () => ({ exports: blenderMcpProcess.exportsDir, operations: blenderMcp.dir, reports: blenderMcp.reportsDir, designs: blenderMcp.designs.dir, assets: blenderMcp.designs.assetsDir, manualExports: blender.exportsDir }))
  let blenderHermes = null
  const BLENDER_TOOL_RULES = `You are Hermes, the scene designer inside Techlit Studio. Build Blender previz only through iv-studio MCP structured JSON tools. Never write Python, scripts, scene-design files or code of any kind. Tool calling: your tools are deferred behind discovery — never call a bare name like get_film directly. First call tool_search for the tool you need (search "get_film", "begin_scene", "create_placeholder"…), then invoke it through tool_call with the EXACT full name tool_search returned (for example mcp__editor_iv_studio_e6c8436a__get_film). The mcp__<server>__ prefix is the same for every tool in this session: once tool_search has shown you one full name, build the others from it (mcp__<server>__begin_scene, mcp__<server>__set_beat, …) instead of searching again. Tool discipline: call exactly ONE tool per turn, always with the tool's full prefixed name and every required argument filled in — never batch several calls into one, never send a call without a name. begin_scene returns a designId: keep it and pass that exact designId to every design tool (set_environment, create_terrain, create_objects, create_curve, scatter_objects, create_placeholder, create_camera, set_camera_preset, frame_subject, set_beat, add_audio_strip, add_text_strip, write_text_block). If a call is rejected for missing arguments, read the schema in the error and immediately call the same tool again with every required field. If a call is rejected as an unknown tool name, you used a bare name: find the full name with tool_search and retry through tool_call. Inspect get_film and get_storyboard first. The storyboard is the visual contract for the previz: its cast list assigns every character a placeholder colour (the same colour the reference images draw them in) — give each create_placeholder exactly that colour and never recolour or swap characters; match each beat's framing, camera and staging as the storyboard states them, never invent different blocking. The supplied filmId, sceneIds and shotIds are authoritative; never substitute another scene or build the whole film for a scene-specific request. For each scene call begin_scene, then design a detailed location with set_environment, create_terrain, create_objects, create_curve and scatter_objects as appropriate. Use create_placeholder only for named characters in the story; a character-less scene must contain no figures. Placeholders need role colors, labels, poses and timed walk paths. Give every shot/beat an explicit camera with create_camera, set_camera_preset or frame_subject, then call set_beat with exact inclusive local frames. Add dialogue, music, ambience and SFX with add_audio_strip when supplied, and direction with add_text_strip. Write a detailed SCENE_BRIEF with story context, location, set inventory, characters, camera plan, beats, audio and continuity. Preserve recurring locations using list_scene_assets, save_scene_asset and append_scene_asset. Never approve storyboards, start final AI video renders, delete files or spend money unless explicitly asked.`
  const BLENDER_HERMES_PROMPT = `${BLENDER_TOOL_RULES} For this interactive build, finish the design with write_text_block, call save_blend (render only when requested), poll get_blender_build until complete, then validate_scene and render_preview for start/middle/end review. If validation fails, make targeted JSON design revisions and save a new revision; never overwrite user-edited files. Finish with the operation id, design id, .blend files, previews and warnings.`
  const BLENDER_QUEUE_PROMPT = `${BLENDER_TOOL_RULES} You are designing exactly one scene in an unattended serial queue. The desktop process will save, validate and render it after your turn. Do NOT call save_blend, render_scene, build_blender_scene, queue_overnight, cancel or resume tools. Finish only after begin_scene and all environment, object, placeholder, camera, beat, audio and SCENE_BRIEF design calls are complete. Return the designId and a short scene inventory.`
  const runBlenderHermes = (idea, systemPrompt, onDone = null) => {
    if (blenderHermes?.state().status === 'running') throw new Error('Hermes is already working on a Blender scene.')
    const exe = findHermes()
    if (!exe) throw new Error('Hermes is not installed. Install it from Settings → Agents first.')
    blenderHermes = startAgentRun({
      engine: 'hermes', exe, idea: String(idea || '').trim(), mcp: mcpCommand(), model: readSettings(BASE).hermesModel || '', agentName: 'Hermes (Blender MCP)', systemPrompt,
      onChange: (state) => {
        send('blender-mcp:hermes-event', state)
        if (state.endedAt && onDone) onDone(state)
      }
    })
    return blenderHermes
  }
  blenderMcp.designer = ({ filmId, sceneId, operationId, previousError, validationWarnings }) => new Promise((resolve, reject) => {
    const idea = `Design film ${filmId}, scene ${sceneId}, for overnight operation ${operationId}. Previous error: ${previousError || 'none'}. Validation feedback: ${JSON.stringify(validationWarnings || [])}.`
    try {
      runBlenderHermes(idea, BLENDER_QUEUE_PROMPT, (state) => state.status === 'done' ? resolve(state) : reject(new Error(state.say || `Hermes ended with ${state.status}.`)))
    } catch (error) {
      reject(error)
    }
  })
  blenderMcp.cancelDesigner = () => blenderHermes?.stop()
  handle('blender-mcp:hermes', (idea, context = {}) => {
    const requestContext = context.filmId ? `\n\nAuthoritative request context (use these exact IDs): ${JSON.stringify({ filmId: context.filmId, sceneIds: context.sceneIds || null, shotIds: context.shotIds || null, render: !!context.render, includeStoryboard: context.includeStoryboard !== false })}` : ''
    return runBlenderHermes(idea, `${BLENDER_HERMES_PROMPT}${requestContext}`).state()
  })
  handle('blender-mcp:hermes-status', () => ({ installed: !!findHermes(), run: blenderHermes?.state() || null }))
  handle('blender-mcp:hermes-stop', () => {
    blenderHermes?.stop()
    return blenderHermes?.state() || null
  })
  // Scene Builder's Hermes: the same agent runner, with the sb document tools instead of the Blender ones
  const SCENE_BUILDER_RULES = `You are Hermes, the previz designer inside Techlit Studio's Scene Builder. You block one film scene on a simple 3D stage — figures, walk paths, keyed cameras and cuts — using only these iv-studio MCP tools: get_scene_builder, builder_set_stage, builder_add_prop, builder_place_character, builder_set_path, builder_set_camera, builder_set_cuts. Never write Python, scripts or files. Tool discipline: call exactly ONE tool per turn, always with the tool's own name and every required argument; never batch calls. Start with get_scene_builder for the supplied filmId and sceneId: it returns the document — the cast, the cuts (one per shot, with from/to seconds) and each cut's camera. The supplied filmId and sceneId are authoritative; never touch another scene. Coordinates: meters, x across the stage, z toward the default camera (positive z is nearer the viewer), y up; the stage is centered on 0,0 and the document's stage.w/stage.d give its size. Place every named character with builder_place_character (x, z, facing degrees; 0 faces +z). Give moving characters timed walk paths with builder_set_path (keys of {t, x, z} in seconds inside the scene timeline; 2-4 keys per move, walking speed about 1.2 m/s). Build the set with builder_add_prop (beds, tables, trees, cars as boxes or cylinders with w/d/h) and builder_set_stage (kind room or outdoor, w/d). Give every cut a camera with builder_set_camera (keys of {t, x, y, z, lx, ly, lz, fov}; eye height y is 1.7, look at the subject's chest ly 1.1; keep keys inside the cut's from/to; a moving camera gets a key at the cut's start and end, a static one a single key). Frame the blocking: the camera should see the characters the shot is about. Never render or attach unless asked: the person reviews the scene on the page and exports from there. Finish with a one-line summary of what you placed.`
  handle('scenebuilder:hermes', (idea, context = {}) => {
    const requestContext = context.filmId ? `\n\nAuthoritative request context (use these exact IDs): ${JSON.stringify({ filmId: context.filmId, sceneId: context.sceneId })}` : ''
    return runBlenderHermes(String(idea || '').trim(), `${SCENE_BUILDER_RULES}${requestContext}`).state()
  })
  handle('features:list', () => features.list())
  handle('features:get', (id) => features.get(id))
  handle('features:create', (opts) => features.create(opts))
  handle('features:update', (id, patch) => features.update(id, patch))
  handle('features:delete', (id) => features.remove(id))
  handle('features:setActs', (id, acts) => features.setActs(id, acts))
  handle('features:attach', (id, productionId, opts) => features.attach(id, productionId, opts))
  handle('features:detach', (id, productionId) => features.detach(id, productionId))
  handle('features:stats', (id) => features.stats(id))
  handle('features:explore', (id) => features.explore(id))
  // The movie dashboard's deep numbers: the pipeline (how far each shot got), render statistics from the job
  // records (counts, GPU time, the days finishes landed), and a per-sequence breakdown.
  handle('features:dashStats', (id) => {
    const f = features.get(id)
    const projectIds = []
    const pipeline = { shots: 0, sketched: 0, prompted: 0, filmed: 0, finished: 0 }
    const sequences = []
    for (const seq of [...f.sequences].sort((a, b) => (a.order || 0) - (b.order || 0))) {
      const p = productions.get(seq.id)
      const shots = (p.scenes || []).flatMap((s) => s.shots || [])
      const row = { id: seq.id, title: seq.title, order: seq.order, actId: seq.actId, shots: shots.length, filmed: 0, finished: 0, seconds: 0 }
      for (const sh of shots) {
        pipeline.shots++
        if (sh.sketch && !sh.sketchStale) pipeline.sketched++
        if (String(sh.prompt || '').trim()) pipeline.prompted++
        const filmed = sh.state?.candidates?.length || sh.state?.final
        const finished = sh.state?.final || sh.state?.status === 'success'
        if (filmed) {
          pipeline.filmed++
          row.filmed++
        }
        if (finished) {
          pipeline.finished++
          row.finished++
          row.seconds += sh.state?.final?.duration ?? sh.seconds ?? 0
        }
        const pid = sh.projectId || sh.state?.final?.projectId
        if (pid) projectIds.push(pid)
      }
      sequences.push(row)
    }
    return { pipeline, renders: studio.renderStats(projectIds), sequences }
  })
  // The mindmap tree for anything (service/storymap.js): a feature, a short film (Project) or a song
  handle('storymap:explore', ({ kind, id }) => storyTree({ productions, features, music }, kind, id))
  // The story explorer's assistant: the person's own writer (Settings → Prompt writer) answers about the story,
  // with the scene they're working on as context. action: one of the quick actions, or null with a free question.
  handle('story:assist', async ({ kind, id, action = null, question = null, sceneId = null }) => {
    const tree = storyTree({ productions, features, music }, kind, id)
    const findNode = (nodes, nid) => {
      for (const nd of nodes || []) {
        if (nd.id === nid) return nd
        const hit = findNode(nd.children, nid)
        if (hit) return hit
      }
      return null
    }
    const scene = sceneId ? findNode(tree.children, sceneId) : null
    const context = [
      `The story: ${tree.root.title}. ${tree.root.sub || ''}`,
      tree.root.meta || '',
      scene
        ? `The scene the person is working on: ${scene.title}${scene.sub ? ` (${scene.sub})` : ''}.\nIts shots:\n${(scene.children || []).map((sh) => `- ${sh.title} (${sh.sub})${sh.body ? ` — says: "${sh.body}"` : ''}`).join('\n')}`
        : `The structure: ${(tree.children || []).map((a) => `${a.title}${a.meta ? ` (${a.meta})` : ''}`).join(' · ')}`
    ].join('\n')
    const ASKS = {
      improve: 'Improve this scene: stronger conflict, clearer beats. Give the improved version.',
      dialogue: 'Rewrite the dialogue of this scene: natural, in character, tighter. Keep what each line means.',
      expand: 'Expand this scene: more detail and texture, without changing what happens.',
      continuity: 'Check continuity: what in this scene could contradict the rest of the story? List the issues, or say it holds.',
      next: 'Suggest the next scene: a sentence of premise, then a beat outline.',
      analyze: 'Analyze the story structure: the acts, the pacing, where it sags, what to cut or move. Be specific.'
    }
    const ask = question ? `Question from the person: ${question}` : ASKS[action] || ASKS.analyze
    const out = await askWriter(writerOf(readSettings(BASE)), {
      system: 'You are a story editor for a film. Answer in plain words: short paragraphs or tight lists, no headings unless asked. Be specific to the story given, never generic.',
      user: `${context}\n\n${ask}\n\nAnswer as JSON: { "answer": "..." }`,
      schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
      cpu: await busyGpu()
    })
    const text = String(out?.answer || '').trim()
    if (!text) throw new Error('The writer gave no answer back. Try again.')
    return { text }
  })
  handle('features:masterCut', (id) => features.masterCut(id))
  handle('features:auto', (id, opts) => features.auto(id, opts))
  handle('features:planAll', (id, opts) => features.planAll(id, opts))
  ivWorkspace = workspaceHost({appId:'studio',dataDir:DATA,disabled:INCOGNITO,receive:(h,w)=>receiveStudio(h,w,productions)})
  ivWorkspace.capture(pendingWorkspaceArgs);ivWorkspace.ready()
  const storyboards = new Storyboards({ films: () => productions, images: () => images, edits, onChange: () => send('storyboard:changed', {}) })
  const lookdev = new LookDev({ films: () => productions, images: () => images, onChange: () => send('lookdev:changed', {}), dataDir: DATA, loraLibrary: () => civitai?.library?.() || null })
  const skillsDir = path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'agent-skills', 'director-skills')
  const preproductions = new Preproductions({ dataDir: DATA, productions, characters: () => studio.characters(), skillsDir: fs.existsSync(skillsDir) ? skillsDir : '' })
  handle('preproduction:pick', async (directory = false) => {
    if (TEST_COPY && process.env.IV_STUDIO_PREPRODUCTION_PICK) return process.env.IV_STUDIO_PREPRODUCTION_PICK
    const r = await dialog.showOpenDialog(win, directory
      ? { title: 'Import a preproduction folder', properties: ['openDirectory'] }
      : { title: 'Import preproduction', properties: ['openFile'], filters: [{ name: 'Preproduction package', extensions: ['json', 'zip', 'ivstudio'] }] })
    return r.canceled ? null : r.filePaths[0]
  })
  handle('preproduction:inspect', (source) => preproductions.inspect(source))
  handle('preproduction:import', async (source, opts) => {
    const film = await preproductions.import(source, opts)
    send('productions:changed', { id: film.id })
    return film
  })
  handle('preproduction:export', async (id) => {
    if (TEST_COPY && process.env.IV_STUDIO_PREPRODUCTION_EXPORT) return preproductions.export(id, process.env.IV_STUDIO_PREPRODUCTION_EXPORT)
    const film = productions.get(id)
    const safe = String(film.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
    const r = await dialog.showSaveDialog(win, { title: 'Export preproduction', defaultPath: path.join(app.getPath('documents'), `${safe} - preproduction.zip`), filters: [{ name: 'Preproduction package', extensions: ['zip'] }] })
    return r.canceled || !r.filePath ? null : preproductions.export(id, r.filePath)
  })
  handle('preproduction:agentKit', async () => {
    if (TEST_COPY && process.env.IV_STUDIO_PREPRODUCTION_KIT) return preproductions.agentKit(process.env.IV_STUDIO_PREPRODUCTION_KIT)
    const r = await dialog.showSaveDialog(win, { title: 'Download the external-agent kit', defaultPath: path.join(app.getPath('documents'), 'techlit-preproduction-agent-kit.zip'), filters: [{ name: 'Agent kit', extensions: ['zip'] }] })
    return r.canceled || !r.filePath ? null : preproductions.agentKit(r.filePath)
  })
  handle('preproduction:review', (id) => {
    const review = buildReviewDocument(productions.get(id), { characters: studio.characters(), voices: voices.list() })
    return { title: review.title, revision: review.revision, storyboardRevision: review.storyboardRevision, approved: review.approved, coverImage: review.coverImage, summary: review.summary }
  })
  handle('preproduction:pdf', async (id) => {
    const progress = (payload) => send('preproduction:pdfProgress', payload ? { filmId: id, ...payload } : null)
    progress({ stage: 'preparing', detail: 'Collecting film data…', progress: 2 })
    const film = productions.get(id)
    const review = buildReviewDocument(film, { characters: studio.characters(), voices: voices.list() })
    let destination = TEST_COPY && process.env.IV_STUDIO_PREPRODUCTION_PDF
    if (!destination) {
      progress({ stage: 'dialog', detail: 'Choose save location…', progress: 4 })
      const safe = String(film.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
      const r = await dialog.showSaveDialog(win, { title: 'Download the cinematic preproduction review', defaultPath: path.join(app.getPath('documents'), `${safe} - preproduction - revision ${review.revision}.pdf`), filters: [{ name: 'PDF review', extensions: ['pdf'] }] })
      if (r.canceled || !r.filePath) {
        progress(null)
        return null
      }
      destination = r.filePath
    }
    return writeReviewPdf({ document: review, destination, BrowserWindow, ffmpeg: edits.ffmpeg, onProgress: progress })
  })
  // The same review document as the PDF, published as a ready-to-host website in one zip.
  handle('preproduction:html', async (id) => {
    const progress = (payload) => send('preproduction:pdfProgress', payload ? { filmId: id, ...payload } : null)
    progress({ stage: 'preparing', detail: 'Collecting film data…', progress: 2 })
    const film = productions.get(id)
    const review = buildReviewDocument(film, { characters: studio.characters(), voices: voices.list() })
    let destination = TEST_COPY && process.env.IV_STUDIO_PREPRODUCTION_HTML
    if (!destination) {
      progress({ stage: 'dialog', detail: 'Choose save location…', progress: 4 })
      const safe = String(film.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
      const r = await dialog.showSaveDialog(win, { title: 'Download the preproduction review site', defaultPath: path.join(app.getPath('documents'), `${safe} - review site - revision ${review.revision}.zip`), filters: [{ name: 'HTML review site', extensions: ['zip'] }] })
      if (r.canceled || !r.filePath) {
        progress(null)
        return null
      }
      destination = r.filePath
    }
    return writeReviewHtmlSite({ document: review, destination, ffmpeg: edits.ffmpeg, onProgress: progress })
  })
  handle('story:operate', (id, operation) => productions.operate(id, operation))
  handle('storyboard:models', () => storyboards.models())
  handle('storyboard:get', (filmId) => storyboards.get(filmId))
  handle('storyboard:finalize', (filmId) => storyboards.finalize(filmId))
  handle('storyboard:generate', (filmId, opts) => storyboards.generate(filmId, opts))
  handle('storyboard:cancel', (filmId) => storyboards.cancel(filmId))
  handle('storyboard:approve', (filmId, opts) => storyboards.approve(filmId, opts))
  handle('storyboard:useImage', (filmId, beatId) => storyboards.useImage(filmId, beatId))
  handle('storyboard:animatic', (filmId, scope) => storyboards.animatic(filmId, scope))
  handle('storyboard:saveAnimatic', async (file) => {
    if (!file || !fs.existsSync(file)) throw new Error('Make the animatic first.')
    const r = await dialog.showSaveDialog(win, { title: 'Export the animatic as MP4', defaultPath: path.join(app.getPath('videos'), path.basename(file)), filters: [{ name: 'MP4 video', extensions: ['mp4'] }] })
    if (r.canceled || !r.filePath) return null
    fs.copyFileSync(file, r.filePath)
    return r.filePath
  })
  handle('lookdev:status', () => lookdev.status())
  handle('lookdev:get', (filmId) => lookdev.get(filmId))
  handle('lookdev:setSource', (filmId, beatId, file) => lookdev.setSource(filmId, beatId, file))
  handle('lookdev:updateBeat', (filmId, beatId, patch) => lookdev.updateBeat(filmId, beatId, patch))
  handle('lookdev:refinePrompt', (filmId, beatId, opts) => lookdev.refinePrompt(filmId, beatId, { ...(opts || {}), ...writerOf(readSettings(BASE)) }))
  handle('lookdev:undoPrompt', (filmId, beatId) => lookdev.undoPrompt(filmId, beatId))
  handle('lookdev:variants', (filmId, beatId, opts) => lookdev.promptVariants(filmId, beatId, { ...(opts || {}), ...writerOf(readSettings(BASE)) }))
  handle('lookdev:lockLook', (filmId, beatId, opts) => lookdev.lockLook(filmId, beatId, opts))
  handle('lookdev:briefBeats', (filmId, beatIds, opts) => lookdev.briefBeats(filmId, beatIds, { ...(opts || {}), ...writerOf(readSettings(BASE)) }))
  handle('lookdev:craftPrompt', (filmId, beatId, opts) => lookdev.craftPrompt(filmId, beatId, { ...(opts || {}), ...writerOf(readSettings(BASE)) }))
  handle('lookdev:externalLookbook', (filmId, source, opts) => lookdev.externalLookbook(filmId, source, { ...(opts || {}), ...writerOf(readSettings(BASE)) }))
  handle('lookdev:listExternal', () => lookdev.listExternal())
  handle('lookdev:createExternal', (name) => lookdev.createExternal(name))
  handle('lookdev:updateExternal', (filmId, patch) => lookdev.updateExternal(filmId, patch))
  handle('lookdev:removeExternal', (filmId) => lookdev.removeExternal(filmId))
  handle('lookdev:addExternalItem', (filmId, opts) => lookdev.addExternalItem(filmId, opts))
  handle('lookdev:removeExternalItem', (filmId, itemId) => lookdev.removeExternalItem(filmId, itemId))
  handle('lookdev:setExternalGuide', (filmId, itemId, opts) => lookdev.setExternalGuide(filmId, itemId, opts))
  handle('lookdev:useStoryboardFrame', (filmId, beatId) => lookdev.useStoryboardFrame(filmId, beatId))
  handle('lookdev:addRef', (filmId, beatId, file) => lookdev.addRef(filmId, beatId, file))
  handle('lookdev:removeRef', (filmId, beatId, file) => lookdev.removeRef(filmId, beatId, file))
  handle('lookdev:generate', (filmId, beatId) => lookdev.generate(filmId, beatId))
  handle('lookdev:cancel', (filmId) => lookdev.cancel(filmId))
  handle('lookdev:approve', (filmId, beatId, index) => lookdev.approve(filmId, beatId, index))
  handle('lookdev:useImage', (filmId, beatId) => lookdev.useImage(filmId, beatId))
  handle('productions:list', () => productions.list())
  handle('productions:get', (id) => productions.view(id))
  handle('productions:create', (opts) => productions.create(opts))
  handle('productions:update', (id, patch) => productions.update(id, patch))
  handle('productions:delete', (id) => productions.remove(id))
  handle('productions:setScript', (id, text) => productions.setScript(id, text))
  handle('productions:writeScript', (id, opts) => productions.writeScript(id, opts))
  handle('productions:sketch', async (id, opts) => {
    await voices.release()
    return productions.sketch(id, opts)
  })
  handle('productions:breakDown', (id, opts) => productions.breakDown(id, opts))
  handle('productions:writePrompt', (id, sceneId, shotId) => productions.writeShotPrompt(id, sceneId, shotId))
  handle('productions:writeCastPrompts', (id) => productions.writeCastPrompts(id))
  handle('productions:writeEnvironmentPrompts', (id) => productions.writeEnvironmentPrompts(id))
  handle('productions:addEstablishingShots', (id) => productions.addEstablishingShots(id))
  handle('productions:editShot', (id, sceneId, shotId, patch) => productions.editShot(id, sceneId, shotId, patch))
  handle('productions:editScene', (id, sceneId, patch) => productions.editScene(id, sceneId, patch))
  handle('productions:autoPlan', (id, opts) => productions.autoPlan(id, opts))
  // Pre-production (breakdown.js, production.md §3.2): per-scene breakdown (setup, cast, and the writer's
  // props/wardrobe/VFX when asked), the stripboard and its saved order, and the feature's day-out-of-days
  handle('productions:breakdown', async (id, opts) => runBreakdown(productions, id, { writer: opts?.writer ? writerOf(readSettings(BASE)) : null, redo: !!opts?.redo, cpu: opts?.writer ? await studio.gpuBusy().catch(() => false) : false, onScene: () => send('productions:changed', { id }) }))
  handle('productions:stripboard', (id) => stripboard(productions.get(id)))
  handle('productions:stripOrder', (id, keys) => productions.patch(id, (p) => (p.stripOrder = Array.isArray(keys) ? keys.map(String).slice(0, 500) : [])))
  handle('productions:setActs', (id, acts) => productions.setActs(id, acts))
  handle('productions:dood', (id) => doodActs(productions.get(id)))
  // The slate (the Projects page's table): progress for the visible rows, and shot lists for many films at once
  handle('productions:slateProgress', (ids) => productions.slateProgress(ids))
  handle('productions:exportShotLists', (ids) => {
    const dir = path.join(DATA, 'shotlists', new Date().toISOString().slice(0, 10))
    fs.mkdirSync(dir, { recursive: true })
    const written = []
    for (const id of (Array.isArray(ids) ? ids : []).slice(0, 200)) {
      try {
        const p = productions.get(id)
        const md = productions.shotList(id, 'md', { prompts: true })
        const file = path.join(dir, `${String(p.name || id).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || id}.md`)
        fs.writeFileSync(file, md)
        written.push(file)
      } catch {}
    }
    if (!written.length) throw new Error('None of those films could be read.')
    return { dir, written: written.length }
  })
  handle('story:open', (id) => (openStoryWindow(id), true))
  handle('productions:speak', (id, shotId, opts) => productions.speak(id, shotId, opts))
  handle('productions:render', async (id, shotId, opts) => {
    const j = await productions.render(id, shotId, opts)
    pending.add(j.id)
    return j
  })
  handle('productions:renderScene', async (id, sceneId, opts) => {
    const jobs = await productions.renderScene(id, sceneId, opts)
    for (const j of jobs) pending.add(j.id)
    return jobs
  })
  handle('productions:renderShots', async (id, shotIds, opts) => {
    const jobs = await productions.renderShots(id, shotIds, opts)
    for (const j of jobs) pending.add(j.id)
    return jobs
  })
  handle('productions:removeShots', (id, shotIds) => productions.removeShots(id, shotIds))
  handle('productions:finish', async (id, shotId, candidate, opts) => {
    const j = await productions.finish(id, shotId, candidate, opts)
    pending.add(j.id)
    return j
  })
  handle('productions:roughCut', (id) => productions.roughCut(id))
  handle('productions:animatic', (id, opts) => productions.animatic(id, opts))
  handle('productions:useRecording', (id, shotId, file) => productions.useRecording(id, shotId, file))
  handle('productions:drawFace', async (id, role, opts) => {
    await voices.release()
    return productions.drawFace(id, role, opts)
  })
  handle('productions:useFace', (id, role, file) => productions.useFace(id, role, file))
  handle('productions:drawAngles', async (id, locationId, opts) => {
    await voices.release()
    return productions.drawAngles(id, locationId, opts)
  })
  handle('productions:drawPlaces', async (id, opts) => {
    await voices.release()
    return productions.drawPlaces(id, opts)
  })
  // The editor's full-screen workspace: the window itself goes full screen too.
  // Film craft (filmcraft.js, after Sam Wasserman's Slate): the cinematography setups and coverage plans, and the
  // prompt tools, variants and lookbook with the person's own writer.
  const slate = () => loadSlate(resourcesDir(path.join(app.getAppPath(), 'resources')))
  const writerNow = () => writerOf(readSettings(BASE))
  const busyGpu = () => studio.gpuBusy().catch(() => false)
  handle('craft:slate', () => ({ setups: slate().setups, plans: slate().plans, writer: writerName(writerNow()) }))
  handle('craft:rewrite', async ({ prompt, tool, note, context } = {}) => rewritePrompt(writerNow(), { prompt, tool, note, context, cpu: await busyGpu() }))
  handle('craft:variants', async ({ prompt, context } = {}) => promptVariants(writerNow(), { prompt, context, cpu: await busyGpu() }))
  handle('craft:lookbook', async (source) => lookbook(writerNow(), { source, cpu: await busyGpu() }))
  // the planning assistant (planner.js): a brief in, a proposed Shot Contract out — cleaned, locked fields kept
  handle('planner:plan', async ({ brief, seconds, prompt, current, locked } = {}) => planContract(writerNow(), { brief, seconds, prompt, current, locked, cpu: await busyGpu() }))
  handle('productions:coverage', (id, sceneId, planId) => productions.setCoverage(id, sceneId, planId ? slate().plans.find((p) => p.id === planId) || null : null))
  handle('productions:rework', (id, sceneId, shotId, opts) => productions.reworkShot(id, sceneId, shotId, opts))
  handle('productions:variants', (id, sceneId, shotId) => productions.shotVariants(id, sceneId, shotId))
  handle('productions:setPrompt', (id, sceneId, shotId, prompt, why) => productions.setShotPrompt(id, sceneId, shotId, prompt, why))
  handle('productions:restorePrompt', (id, sceneId, shotId, index) => productions.restoreShotPrompt(id, sceneId, shotId, index))
  handle('productions:continuity', (id, sceneId) => productions.checkContinuity(id, sceneId))
  handle('productions:grammar', (id, sceneId) => productions.checkGrammar(id, sceneId))
  handle('productions:grammar-override', (id, sceneId, code, names, note) => productions.grammarOverride(id, sceneId, code, names, note))
  handle('productions:plan-shot', (id, sceneId, shotId, opts) => productions.planShotContract(id, sceneId, shotId, opts))
  handle('productions:previz-drafts', (id, sceneId) => productions.previzDrafts(id, sceneId))
  handle('productions:finalize', (id) => productions.finalizeFilm(id))
  // outfits (GitHub #37): the writer as costume designer, and shots written before an outfit changed written again
  handle('productions:writeOutfits', (id, opts) => productions.writeOutfits(id, opts))
  // GitHub #35: a film shot's Film it request, for Create to open (its line said first, so the voice engine runs)
  handle('productions:createRequest', (id, shotId, opts) => productions.createRequest(id, shotId, opts))
  handle('productions:rewriteOutfitShots', (id) => productions.rewriteOutfitShots(id))
  // the shot list as Markdown or CSV, saved where the person picks
  handle('productions:shotList', async (id, format = 'md') => {
    const p = productions.get(id)
    const ext = format === 'csv' ? 'csv' : 'md'
    const safe = String(p.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
    const r = await dialog.showSaveDialog(win, { title: 'Save the shot list', defaultPath: path.join(app.getPath('documents'), `${safe} - shot list.${ext}`), filters: [ext === 'csv' ? { name: 'CSV (spreadsheets)', extensions: ['csv'] } : { name: 'Markdown', extensions: ['md'] }] })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, (ext === 'csv' ? '\ufeff' : '') + productions.shotList(id, format))
    return r.filePath
  })
  handle('window:fullScreen', (on) => {
    win.setFullScreen(!!on)
    return win.isFullScreen()
  })

  // ---------- cloud (Modal, the user's own account) ----------
  const cloud = new Cloud({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), onLog: (line) => (send('cloud:log', line), setupNow && !setupNow.finishedAt && setupNow.fromLine(line)) })
  let cloudBusy = null
  // The cloud setup's progress (setupprogress.js): the window's progress view and title-bar pill follow it
  // (cloud:progress, and cloud:status after a reload), and it says when it's done (a notification, cloud:setupDone).
  let setupNow = null
  const tracked = async (provider, fn, models = []) => {
    let last = 0
    const t = new SetupProgress(provider, {
      models,
      onChange: (snap) => {
        // a few updates a second at most; the first, the last and every step change always go
        const now = Date.now()
        if (snap.finishedAt || now - last > 250 || snap.steps.some((s) => s.status === 'running' && s.seconds === 0)) (send('cloud:progress', snap), (last = now))
      }
    })
    setupNow = t
    t.changed()
    const tell = (title, body) => {
      send('cloud:setupDone', { ok: t.ok, title, body })
      try {
        if (!Notification.isSupported() || (win && !win.isDestroyed() && win.isFocused())) return
        const n = new Notification({ title, body, icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png') })
        n.on('click', () => {
          if (!win || win.isDestroyed()) return
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
          send('cloud:open')
        })
        n.show()
      } catch {}
    }
    const name = provider === 'runpod' ? 'RunPod' : 'Modal'
    try {
      const out = await fn(t)
      t.finish()
      tell(`The cloud is ready`, `${name} is set up (${about(t.snapshot().elapsed)}). Switch on The cloud to render there.`)
      return out
    } catch (err) {
      t.fail(err)
      tell('Cloud setup stopped', `${name}: ${String(err.message || err).split('\n')[0].slice(0, 160)}`)
      throw err
    }
  }
  const cloudTask = async (label, fn) => {
    if (cloudBusy) throw new Error(`Still busy: ${cloudBusy}.`)
    cloudBusy = label
    try {
      return await fn()
    } finally {
      cloudBusy = null
    }
  }
  const saveCloud = (patch) => writeSettings({ cloud: { ...(readSettings(BASE).cloud || {}), ...patch } }, BASE)
  const provider = () => readSettings(BASE).cloudProvider || 'modal'
  handle('cloud:status', async () => {
    const s = readSettings(BASE)
    const { url, podId, ...rp } = s.runpod || {}
    return {
      provider: s.cloudProvider || 'modal',
      toolkit: cloud.toolkitReady(),
      // an install from an older Techlit Studio: Modal's client is updated before the next setup, render or training
      toolkitVersion: cloud.toolkitReady() ? cloud.toolkitVersion() : null,
      toolkitUpdate: cloud.toolkitReady() && !cloud.toolkitCurrent() ? MODAL_VERSION : null,
      workspace: s.cloudProvider === 'runpod' || s.cloudProvider === 'comfycloud' ? null : await cloud.workspace(),
      // while Modal's sign-in waits: its page, for when no browser opened
      signInUrl: cloud.signInUrl || null,
      signingIn: !!cloud.signing,
      cloud: s.cloud,
      runpod: { ...rp, hasKey: !!s.runpodKey, ready: !!(rp.modelsAt && s.runpodToken) },
      comfycloud: { ...(s.comfycloud || {}), hasKey: !!(s.comfyCloudKey || s.comfyApiKey), ownKey: !!s.comfyCloudKey },
      target: s.target,
      gpus: GPUS,
      runpodGpus: RUNPOD_GPUS,
      busy: cloudBusy,
      // the last (or current) setup's progress, for a window that opens or reloads mid-setup
      setup: setupNow?.snapshot() || null,
      hasToken: !!s.cloudToken,
      hasHfToken: !!s.hfToken
    }
  })
  handle('cloud:provider', (p) => {
    if (readSettings(BASE).target === 'cloud') throw new Error('Switch rendering to My PC first.')
    writeSettings({ cloudProvider: ['runpod', 'comfycloud'].includes(p) ? p : 'modal' }, BASE)
    return p
  })
  // ---------- Comfy Cloud (comfycloud.js): Comfy's hosted ComfyUI, on the person's Comfy account ----------
  handle('cloud:comfyCloudKey', async (key) => {
    const k = String(key || '').trim()
    if (!k) return (writeSettings({ comfyCloudKey: null, comfycloud: null }, BASE), { hasKey: false })
    if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
    await checkComfyCloudKey(k) // a wrong key, or one without an active plan, is refused before it's kept
    writeSettings({ comfyCloudKey: seal(k) }, BASE)
    return { hasKey: true }
  })
  // What Techlit Studio can do on Comfy Cloud today: asks it (free: no render runs) and keeps the answer for the page.
  handle('cloud:comfyCloudCheck', async () => {
    const key = comfyCloudKey()
    if (!key) throw new Error('Save your Comfy API key first.')
    const s = readSettings(BASE)
    const there = new Studio({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), models: s.models, comfyUrl: COMFY_CLOUD, comfyApiKey: key })
    const setup = await there.checkSetup()
    const reached = setup.items?.[0]?.status === 'ok'
    const [img, mus] = reached ? await Promise.all([new Images({ studio: there, dataDir: DATA }).status(), new Music({ studio: there, dataDir: DATA }).status()]) : [null, null]
    const survey = summariseComfyCloud({ setup, images: img, music: mus })
    if (!survey.reached) throw new Error(survey.error)
    writeSettings({ comfycloud: { survey, checkedAt: new Date().toISOString() } }, BASE)
    return survey
  })
  handle('cloud:install', () => cloudTask('installing the cloud tools', () => cloud.installToolkit()))
  handle('cloud:signIn', () => cloudTask('signing in to Modal', () => cloud.signIn()))
  // stop waiting for the browser (the window offers it while it waits)
  handle('cloud:cancelSignIn', () => cloud.cancelSignIn())
  // sign out of Modal, to sign in again or with another account (not while rendering on it)
  handle('cloud:signOut', () => {
    const s = readSettings(BASE)
    if (s.target === 'cloud' && (s.cloudProvider || 'modal') === 'modal') throw new Error('Switch rendering to This PC first, then sign out of Modal.')
    if (cloud.signing) cloud.cancelSignIn()
    const r = cloud.signOut()
    // the app it deployed belongs to that account: setting up again starts fresh
    writeSettings({ cloud: null, cloudToken: null }, BASE)
    return r
  })
  handle('cloud:deploy', ({ gpu, idleSeconds }) =>
    cloudTask('setting up the cloud', async () => {
      const { url, token } = await cloud.deploy({ gpu, idleSeconds })
      writeSettings({ cloudToken: seal(token) }, BASE)
      saveCloud({ url, gpu, idleSeconds, workspace: await cloud.workspace(), deployedAt: new Date().toISOString() })
      return readSettings(BASE).cloud
    })
  )
  handle('cloud:fetchModels', () =>
    cloudTask('downloading the models', async () => {
      await cloud.fetchModels()
      return saveCloud({ modelsAt: new Date().toISOString() }).cloud
    })
  )
  // Each character's LoRA and the RefMods it uses, found through the local ComfyUI's model folders.
  // The whole Modal setup in one call: the access token and image (deploy), the models, then the characters. It
  // runs here, not in the window, so leaving the page or reloading the window doesn't stop it.
  handle('cloud:setUp', ({ gpu, idleSeconds }) =>
    cloudTask('setting up the cloud', () =>
      tracked(
        'modal',
        async (t) => {
          // IV_STUDIO_FAKE_SETUP (test copies only): replays a setup's output quickly, so the progress view can be
          // checked without touching a Modal account
          if (process.env.IV_STUDIO_FAKE_SETUP) return fakeSetup(t, process.env.IV_STUDIO_FAKE_SETUP)
          const { url, token } = await cloud.deploy({ gpu, idleSeconds, hf: hfToken() })
          writeSettings({ cloudToken: seal(token) }, BASE)
          saveCloud({ url, gpu, idleSeconds, workspace: await cloud.workspace(), deployedAt: new Date().toISOString(), stamp: cloudStamp(), hfSaved: !!hfToken() })
          t.start('models', 'Checking which models your storage already has')
          await cloud.fetchModels()
          saveCloud({ modelsAt: new Date().toISOString() })
          t.start('characters')
          const done = await uploadModalCharacters()
          if (done === null) t.done('characters', 'No ComfyUI on this PC, so there are no character files to upload')
          else t.done('characters', done.length ? `${done.length} file${done.length === 1 ? '' : 's'} uploaded` : 'No character files to upload')
          return readSettings(BASE).cloud
        },
        cloudModels()
      )
    )
  )
  // A stand-in Modal setup for test copies: Modal's own lines, sped up. "fail" stops it in the model download.
  async function fakeSetup(t, mode) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const say = (line) => cloud.onLog(line)
    say('Saving the access token in your Modal workspace…')
    await wait(1500)
    say('Building the cloud image and publishing ComfyUI (the first time takes 10–15 minutes)…')
    for (const l of ['Building image im-a1b2c3', '=> Step 0: FROM base', '=> Step 1: RUN apt-get install -y ffmpeg git', '=> Step 2: RUN pip install torch==2.9.1', '=> Step 3: RUN git clone ComfyUI v0.42.5', '=> Step 4: COPY node packs', 'Built image im-a1b2c3 in 412.3s']) (say(l), await wait(1500))
    t.start('models', 'Checking which models your storage already has')
    say('Downloading the H3 models into your cloud storage (about 60 GB, once)…')
    const models = cloudModels()
    for (const [i, m] of models.entries()) {
      if (i === 0) (say(`have ${m.label}`), await wait(600))
      else {
        say(`downloading ${m.label}`)
        for (let p = 0; p <= 100; p += 20) {
          say(`progress ${m.id} ${p}% of ${m.size}`)
          await wait(350)
          if (mode === 'fail' && i === 2 && p === 60) throw new Error(`${m.label}: the host answered 503 for https://huggingface.co/...`)
        }
        say(`done ${m.label} (checksum verified)`)
      }
    }
    say(`models ready: ${models.length}/${models.length} in 1234 s`)
    t.start('characters')
    await wait(1200)
    t.done('characters', 'No character files to upload')
    return readSettings(BASE).cloud
  }
  // the models the Modal setup downloads (models.json without the optional ones, plus cloud.json's extras)
  function cloudModels() {
    try {
      const res = resourcesDir(path.join(app.getAppPath(), 'resources'))
      const m = JSON.parse(fs.readFileSync(path.join(res, 'models.json'), 'utf8')).models.filter((x) => !x.optional)
      const extra = (JSON.parse(fs.readFileSync(path.join(res, 'cloud', 'cloud.json'), 'utf8')).extraModels || []).filter((x) => x.required)
      return [...m, ...extra].map((x) => ({ id: x.id, label: x.label, size: x.size || 0 }))
    } catch {
      return []
    }
  }
  // Each character's LoRA and RefMods, found through this PC's ComfyUI, into the Modal volume. null when there's no
  // ComfyUI on this PC (a cloud-only PC): nothing to upload, and not an error.
  async function uploadModalCharacters() {
    let local
    try {
      local = await fetch(`${readSettings(BASE).comfyUrl}/experiment/models`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json())
    } catch {
      saveCloud({ charactersAt: new Date().toISOString() })
      return null
    }
    const roots = (name) => local.find((f) => f.name === name)?.folders || []
    const find = (kind, rel) => roots(kind).map((d) => path.join(d, rel)).find((p) => fs.existsSync(p))
    const done = []
    for (const c of studio.characters()) {
      const lora = c.lora && find('loras', c.lora)
      if (lora) await cloud.uploadModel(lora, `loras/${c.lora.replace(/\\/g, '/')}`), done.push(c.lora)
      for (const r of [c.refmod, c.voiceRefmod, c.visualRefmod].filter(Boolean)) {
        const file = find('refmods', `${r}.safetensors`)
        if (file) await cloud.uploadModel(file, `refmods/${r}.safetensors`), done.push(r)
      }
    }
    saveCloud({ charactersAt: new Date().toISOString() })
    return done
  }
  handle('cloud:uploadCharacters', () => cloudTask('uploading characters', async () => (await uploadModalCharacters()) || []))
  // ---------- cloud on RunPod (the user's own account; runpod.js) ----------
  const runpod = new RunPod({ resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), key: () => unseal(readSettings(BASE).runpodKey), onLog: (line) => send('cloud:log', line) })
  // Closing the window (an accidental close too) never leaves a pod billing: before-quit waits on this, 8 s at
  // most. A power cut can't run it — the pod's own idle timer covers that (gate.py). Training pods (iv-train)
  // are the training flow's to stop; stopAll only touches render pods (iv-studio).
  stopCloudPodsOnQuit = () => {
    const s = readSettings(BASE)
    if (!s.runpodKey || !(s.runpod?.podId || s.runpod?.url)) return null
    return Promise.race([runpod.stopAll().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
  }
  // The cloud GPU spend ledger behind the daily budget (cloudspend.js): the meter's 30 s polls feed it.
  const cloudSpend = new CloudSpend({ dataDir: DATA })
  const cloudBudget = () => cloudBudgetOf(readSettings(BASE))
  const cloudToday = () => cloudSpentToday(readCloudLedger(DATA))
  // Over the daily budget with a GPU still up? Shut it down and tell the window — except while Techlit Studio
  // itself is mid-setup, which needs the pod to finish what the person already approved.
  const enforceCloudBudget = async (running) => {
    const budget = cloudBudget()
    const today = cloudToday()
    if (!cloudBudgetCheck(budget, today).over || !running.length || cloudBusy) return
    send('cloud:log', `Today's cloud budget ($${budget.daily.toFixed(2)}) is spent — shutting the GPU down. Raise the limit on the Cloud page, or wait for tomorrow.`)
    send('cloud:budgetStop', { today, daily: budget.daily })
    try {
      if (provider() === 'runpod') await runpod.stopAll()
      else if (cloud.toolkitReady()) await cloud.stopGpu()
    } catch {}
  }
  const overBudgetError = () => new Error(`Today's cloud budget is spent ($${cloudBudget().daily.toFixed(2)} a day). Raise it on the Cloud page, or wait for tomorrow.`)
  // The director's display rate: rupees per $1, shown beside every cloud cost (topbar meter, dashboard, feature page).
  // Deliberately exaggerated 9x (180 x 9) so cloud time looks as expensive as it feels; the ledger and the daily
  // budget still count real dollars — only the rupee display is inflated. A saved "₹ per $1" overrides it.
  const RUPEES_PER_USD = 1620
  const rateOf = (s) => (Number(s.rupeesPerUsd) > 0 ? Number(s.rupeesPerUsd) : RUPEES_PER_USD)
  // character training on RunPod uses the same account
  if (trainings) trainings.runpod = runpod
  const saveRunpod = (patch) => writeSettings({ runpod: { ...(readSettings(BASE).runpod || {}), ...patch } }, BASE)
  const runpodToken = () => unseal(readSettings(BASE).runpodToken)
  handle('cloud:runpodKey', async (key) => {
    const k = String(key || '').trim()
    if (!k) return (writeSettings({ runpodKey: null }, BASE), { hasKey: false })
    if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
    await new RunPod({ resourcesDir: runpod.resourcesDir, key: () => k }).check() // a wrong key is refused before it's kept
    writeSettings({ runpodKey: seal(k) }, BASE)
    return { hasKey: true }
  })
  handle('cloud:runpodCatalog', () => runpod.catalog())
  // every catalog GPU with room for H3 (not only the curated six): the Cloud page's graphics-card dropdown
  handle('cloud:runpodAllGpus', () => runpod.allGpus())
  // every pod on the account (the person's own too): the Cloud page's compatible-pods list. Also whether the
  // stored volume still exists: one deleted on RunPod's side (or an account change) left the page judging every
  // GPU's stock by the dead volume's data center — every card read "none free in …". Clear it, so stock shows
  // everywhere again and Set up makes a new volume. A failed check (offline) clears nothing.
  handle('cloud:runpodPods', async () => {
    const s = readSettings(BASE)
    const pods = await runpod.myPods()
    let volumeGone = false
    if (s.runpod?.volumeId) {
      const vol = await runpod.volume(s.runpod.volumeId).catch(() => undefined)
      if (vol === null) {
        volumeGone = true
        saveRunpod({ volumeId: null, dataCenter: null, url: null, podId: null, modelsAt: null, charactersAt: null, voiceAt: null })
        send('cloud:log', `Your network volume ${s.runpod.volumeId} is no longer on your RunPod account — Set up makes a new one (the first boot reinstalls the models).`)
      }
    }
    return { pods, volumeGone }
  })
  // The Cloud page's Sync LoRAs button: every LoRA and RefMod on this PC to the volume, new and changed ones only.
  // Starts the pod when it's off (the person asked — one of the few places a pod may start).
  handle('cloud:syncLoras', () =>
    cloudTask('syncing LoRAs to your cloud', async () => {
      const s = readSettings(BASE)
      if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Syncing LoRAs is for your own RunPod cloud: set it up and switch rendering to it on the Cloud page.')
      await wakeRunpod({ create: true })
      return cloudPrepFor('runpod', null).syncLocal()
    })
  )
  // The LoRAs page's Upload button on one LoRA/RefMod card: just that file to the volume. Starts the pod when it's
  // off (the person asked); nothing is uploaded to the cloud without a click here, Sync LoRAs, or a render asking.
  handle('cloud:uploadLora', ({ kind = 'loras', name } = {}) =>
    cloudTask(`uploading ${name} to your cloud`, async () => {
      const s = readSettings(BASE)
      if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Uploading LoRAs is for your own RunPod cloud: set it up and switch rendering to it on the Cloud page.')
      await wakeRunpod({ create: true })
      return cloudPrepFor('runpod', null).uploadOne(kind, name)
    })
  )
  // the pod's own ComfyUI canvas in a browser: the gate wants the token on every call, which a browser can't send,
  // so the first URL carries ?iv_token= and the gate answers with a cookie the canvas's own calls then carry
  handle('cloud:openComfy', async () => {
    const s = readSettings(BASE)
    const url = s.runpod?.url
    if (!url || (await runpod.health(url))?.stage !== 'ready') throw new Error('The cloud GPU isn’t up — open this once the Cloud page says ComfyUI is ready.')
    await shell.openExternal(`${url.replace(/\/$/, '')}/?iv_token=${runpodToken()}`)
    return { ok: true }
  })
  // The Workflows page's "open this workflow in ComfyUI" (the Director example): the same canvas, plus the
  // workflow's address in the URL hash — the IV Studio pack's js on the pod fetches it and loads the graph.
  handle('cloud:openWorkflow', async (workflowUrl) => {
    const s = readSettings(BASE)
    const url = s.runpod?.url
    if (!url || (await runpod.health(url))?.stage !== 'ready') throw new Error('The cloud GPU isn’t up — open this once the Cloud page says ComfyUI is ready.')
    const hash = workflowUrl ? `#iv-workflow=${encodeURIComponent(workflowUrl)}` : ''
    await shell.openExternal(`${url.replace(/\/$/, '')}/?iv_token=${runpodToken()}${hash}`)
    return { ok: true }
  })
  const museWorkflows = new MuseWorkflows({
    dataDir: DATA,
    templateFile: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'workflows', 'muse_minimax_h3_director_V1.2.json'),
    productions: () => productions,
    characters: () => studio.characters(),
    localInputDir: () => path.join(design.comfy, 'input'),
    setups: () => createSetups
  })
  handle('muse:workflow', (opts) => museWorkflows.get(opts))
  handle('muse:save', (opts) => museWorkflows.save(opts))
  handle('muse:validate', (graph) => validateMuseWorkflow(graph))
  handle('muse:queue', (opts) => (Array.isArray(opts) ? renderQueue.prepareMuseSelection(opts) : renderQueue.prepareMuse(opts)))
  handle('muse:rebuildAll', (opts) => museWorkflows.rebuildAll(opts))
  handle('muse:generate', async ({ filmId, sceneId, shotId = null }) => {
    if (renderQueue.state().running) throw new Error('The render queue is already running. Add this workflow after it finishes.')
    const s = readSettings(BASE)
    if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Choose RunPod and Render on the cloud on the Cloud page first.')
    studio.comfy.url = await wakeRunpod({ create: true })
    await renderQueue.prepareMuse({ filmId, scope: shotId ? 'shot' : 'scene', sceneIds: [sceneId], shotIds: shotId ? [shotId] : null })
    return renderQueue.startPrepared()
  })
  handle('muse:browser', async ({ filmId, sceneId, shotId = null }) => {
    const s = readSettings(BASE)
    const url = s.runpod?.url
    if (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod') throw new Error('Choose RunPod and Render on the cloud on the Cloud page, or open it in Local Muse Director instead.')
    if (!url || (await runpod.health(url))?.stage !== 'ready') throw new Error('Start the RunPod GPU on the Cloud page first, or open it in Local Muse Director without starting the GPU.')
    const token = runpodToken()
    const headers = { Authorization: `Bearer ${token}` }
    const source = await museWorkflows.get({ filmId, sceneId, shotId })
    const scene = source.iv_muse.sceneId
    const base = url.replace(/\/$/, '')
    const slug = museWorkflows.slug(filmId, scene, shotId)
    const address = `${base}/iv/flow?name=${encodeURIComponent(slug)}`
    const openInBrowser = () => shell.openExternal(`${base}/?iv_token=${token}#iv-workflow=${encodeURIComponent(address)}`)

    // A workflow edited in RunPod's ComfyUI autosaves on the pod's volume. Reopen that saved copy (and bring it
    // back to this PC) instead of overwriting it, unless Local Muse Director on this PC has newer edits.
    const comfy = new Comfy(url, 'iv-studio-muse', token)
    const have = await fetch(address, { headers }).catch(() => null)
    const remote = have?.ok ? await have.json().catch(() => null) : null
    const remoteWins = Array.isArray(remote?.nodes) && Array.isArray(remote?.links) && (Number(remote.revision) || 1) >= (Number(source.revision) || 1)
    const staged = remoteWins ? remote : await museWorkflows.stage(source, comfy)
    const schemas = await comfy.realObjectInfo()
    const graph = museWorkflows.remapForComfy(staged, schemas, { manifest: studio.manifest, chosen: studio.models })
    const prep = cloudPrepFor('runpod', comfy)
    if (prep) {
      prep.remember(schemas)
      await prep.prepare(museGraphToApi(graph, schemas, { manifest: studio.manifest, chosen: studio.models }))
    }
    const changed = !remoteWins || JSON.stringify(graph) !== JSON.stringify(remote)
    if (changed) {
      if (remoteWins) graph.revision = (Number(remote.revision) || 1) + 1
      const saved = await fetch(address, { method: 'PUT', headers, body: JSON.stringify(graph) })
      if (!saved.ok) throw new Error(`Saving the workflow for ComfyUI failed (${saved.status}).`)
    }
    if (remoteWins && (changed || (Number(remote.revision) || 1) !== (Number(source.revision) || 1))) {
      museWorkflows.save({ filmId, sceneId, shotId, graph, expectedRevision: source.revision || null, touch: false })
    }
    await openInBrowser()
    return { ok: true, scope: source.iv_muse.scope, reused: remoteWins ? 'saved' : 'uploaded' }
  })
  handle('muse:local', async ({ filmId, sceneId, shotId = null }) => {
    let source = await museWorkflows.get({ filmId, sceneId, shotId })
    const s = readSettings(BASE)
    const scene = source.iv_muse.sceneId
    const cloudUrl = s.runpod?.url
    // If RunPod is already up with a newer edit of this scene/shot, bring it back before opening locally.
    if (s.target === 'cloud' && (s.cloudProvider || 'modal') === 'runpod' && cloudUrl) {
      const base = cloudUrl.replace(/\/$/, '')
      if ((await runpod.health(base))?.stage === 'ready') {
        const slug = museWorkflows.slug(filmId, scene, shotId)
        const remote = await fetch(`${base}/iv/flow?name=${encodeURIComponent(slug)}`, { headers: { Authorization: `Bearer ${runpodToken()}` }, signal: AbortSignal.timeout(8000) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
        if (Array.isArray(remote?.nodes) && Array.isArray(remote?.links) && (Number(remote.revision) || 1) > (Number(source.revision) || 1)) {
          source = museWorkflows.save({ filmId, sceneId, shotId, graph: remote, expectedRevision: source.revision || null, touch: false })
        }
      }
    }
    await syncDesignModels()
    const running = await design.ensure()
    source = museWorkflows.stageLocal(source)
    const schemas = await fetch(`${running.url}/object_info`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
    const graph = museWorkflows.remapForComfy(source, schemas, { manifest: studio.manifest, chosen: studio.models })
    museWorkflows.save({ filmId, sceneId, shotId, graph, expectedRevision: source.revision || null, touch: false })
    const query = new URLSearchParams({ film: filmId, scene, ...(shotId ? { shot: shotId } : {}) })
    const address = `${running.url}/iv/muse-flow?${query}`
    const check = await fetch(address)
    if (!check.ok) throw new Error('The local ComfyUI needs the latest IV Studio node pack. Open it once from the Local ComfyUI page, then try again.')
    await shell.openExternal(`${running.url}/#iv-workflow=${encodeURIComponent(address)}`)
    return { ok: true, url: running.url, scope: source.iv_muse.scope }
  })
  // The Muse Director bridge (a film scene -> its Director workflow in cloud ComfyUI): the scene's shots become
  // the timeline's CUT segments; cast faces, the location picture, previz guidance videos and voice lines are
  // uploaded into the pod's input folder and attached; character LoRAs chain in and the speed LoRA is pre-filled
  // with the DMAD 4-step. The patched graph is saved per scene (this PC and the volume) so it can be opened and
  // edited again in the cloud. RefMod characters aren't injected (the example has no RefMod nodes): they're named in notes.
  handle('muse:open', async (filmId, sceneId, { regen = false } = {}) => {
    const { film: p, scene } = await locateScene(productions, filmId, sceneId)
    const s = readSettings(BASE)
    const url = s.runpod?.url
    if (!url || (await runpod.health(url))?.stage !== 'ready') throw new Error('The cloud GPU isn’t up — start it on the Cloud page, then open this again.')
    const token = runpodToken()
    const base = url.replace(/\/$/, '')
    const slug = `${filmId}-${sceneId}.json`
    const openSaved = async (how) => {
      await shell.openExternal(`${base}/?iv_token=${token}#iv-workflow=${encodeURIComponent(`${base}/iv/flow?name=${slug}`)}`)
      return { ok: true, reused: how }
    }
    // the saved (possibly edited) workflow wins; Rebuild in the app regenerates it from the scene's current data
    if (!regen) {
      const have = await fetch(`${base}/iv/flow?name=${slug}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null)
      if (have?.ok) return openSaved('saved')
    }
    const shots = scene.shots || []
    if (!shots.length) throw new Error('This scene has no shots yet — break the scene down in Projects first.')

    // the scene's characters, resolved through the cast to Techlit Studio's character records
    const chars = studio.characters()
    const castByName = new Map((p.cast || []).map((c) => [String(c.as || '').trim().toLowerCase(), c]))
    const seen = new Set()
    const people = []
    for (const sh of shots) {
      for (const name of sh.characters || []) {
        const key = String(name).trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        const cast = castByName.get(key)
        const rec = cast && chars.find((c) => c.id === cast.characterId)
        people.push({ name: String(name).trim(), cast, rec })
      }
    }
    const loras = people.filter((x) => x.rec?.lora).map((x) => ({ name: String(x.rec.lora).replace(/\\/g, '/'), strength: x.rec.strength ?? 0.8 }))
    const notes = people.filter((x) => x.rec && !x.rec.lora && (x.rec.visualRefmod || x.rec.refmod)).map((x) => `${x.name} is a RefMod character (${x.rec.visualRefmod || x.rec.refmod}) — the canvas workflow has no RefMod nodes, so add "Load H3 RefMods" + "Apply H3 RefMod" there to use them.`)

    const comfy = new Comfy(url, 'iv-studio-muse', token)
    const dir = `muse/${filmId}/${sceneId}`
    const put = async (file, what) => {
      if (typeof file !== 'string' || !file) return null
      if (!fs.existsSync(file)) {
        notes.push(`${what} wasn’t found on this PC — attach it in the canvas.`)
        return null
      }
      try {
        return await comfy.upload(file, dir)
      } catch {
        notes.push(`${what} didn’t upload — attach it in the canvas.`)
        return null
      }
    }

    const characters = []
    for (const person of people) {
      const staged = await put(person.cast?.face, `${person.name}’s face picture`)
      if (staged) characters.push({ name: person.name, file: staged })
    }
    const loc = (p.locations || []).find((l) => String(l.name || '').trim().toLowerCase() === String(scene.location || '').trim().toLowerCase())
    const background = await put(loc && (loc.pictures || [])[0], 'The location picture')
    const refVideos = []
    for (const [i, sh] of shots.entries()) {
      const staged = await put(sh.guidance, `Shot ${i + 1}’s previz`)
      if (staged) refVideos.push({ file: staged, name: `S${i + 1} previz` })
    }
    const refAudios = []
    const audioSeen = new Set()
    for (const [i, sh] of shots.entries()) {
      const f = sh.voiceLine?.file
      if (!f || audioSeen.has(f)) continue
      audioSeen.add(f)
      const staged = await put(f, `Shot ${i + 1}’s voice line`)
      if (staged) refAudios.push({ file: staged, name: `S${i + 1} line` })
    }

    const res = await fetch(MUSE_EXAMPLE_URL)
    if (!res.ok) throw new Error(`Couldn’t fetch the Director example workflow (${res.status}).`)
    const graph = buildSceneWorkflow(await res.json(), {
      segments: shots.map((sh) => ({
        prompt: sh.prompt || segmentText(sh),
        seconds: sh.seconds,
        speakers: (sh.characters || []).map((nm) => characters.findIndex((c) => c.name.toLowerCase() === String(nm).trim().toLowerCase())).filter((i) => i >= 0)
      })),
      characters,
      refVideos,
      refAudios,
      background,
      loras,
      speedLora: DMAD_LORA
    })
    // the same metadata the offline builder stamps (MuseWorkflows.metadata): the canvas names its tab after
    // iv_muse.title (iv_open_workflow.js), and the RefMod/missing-file notes travel with the workflow
    graph.iv_muse = {
      version: 1,
      filmId,
      sceneId,
      shotId: null,
      scope: 'scene',
      title: scene.heading || scene.location || 'Scene',
      filmName: p.name,
      notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }

    // saved per scene — locally and on the volume — so it stays openable and editable
    const localDir = path.join(DATA, 'muse', filmId)
    fs.mkdirSync(localDir, { recursive: true })
    fs.writeFileSync(path.join(localDir, `${sceneId}.json`), JSON.stringify(graph, null, 2))
    const up = await fetch(`${base}/iv/flow?name=${slug}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(graph) })
    if (!up.ok) throw new Error(`Saving the workflow in the cloud failed (${up.status}): ${(await up.text()).slice(0, 200)}`)
    return openSaved('built')
  })
  handle('muse:saved', (filmId, sceneId, shotId = null) => museWorkflows.saved(filmId, sceneId, shotId))
  // The render queue ended (done, failed or cancelled): shut the cloud GPU down, so a finished night never
  // leaves a pod billing. This PC and Comfy Cloud have nothing to stop.
  const queueEnded = async () => {
    const s = readSettings(BASE)
    if (s.target !== 'cloud') return
    const p = s.cloudProvider || 'modal'
    try {
      if (p === 'runpod') await runpod.stopAll()
      else if (p === 'modal') {
        if (!cloud.toolkitReady()) return
        await cloud.stopGpu()
        modalStarted = false
      } else return
      send('cloud:gpuOff', { body: 'The render queue is done, so the cloud GPU was shut down. Start it again when you want to render.' })
    } catch (err) {
      send('cloud:log', `Could not shut the cloud GPU down after the queue: ${err.message}`)
    }
  }
  // Modal's cloud boots a container on any request to its address (scale to zero). With no auto-start that may
  // happen only when the person started the GPU (cloud:wake) or a cloud task is running (setup); anything else
  // is refused with words instead of quietly billing a cold start.
  let modalStarted = false
  modalGate = async () => {
    if (modalStarted || cloudBusy) return
    throw new Error('The cloud GPU is off, and Techlit Studio doesn’t start it on its own. Start it on the Cloud page or the Render queue page, then render again.')
  }
  // A running pod's address: the current one when its ComfyUI answers, else a booting one of ours. With create,
  // a new pod in the volume's data center when none is up — only the person's own asks (the Cloud page's Start,
  // Sync LoRAs, the RunPod setup) pass create: a render, a model download or a LoRA sync never boots a GPU on
  // its own. Single flight: the window and a render asking at once start one pod.
  // A pod may start only while rendering is switched to this cloud (Cloud page → Render on → The cloud): in
  // This-PC mode nothing here may wake a GPU, whatever calls it (a render, Sync LoRAs, the storage view). The
  // one deliberate exception is the RunPod Set up flow (evenLocal): it runs from My PC by design, and its pod
  // installs ComfyUI onto the volume while the person watches.
  let waking = null
  const wakeRunpod = ({ evenLocal = false, create = false } = {}) =>
    (waking ||= (async () => {
      const s = readSettings(BASE)
      if (!evenLocal && (s.target !== 'cloud' || (s.cloudProvider || 'modal') !== 'runpod')) throw new Error('Techlit Studio renders on This PC, so no cloud GPU will start. Switch Render on to the cloud on the Cloud page first.')
      const r = s.runpod || {}
      if (!r.volumeId) throw new Error('Set up RunPod on the Cloud page first.')
      // a wake's progress, tracked like a setup's: the title-bar pill and the Cloud page's progress view follow it
      // (cloud:progress, cloud:status after a reload). Storage exists and characters don't move on a wake.
      let last = 0
      const t = new SetupProgress('runpod', {
        what: 'wake',
        onChange: (snap) => {
          const now = Date.now()
          if (snap.finishedAt || now - last > 250 || snap.steps.some((x) => x.status === 'running' && x.seconds === 0)) (send('cloud:progress', snap), (last = now))
        }
      })
      t.skip('storage')
      t.skip('characters')
      setupNow = t
      t.changed()
      try {
        const current = r.url && (await runpod.health(r.url))
        if (current?.stage === 'ready') {
          t.finish()
          return r.url
        }
        let url = current ? r.url : (await runpod.pods())[0]?.url
        if (!url) {
          if (!create) throw new Error('No cloud GPU is running, and Techlit Studio doesn’t start one on its own. Start it on the Cloud page or the Render queue page, then try again.')
          if (cloudBudgetCheck(cloudBudget(), cloudToday()).over) throw overBudgetError()
          send('cloud:log', 'Starting a cloud GPU on RunPod…')
          t.start('pod', 'Asking RunPod for a GPU')
          const pod = await runpod.createPod({ gpu: r.gpu || RUNPOD_GPUS[0].id, perHour: r.gpuPerHour ?? null, volume: { id: r.volumeId, dataCenter: r.dataCenter }, token: runpodToken(), idleSeconds: r.idleSeconds || 300, hf: hfToken(), ask: askGpu }).catch((e) => {
            // a wake can't make a new volume itself (the models would reinstall for 30+ minutes): say what to do
            if (/network volume .*not found/i.test(e.message)) throw new Error('Your RunPod network volume no longer exists. Run Set up again on the Cloud page to make a new one (the first boot then reinstalls the models).')
            throw e
          })
          url = pod.url
          saveRunpod({ url, podId: pod.id, podGpu: pod.gpu, podStamp: cloudStamp() })
        } else saveRunpod({ url })
        runpod.onHealth = (h) => t.fromHealth(h)
        try {
          await runpod.waitReady(url)
        } finally {
          runpod.onHealth = null
        }
        t.finish()
        send('cloud:setupDone', { ok: true, title: 'Cloud GPU is ready', body: `ComfyUI is up on your RunPod (${about(t.snapshot().elapsed)}).` })
        // LoRAs are no longer pushed by themselves: one uploads on the person's click (cloud:uploadLora, the
        // LoRAs page's Upload button) and a render still missing one uploads just that file after asking.
        // Bring home, in the background, the renders that finished while no pod was up to send them.
        bringHomeCloudJobs().catch(() => {})
        return url
      } catch (err) {
        t.fail(err)
        throw err
      }
    })().finally(() => (waking = null)))
  // For the ComfyUI client: null when the pod it talks to still answers, else the address of one that does.
  runpodWake = async () => {
    const url = studio?.comfy.url
    if (url && (await runpod.health(url))?.stage === 'ready') return null
    return wakeRunpod()
  }
  // ---------- the person's own cloud: models on first use, LoRA uploads, the Hugging Face token (cloudprep.js) ----------
  const cloudRes = resourcesDir(path.join(app.getAppPath(), 'resources'))
  const readRes = (f) => JSON.parse(fs.readFileSync(path.join(cloudRes, f), 'utf8'))
  const cloudCatalogList = cloudCatalog(readRes('models.json'), readRes(path.join('cloud', 'cloud.json')))
  // what the cloud image is built from: cloud.json and the node packs (runpod_boot.py's stamp works the same way)
  const cloudStamp = () =>
    createHash('sha256')
      .update(fs.readFileSync(path.join(cloudRes, 'cloud', 'cloud.json')))
      .update(JSON.stringify(readRes('models.json').node_packs.filter((p) => !p.windowsOnly && p.cloud !== false)))
      .digest('hex')
      .slice(0, 16)
  const hfToken = () => unseal(readSettings(BASE).hfToken)
  // The window answers "download these models into your cloud storage?" (cloud:ask, then cloud:answer). No window: no.
  const asks = new Map()
  const askWindow = (details) =>
    new Promise((resolve) => {
      if (!win || win.isDestroyed()) return resolve(false)
      const id = randomBytes(6).toString('hex')
      asks.set(id, resolve)
      send('cloud:ask', { id, ...details })
    })
  handle('cloud:answer', ({ id, ok }) => {
    asks.get(id)?.(!!ok)
    asks.delete(id)
    return true
  })
  // A substitute GPU starts only when the person says yes to it (the Cloud page's question, CloudModels.jsx)
  const askGpu = (q) => askWindow({ kind: 'gpu', ...q })
  // This PC's LoRAs and RefMods: its ComfyUI's model folders, and the data folder's models/ (a PC without ComfyUI)
  const localFolders = async (kind) => {
    const own = [path.join(DATA, 'models', kind)]
    try {
      const list = await fetch(`${readSettings(BASE).comfyUrl}/experiment/models`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json())
      return [...(list.find((f) => f.name === kind)?.folders || []), ...own]
    } catch {
      return own
    }
  }
  const localFile = async (kind, name) => {
    const rel = kind === 'refmods' ? `${name}.safetensors` : name
    for (const d of await localFolders(kind)) {
      const f = path.join(d, ...rel.split('/'))
      if (fs.existsSync(f)) return f
    }
    return null
  }
  const listModels = (dir, ext = /\.(safetensors|gguf|sft|pth|pt|ckpt|bin)$/i) => {
    const out = []
    const walk = (d, rel) => {
      for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
        if (e.isDirectory()) walk(path.join(d, e.name), rel ? `${rel}/${e.name}` : e.name)
        else if (ext.test(e.name)) out.push(rel ? `${rel}/${e.name}` : e.name)
      }
    }
    walk(dir, '')
    return out
  }
  const localNames = async () => {
    const [loraDirs, refDirs] = await Promise.all([localFolders('loras'), localFolders('refmods')])
    return {
      loras: [...new Set(loraDirs.flatMap((d) => listModels(d)))],
      refmods: [...new Set(refDirs.flatMap((d) => listModels(d, /\.safetensors$/i).map((f) => f.replace(/\.safetensors$/i, ''))))]
    }
  }
  // Modal: the download runs on a CPU function. A running GPU container doesn't see files added after it started,
  // so an idle one is stopped once the volume changed (the next request starts a fresh one).
  const modalProvider = (prep) => ({
    name: 'modal',
    list: () => cloud.listFiles(),
    async download(entries, onEvent) {
      const c = readSettings(BASE).cloud || {}
      if (c.stamp !== cloudStamp()) throw new Error('Your Modal cloud was set up by an older Techlit Studio. Press Set up again on the Cloud page (your models stay), then try again.')
      if (c.hfSavedFor !== (readSettings(BASE).hfTokenAt || null)) {
        await cloud.saveHfToken(hfToken())
        saveCloud({ hfSaved: !!hfToken(), hfSavedFor: readSettings(BASE).hfTokenAt || null })
      }
      await cloud.fetchModels(
        entries.map((e) => e.id),
        {
          onLine: (line) => {
            const m = line.match(/^progress (\S+) (\d+)% of (\d+)/)
            if (m) onEvent({ id: m[1], label: entries.find((e) => e.id === m[1])?.label, percent: Number(m[2]), total: Number(m[3]), index: entries.findIndex((e) => e.id === m[1]) + 1, count: entries.length })
          }
        }
      )
    },
    upload: (file, remote, sha256, onProgress) => cloud.uploadModel(file, remote, onProgress),
    async changed() {
      const running = await cloud.containers().catch(() => [])
      if (!running.length) return
      // a render running there finishes first; ComfyUI is asked through the gate (the container is up)
      const comfy = prep().comfy || studio?.comfy
      for (let i = 0; i < 180; i++) {
        const q = await comfy?.queue().catch(() => null)
        if (!q || (!q.queue_running?.length && !q.queue_pending?.length)) break
        send('cloud:prep', { state: 'waiting', detail: 'Waiting for the render in the cloud to finish, so the GPU can restart with the new files' })
        await new Promise((r) => setTimeout(r, 10000))
      }
      await cloud.stopGpu()
    }
  })
  // RunPod: downloads and uploads go through the running pod's gate, onto the network volume, which ComfyUI sees at
  // once. A pod from an older Techlit Studio is replaced first: it doesn't have the routes or the new model folders.
  // create: start a pod when none is running, not only wake one that's booting.
  const freshPod = async ({ create = false } = {}) => {
    const r = readSettings(BASE).runpod || {}
    if (r.podStamp !== cloudStamp() && r.url) {
      send('cloud:log', 'Restarting the cloud GPU with this version of Techlit Studio…')
      await runpod.stopAll()
      saveRunpod({ url: null, podId: null })
    }
    const url = await wakeRunpod({ create })
    if (studio?.comfy?.prep && studio.comfy.token) studio.comfy.url = url
    return url
  }
  const runpodProvider = (prep) => ({
    name: 'runpod',
    list: async () => runpod.files(await freshPod(), runpodToken()),
    async download(entries, onEvent) {
      const url = await freshPod()
      await runpod.fetchModels(url, runpodToken(), entries.map((e) => e.id), { hf: hfToken(), onProgress: (f) => f.current && onEvent(f.current) })
    },
    upload: async (file, remote, sha256, onProgress) => runpod.uploadModel(await freshPod(), runpodToken(), file, remote, { onProgress }),
    async room(bytes) {
      const r = readSettings(BASE).runpod || {}
      const vol = r.volumeId ? await runpod.volume(r.volumeId) : null
      if (!vol?.size) return null
      return roomOnVolume({ sizeGb: vol.size, usedBytes: prep().usedBytes(), bytes, perGbMonth: VOLUME_PER_GB_MONTH })
    },
    grow: (toGb) => runpod.growVolume(readSettings(BASE).runpod.volumeId, toGb)
  })
  const preps = {}
  cloudPrepFor = (which, comfy) => {
    if (preps[which]) {
      if (comfy) preps[which].comfy = comfy
      return preps[which]
    }
    let self = null
    self = new CloudPrep({
      dataDir: DATA,
      provider: which === 'runpod' ? runpodProvider(() => self) : modalProvider(() => self),
      catalog: cloudCatalogList,
      stamp: cloudStamp(),
      ask: askWindow,
      localFile,
      localNames,
      hfToken,
      fetchInfo: () => (self.comfy || studio.comfy).realObjectInfo(),
      onEvent: (e) => send('cloud:prep', e)
    })
    self.comfy = comfy
    return (preps[which] = self)
  }
  // ---------- Uncensored mode: every picture drawn by MiniMax H3 Image on the person's RunPod ----------
  // A second Images over a Studio bound to the RunPod pod. status() reads the cloud's saved model lists (no GPU);
  // create() wakes a pod that's up or booting (it never creates one — a GPU starts only from the Cloud page's
  // Start, the render queue's preflight or setup), draws with H3 Image whatever model a page picked, and stamps
  // every set engine 'runpod-h3' so the gallery's get/cancel/refresh follow it to the pod even after the switch
  // is off again.
  let runpodH3 = null
  const runpodH3Images = () => {
    if (!runpodH3) {
      const s = readSettings(BASE)
      const st = new Studio({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), comfyUrl: (s.runpod?.url || 'https://iv-studio-pod-asleep.proxy.runpod.net').replace(/\/+$/, ''), comfyToken: runpodToken() })
      st.livePreview = false // the cloud has no websocket for step pictures
      st.comfy.prep = { objectInfo: (cls) => cloudPrepFor('runpod', st.comfy).objectInfo(cls), prepare: (g) => cloudPrepFor('runpod', st.comfy).prepare(g) }
      st.comfy.waker = () => wakeRunpod({ evenLocal: true })
      runpodH3 = new Images({
        studio: st,
        dataDir: DATA,
        forceFamily: 'h3image',
        imageKey: () => unseal(readSettings(BASE).imageApiKey),
        imageUrl: () => readSettings(BASE).imageApiUrl,
        imageModel: () => readSettings(BASE).imageApiModel || 'gpt-image-1-mini'
      })
    }
    return runpodH3
  }
  images.runpod = () => runpodH3Images()
  images.uncensored = () => !!readSettings(BASE).uncensored
  // ---------- voices on the person's own cloud (cloudvoice.js, resources/cloud/voicehost.py) ----------
  const VOICE_BYTES = 12e9 // the voice engine's Python (about 5 GB) and its models (6.6 GB)
  const voiceReady = (which) => {
    const s = readSettings(BASE)
    // Modal's environment is part of the image: an image built before voices came in has none
    return which === 'runpod' ? !!s.runpod?.voiceAt : !!(s.cloud?.voiceAt && s.cloud?.stamp === cloudStamp())
  }
  async function setUpCloudVoices(which) {
    const log = (line) => send('voices:log', line)
    if (which === 'modal') {
      const c = readSettings(BASE).cloud || {}
      if (c.stamp !== cloudStamp()) throw new Error('Your Modal cloud was set up by an older Techlit Studio. Press Set up again on the Cloud page (your models stay), then set up voices.')
      log('Downloading the voice models into your Modal storage (about 6.6 GB, once, on a CPU)…')
      await cloud.fetchVoice()
      // a GPU container that's up doesn't see files added after it started
      await cloudPrepFor('modal', null).provider.changed?.()
      saveCloud({ voiceAt: new Date().toISOString() })
      log('Voices are ready in the cloud.')
      return
    }
    // RunPod: onto the network volume, by the running pod; the volume grows first only with the person's OK
    const prep = cloudPrepFor('runpod', null)
    const grow = await prep.provider.room(VOICE_BYTES).catch(() => null)
    if (grow) {
      const ok = await askWindow({ downloads: [{ id: 'voice', label: 'The voice engine (VoxCPM2, Whisper and their Python)', size: VOICE_BYTES }], bytes: VOICE_BYTES, grow, provider: 'runpod' })
      if (!ok) throw new Error('Voices weren’t set up: your RunPod volume needs more room for them.')
      await prep.provider.grow(grow.toGb)
    }
    log('Starting a cloud GPU to set up voices on your RunPod volume…')
    const url = await freshPod()
    const c = new Comfy(url, 'iv-studio-voices', runpodToken())
    let st = await c.req('/iv/voice/setup', { method: 'POST', json: {}, timeout: 60000 })
    let said = ''
    while (!st.installed) {
      if (st.setup?.state === 'error') throw new Error(`Setting up voices stopped: ${st.setup.error}`)
      const line = st.setup?.detail ? `Voices: ${st.setup.detail}${st.setup.steps ? ` (${st.setup.step} of ${st.setup.steps})` : ''}…` : ''
      if (line && line !== said) log((said = line))
      await new Promise((r) => setTimeout(r, 5000))
      st = await c.req('/iv/voice', { timeout: 60000 }).catch(() => st)
    }
    prep.record({ 'voice/engine': VOICE_BYTES })
    saveRunpod({ voiceAt: new Date().toISOString() })
    log('Voices are ready in the cloud.')
  }
  const cloudVoices = {}
  cloudVoice = () => {
    const s = readSettings(BASE)
    const which = s.target === 'cloud' ? s.cloudProvider || 'modal' : null
    if (which !== 'modal' && which !== 'runpod') return null
    return (cloudVoices[which] ||= new CloudVoiceEngine({ provider: which, comfy: () => studio.comfy, ready: () => voiceReady(which), setUp: () => setUpCloudVoices(which) }))
  }
  // IV_STUDIO_FAKE_CLOUD_PREP (test copies only): a few seconds after the window opens, a stand-in cloud asks to
  // download Qwen Image 2.1 (growing a RunPod volume) and plays the download, so the question and the progress card
  // can be checked without a cloud account. Nothing is downloaded and no account is touched.
  if (TEST_COPY && process.env.IV_STUDIO_FAKE_CLOUD_PREP) {
    setTimeout(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      const fake = new CloudPrep({
        dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iv-fake-prep-')),
        provider: {
          name: 'runpod',
          room: async (bytes) => roomOnVolume({ sizeGb: 100, usedBytes: 62e9, bytes, perGbMonth: VOLUME_PER_GB_MONTH }),
          grow: async () => {},
          async download(entries, onEvent) {
            for (const [i, e] of entries.entries()) for (let p = 0; p <= 100; p += 10) (onEvent({ id: e.id, label: e.label, percent: p, index: i + 1, count: entries.length }), await wait(250))
          },
          upload: async () => wait(800)
        },
        catalog: cloudCatalogList,
        stamp: 'fake',
        ask: askWindow,
        localFile: async () => path.join(cloudRes, 'cloud', 'cloud.json'),
        hfToken: () => null,
        fetchInfo: async () => ({}),
        onEvent: (e) => send('cloud:prep', e)
      })
      const graph = { 1: { class_type: 'UNETLoader', inputs: { unet_name: 'Qwen/qwen_image_2.1_int8_convrot.safetensors' } }, 2: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_8b_int8_convrot.safetensors' } }, 3: { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' } }, 4: { class_type: 'LoraLoaderModelOnly', inputs: { lora_name: 'Styles/Test.safetensors' } } }
      const r = await fake.prepare(graph).then((x) => `done: ${JSON.stringify(x)}`, (e) => `stopped: ${e.code || ''} ${e.message}`)
      console.log(`[fake cloud prep] ${r}`)
      send('cloud:log', `[fake cloud prep] ${r}`)
    }, Number(process.env.IV_STUDIO_FAKE_CLOUD_PREP) || 6000)
  }
  // The Hugging Face token: only for gated model files (Flux.2 Klein 9B, Flux 3 Klein). Checked with Hugging Face
  // before it's kept; on Modal it's saved in the workspace with the next download.
  handle('cloud:hfToken', async (token) => {
    const k = String(token || '').trim()
    if (!k) return (writeSettings({ hfToken: null, hfTokenAt: new Date().toISOString() }, BASE), setSavedHfToken(null), { hasToken: false })
    if (!keysSafe()) throw new Error(KEY_STORE_MISSING)
    const res = await fetch('https://huggingface.co/api/whoami-v2', { headers: { Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(20000) }).catch(() => null)
    if (!res) throw new Error('Couldn’t reach Hugging Face to check the token.')
    if (!res.ok) throw new Error('Hugging Face refused that token. Make a Read token at huggingface.co → Settings → Access Tokens.')
    const who = await res.json().catch(() => ({}))
    writeSettings({ hfToken: seal(k), hfTokenAt: new Date().toISOString() }, BASE)
    setSavedHfToken(k)
    return { hasToken: true, name: who?.name || null }
  })
  // Each character's LoRA and the RefMods it uses, found through this PC's ComfyUI model folders.
  async function characterFiles() {
    const local = await fetch(`${readSettings(BASE).comfyUrl}/experiment/models`).then((r) => r.json())
    const roots = (name) => local.find((f) => f.name === name)?.folders || []
    const find = (kind, rel) => roots(kind).map((d) => path.join(d, rel)).find((p) => fs.existsSync(p))
    const files = []
    for (const c of studio.characters()) {
      const lora = c.lora && find('loras', c.lora)
      if (lora) files.push({ file: lora, remote: `loras/${c.lora.replace(/\\/g, '/')}`, name: c.lora })
      for (const r of [c.refmod, c.voiceRefmod, c.visualRefmod].filter(Boolean)) {
        const file = find('refmods', `${r}.safetensors`)
        if (file) files.push({ file, remote: `refmods/${r}.safetensors`, name: r })
      }
    }
    return files
  }
  // Set up (and Set up again): the volume, a pod that installs ComfyUI and downloads the models onto it, then
  // the characters. A new gate token each time, so pods started with the old one are shut down first.
  handle('cloud:runpodSetUp', ({ gpu, idleSeconds, perHour }) =>
    cloudTask('setting up RunPod', () => tracked('runpod', async (t) => {
      const s = readSettings(BASE)
      if (s.target === 'cloud') throw new Error('Switch rendering to My PC first.')
      // The stored volume can be gone from RunPod (deleted on their site, or the key now belongs to another
      // account): trusting its id fails the pod's creation with "Network volume not found". Check before reuse.
      const stored = s.runpod?.volumeId ? await runpod.volume(s.runpod.volumeId) : null
      if (s.runpod?.volumeId && !stored) send('cloud:log', `Your network volume ${s.runpod.volumeId} is no longer on your RunPod account — making a new one.`)
      const known = stored ? { id: stored.id, dataCenter: stored.dataCenter } : null
      if (!known) send('cloud:log', 'Finding a data center with network storage and a free GPU…')
      if (known) t.skip('storage', `Already made, in ${known.dataCenter}`)
      else t.start('storage', 'Finding a data center with network storage and a free GPU')
      // A new gate token each time. The old pods (which know only the old token) are shut down once the new pod
      // exists — not before — so a setup that finds no free GPU leaves the pod you had running, not nothing.
      writeSettings({ runpodToken: seal(randomBytes(24).toString('base64url')) }, BASE)
      saveRunpod({ gpu, gpuPerHour: perHour ?? null, idleSeconds, url: null, podId: null })
      const label = RUNPOD_GPUS.find((g) => g.id === gpu)?.label.split(' ·')[0] || (gpu || 'GPU').replace(/^NVIDIA /, '')
      // A volume pins the setup to its data center, and RunPod's per-data-center stock is optimistic (a card listed
      // free there can still refuse the pod — "There are no instances…"). A volume this setup just made is empty, so
      // it costs nothing to delete: walk the best data centers until one takes a pod, instead of stopping in the
      // first and leaving an empty volume billing in a data center with no GPUs. A stored volume stays pinned.
      const cap = (RUNPOD_GPUS.find((g) => g.id === gpu)?.perHour ?? perHour ?? 0) * 1.25 || null
      const dcs = known ? [known.dataCenter] : await runpod.pickDataCenters(gpu, { cap })
      let volume = known
      let pod = null
      let lastErr = null
      for (const [i, dc] of dcs.slice(0, 5).entries()) {
        volume = known || (await runpod.ensureVolume(dc))
        if (!known) saveRunpod({ volumeId: volume.id, dataCenter: volume.dataCenter })
        t.start('pod', `Starting a ${label} in ${volume.dataCenter}`)
        send('cloud:log', `Starting a pod in ${volume.dataCenter}. The first time, it installs ComfyUI and downloads the H3 models onto your volume (20–40 minutes).`)
        try {
          pod = await runpod.createPod({ gpu: gpu || RUNPOD_GPUS[0].id, perHour: perHour ?? null, volume: { id: volume.id, dataCenter: volume.dataCenter }, token: runpodToken(), idleSeconds: idleSeconds || 300, hf: hfToken(), ask: askGpu })
          break
        } catch (e) {
          lastErr = e
          if (known) {
            // a stored volume pins the data center: a GPU elsewhere can't attach to it, so "pick another GPU"
            // alone can be a dead end — say what the real choices are
            throw new Error(`${e.message} Your storage is in ${volume.dataCenter}, and only a GPU there can use it: pick a card that's free in ${volume.dataCenter}, or delete the "iv-studio" volume on RunPod's Storage page and set up again to start fresh in another data center. Your storage and any running pod are untouched.`)
          }
          await runpod.deleteVolume(volume.id).catch(() => {})
          saveRunpod({ volumeId: null, dataCenter: null })
          volume = null
          send('cloud:log', `No pod would start in ${dc} — the empty volume is deleted again${i + 1 < Math.min(5, dcs.length) ? ', trying the next data center' : ''}.`)
        }
      }
      if (!pod) throw new Error(`${lastErr?.message || 'No pod would start.'} No data center with network storage could start a GPU within its price just now; nothing was kept and nothing is billing. Try again in a few minutes, or pick another graphics card.`)
      await runpod.stopAll(pod.id)
      saveRunpod({ url: pod.url, podId: pod.id, podGpu: pod.gpu, podStamp: cloudStamp() })
      runpod.onHealth = (h) => t.fromHealth(h)
      let url
      try {
        url = await wakeRunpod({ evenLocal: true })
      } finally {
        runpod.onHealth = null
      }
      saveRunpod({ modelsAt: new Date().toISOString(), setUpAt: new Date().toISOString() })
      t.start('characters')
      const done = []
      for (const f of await characterFiles().catch(() => [])) {
        t.update('characters', { detail: `Uploading ${f.name}` })
        await runpod.uploadModel(url, runpodToken(), f.file, f.remote)
        done.push(f.name)
      }
      t.done('characters', done.length ? `${done.length} file${done.length === 1 ? '' : 's'} uploaded` : 'No character files to upload')
      saveRunpod({ charactersAt: new Date().toISOString() })
      // the pod is up: keep its model lists, so pages can show what works without starting a GPU later
      try {
        const info = await new Comfy(url, 'iv-studio-setup', runpodToken()).realObjectInfo()
        cloudPrepFor('runpod', null).remember(info)
      } catch {}
      send('cloud:log', `Ready. ${done.length} character file${done.length === 1 ? '' : 's'} uploaded. The GPU shuts itself off after ${Math.round(idleSeconds / 60)} idle minutes.`)
      return readSettings(BASE).runpod
    }))
  )
  handle('cloud:use', (target) => {
    const s = readSettings(BASE)
    if (target === 'cloud' && s.cloudProvider === 'comfycloud' && !comfyCloudKey(s)) throw new Error('Save your Comfy API key first.')
    if (target === 'cloud' && s.cloudProvider === 'runpod' && !(s.runpod?.modelsAt && s.runpodToken)) throw new Error('Set up RunPod first.')
    if (target === 'cloud' && (s.cloudProvider || 'modal') === 'modal' && !(s.cloud?.url && s.cloudToken)) throw new Error('Set up the cloud first.')
    writeSettings({ target: target === 'cloud' ? 'cloud' : 'local' }, BASE)
    makeStudio()
    return target
  })
  // What the cloud GPU is doing, for the title-bar meter: the running containers and the chosen GPU's rate.
  // Each poll also adds the GPU-seconds since the last one to the spend ledger, and enforces the daily budget.
  // setup: whether this cloud is set up at all — the meter shows only when it is. target: where renders go, so the
  // meter can flag a GPU that burns money while Techlit Studio renders on This PC. A running RunPod pod also gets
  // its gate's idle countdown (the pod is up, so the question is quick; asleep, nothing is asked).
  handle('cloud:usage', async () => {
    const s = readSettings(BASE)
    const base = { provider: provider(), target: s.target, rate: rateOf(s), budget: cloudBudget() }
    // Comfy Cloud bills per run on the person's Comfy account: no GPU of theirs runs between renders
    if (provider() === 'comfycloud') return { ...base, gpu: 'Comfy Cloud', perHour: 0, running: [], today: 0, hosted: true, setup: !!comfyCloudKey(s) }
    if (provider() === 'runpod') {
      const running = s.runpodKey ? await runpod.pods() : []
      const gpu = RUNPOD_GPUS.find((g) => g.id === (running[0]?.gpu || s.runpod?.gpu)) || RUNPOD_GPUS[0]
      const perHour = running[0]?.perHour || gpu.perHour
      const boxes = running.map((p) => ({ id: p.id, startedAt: Date.parse(p.startedAt) }))
      const { today } = cloudSpend.record(boxes, perHour, 'runpod', running[0]?.gpu || s.runpod?.gpu)
      await enforceCloudBudget(boxes)
      const h = boxes.length ? await runpod.health(running[0].url).catch(() => null) : null
      return { ...base, gpu: gpu.label.split(' · ')[0], perHour, running: boxes, today, setup: !!s.runpodKey, dataCenter: s.runpod?.dataCenter ?? null, idleLeft: h?.idleLeft ?? null }
    }
    const gpu = GPUS.find((g) => g.id === s.cloud?.gpu) || GPUS[0]
    const running = cloud.toolkitReady() ? await cloud.containers() : []
    const boxes = running.map((c) => ({ id: c.id, startedAt: Date.parse(String(c.startedAt).replace(' ', 'T')) }))
    const { today } = cloudSpend.record(boxes, gpu.perHour, 'modal', gpu.id)
    await enforceCloudBudget(boxes)
    return { ...base, gpu: gpu.id, perHour: gpu.perHour, running: boxes, today, setup: !!(s.cloud?.url && s.cloudToken) }
  })
  // The Cloud page's dashboard: what's up (with the pod's idle countdown), what today cost, the budget, the volume.
  handle('cloud:dash', async () => {
    const s = readSettings(BASE)
    const p = provider()
    const dash = { provider: p, budget: cloudBudget(), today: cloudToday(), pod: null, volume: null, rate: rateOf(s), gpuPerHour: s.runpod?.gpuPerHour ?? null }
    if (p === 'comfycloud') return dash
    if (p === 'runpod') {
      const running = s.runpodKey ? await runpod.pods().catch(() => []) : []
      if (running.length) {
        const h = await runpod.health(running[0].url).catch(() => null)
        dash.pod = { id: running[0].id, gpu: running[0].gpu, perHour: running[0].perHour, stage: h?.stage || null, idleLimit: h?.idleLimit ?? s.runpod?.idleSeconds ?? null, idleLeft: h?.idleLeft ?? null }
      }
      if (s.runpod?.volumeId) {
        const v = await runpod.volume(s.runpod.volumeId).catch(() => null)
        if (v) dash.volume = { gb: v.size, dataCenter: v.dataCenter, perMonth: Math.round((v.size || 0) * VOLUME_PER_GB_MONTH * 100) / 100 }
      }
      return dash
    }
    const running = cloud.toolkitReady() ? await cloud.containers().catch(() => []) : []
    if (running.length) dash.pod = { id: running[0].id, gpu: s.cloud?.gpu, perHour: GPUS.find((g) => g.id === s.cloud?.gpu)?.perHour ?? null, stage: null, idleLimit: s.cloud?.idleSeconds ?? null, idleLeft: null }
    return dash
  })
  // The daily cloud budget (Settings live on the Cloud page, beside the meter that spends it).
  handle('cloud:setBudget', ({ on, daily }) => {
    const d = Number(daily)
    writeSettings({ cloudBudget: { on: on === true, daily: Number.isFinite(d) && d >= 0 ? Math.round(d * 100) / 100 : CLOUD_BUDGET_DEFAULTS.daily } }, BASE)
    return cloudBudget()
  })
  // The rupees-per-dollar display rate for every cloud cost shown in the app.
  handle('cloud:setRate', (rate) => {
    const r = Number(rate)
    writeSettings({ rupeesPerUsd: Number.isFinite(r) && r > 0 ? Math.round(r * 100) / 100 : RUPEES_PER_USD }, BASE)
    return rateOf(readSettings(BASE))
  })
  // The last two weeks' cloud spend, one number per day: the movie dashboard's cost chart.
  handle('cloud:spendDays', () => cloudSpendByDay(readCloudLedger(DATA)))
  // The storage manager: the model files on the volume through the running pod's gate. Never wakes a pod —
  // listing files is not worth booting a GPU for; the person is told to wake it first.
  const podUrlIfUp = async () => {
    const r = readSettings(BASE).runpod || {}
    if (r.url && (await runpod.health(r.url))) return r.url
    return (await runpod.pods())[0]?.url || null
  }
  handle('cloud:runpodFiles', async () => {
    if (!readSettings(BASE).runpodKey) return { up: false, files: null }
    const url = await podUrlIfUp().catch(() => null)
    if (!url) return { up: false, files: null }
    return { up: true, files: await runpod.files(url, runpodToken()) }
  })
  handle('cloud:runpodDeleteFile', async (rel) => {
    const url = await podUrlIfUp().catch(() => null)
    if (!url) throw new Error('No cloud GPU is up. Wake it (or run a render) first, then remove files.')
    return runpod.deleteFile(url, runpodToken(), String(rel || ''))
  })
  // Stops the cloud GPU now (the "Shut down GPU" button). A render running there is lost.
  handle('cloud:stop', () => {
    if (cloudBusy) throw new Error(`Still busy: ${cloudBusy}.`)
    if (provider() === 'comfycloud') throw new Error('Comfy Cloud runs no GPU of yours between renders, so there is nothing to shut down.')
    if (provider() === 'runpod') return runpod.stopAll()
    if (!cloud.toolkitReady()) throw new Error('The cloud tools are not installed.')
    modalStarted = false
    return cloud.stopGpu()
  })
  // Wakes the cloud GPU (a cold start loads ComfyUI; Modal holds the request until it is up). This is the
  // person's own Start: the one place a pod or container may be created on demand.
  handle('cloud:wake', async () => {
    const t0 = Date.now()
    if (provider() === 'runpod') {
      studio.comfy.url = await wakeRunpod({ create: true })
      const stats = await studio.comfy.req('/system_stats', { timeout: 60000 })
      return { seconds: Math.round((Date.now() - t0) / 1000), gpu: stats.devices?.[0]?.name }
    }
    if (cloudBudgetCheck(cloudBudget(), cloudToday()).over) throw overBudgetError()
    modalStarted = true
    let started = false
    try {
      for (;;) {
        try {
          const stats = await studio.comfy.req('/system_stats', { timeout: 600000 })
          // the GPU actually started (it was cold): the same ready announcement RunPod's wake sends, so the
          // window plays its rising figure and toasts. An already-warm GPU (first try answers) says nothing.
          if (started) send('cloud:setupDone', { ok: true, title: 'Cloud GPU is ready', body: `ComfyUI is up on Modal (${about((Date.now() - t0) / 1000)}).` })
          return { seconds: Math.round((Date.now() - t0) / 1000), gpu: stats.devices?.[0]?.name }
        } catch (err) {
          if (!err.starting || Date.now() - t0 > 900000) throw err
          started = true
          await new Promise((r) => setTimeout(r, 5000))
        }
      }
    } catch (err) {
      modalStarted = false
      throw err
    }
  })
  // openai: the OpenAI-compatible server's answer ({ ok, url, models, error } plus the chosen model), only when it's the writer
  handle('prompts:openai', async () => {
    const s = readSettings(BASE)
    return { ...(await openaiStatus({ ...llmOf(s), provider: 'openai' })), model: s.openaiModel || '', vision: !!s.openaiVision }
  })
  handle('prompts:status', async () => ({
    ...(await ollamaStatus()),
    openai: readSettings(BASE).promptEngine === 'openai' ? { ...(await openaiStatus({ ...llmOf(readSettings(BASE)), provider: 'openai' })), model: readSettings(BASE).openaiModel || '', vision: !!readSettings(BASE).openaiVision } : null,
    engine: readSettings(BASE).promptEngine, model: readSettings(BASE).ollamaModel, hasComfyKey: !!readSettings(BASE).comfyApiKey, contextIrPrice: CONTEXT_IR_PRICE, harnesses: agentsStatus() }))
  handle('prompts:write', (request) => {
    const s = readSettings(BASE)
    const w = writerFor(s, request)
    return studio.writePrompt(request, { engine: w.engine, apiKey: w.engine === 'contextir' ? comfyKey() : null, model: w.model })
  })
  handle('prompts:idea', (request) => {
    const s = readSettings(BASE)
    const w = writerFor(s, request)
    return studio.writeIdea(request, { engine: w.engine, model: w.model })
  })
  handle('prompts:story', (request) => {
    const w = writerOf(readSettings(BASE))
    return studio.writeStory(request, isHarness(w.engine) ? w : { model: readSettings(BASE).ollamaModel })
  })
  handle('prompts:pull', (model) => pullModel(model, (ev) => send('prompts:pull', { model, ...ev })))
  handle('settings:set', (patch) => {
    const { comfyApiKey, cloudToken, civitaiKey, cloud, target, cloudProvider, runpod, runpodKey, runpodToken, comfyCloudKey: _ck, comfycloud, hfToken: _hf, hfTokenAt: _hfAt, openaiKey: _ok, openaiHeaders: _oh, ...safe } = patch || {}
    if ('openaiUrl' in safe) {
      try {
        safe.openaiUrl = normalizeApiBase(safe.openaiUrl)
      } catch {
        throw new Error('That isn’t an address. Use host:port or a full address, like localhost:8080 or http://192.168.1.20:8000/v1.')
      }
    }
    if ('openaiModel' in safe) safe.openaiModel = String(safe.openaiModel || '').trim()
    if ('openaiVision' in safe) safe.openaiVision = !!safe.openaiVision
    if ('promptEngine' in safe && !PROMPT_WRITERS.includes(safe.promptEngine)) delete safe.promptEngine
    if ('ollamaUrl' in safe) {
      try {
        safe.ollamaUrl = normalizeOllamaUrl(safe.ollamaUrl)
      } catch {
        throw new Error('That isn’t an address. Use host:port, like 192.168.1.20:11434 or http://ollama:11434.')
      }
    }
    if ('textSize' in safe && !(safe.textSize in TEXT_SIZES)) delete safe.textSize
    const s = publicSettings(writeSettings(safe, BASE))
    if ('textSize' in safe) refitZoom()
    if ('comfyUrl' in (patch || {})) makeStudio()
    if ('models' in (patch || {})) studio.models = s.models || {}
    // the render folders apply to the next render
    studio.comfy.folders = comfyFolders(readSettings(BASE), INCOGNITO)
    return s
  })
  handle('setup:check', async () => {
    const r = await studio.checkSetup()
    // IV_STUDIO_PRETEND_NO_COMFY (test copies only): as if no ComfyUI answered anywhere on this PC
    if (TEST_COPY && process.env.IV_STUDIO_PRETEND_NO_COMFY) for (const i of r.items || []) if (i.id === 'comfyui') delete i.address
    return r
  })
  // Create → Advanced: the samplers and schedulers this ComfyUI offers
  handle('h3:samplers', async () => {
    const [k, b] = await Promise.all([studio.comfy.objectInfo('KSamplerSelect'), studio.comfy.objectInfo('BasicScheduler')])
    return { samplers: comboOptions(k, 'KSamplerSelect', 'sampler_name') || [], schedulers: comboOptions(b, 'BasicScheduler', 'scheduler') || [] }
  })
  // Check my PC (the welcome wizard): this computer's parts, what's installed, and what to set up for it
  handle('hardware:scan', async () => {
    const s = readSettings(BASE)
    const local = s.target !== 'cloud' && isLocalUrl(s.comfyUrl)
    const [gpuInfo, ollama, running] = await Promise.all([app.getGPUInfo('complete').catch(() => null), ollamaStatus().catch(() => null), local ? comfyUp(s.comfyUrl).catch(() => false) : false])
    const setup = running ? await studio.checkSetup().catch(() => null) : null
    // nothing at the saved address: a ComfyUI on another usual port (the Desktop app's 8000, say), offered as "Use it"
    const elsewhere = local && !running ? await findComfyElsewhere(s.comfyUrl).catch(() => null) : null
    const foldersOf = async (url) => {
      const paths = url ? await fetch(`${url}/internal/folder_paths`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json()) : await studio.comfy.req('/internal/folder_paths', { timeout: 5000 })
      return (paths.diffusion_models || paths.checkpoints || []).map((p) => (Array.isArray(p) ? p[0] : p)).find((p) => p && fs.existsSync(p)) || null
    }
    let modelsFolder = null
    if (running || elsewhere) {
      try {
        modelsFolder = await foldersOf(running ? null : elsewhere)
      } catch {}
    }
    const launchers = findLaunchers()
    // the drive to measure: the running ComfyUI's models folder, else the chosen folder, else the folder the launcher
    // Techlit Studio would start keeps its ComfyUI in (a shortcut's target, the Desktop app's install folder)
    const home = (f) => comfyHome(f, { readLink: (p) => shell.readShortcutLink(p) })
    const comfyFolder = modelsFolder || s.comfyFolder || home(launcherFor(s)) || launchers.map((l) => home(l.path)).find(Boolean) || ''
    const harness = agentsStatus()
    const ids = new Set(MODEL_GROUPS.flatMap((g) => g.ids))
    const installs = {
      comfyRunning: !!running,
      comfyElsewhere: elsewhere,
      comfyFound: !!(running || elsewhere || s.comfyFolder || launchers.length),
      ollama: !!(ollama?.running || ollama?.installed),
      claude: !!harness.claude.installed,
      codex: !!harness.codex.installed,
      hermes: (() => {
        try {
          return !!chatFound().hermes
        } catch {
          return false
        }
      })(),
      voices: !!voices?.engine?.installed?.(),
      cloud: !!(s.cloud || s.runpod),
      modelsKnown: !!setup,
      modelsPresent: (setup?.items || []).filter((i) => i.kind === 'model' && i.status === 'ok').map((i) => i.model),
      modelSizes: Object.fromEntries((studio.manifest?.models || []).filter((m) => ids.has(m.id)).map((m) => [m.id, m.size || 0]))
    }
    const scan = await scanHardware({ electronGpu: gpuInfo, installs, comfyFolder, videosFolder: videosDir() })
    // testing: IV_STUDIO_FAKE_HARDWARE=<json file> swaps in made-up parts ({ gpus, ram, os, installs }) to see other tiers
    if (process.env.IV_STUDIO_FAKE_HARDWARE) {
      const fake = JSON.parse(fs.readFileSync(process.env.IV_STUDIO_FAKE_HARDWARE, 'utf8'))
      Object.assign(scan, fake, { installs: { ...scan.installs, ...(fake.installs || {}) } })
    }
    return { scan, rec: recommend(scan), promptEngine: s.promptEngine, onboarded: s.onboarded }
  })
  // what the wizard chose: the shot defaults and the writer, and that it's been done (so it doesn't open again)
  // plainWords / aiLevel: the welcome's "how much do you know" question (Simple words, words.js)
  handle('hardware:apply', ({ shotPrefs, promptEngine, hardware, plainWords, highContrast, aiLevel, accent, agentName, userName, chatEngine } = {}) => {
    const patch = { onboarded: new Date().toISOString() }
    if (['red', 'blue', 'purple', 'orange', 'mono'].includes(accent)) patch.accent = accent
    // you and your agent (Settings → You and your agent)
    if (typeof agentName === 'string') patch.agentName = agentName.trim().slice(0, 40)
    if (typeof userName === 'string') patch.userName = userName.trim().slice(0, 40)
    if (['claude', 'codex', 'hermes', 'local'].includes(chatEngine)) patch.chatEngine = chatEngine
    if (typeof plainWords === 'boolean') patch.plainWords = plainWords
    if (typeof highContrast === 'boolean') patch.highContrast = highContrast
    if (['new', 'some', 'lots'].includes(aiLevel)) patch.aiLevel = aiLevel
    if (shotPrefs) patch.shotPrefs = shotPrefs
    // the speed preset (speed.js) the wizard picked; Settings → Your PC can change it afterwards
    if (shotPrefs?.speed && isSpeed(shotPrefs.speed)) patch.speed = shotPrefs.speed
    if (hardware) patch.hardware = hardware
    if (promptEngine && ['local', 'openai', 'claude', 'codex', 'hermes'].includes(promptEngine)) patch.promptEngine = promptEngine
    return publicSettings(writeSettings(patch, BASE))
  })
  handle('setup:installNodes', () => studio.installNodePacks({ folder: readSettings(BASE).comfyFolder || null, onProgress: (u) => send('setup:nodes', u) }))

  // ---------- starting ComfyUI (comfylauncher.js) ----------
  // The launcher is comfylauncher.js launcherFor: the one picked in Settings, else the best one in the ComfyUI
  // folder picked there, else the best one found on this PC. The window hears
  // comfy:state ({state: 'starting' | 'up' | 'failed' | 'stopped', detail}) and rechecks when ComfyUI is up.
  let comfyStarting = null
  let comfyWait = null // the AbortController of startComfy's wait (comfy:stopWaiting, GitHub #50)
  const launchMarker = () => path.join(BASE, 'comfy-launch.json')
  const launcherOf = launcherFor
  const startComfy = () =>
    (comfyStarting ||= (async () => {
      const s = readSettings(BASE)
      if (!isLocalUrl(s.comfyUrl)) throw new Error('ComfyUI isn’t on this PC (Settings → ComfyUI), so Techlit Studio can’t start it.')
      if (await comfyUp(s.comfyUrl)) return { seconds: 0, already: true }
      const file = launcherOf(s)
      if (!file) throw new Error('No ComfyUI launcher found. Pick one in Settings → ComfyUI.')
      // already starting (Techlit Studio reopened while it booted, another window, or started by hand): wait for that one
      const marker = launchMarker()
      const running = recentLaunch(marker) ? null : sameComfy(await comfyProcesses(), { home: comfyHome(file, { readLink: (p) => shell.readShortcutLink(p) }), url: s.comfyUrl, launcher: file })
      const joining = !!(recentLaunch(marker) || running)
      send('comfy:state', { state: 'starting', detail: joining ? 'ComfyUI is already starting' : path.basename(file) })
      try {
        if (!joining) {
          noteLaunch(marker, file)
          launchComfy(file, { logFile: path.join(DATA, 'comfyui.log') })
        }
        comfyWait = new AbortController()
        const up = { ...(await waitUp(s.comfyUrl, { signal: comfyWait.signal })), joined: joining }
        send('comfy:state', { state: 'up', detail: `ComfyUI started in ${up.seconds} s.` })
        return up
      } catch (err) {
        send('comfy:state', { state: err.code === 'stopped' ? 'stopped' : 'failed', detail: err.message })
        throw err
      }
    })().finally(() => ((comfyStarting = null), (comfyWait = null))))
  // Stop waiting for a start: the window's Stop waiting, and Check again while ComfyUI isn't answering. Nothing is
  // closed (a launcher still asking its questions stays open). The launch note goes, so the next Start ComfyUI runs
  // the launcher again instead of joining the old wait. A ComfyUI that already answers is left to finish the wait.
  handle('comfy:stopWaiting', async () => {
    if (!comfyWait) return { stopped: false }
    if (await comfyUp(readSettings(BASE).comfyUrl)) return { stopped: false, up: true }
    if (!comfyWait) return { stopped: false }
    comfyWait.abort()
    fs.rmSync(launchMarker(), { force: true })
    return { stopped: true, message: STOPPED_WAITING }
  })
  handle('comfy:launcher', () => {
    const s = readSettings(BASE)
    const folder = s.comfyFolder && fs.existsSync(s.comfyFolder) ? s.comfyFolder : null
    return { chosen: s.comfyLauncher || null, using: launcherOf(s), folder, inFolder: folder ? launchersIn(folder) : [], found: findLaunchers(), autoStart: s.comfyAutoStart !== false, local: isLocalUrl(s.comfyUrl) && s.target !== 'cloud', starting: !!comfyStarting }
  })
  handle('comfy:chooseLauncher', async () => {
    const filters =
      process.platform === 'win32'
        ? [{ name: 'Shortcut, .bat or ComfyUI.exe', extensions: ['lnk', 'bat', 'cmd', 'exe'] }]
        : process.platform === 'darwin'
          ? [{ name: 'ComfyUI.app, a shell script or main.py', extensions: ['app', 'sh', 'py'] }]
          : [{ name: 'Shell script or main.py', extensions: ['sh', 'py', 'AppImage'] }]
    const r = await dialog.showOpenDialog(win, { title: 'Start ComfyUI with', properties: ['openFile'], filters })
    if (r.canceled || !r.filePaths[0]) return null
    writeSettings({ comfyLauncher: r.filePaths[0] }, BASE)
    return r.filePaths[0]
  })
  // The main ComfyUI folder: Techlit Studio starts it with the best launcher in it (or the one picked from it).
  handle('comfy:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Your ComfyUI folder', properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const dir = r.filePaths[0]
    if (!isComfyFolder(dir)) throw new Error(process.platform === 'win32' ? 'That folder doesn’t look like ComfyUI. Pick the folder that holds ComfyUI (its main.py, or run_nvidia_gpu.bat and the ComfyUI folder), or ComfyUI.exe’s folder.' : 'That folder doesn’t look like ComfyUI. Pick the folder that holds its main.py.')
    writeSettings({ comfyFolder: dir, comfyLauncher: '' }, BASE)
    return dir
  })
  handle('comfy:start', async () => {
    try {
      return await startComfy()
    } catch (err) {
      if (err.code === 'stopped') return { stopped: true, message: err.message } // the person stopped the wait
      throw err
    }
  })
  // Restart: ComfyUI-Manager's own restart when it's there (ComfyUI keeps its window and flags), else Techlit Studio
  // stops this ComfyUI (and the console of its .bat) and starts it again with the person's launcher. A ComfyUI
  // that is rendering or has work waiting isn't restarted unless force: the window asks first.
  let comfyRestarting = null
  const restartComfy = ({ force = false } = {}) =>
    (comfyRestarting ||= (async () => {
      const s = readSettings(BASE)
      if (!isLocalUrl(s.comfyUrl) || s.target === 'cloud') throw new Error('ComfyUI isn’t on this PC (Settings → ComfyUI), so Techlit Studio can’t restart it.')
      const t0 = Date.now()
      if (!(await comfyUp(s.comfyUrl))) return { ...(await startComfy()), restarted: false }
      if (!force) {
        const q = await fetch(`${s.comfyUrl}/queue`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => null)
        const busy = (q?.queue_running?.length || 0) + (q?.queue_pending?.length || 0)
        if (busy) {
          const err = new Error(`ComfyUI is working on ${busy} job${busy === 1 ? '' : 's'}. Restarting stops ${busy === 1 ? 'it' : 'them'}.`)
          err.code = 'busy'
          throw err
        }
      }
      send('comfy:state', { state: 'restarting', detail: 'Restarting ComfyUI' })
      try {
        let via = null
        const comfy = { url: s.comfyUrl, headers: (h = {}) => h }
        for (const route of ['/manager/reboot', '/v2/manager/reboot']) {
          try {
            await managerReq(comfy, route, { method: 'POST', json: {}, timeout: 8000 })
            via = 'manager'
          } catch (err) {
            if (err.code === 'missing') continue
            if (err.code === 'down' || /did not answer/.test(err.message)) via = 'manager' // the restart drops the connection
          }
          break
        }
        if (via === 'manager' && !(await waitDown(s.comfyUrl, { timeoutMs: 20000 }))) via = null
        if (via !== 'manager') {
          const file = launcherOf(s)
          if (!file) throw new Error('No ComfyUI launcher found to start it again. Pick one in Settings → ComfyUI.')
          const proc = sameComfy(await comfyProcesses(), { home: comfyHome(file, { readLink: (p) => shell.readShortcutLink(p) }), url: s.comfyUrl, launcher: file })
          if (!proc) throw new Error('Techlit Studio can’t tell which program is this ComfyUI, so it can’t restart it. Close ComfyUI’s window, then press Start ComfyUI.')
          await stopComfy(proc)
          if (!(await waitDown(s.comfyUrl, { timeoutMs: 30000 }))) throw new Error('ComfyUI didn’t stop. Close its window, then press Start ComfyUI.')
          via = 'launcher'
          fs.rmSync(path.join(BASE, 'comfy-launch.json'), { force: true }) // a fresh start, not a join
          await startComfy()
        } else await waitUp(s.comfyUrl)
        const seconds = Math.round((Date.now() - t0) / 1000)
        send('comfy:state', { state: 'up', detail: `ComfyUI restarted in ${seconds} s.` })
        return { restarted: true, via, seconds }
      } catch (err) {
        send('comfy:state', { state: 'failed', detail: err.message })
        throw err
      }
    })().finally(() => (comfyRestarting = null)))
  handle('comfy:restart', async (opts) => {
    try {
      return await restartComfy(opts || {})
    } catch (err) {
      if (err.code === 'busy') return { busy: true, message: err.message } // the window asks, then sends force
      throw err
    }
  })

  // ---------- Get ComfyUI for me (comfyinstall.js): the official portable build, for a PC with no ComfyUI ----------
  // The window hears comfy:install ({ phase: download | check | unpack | start | done | error, got, total, rate,
  // left, files, error }). It keeps going if the window is closed or reloaded; cloud and other ComfyUIs are untouched.
  const comfyInstaller = new ComfyInstaller({ onProgress: (s) => send('comfy:install', s) })
  const installPlan = async () => {
    const scan = await scanHardware({ electronGpu: await app.getGPUInfo('complete').catch(() => null) })
    const build = pickBuild(scan)
    let asset = null
    if (build.ok) asset = await latestAsset(build.asset).catch((err) => ({ error: err.message }))
    return { build, asset, scan }
  }
  handle('comfy:installPlan', async () => {
    const s = readSettings(BASE)
    const { build, asset, scan } = await installPlan()
    const folder = suggestFolder(scan.drives || [])
    return {
      build,
      asset,
      folder,
      free: folder ? freeBytes(folder) : null,
      state: comfyInstaller.state,
      // a ComfyUI Techlit Studio can already start: the button isn't offered then
      // IV_STUDIO_PRETEND_NO_COMFY (test copies only): show the button on a PC that has a ComfyUI
      found: TEST_COPY && process.env.IV_STUDIO_PRETEND_NO_COMFY ? false : findLaunchers().length > 0 || !!(s.comfyFolder && fs.existsSync(s.comfyFolder)) || !!s.comfyLauncher
    }
  })
  // Settings → Folders → Finished videos (and the welcome wizard): where exports and cloud renders brought home go
  const videosState = () => {
    const s = readSettings(BASE)
    const dir = videosDir()
    let free = null
    try {
      let p = dir
      while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p)
      free = freeBytes(p)
    } catch {}
    return { path: dir, custom: !!s.videosFolder && !INCOGNITO, incognito: INCOGNITO, free }
  }
  handle('folders:videos', async () => videosState())
  handle('folders:chooseVideos', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where finished videos go', defaultPath: videosDir(), properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const dir = r.filePaths[0]
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    writeSettings({ videosFolder: dir }, BASE)
    return videosState()
  })
  handle('folders:resetVideos', async () => (writeSettings({ videosFolder: '' }, BASE), videosState()))
  handle('comfy:chooseInstallFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where to put ComfyUI', properties: ['openDirectory', 'createDirectory'] })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('comfy:installCheck', async ({ folder, size } = {}) => checkFolder(folder, { size, freeOf: freeBytes }))
  handle('comfy:install', async ({ folder } = {}) => {
    const { build, asset } = await installPlan()
    if (!build.ok) throw new Error(build.reason)
    if (!asset || asset.error) throw new Error(asset?.error || 'Couldn’t find ComfyUI’s download.')
    const problem = checkFolder(folder, { size: asset.size, freeOf: freeBytes })
    if (problem) throw new Error(problem)
    const dir = await comfyInstaller.install({ folder, asset })
    // Techlit Studio starts it the way it starts any ComfyUI: with the folder's run_nvidia_gpu.bat
    writeSettings({ comfyFolder: dir, comfyLauncher: '' }, BASE)
    // IV_STUDIO_COMFY_INSTALL_NOSTART (test copies only): stop before starting it (a second ComfyUI on this PC's port)
    if (TEST_COPY && process.env.IV_STUDIO_COMFY_INSTALL_NOSTART) return (send('comfy:install', { ...comfyInstaller.state, phase: 'done', done: true, started: false, startError: 'Not started (test copy).' }), { dir, version: asset.version })
    send('comfy:install', { ...comfyInstaller.state, phase: 'start', done: false })
    try {
      await startComfy()
      send('comfy:install', { ...comfyInstaller.state, phase: 'done', done: true, started: true })
    } catch (err) {
      send('comfy:install', { ...comfyInstaller.state, phase: 'done', done: true, started: false, startError: err.message })
    }
    return { dir, version: asset.version }
  })
  handle('comfy:installCancel', () => comfyInstaller.cancel())

  // ---------- the data folder (Settings → Data folder; datafolder.js) ----------
  // Moves Techlit Studio's own data (not ComfyUI's models or renders, which live in ComfyUI) to another folder:
  // copy, check, point the default folder at it, restart. The window hears data:progress
  // ({ phase: 'counting' | 'copying' | 'copied' | 'checking' | 'checked' | 'done', done, total, file }).
  let moving = false
  const canMove = () => !PORTABLE && LOCATION.source !== 'env' && !LOCATION.missing
  const whyNot = () =>
    PORTABLE
      ? 'This is the portable copy: its data folder is the “data” folder beside Techlit Studio.exe. Move the whole Techlit Studio folder to move it.'
      : LOCATION.source === 'env'
        ? 'IV_STUDIO_DATA sets the data folder on this PC, so it can’t be moved from here.'
        : 'The data folder can’t be moved from this copy.'
  const target = (picked) => chooseTarget(picked, { from: BASE, defaultDir: LOCATION.defaultDir })
  handle('data:info', () => ({
    dir: BASE,
    source: LOCATION.missing ? 'default' : LOCATION.source,
    defaultDir: LOCATION.defaultDir,
    moved: LOCATION.missing ? LOCATION.dir : null,
    portable: PORTABLE,
    canMove: canMove(),
    whyNot: canMove() ? null : whyNot(),
    moving,
    old: oldCopy(LOCATION.defaultDir, BASE),
    free: freeBytes(BASE)
  }))
  handle('data:size', async () => {
    const items = await listData(BASE)
    return { bytes: items.reduce((n, i) => n + i.size, 0), files: items.filter((i) => !i.dir).length }
  })
  // What's using the space, by top-level folder ("What's inside" in Settings → Data folder).
  handle('data:breakdown', async () => {
    const items = await listData(BASE)
    const by = new Map()
    for (const i of items) {
      if (i.dir || i.link) continue
      const top = i.rel.split(path.sep)[0]
      by.set(top, (by.get(top) || 0) + i.size)
    }
    return [...by].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes)
  })
  handle('data:choose', async () => {
    if (!canMove()) throw new Error(whyNot())
    const r = await dialog.showOpenDialog(win, { title: 'Move Techlit Studio’s data to…', properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const to = target(r.filePaths[0])
    return { to, free: freeBytes(to) }
  })
  handle('data:move', async (picked) => {
    if (!canMove()) throw new Error(whyNot())
    if (moving) throw new Error('Techlit Studio is already moving its data.')
    const to = target(picked)
    const keepDir = fs.existsSync(to)
    const entries = movableEntries(BASE)
    moving = true
    try {
      const copied = await copyData(BASE, to, { entries, onProgress: (p) => send('data:progress', p) })
      await verifyCopy(to, copied, { onProgress: (p) => send('data:progress', p) })
      writePointer(LOCATION.defaultDir, { to, from: BASE, entries: copied.entries })
      send('data:progress', { phase: 'done', done: copied.bytes, total: copied.bytes })
      return { to, bytes: copied.bytes, files: copied.files.length }
    } catch (err) {
      await discardCopy(to, entries, { keepDir })
      throw err
    } finally {
      moving = false
    }
  })
  // Restarts on the new folder once a move is done.
  handle('data:restart', () => {
    voices?.release()
    setTimeout(() => (app.relaunch(), app.exit(0)), 200)
    return true
  })
  handle('data:removeOld', () => removeOldCopy(LOCATION.defaultDir, BASE))
  handle('data:open', () => shell.openPath(BASE))

  // ---------- updating ComfyUI, its node packs and ComfyUI-Manager (studio.js, comfyupdate.js) ----------
  // The window hears setup:updates ({ phase: 'snapshot' | 'updating' | 'restoring' | 'restarting' | 'done', done, total }).
  handle('setup:updates:check', () => studio.comfyUpdates({ launcher: launcherFor(readSettings(BASE)) }))
  handle('setup:updates:run', () => {
    const s = readSettings(BASE)
    return studio.updateComfy({ folder: s.comfyFolder || null, launcher: launcherFor(s), onProgress: (u) => send('setup:updates', u) })
  })
  handle('setup:updates:undo', () => studio.undoComfyUpdate({ folder: readSettings(BASE).comfyFolder || null, start: startComfy, onProgress: (u) => send('setup:updates', u) }))
  handle('setup:updates:installManager', () => studio.installManager({ folder: readSettings(BASE).comfyFolder || null, onProgress: (u) => send('setup:nodes', u) }))
  // Settings -> Agents: what to paste into an agent, and the Claude Code skill (with this install's command).
  const skillFile = path.join(app.getPath('home'), '.claude', 'skills', 'iv-studio', 'SKILL.md')
  const skillText = () => skillMarkdown(readGuide(resourcesDir(path.join(app.getAppPath(), 'resources'))), mcpCommand())
  handle('agents:info', () => {
    const installed = fs.existsSync(skillFile)
    return { paste: pasteMessage(mcpCommand()), skillFile, skillInstalled: installed, skillCurrent: installed && fs.readFileSync(skillFile, 'utf8') === skillText() }
  })
  handle('agents:installSkill', () => {
    fs.mkdirSync(path.dirname(skillFile), { recursive: true })
    fs.writeFileSync(skillFile, skillText())
    return skillFile
  })
  // Installing Claude Code or Codex for the person (agentinstall.js): the maker's own installer, one at a time, its
  // lines shown as it goes (agents:setupChanged); then a window to sign in. A test copy can stand in an installer
  // (IV_STUDIO_TEST_INSTALL, a .cmd taking the agent's name) and keeps "signed in" as a marker in its test home.
  let agentInstall = null // { engine, status: 'running' | 'done' | 'failed', lines, error, run }
  const installView = () => (agentInstall ? { engine: agentInstall.engine, status: agentInstall.status, lines: agentInstall.lines.slice(-6), error: agentInstall.error } : null)
  const testHome = () => TEST_COPY && !!process.env.IV_STUDIO_TEST_HOME
  const testSigned = (engine) => path.join(agentHome().home, `.iv-test-signed-in-${engine}`)
  const isSignedIn = (engine, exe) => (testHome() ? Promise.resolve(!!exe && fs.existsSync(testSigned(engine))) : signedIn(engine, exe, { env: agentHome().extra }))
  const agentSetup = async () => {
    const found = agentsFound()
    const one = async (engine) => ({ ...AGENT_INFO[engine], installed: !!found[engine], signedIn: found[engine] ? await isSignedIn(engine, found[engine]) : false })
    const [claude, codex] = await Promise.all([one('claude'), one('codex')])
    return { platform: process.platform, claude, codex, install: installView() }
  }
  const pushSetup = () => agentSetup().then((s) => send('agents:setupChanged', s), () => {})
  handle('agents:setup', () => agentSetup())
  handle('agents:install', (engine) => {
    if (!AGENT_INFO[engine]) throw new Error('Techlit Studio can install Claude or ChatGPT.')
    if (agentInstall?.status === 'running') throw new Error(`${AGENT_INFO[agentInstall.engine].name} is still installing.`)
    const stand = TEST_COPY && process.env.IV_STUDIO_TEST_INSTALL
    const state = { engine, status: 'running', lines: [], error: null, run: null }
    agentInstall = state
    state.run = runInstall(engine, {
      env: agentHome().extra,
      override: stand ? { command: stand, args: [engine] } : null,
      onLine: (line) => {
        state.lines.push(line)
        if (state.lines.length > 50) state.lines.shift()
        if (agentInstall === state) send('agents:setupChanged', { install: installView() })
      }
    })
    pushSetup()
    state.run.promise.then((r) => {
      const there = !!agentsFound()[engine]
      state.status = r.ok && there ? 'done' : 'failed'
      state.error = r.ok && !there ? `The installer finished, but Techlit Studio can't find ${AGENT_INFO[engine].name} yet. Restart Techlit Studio, or install it from ${AGENT_INFO[engine].site}` : r.error
      if (agentInstall === state) pushSetup()
    })
    return true
  })
  handle('agents:stopInstall', () => {
    if (agentInstall?.status === 'running') agentInstall.run.stop()
    return true
  })
  handle('agents:signIn', (engine) => {
    if (!AGENT_INFO[engine]) throw new Error('Techlit Studio can sign in to Claude or ChatGPT.')
    const exe = agentsFound()[engine]
    if (!exe) throw new Error(`${AGENT_INFO[engine].name} isn't installed yet.`)
    if (testHome()) fs.writeFileSync(testSigned(engine), 'test')
    else openSignIn(engine, exe, { env: agentHome().extra })
    return true
  })
  // The Dashboard's "Let Claude Code make it": the person's own agent makes their idea inside Techlit Studio (agentrun.js).
  // The writer chosen in Settings when it's Claude Code or Codex, else whichever is installed, Claude Code first. A test
  // copy can stand in a recorded agent (IV_STUDIO_TEST_AGENT, a .cmd or program printing an agent's stream).
  let agentRun = null
  let agentRenders = []
  let agentPoll = null
  const agentPick = () => {
    const found = TEST_COPY && process.env.IV_STUDIO_TEST_AGENT ? { claude: process.env.IV_STUDIO_TEST_AGENT, codex: null } : agentsFound()
    const s = readSettings(BASE)
    // your agent (Settings → You and your agent) when it can run Dashboard ideas (Claude Code or Codex), else the prompt
    // writer's, else whichever is installed
    const pick = ['claude', 'codex'].includes(s.chatEngine) && found[s.chatEngine] ? s.chatEngine : ['claude', 'codex'].includes(s.promptEngine) && found[s.promptEngine] ? s.promptEngine : found.claude ? 'claude' : found.codex ? 'codex' : null
    return { pick, exe: pick ? found[pick] : null, installed: { claude: !!found.claude, codex: !!found.codex } }
  }
  const agentView = () => (agentRun ? { ...agentRun.state(), renders: agentRenders } : null)
  const agentStatus = () => {
    const { pick, installed } = agentPick()
    return { pick, name: pick ? (readSettings(BASE).agentName || '').trim() || AGENT_NAMES[pick] : null, installed, cloud: readSettings(BASE).target === 'cloud', run: agentView() }
  }
  // the takes the run started, as the panel shows them: name, status and progress
  const refreshAgentRenders = async () => {
    if (!agentRun) return
    const out = []
    for (const id of agentRun.jobs()) {
      try {
        const j = await studio.refreshJob(id)
        out.push({ id, name: j.name, kind: j.kind, status: j.status, progress: j.progress ? Math.round((100 * j.progress.value) / Math.max(1, j.progress.max)) : null, projectId: j.projectId || null })
      } catch {
        out.push({ id, status: 'unknown' })
      }
    }
    agentRenders = out
    send('agentRun:changed', agentView())
    const running = agentRun.state().status === 'running' || out.some((r) => ['queued', 'running'].includes(r.status))
    if (!running) clearInterval(agentPoll), (agentPoll = null)
  }
  handle('agentRun:status', agentStatus)
  handle('agentRun:start', (idea) => {
    const text = String(idea || '').trim().slice(0, 2000)
    if (!text) throw new Error('Type what you want to make first.')
    if (agentRun && agentRun.state().status === 'running') throw new Error(`${agentRun.state().name} is still working on the last idea. Stop it first.`)
    if (chatTurn) throw new Error(`${chat.name} is answering in the chat. Wait for it, or stop it there.`)
    if (readSettings(BASE).target === 'cloud') throw new Error('Techlit Studio is set to render on the cloud. Your agent only renders on this PC (free): switch Cloud to This PC, or press Make it.')
    const { pick, exe } = agentPick()
    if (!pick) throw new Error('Neither Claude nor ChatGPT is installed on this PC.')
    const mcp = mcpCommand()
    const extraEnv = {}
    for (const k of ['IV_STUDIO_DATA', 'IV_STUDIO_USER_DATA']) if (process.env[k]) extraEnv[k] = process.env[k]
    agentRenders = []
    const s = readSettings(BASE)
    agentRun = startAgentRun({
      engine: pick,
      exe,
      idea: text,
      mcp,
      model: pick === 'claude' ? s.claudeModel || '' : s.codexModel || '',
      agentName: (s.agentName || '').trim(),
      extraEnv,
      onChange: (state) => {
        send('agentRun:changed', { ...state, renders: agentRenders })
        if (state.jobs.length && !agentPoll) agentPoll = setInterval(refreshAgentRenders, 3000)
        if (state.endedAt) refreshAgentRenders()
      }
    })
    return agentView()
  })
  handle('agentRun:stop', async () => {
    if (!agentRun) return null
    agentRun.stop()
    for (const id of agentRun.jobs()) await studio.cancelJob(id).catch(() => {})
    await refreshAgentRenders()
    return agentView()
  })
  // close the panel of a finished run
  handle('agentRun:dismiss', () => {
    if (agentRun && agentRun.state().status !== 'running') (agentRun = null), (agentRenders = [])
    send('agentRun:changed', agentView())
    return null
  })
  // The chat panel (agentchat.js): the person's own Claude Code or Codex with every Techlit Studio tool, asking first for
  // anything that deletes, costs money, installs or changes Settings. One open chat; one message at a time; chats
  // saved under the data folder's chats. A test copy can stand in an agent (IV_STUDIO_TEST_CHAT).
  const chatsRoot = path.join(DATA, 'chats')
  let chat = null
  let chatTurn = null
  let chatRenders = []
  let chatPoll = null
  // Hermes (hermesacp.js) joins the chat only: the prompt writer and Dashboard ideas stay with Claude Code and Codex.
  // A test copy can stand in a Hermes ACP server too (IV_STUDIO_TEST_HERMES: a command line).
  // Local AI (localchat.js): Ollama on this PC, or an Ollama elsewhere set in Settings → Prompt writer
  const localFound = () => ollamaExe() || (!ollamaIsLocal() ? 'remote' : null)
  const chatFound = () => {
    if (TEST_COPY && process.env.IV_STUDIO_TEST_CHAT) return { claude: process.env.IV_STUDIO_TEST_CHAT, codex: null, hermes: process.env.IV_STUDIO_TEST_HERMES || null, local: localFound() }
    const { env, home } = agentHome()
    return { ...agentsFound(), hermes: (TEST_COPY && process.env.IV_STUDIO_TEST_HERMES) || findHermes(env, home), local: localFound() }
  }
  const chatPreferred = (found) => {
    const s = readSettings(BASE)
    if (['claude', 'codex', 'hermes', 'local'].includes(s.chatEngine) && found[s.chatEngine]) return s.chatEngine
    return ['claude', 'codex'].includes(s.promptEngine) && found[s.promptEngine] ? s.promptEngine : found.claude ? 'claude' : found.codex ? 'codex' : found.hermes ? 'hermes' : found.local ? 'local' : null
  }
  // The spending limit (spending.js): the chat's MCP server asks this desk before a paid step, and borrows the
  // Comfy.org key from it, with a token that only lives as long as one chat turn.
  let spendDesk = null
  const deskFor = () =>
    (spendDesk ||= startSpendDesk({
      dataDir: BASE,
      settings: () => readSettings(BASE),
      key: () => comfyKey() || null,
      // a test copy can stand in a balance (IV_STUDIO_TEST_BALANCE); it has no Comfy.org key of its own
      balance: async () => (TEST_COPY && process.env.IV_STUDIO_TEST_BALANCE ? Number(process.env.IV_STUDIO_TEST_BALANCE) : comfyKey() ? (await getBalance(comfyKey())).credits : null),
      onSpend: (turn, entry, { spent, budget }) => {
        const c = turn.chat
        if (!c) return
        c.entries.push({ kind: 'spent', credits: entry.credits, usd: entry.usd, auto: entry.auto, today: todayLabel(budget, spent) })
        if (chat === c) pushChat()
      }
    }))
  const spendToday = () => {
    const budget = budgetOf(readSettings(BASE))
    return { ...budget, spent: spentToday(readLedger(BASE)), label: todayLabel(budget, spentToday(readLedger(BASE))) }
  }
  const chatView = () => (chat ? { ...chat, busy: !!chatTurn, renders: chatRenders, spending: spendToday() } : null)
  const pushChat = () => send('chat:changed', chatView())
  const chatJobs = () => [...new Set([...(chat?.jobs || []), ...(chatTurn?.jobs() || [])])].slice(-4)
  const refreshChatRenders = async () => {
    const out = []
    for (const id of chatJobs()) {
      try {
        const j = await studio.refreshJob(id)
        out.push({ id, name: j.name, kind: j.kind, status: j.status, progress: j.progress ? Math.round((100 * j.progress.value) / Math.max(1, j.progress.max)) : null, projectId: j.projectId || null })
      } catch {
        out.push({ id, status: 'unknown' })
      }
    }
    chatRenders = out
    pushChat()
    if (!chatTurn && !out.some((r) => ['queued', 'running'].includes(r.status))) clearInterval(chatPoll), (chatPoll = null)
  }
  const watchChatRenders = () => {
    if (!chatPoll) chatPoll = setInterval(refreshChatRenders, 3000)
  }
  const chatId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const chatEngine = (engine) => {
    const found = chatFound()
    const e = engine || chatPreferred(found)
    if (!e || !AGENT_NAMES[e]) throw new Error('Install Claude, ChatGPT, Hermes or Ollama (for Local AI) first: the chat uses your own.')
    if (!found[e]) throw new Error(`${AGENT_NAMES[e]} isn't installed on this PC.`)
    return e
  }
  handle('chat:status', () => {
    const found = chatFound()
    const s = readSettings(BASE)
    return { installed: { claude: !!found.claude, codex: !!found.codex, hermes: !!found.hermes, local: !!found.local }, localModel: s.localChatModel || s.ollamaModel || '', preferred: chatPreferred(found), chat: chatView(), chats: listChats(chatsRoot).slice(0, 20), agentName: (s.agentName || '').trim(), userName: (s.userName || '').trim() }
  })
  handle('chat:new', (engine) => {
    if (chatTurn) throw new Error(`${chat.name} is still answering. Stop it first.`)
    chat = newChat({ id: chatId(), engine: chatEngine(engine) })
    chatRenders = []
    pushChat()
    return chatView()
  })
  handle('chat:open', (id) => {
    if (chatTurn) throw new Error(`${chat.name} is still answering. Stop it first.`)
    const c = loadChat(chatsRoot, String(id || ''))
    if (!c) throw new Error('That chat is gone.')
    chat = c
    chatRenders = []
    pushChat()
    refreshChatRenders()
    return chatView()
  })
  handle('chat:send', async ({ text, context, engine, files = [] } = {}) => {
    const attached = (Array.isArray(files) ? files : []).filter((p) => typeof p === 'string' && fs.existsSync(p)).map(attachmentOf).filter((a) => a.kind).slice(0, MAX_ATTACH)
    const message = String(text || '').trim().slice(0, 8000) || (attached.length ? 'Here are some files.' : '')
    if (!message) throw new Error('Type a message first.')
    // the spend desk's address, before anything else (the only wait here)
    let deskUrl = null
    try {
      deskUrl = await deskFor().url
    } catch {
      /* no desk: paid steps still ask, with the price, as before */
    }
    if (chatTurn) throw new Error(`${chat.name} is still answering. Stop it first, or wait.`)
    if (agentRun && agentRun.state().status === 'running') throw new Error(`${agentRun.state().name} is making the Dashboard idea. Wait for it, or stop it there.`)
    if (!chat) chat = newChat({ id: chatId(), engine: chatEngine(engine) })
    const exe = chatFound()[chat.engine]
    if (!exe) throw new Error(`${chat.name} isn't installed on this PC.`)
    const current = chat
    // Codex doesn't report its window: its models cache does (harness.js codexWindow)
    if (current.engine === 'codex') {
      const cw = codexWindow(readSettings(BASE).codexModel || '')
      if (cw) applyUsage(current, { window: cw.window, model: cw.model })
    }
    current.turnCalls = 0
    current.entries.push({ kind: 'you', text: message, at: new Date().toISOString(), ...(attached.length ? { files: attached.map((a) => ({ name: a.name, kind: a.kind, path: a.path })) } : {}) })
    if (!current.title) current.title = message.slice(0, 80)
    saveChat(chatsRoot, current)
    const s = readSettings(BASE)
    const extraEnv = {}
    for (const k of ['IV_STUDIO_DATA', 'IV_STUDIO_USER_DATA']) if (process.env[k]) extraEnv[k] = process.env[k]
    // this turn's own pass to the spend desk; dropped when the turn ends
    const deskToken = deskUrl ? spendDesk.issue({ chat: current }) : null
    if (deskToken) Object.assign(extraEnv, { IV_STUDIO_AGENT_APP: deskUrl, IV_STUDIO_AGENT_TOKEN: deskToken })
    // an overnight batch started in this turn reports back to this chat
    extraEnv.IV_STUDIO_CHAT_ID = current.id
    // who the activity log says took each step (activity.js)
    extraEnv.IV_STUDIO_AGENT_NAME = `${AGENT_NAMES[current.engine]} in the chat`
    setTimeout(watchBatches, 5000)
    // what the agent should know without asking: the page and what's picked on it (the window's), plus what's
    // rendering or waiting and the newest failure (here)
    const fullContext = context && typeof context === 'object' ? { ...context } : chatContext ? { ...chatContext } : {}
    try {
      const q = await Promise.race([studio.renderQueue(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000))])
      fullContext.renders = (q.items || []).slice(0, 6).map((i) => ({ state: i.state, name: i.name, kind: i.kind, ours: i.ours, percent: i.progress?.max ? Math.round((100 * i.progress.value) / i.progress.max) : null }))
    } catch {
      /* ComfyUI busy or down: the agent can still ask */
    }
    try {
      fullContext.problem = studio.recentProblem()
    } catch {}
    const turn = startChatTurn({
      engine: current.engine,
      exe,
      dir: path.join(chatsRoot, current.id),
      session: current.session,
      message: withAttachments(message, attached),
      context: fullContext,
      mcp: mcpCommand(),
      model: current.engine === 'claude' ? s.claudeModel || '' : current.engine === 'codex' ? s.codexModel || '' : current.engine === 'local' ? s.localChatModel || s.ollamaModel || '' : s.hermesModel || '',
      // Local AI answers from the CPU while ComfyUI renders, so the render keeps the graphics card
      cpu: (fullContext.renders || []).some((r) => r.state === 'running'),
      names: { agentName: s.agentName, userName: s.userName },
      extraEnv,
      onEvent: (e) => {
        // show_in_app: the window goes there and lights it up (App.jsx)
        if (e.type === 'show') send('chat:show', e.show)
        applyChatEvent(current, e)
        if (chat === current) pushChat()
        if (turn && turn.jobs().length) watchChatRenders()
      }
    })
    chatTurn = turn
    pushChat()
    turn.promise.then((r) => {
      if (deskToken) spendDesk?.revoke(deskToken)
      current.jobs = [...new Set([...current.jobs, ...r.jobs])]
      if (r.session) current.session = r.session
      const last = current.entries[current.entries.length - 1]
      if (!r.ok && r.error && !(last?.kind === 'problem' && last.text === r.error)) current.entries.push({ kind: 'problem', text: r.error })
      current.updatedAt = new Date().toISOString()
      if (chatTurn === turn) chatTurn = null
      try {
        saveChat(chatsRoot, current)
        pruneChats(chatsRoot)
      } catch {
        /* a full drive shouldn't take the chat down */
      }
      if (current.jobs.length) watchChatRenders()
      refreshChatRenders()
    })
    return chatView()
  })
  handle('chat:spending', () => spendToday())
  // Overnight batches (batches.js): while any runs, the PC stays awake; each shot's takes are ranked as it finishes,
  // and when all are done the report goes into the chat that started it (and a notification, if the window is away)
  const batchStore = new Batches({ dir: path.join(DATA, 'batches') })
  let batchTimer = null
  let awake = null
  let batchBusy = false
  const jobOrNull = async (id) => {
    try {
      return await studio.refreshJob(id)
    } catch {
      try {
        return studio.getJob(id, { refresh: false })
      } catch {
        return null
      }
    }
  }
  const buildDailies = (b, jobs) => makeDailies({ batch: b, jobs, outDir: path.join(videosDir(), 'Dailies'), ffmpeg: edits.ffmpeg, font: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'fonts', 'BarlowCondensed-SemiBold.ttf'), localCopy: (o, dir) => studio.localCopy(o, dir), probe: (f) => edits.probe(f) })
  const reportBatch = (b, report) => {
    const entry = { kind: 'report', title: report.title, text: report.text, picks: report.picks, dailies: report.dailies || null, batchId: b.id, at: new Date().toISOString() }
    const target = chat && chat.id === b.chatId ? chat : b.chatId ? loadChat(chatsRoot, b.chatId) : null
    if (target) {
      target.entries.push(entry)
      target.updatedAt = entry.at
      saveChat(chatsRoot, target)
      if (target === chat) pushChat()
    }
    if (Notification.isSupported() && !win?.isFocused()) new Notification({ title: 'Your overnight batch is done', body: report.text.slice(0, 180) }).show()
  }
  async function watchBatches() {
    if (batchBusy) return
    batchBusy = true
    try {
      const running = batchStore.running()
      // the PC stays up while anything is queued (the screen may still turn off)
      if (running.length && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
      if (!running.length && awake !== null) (powerSaveBlocker.stop(awake), (awake = null))
      for (const b of running) {
        const jobs = {}
        for (const j of b.jobs) jobs[j.jobId] = await jobOrNull(j.jobId)
        const st = batchState(b, jobs)
        if (!st.done) continue
        // rank what finished (the window's own pump may have done some already)
        for (const j of b.jobs) {
          const job = jobs[j.jobId]
          if (job?.status === 'success' && !job.ranking && ranker) {
            await ranker.rank(j.jobId).catch(() => null)
            jobs[j.jobId] = await jobOrNull(j.jobId)
          }
        }
        const report = batchReport(b, jobs)
        // the dailies: a reel of every take with a title card each, and notes on what to look at first (dailies.js)
        report.dailies = await buildDailies(b, jobs).catch(() => null)
        batchStore.save({ ...b, status: 'reported', reportedAt: new Date().toISOString(), summary: report.text, dailies: report.dailies })
        reportBatch(b, report)
      }
      if (!batchStore.running().length && awake !== null) (powerSaveBlocker.stop(awake), (awake = null))
    } catch {
      /* a bad batch file shouldn't stop the others: try again next time */
    } finally {
      batchBusy = false
      clearTimeout(batchTimer)
      batchTimer = setTimeout(watchBatches, batchStore.running().length ? 30000 : 5 * 60000)
    }
  }
  setTimeout(watchBatches, 8000)
  handle('batches:list', () => batchStore.list().slice(0, 20))
  // the dailies again (or for a batch from before they existed): the reel and the notes, then open the folder
  handle('batches:dailies', async (id) => {
    const b = batchStore.get(id)
    const jobs = {}
    for (const j of b.jobs) jobs[j.jobId] = await jobOrNull(j.jobId)
    const d = await buildDailies(b, jobs)
    batchStore.save({ ...batchStore.get(id), dailies: d })
    return d
  })
  handle('files:open', async (file) => {
    if (!file || !fs.existsSync(file)) throw new Error('That file is gone.')
    const err = await shell.openPath(file)
    if (err) throw new Error(err)
    return true
  })
  // "Undo this change" on an edit the agent changed: the edit goes back as it was (an open edit reloads, and the
  // editor's own Ctrl+Z can still step back over it)
  handle('chat:undo', (undoId) => {
    if (!chat) throw new Error('No chat open.')
    const entry = chat.entries.find((x) => x.kind === 'undo' && x.id === undoId)
    if (!entry) throw new Error('No such change in this chat.')
    const r = undoEditChange(path.join(chatsRoot, chat.id), undoId, (editId, fields) => edits.save(editId, fields))
    entry.done = true
    saveChat(chatsRoot, chat)
    pushChat()
    return r
  })
  handle('chat:answer', ({ id, allow } = {}) => !!chatTurn?.answer(String(id || ''), !!allow))
  handle('chat:popout', () => (openChatWindow(), true))
  // back into the app: the popped-out window closes and the main window opens its panel
  // back into the app: the chat's window closes, and then the main window opens its panel (on 'closed', so the main
  // window no longer counts the chat as popped out)
  handle('chat:dock', () => {
    if (chatWin && !chatWin.isDestroyed()) {
      dockAfterClose = true
      chatWin.close()
    } else if (win && !win.isDestroyed()) win.webContents.send('chat:docked', true)
    return true
  })
  handle('chat:popped', () => !!(chatWin && !chatWin.isDestroyed()))
  // a question from a button in the main window ("Ask Claude Code to fix it") while the chat is in its own window
  handle('chat:forwardAsk', (detail) => {
    if (!chatWin || chatWin.isDestroyed()) return false
    chatWin.webContents.send('chat:ask', detail)
    chatWin.show()
    chatWin.focus()
    return true
  })
  handle('chat:pin', (on) => {
    if (chatWin && !chatWin.isDestroyed()) chatWin.setAlwaysOnTop(!!on)
    return !!on
  })
  handle('chat:setContext', (ctx) => {
    chatContext = ctx && typeof ctx === 'object' ? ctx : null
    return true
  })
  // a link in the popped-out chat (a shot, an edit, a film): the main window goes there and comes to the front
  handle('chat:openInApp', (where) => {
    if (win && !win.isDestroyed()) win.webContents.send('app:open', where), win.show(), win.focus()
    return true
  })
  // ---------- talking to the chat (ChatPanel's mic): Techlit Studio's own Whisper, and its voices to read replies ----------
  // bytes: what the window recorded (webm/opus). The words come back; the window sends them as the message.
  handle('chat:hear', async (bytes) => {
    const st = voices.status()
    if (!st.installed) throw Object.assign(new Error('Talking to the chat needs Techlit Studio’s voices set up once: Audio → Voices → Set up voices (about 12 GB, free).'), { code: 'voices' })
    const buf = Buffer.from(bytes || [])
    if (buf.length < 2000) throw new Error('That was too short to hear. Hold the mic a little longer.')
    if (buf.length > 40 * 1024 * 1024) throw new Error('That recording is too long for one message.')
    const file = path.join(os.tmpdir(), `ivs-hear-${Date.now().toString(36)}.webm`)
    fs.writeFileSync(file, buf)
    try {
      const text = await voices.transcribe(file)
      return { text: text.replace(/\s+/g, ' ').trim() }
    } finally {
      fs.rmSync(file, { force: true })
    }
  })
  // A reply read aloud in one of the person's voices, not kept in Lines. Waits for no render: when ComfyUI is busy on
  // this PC the window is told, so the voice engine doesn't load next to a render on the same graphics card.
  handle('chat:say', async ({ text, voiceId } = {}) => {
    const st = voices.status()
    if (!st.installed) throw Object.assign(new Error('Reading replies aloud needs Techlit Studio’s voices set up once: Audio → Voices → Set up voices.'), { code: 'voices' })
    const local = readSettings(BASE).target !== 'cloud'
    if (local) {
      const q = await studio.comfy.queue().catch(() => null)
      if (q && (q.queue_running.length || q.queue_pending.length)) return { skipped: 'A render is using the graphics card, so this reply isn’t read aloud.' }
    }
    const list = voices.list()
    const v = list.find((x) => x.id === voiceId) || list[0]
    if (!v) throw new Error('Make or add a voice first (Audio → Voices), then pick it for reading replies.')
    return voices.speak({ voiceId: v.id, text: spoken(text), keep: false })
  })
  // ---------- the agents' activity log (activity.js): written by the MCP server, read here ----------
  try {
    pruneActivity(DATA)
  } catch {}
  handle('activity:list', (opts = {}) => readActivity(DATA, { days: Math.min(30, Number(opts.days) || 7), who: opts.who || null, problems: !!opts.problems, limit: 400 }))
  handle('activity:undo', (undoId) => {
    const r = undoEditChange(path.join(DATA, ACTIVITY_FOLDER), String(undoId || ''), (editId, fields) => edits.save(editId, fields))
    markUndone(DATA, String(undoId))
    send('activity:changed', { at: Date.now() })
    return r
  })
  let activityWatch = null
  let activityTick = null
  const watchActivity = () => {
    try {
      fs.mkdirSync(path.join(DATA, ACTIVITY_FOLDER), { recursive: true })
      activityWatch = fs.watch(path.join(DATA, ACTIVITY_FOLDER), () => {
        clearTimeout(activityTick)
        activityTick = setTimeout(() => send('activity:changed', { at: Date.now() }), 300)
      })
    } catch {
      /* no live updates: the tab still reads the log when opened */
    }
  }
  watchActivity()
  app.on('will-quit', () => activityWatch?.close())
  // keepRenders: the person talked over the agent (ChatPanel's mic): stop its turn so the new words go in, but leave the
  // renders it already started running; the agent can still cancel them if that's what they asked.
  handle('chat:stop', async ({ keepRenders = false } = {}) => {
    if (!chatTurn) return chatView()
    const turn = chatTurn
    const jobs = turn.jobs()
    turn.stop()
    if (!keepRenders) for (const id of jobs) await studio.cancelJob(id).catch(() => {})
    // wait (briefly) for the turn to end, so a message sent next isn't refused as "still answering"
    await Promise.race([turn.promise.catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
    return chatView()
  })
  handle('models:h3', () => studio.h3Models())
  handle('models:status', () => installer.status())
  handle('models:download', (ids) => installer.enqueue(ids))
  handle('models:cancel', (id) => installer.cancel(id))
  // a Hugging Face login for gated models on this PC (Flux.2 Klein, Flux 3 Klein, the LTX effects): Techlit Studio's saved
  // token (the same one the cloud uses), else HF_TOKEN, else hf auth login's
  try {
    setSavedHfToken(unseal(readSettings(BASE).hfToken))
  } catch {}
  handle('models:hfLogin', () => ({ from: hfLoginFrom() }))
  handle('characters:list', async () => (await catalog?.attachVoices().catch(() => {}), studio.characters()))
  // Which projects each character plays in (productions' cast links), for the Characters page's grouping
  handle('characters:projects', () => productions.characterProjects())
  // Ready-made characters: bundled picture, LoRA downloaded on request (resources/characters/catalog.json).
  catalog = new CharacterCatalog({ studio, voices, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  handle('characters:catalog', () => catalog.list())
  handle('characters:install', (id) => catalog.install(id, (cid, p) => send('characters:progress', { id: cid, progress: p })))
  handle('characters:loras', () => studio.loraNames())
  // RefMod characters: list the refmods folder, check this ComfyUI can make one, and make one (refmods.js)
  const refmodMaker = new RefMods({ studio, dataDir: DATA })
  handle('refmods:list', () => refmodMaker.list())
  handle('refmods:ready', () => refmodMaker.ready())
  handle('refmods:make', async (opts) => {
    await voices.release()
    return refmodMaker.make({ ...opts, onStatus: (s) => send('refmods:status', s) })
  })
  handle('characters:save', (list) => studio.saveCharacters(list))
  // the character bible (bible.js): one character's changes, its pictures (copied into the data folder)
  handle('characters:saveOne', (patch) => studio.saveCharacter(patch))
  handle('characters:addPictures', ({ id, files, role }) => studio.addCharacterPictures(id, files, role || null))
  handle('characters:removePicture', ({ id, pictureId }) => studio.removeCharacterPicture(id, pictureId))
  handle('projects:list', () =>
    studio.listProjects().filter((p) => !p.sequenceId && !p.trainingId && !p.tool).map((p) => {
      const jobs = studio.listJobs(p.id)
      const finals = jobs.flatMap((j) => j.outputs.filter((o) => o.kind === 'final'))
      const previews = jobs.flatMap((j) => j.outputs.filter((o) => o.kind === 'preview'))
      // the latest run's request, for Shots' filters (kind of shot, who's in it, its shape) and its warnings
      const req = [...jobs].reverse().find((j) => j.plan?.request)?.plan.request || {}
      // references or a voice line picked for the latest run that have moved or gone since (shotstatus/preflight).
      // staged names (ComfyUI-input copies, wiped with a cloud pod) are relative and disposable; only the original
      // absolute path counts as missing.
      const ABSOLUTE = /^([a-zA-Z]:[\\/]|\/|\\\\)/
      const gone = (f) => f && ABSOLUTE.test(f) && !fs.existsSync(f)
      const missing = (req.media || []).filter((m) => m?.file && gone(m.src || m.file)).length + (gone(req.voiceLineSrc || req.voiceLine) ? 1 : 0)
      return { ...p, jobCount: jobs.length, cover: (finals.at(-1) || previews.at(-1))?.url || null, finals: finals.length, running: jobs.some((j) => !['success', 'error', 'cancelled'].includes(j.status)), mode: req.mode || null, character: req.character || 'none', aspect: req.aspect || null, state: shotState(p, jobs), missing }
    })
  )
  handle('projects:label', (id, label) => studio.setProjectLabel(id, label))
  handle('sequences:list', () => studio.listSequences())
  handle('sequences:get', (id) => studio.refreshSequence(id))
  handle('sequences:create', (init) => studio.createSequence(init))
  handle('sequences:save', (id, patch) => studio.saveSequence(id, patch))
  handle('sequences:delete', (id) => studio.deleteSequence(id))
  const track = async (p) => {
    const job = await p
    pending.add(job.id)
    return job
  }
  handle('sequences:take', (id) => track(studio.renderTake(id)))
  handle('sequences:retake', (id, opts) => track(studio.retakeSequence(id, opts)))
  // Lip-sync (Workflows): a video re-mouths to new audio on H3's retake (studio.lipsyncFile)
  handle('lipsync:render', (opts) => track(studio.lipsyncFile(opts)))
  // My workflows (Workflows): the person's own ComfyUI workflows, API format (customflows.js)
  handle('flows:list', () => customFlows.list())
  handle('flows:get', (id) => customFlows.get(id))
  handle('flows:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'A ComfyUI workflow (API format)', properties: ['openFile'], filters: [{ name: 'Workflow JSON', extensions: ['json'] }] })
    if (r.canceled) return null
    const file = r.filePaths[0]
    return customFlows.importFlow({ name: path.basename(file).replace(/\.json$/i, ''), json: fs.readFileSync(file, 'utf8') })
  })
  handle('flows:update', (id, patch) => customFlows.update(id, patch))
  handle('flows:delete', (id) => customFlows.delete(id))
  handle('flows:check', (id) => customFlows.check(id))
  handle('flows:run', (id, values) => track(customFlows.run(id, values)))
  handle('sequences:renderOut', (id, opts) => track(studio.renderOutSequence(id, opts)))
  handle('sequences:huntShot', (id, index, opts) => track(studio.huntShot(id, index, opts)))
  handle('sequences:finishShot', (id, index, opts) => track(studio.finishShot(id, index, opts)))
  handle('sequences:runsOf', (projectId) => studio.sequenceRunsOf(projectId))
  handle('sequences:linkRun', (id, opts) => studio.linkShotRun(id, opts))
  // Music video: a song cut into scenes on its bars, each an H3 shot on its own stretch of the song, laid over the
  // song as an edit (Workflows → Music video; src/service/musicvideo.js)
  const musicVideos = new MusicVideos({ dataDir: DATA, studio: () => studio, edits })
  const mvWriter = (request) => {
    const w = writerFor(readSettings(BASE), request)
    return studio.writePrompt(request, { engine: w.engine, apiKey: w.engine === 'contextir' ? comfyKey() : null, model: w.model })
  }
  handle('mv:list', () => musicVideos.list())
  handle('mv:get', (id) => musicVideos.refresh(id))
  handle('mv:create', async (opts) => musicVideos.view((await musicVideos.create(opts)).id))
  handle('mv:save', (id, patch) => (musicVideos.save(id, patch), musicVideos.view(id)))
  handle('mv:edit', (id, change) => (musicVideos.edit(id, change), musicVideos.view(id)))
  handle('mv:map', async (id, opts) => (await musicVideos.map(id, opts), musicVideos.view(id)))
  handle('mv:delete', (id) => musicVideos.delete(id))
  handle('mv:hunt', (id, index, opts) => track(musicVideos.hunt(id, index, opts)))
  handle('mv:huntAll', async (id, opts) => {
    const r = await musicVideos.huntAll(id, opts)
    for (const s of r.started) pending.add(s.jobId)
    return r
  })
  handle('mv:finish', (id, index, opts) => track(musicVideos.finish(id, index, opts)))
  handle('mv:write', (id, opts) => musicVideos.writePrompts(id, opts, mvWriter))
  handle('mv:assemble', (id, opts) => musicVideos.assemble(id, opts))
  handle('mv:addRef', (id, ref) => (musicVideos.addRef(id, ref), musicVideos.view(id)))
  handle('mv:updateRef', (id, refId, patch) => (musicVideos.updateRef(id, refId, patch), musicVideos.view(id)))
  handle('mv:removeRef', (id, refId) => (musicVideos.removeRef(id, refId), musicVideos.view(id)))
  // Keyframes: pictures in order become one video moving from each to the next (Workflows → Keyframes; keyframes.js)
  const keyframes = new Keyframes({ dataDir: DATA, studio: () => studio, edits })
  handle('kf:list', () => keyframes.list())
  handle('kf:get', (id) => keyframes.refresh(id))
  handle('kf:create', async (opts) => keyframes.refresh(keyframes.create(opts).id))
  handle('kf:save', async (id, patch) => (keyframes.save(id, patch), keyframes.refresh(id)))
  handle('kf:addPictures', async (id, files) => (keyframes.addPictures(id, files), keyframes.refresh(id)))
  handle('kf:removePicture', async (id, pid) => (keyframes.removePicture(id, pid), keyframes.refresh(id)))
  handle('kf:reorder', async (id, order) => (keyframes.reorder(id, order), keyframes.refresh(id)))
  handle('kf:setSong', async (id, song) => (keyframes.setSong(id, song), keyframes.refresh(id)))
  handle('kf:delete', (id) => keyframes.delete(id))
  handle('kf:hunt', (id, index, opts) => track(keyframes.hunt(id, index, opts)))
  handle('kf:huntAll', async (id, opts) => {
    const r = await keyframes.huntAll(id, opts)
    for (const s of r.started) pending.add(s.jobId)
    return r
  })
  handle('kf:finish', (id, index, opts) => track(keyframes.finish(id, index, opts)))
  handle('kf:assemble', (id, opts) => keyframes.assemble(id, opts))
  // Animal Cam: animal videos that look filmed on a phone, as a seven-step wizard (Workflows → Animal Cam; animalcam.js)
  const animalCams = new AnimalCams({ dataDir: DATA, studio: () => studio, edits, images: () => images, ask: async (req) => askWriter(writerNow(), { ...req, cpu: await busyGpu() }) })
  handle('ac:list', () => animalCams.list())
  handle('ac:get', (id) => animalCams.refresh(id))
  handle('ac:create', (opts) => animalCams.view(animalCams.create(opts).id))
  handle('ac:save', (id, patch) => (animalCams.save(id, patch), animalCams.view(id)))
  handle('ac:setPhoto', (id, file) => (animalCams.setPhoto(id, file), animalCams.view(id)))
  handle('ac:setSheet', (id, file) => (animalCams.setSheet(id, file), animalCams.view(id)))
  handle('ac:makeSheet', async (id, opts) => {
    await voices.release()
    await animalCams.makeSheet(id, opts)
    return animalCams.view(id)
  })
  handle('ac:draftBeats', async (id, opts) => (await animalCams.draftBeats(id, opts), animalCams.view(id)))
  handle('ac:ideas', (id) => animalCams.ideas(id))
  handle('ac:check', (id) => animalCams.check(id))
  handle('ac:hunt', (id, opts) => track(animalCams.hunt(id, opts)))
  handle('ac:finish', (id, opts) => track(animalCams.finish(id, opts)))
  handle('ac:phone', (id) => animalCams.phoneFinish(id))
  handle('ac:assemble', (id, opts) => animalCams.assemble(id, opts))
  handle('ac:saveCharacter', (id) => (animalCams.saveAsCharacter(id), animalCams.view(id)))
  handle('ac:delete', (id) => animalCams.delete(id))
  handle('projects:get', (id) => ({ project: studio.getProject(id), jobs: studio.listJobs(id) }))
  handle('projects:rename', (id, name) => studio.renameProject(id, name))
  handle('projects:delete', (id) => studio.deleteProject(id))
  handle('render:plan', (request, finish) => studio.planRender(request, finish))
  // The manifest panel's pre-flight (preflight.js): what only a disk can say — picked files that have gone,
  // LoRAs no folder here or on the volume has. The plan itself (render:plan) refuses the rest.
  handle('render:preflight', async (request) => {
    const names = await localNames().catch(() => ({ loras: [] }))
    const known = new Set((names.loras || []).map((n) => String(n).replace(/\\/g, '/')))
    return preflight(request, { fileExists: (f) => fs.existsSync(f), loraKnown: (n) => known.has(n) || cloudCatalogList.some((e) => e.root === 'loras' && e.rel === n) })
  })
  // The shot's approval mark (the manifest panel's Ready for server; storyboard statuses later)
  handle('projects:status', (id, status) => studio.setProjectStatus(id, status))
  handle('render:planFinish', (jobId, finish) => studio.planFinishJob(jobId, finish))
  // A voice engine still holding the GPU would slow H3 down: let it go before a render on this PC.
  const freeVoices = () => (readSettings(BASE).target === 'cloud' ? null : voices.release())
  // Take ranking: after a previews run finishes, and when asked; picks teach it
  ranker = new Ranker({ studio: () => studio, voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, dataDir: DATA })
  handle('rank:job', async (id) => (await ranker.rank(id), studio.publicJob(studio.getJob(id))))
  handle('rank:learn', (id, candidate) => ranker.learn(id, candidate))
  // a take's longest stretch without a cut, as its own file (to an edit, or to carry on from in Continue)
  handle('rank:clean', (id, candidate, opts = {}) => cleanStretchFile({ studio, mediaTools, dir: videosDir(), jobId: id, candidate, forContinue: !!opts.forContinue }))
  reviewer = new Reviewer({ studio: () => studio, voices: () => voices, ffmpeg: edits.ffmpeg })
  handle('review:take', async (id, candidate) => (await reviewer.review(id, candidate, writerOf(readSettings(BASE))), studio.publicJob(studio.getJob(id))))
  // a staging board in motion: a grey previs clip for <Video n> (Edge or Chrome draws it, about 3 s)
  const previs = new Previs({ resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), dataDir: DATA, browser: () => shinobi.browser(), ffmpeg: edits.ffmpeg })
  handle('previs:make', (opts) => previs.make(opts))
  // Scene Builder: the in-app 3D previz of one film scene (stage, cast, paths, keyed cameras). The page edits
  // the document; render draws it headless like the previs; attach makes a cut the shot's guidance video.
  const sceneBuilder = new SceneBuilder({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), films: () => productions, browser: () => shinobi.browser(), ffmpeg: edits.ffmpeg, onChange: (e) => send('scenebuilder:changed', e) })
  handle('scenebuilder:get', (filmId, sceneId) => sceneBuilder.get(filmId, sceneId))
  handle('scenebuilder:save', (filmId, sceneId, doc) => sceneBuilder.save(filmId, sceneId, doc))
  handle('scenebuilder:reset', (filmId, sceneId) => sceneBuilder.reset(filmId, sceneId))
  handle('scenebuilder:check', (filmId, sceneId) => sceneBuilder.check(filmId, sceneId))
  handle('scenebuilder:assets', () => sceneBuilder.assets())
  handle('scenebuilder:pose', (poseId) => {
    const file = sceneBuilder.poseFile(poseId)
    return file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  })
  const director = new Director({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), films: () => productions, open: (url) => shell.openExternal(url), onChange: (e) => send('director:changed', e) })
  // Topview 3D Builder comes along with the app's setup: install it in the background when missing
  // (the Director page shows the steps; a failure there leaves its Install button as the retry).
  director.status().then((s) => (s.installed ? null : director.install())).catch(() => {})
  handle('director:status', () => director.status())
  handle('director:install', () => director.install())
  handle('director:direct', (filmId, sceneId, shotId) => director.direct(filmId, sceneId, shotId))
  handle('director:attach', (filmId, shotId, file) => director.attach(filmId, shotId, file))
  handle('director:stop', (shotId) => director.stopWatching(shotId))
  handle('scenebuilder:render', (filmId, sceneId, opts) => sceneBuilder.render(filmId, sceneId, opts))
  handle('scenebuilder:attach', (filmId, sceneId, shotId, opts) => sceneBuilder.attach(filmId, sceneId, shotId, opts))
  handle('scenebuilder:readModel', (file) => {
    if (!/\.glb$/i.test(file || '') || !fs.existsSync(file)) throw new Error('Pick a .glb model.')
    return fs.readFileSync(file)
  })
  handle('render:enhance', async (opts) => {
    await freeVoices()
    const job = await studio.enhanceFinal(opts)
    pending.add(job.id)
    return job
  })
  // The title bar's GPU and memory readout: this PC's RAM, and the GPU as ComfyUI sees it (none in cloud mode).
  handle('system:stats', async () => {
    if (readSettings(BASE).target === 'cloud') return null
    // a short wait: the meter asks every few seconds, so a busy ComfyUI just skips a reading
    const st = await studio.comfy.systemStats({ timeout: 4000 }).catch(() => null)
    const d = st?.devices?.[0]
    return {
      ram: { total: os.totalmem(), free: os.freemem() },
      gpu: d ? { name: String(d.name).replace(/^cuda:\d+\s*/, '').replace(/\s*:.*$/, ''), total: d.vram_total, free: d.vram_free, comfyHeld: d.torch_vram_total } : null
    }
  })
  // The title bar's Free memory: ComfyUI unloads its models and frees memory (between prompts, so a running render
  // carries on), Techlit Studio's voice engine stops, and Ollama lets go of a writer model. Returns what changed.
  handle('system:free', async () => {
    const vram = async () => {
      const d = (await studio.comfy.systemStats({ timeout: 4000 }).catch(() => null))?.devices?.[0]
      return d ? d.vram_total - d.vram_free : null
    }
    const before = { vram: await vram(), ram: os.totalmem() - os.freemem() }
    await studio.comfy.freeMemory().catch(() => {})
    if (readSettings(BASE).target !== 'cloud') await voices.release().catch(() => {})
    const ollama = await unloadOllama()
    const busy = !!(await studio.comfy.queue().catch(() => null))?.queue_running?.length
    // ComfyUI unloads in its own worker loop a few seconds after /free: wait until the GPU number settles
    // (up to 12 s; not while a render holds it), or the result undercounts (it said 7.2 GB when 17 GB went)
    let last = before.vram
    for (let i = 0, still = 0; i < (busy ? 2 : 12) && still < 2; i++) {
      await new Promise((r) => setTimeout(r, 1000))
      const v = await vram()
      still = v != null && last != null && last - v < 100 * 1024 ** 2 && i >= 2 ? still + 1 : 0
      last = v
    }
    const after = { vram: await vram(), ram: os.totalmem() - os.freemem() }
    return { before, after, ollama, busy }
  })
  // @ mentions: the cast (characters) and places a prompt can name, and the places themselves
  // Create's memory (createmem.js): the last setup on each side, and saved templates; in DATA, so Incognito keeps its own
  const createMem = new CreateMemory({ dataDir: DATA })
  handle('createmem:get', (kind) => createMem.get(kind))
  handle('createmem:saveLast', (kind, form, opts) => (createMem.saveLast(kind, form, opts), true))
  handle('createmem:clearLast', (kind) => createMem.clearLast(kind))
  // Per-film Create setups (createsetups.js, Tushar's plan): the setup saved against a film's scene and shot,
  // approved when final, replayed overnight. Renders reuse the film pipeline (ensureShotProject +
  // generatePreviews), so takes land in the shot's own project exactly as "Open in Create" leaves them.
  const createSetups = new CreateSetups({
    dataDir: DATA,
    briefOf: (form) => studio.buildLookBrief(form),
    hasTakes: (shot) => {
      try {
        const project = shot?.projectId && studio.getProject(shot.projectId)
        return (project?.jobs || []).some((id) => {
          const j = studio.getJob(id)
          return j?.kind === 'previews' && (j.outputs || []).some((o) => o.kind === 'preview' && (o.path || o.url))
        })
      } catch {
        return false
      }
    },
    render: async ({ filmId, shotId, request }) => {
      const film = productions.get(filmId)
      const { sh } = productions.find(film, shotId)
      if (productions.needsLine(sh)) await productions.speak(filmId, shotId).catch(() => {})
      const projectId = productions.ensureShotProject(filmId, shotId)
      const job = await studio.generatePreviews({ ...request, projectId })
      const end = Date.now() + 2 * 3600e3
      for (;;) {
        const done = await studio.refreshJob(job.id)
        if (['success', 'error', 'cancelled'].includes(done.status)) return done
        if (Date.now() > end) throw new Error('The render ran past two hours and was given up on.')
        await new Promise((r) => setTimeout(r, 5000))
      }
    },
    onNight: (ev) => send('createsetups:night', ev)
  })
  handle('createsetups:get', (filmId) => createSetups.get(filmId))
  handle('createsetups:saveScene', (filmId, sceneId, form) => createSetups.saveScene(filmId, sceneId, form))
  handle('createsetups:approveScene', (filmId, sceneId, form) => createSetups.approveScene(filmId, sceneId, form))
  handle('createsetups:unapproveScene', (filmId, sceneId) => createSetups.unapproveScene(filmId, sceneId))
  handle('createsetups:approve', (filmId, sceneId, shotId, form) => createSetups.approve(filmId, sceneId, shotId, form))
  handle('createsetups:unapprove', (filmId, shotId) => createSetups.unapprove(filmId, shotId))
  // The overnight batch: the list for the confirmation, then the run itself (progress on createsetups:night)
  handle('createsetups:night', (filmId, opts) => createSetups.night(filmId, productions.get(filmId), opts))
  handle('createsetups:nightStart', (filmId, opts) => {
    const film = productions.get(filmId)
    const list = createSetups.night(filmId, film, opts).filter((i) => i.runnable)
    if (!list.length) return { started: 0 }
    createSetups.runNight(filmId, film, opts).catch(() => {})
    return { started: list.length }
  })
  handle('createsetups:nightCancel', () => (createSetups.cancelNight(), true))
  handle('createmem:saveTemplate', (kind, t) => createMem.saveTemplate(kind, t))
  handle('createmem:deleteTemplate', (kind, id) => createMem.deleteTemplate(kind, id))
  // Saved shots (savedshots.js): Create's whole configuration kept per shot, for the queue's render-all
  handle('savedshots:list', () => savedShots.list())
  handle('savedshots:get', (id) => savedShots.get(id))
  handle('savedshots:save', (shot) => savedShots.save(shot))
  handle('savedshots:remove', (id) => savedShots.remove(id))
  handle('savedshots:move', (id, dir) => savedShots.move(id, dir))
  // The prompt enhancer's preview (promptenhance.js): the same pass a render runs when the shot's toggle is on
  handle('prompt:enhance', async (req) => {
    const brief = req.brief || studio.buildLookBrief(req)
    const images = await imagesFor(req.media || [], req.mode || 'text').catch(() => [])
    return enhanceVideoPrompt({ ...req, brief, images }, { writer: writerOf(readSettings(BASE)), gpuBusy: () => studio.gpuBusy?.() })
  })
  // The previz rewrite's preview (previzrewrite.js): the same writer rewrites the prompt to follow an uploaded
  // previsualization's camera move and blocking; Create shows the result as a proposal, never overwrites silently
  handle('prompt:previzRewrite', async (req) => {
    const media = req.media || (req.previs ? [{ kind: 'video', file: req.previs, previs: true }] : [])
    const brief = studio.buildLookBrief({ ...req, media })
    const previsFile = media.find((m) => m.kind === 'video' && (m.previs || /[\\/]previs[\\/][^\\/]+\.mp4$/i.test(m.file || m.path || '')))
    const images = []
    if (previsFile) {
      for (const [i, at] of [0.15, 0.5, 0.85].entries()) {
        try { images.push({ name: `previs-${i + 1}.jpg`, data: await jpegOf({ file: previsFile.file || previsFile.path, at }), label: `frame at ${Math.round(at * 100)}% of the previs` }) } catch {}
      }
    }
    const prompt = await rewritePrevisPrompt({ ...req, media, brief, images }, { writer: writerOf(readSettings(BASE)), gpuBusy: () => studio.gpuBusy?.() })
    return { prompt }
  })
  handle('cast:list', () => studio.cast.members())
  handle('cast:places', () => studio.cast.places())
  handle('cast:savePlace', (place) => studio.cast.savePlace(place))
  handle('cast:deletePlace', (id) => studio.cast.deletePlace(id))
  // What a render would cost on Comfy.org credits (Seedance), and what finishing a take would
  handle('render:price', (request) => studio.priceRender(request))
  handle('render:seedanceTiers', () => studio.seedanceTiers())
  handle('render:priceFinish', (opts) => studio.priceFinish(opts))
  handle('render:previews', async (request) => {
    if (request?.engine !== 'seedance') await freeVoices()
    const job = await studio.generatePreviews(request)
    pending.add(job.id)
    return job
  })
  handle('render:finish', async (opts) => {
    if (studio.getJob(opts.jobId)?.plan?.engine !== 'seedance' || opts.way === 'local') await freeVoices()
    const job = await studio.finishCandidate(opts)
    pending.add(job.id)
    return job
  })
  handle('jobs:watch', (ids) => {
    for (const id of ids || []) pending.add(id)
    pump()
    return true
  })
  handle('jobs:cancel', (id) => studio.cancelJob(id))
  // Cloud GPU seconds per project (from the saved jobs), for the dashboards' per-shot costs
  handle('jobs:cloudSeconds', () => studio.cloudSecondsByProject())
  // The sidebar's render queue, and its cancel (only for Techlit Studio's own work, never someone else's).
  handle('queue:list', () => studio.renderQueue())
  handle('queue:cancel', async (promptId) => {
    const { items } = await studio.renderQueue()
    const item = items.find((i) => i.promptId === promptId)
    if (!item) return 'already finished'
    if (!item.ours) throw new Error("That render isn't Techlit Studio's, so it is left alone.")
    return studio.cancelQueued(promptId)
  })
  handle('files:pick', async (kind) => {
    const filters = {
      picture: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      video: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv'] }],
      guide: [{ name: 'Pictures and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'mp4', 'mov', 'webm', 'mkv', 'm4v'] }],
      audio: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg'] }],
      // the chat's paperclip: anything it can pass on (agentchat.js attachmentOf)
      chat: [{ name: 'Pictures, videos, sound and scripts', extensions: ATTACH_EXTENSIONS }],
      model: [{ name: '3D models', extensions: ['glb'] }]
    }[kind]
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', ...(kind === 'picture' || kind === 'chat' ? ['multiSelections'] : [])], filters })
    return r.canceled ? [] : r.filePaths
  })
  // A path on this PC opens in Explorer. An output that lives in the cloud is downloaded to
  // Videos\Techlit Studio first (same file name), then shown.
  handle('files:reveal', async (file) => {
    const p = await localCopy(file)
    shell.showItemInFolder(p)
    return p
  })
  // The guide: the bundled PDF (resources/guide), copied to the data folder first so it opens from a normal
  // path (an AppImage's resources live in a temporary mount), then opened in the PC's PDF viewer.
  handle('learn:openGuide', async () => {
    const src = path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'guide', 'IV Studio Guide.pdf')
    const dest = path.join(BASE, 'guide', `IV Studio Guide ${app.getVersion()}.pdf`)
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.copyFileSync(src, dest)
    }
    const err = await shell.openPath(dest)
    if (err) throw new Error(`Couldn’t open the guide: ${err}`)
    return dest
  })
  handle('links:open', (url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return true
  })

  // ---------- terms for MiniMax H3 (terms.js, TERMS.md) ----------
  // The first H3 render or training asks the window (terms:ask) and waits; the person reads the rules and accepts or
  // declines (terms:answer). One question at a time: renders that arrive meanwhile wait for the same answer.
  let termsAsk = null // { promise, resolve }
  const termsState = () => {
    const s = readSettings(BASE)
    return { accepted: termsAccepted(s), at: s.h3Terms?.at || null, version: H3_TERMS_VERSION, rules: H3_RULES, abuseEmail: ABUSE_EMAIL, asking: termsAsk?.what || null }
  }
  const settleTerms = (ok) => {
    if (ok) {
      writeSettings({ h3Terms: acceptance() }, BASE)
      send('terms:changed', termsState())
    }
    termsAsk?.resolve(!!ok)
    termsAsk = null
    return termsState()
  }
  setH3Gate(async (what) => {
    if (termsAccepted(readSettings(BASE))) return
    if (!win || win.isDestroyed()) throw new Error(H3_TERMS_NEEDED)
    if (!termsAsk) {
      let resolve
      const promise = new Promise((r) => (resolve = r))
      termsAsk = { promise, resolve, what }
      send('terms:ask', { what })
    }
    if (!(await termsAsk.promise)) throw new Error(H3_TERMS_DECLINED)
  })
  handle('terms:state', () => termsState())
  // terms:accept from Settings or Check my PC; terms:answer from the notice a render opened
  handle('terms:accept', () => settleTerms(true))
  handle('terms:answer', (ok) => settleTerms(ok))
  handle('terms:report', () => {
    shell.openExternal(REPORT_URL)
    return ABUSE_EMAIL
  })
  // MiniMax's licence as shipped with Techlit Studio (resources/licenses); online if the file can't be opened
  handle('terms:openLicense', async () => {
    // copied to the data folder first, like the guide (an AppImage's resources live in a temporary mount)
    const src = path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'licenses', 'MiniMax-H3-LICENSE.txt')
    const dest = path.join(BASE, 'licenses', 'MiniMax-H3-LICENSE.txt')
    let err = 'missing'
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.copyFileSync(src, dest)
      err = await shell.openPath(dest)
    } catch {}
    if (err) shell.openExternal(H3_LICENSE_URL)
    return true
  })

  // ---------- updates ----------
  // Restarting stops work this process is doing itself, so the update waits for it. Renders keep going in
  // ComfyUI either way.
  const busy = () =>
    [
      edits.exports.size && 'an edit is exporting',
      installer?.running && 'models are downloading',
      Object.values(civitai.downloadState()).some((d) => d.status === 'downloading') && 'a LoRA is downloading'
    ].filter(Boolean)
  // The update pop-up (Update.jsx, appupdate.js): once Techlit Studio's update is downloaded, ComfyUI and its node packs
  // are checked too, so the person can update them together before Techlit Studio restarts.
  let appUpdate = null
  const updater = initUpdater((state) => {
    send('update:changed', state)
    if (state.status === 'ready' && appUpdate) appUpdate.check({ version: state.available })
  })
  appUpdate = new AppUpdate({
    studio,
    launcher: () => launcherFor(readSettings(BASE)),
    folder: () => readSettings(BASE).comfyFolder || null,
    comfyUp,
    isLocal: (url) => readSettings(BASE).target !== 'cloud' && isLocalUrl(url),
    busy,
    install: () => updater.install(),
    dataDir: DATA,
    onChange: (s) => send('update:comfy', s)
  })
  if (updateState().status === 'ready') appUpdate.check({ version: updateState().available })
  handle('update:comfyState', () => appUpdate.state)
  handle('update:comfyCheck', (opts) => appUpdate.check({ version: updateState().available, ...(opts || {}) }))
  handle('update:run', (opts) => {
    if (updateState().status !== 'ready') throw new Error('The update isn’t downloaded yet.')
    return appUpdate.run({ withComfy: !!opts?.withComfy, version: updateState().available, onProgress: (u) => send('update:progress', u) })
  })
  handle('update:notice', () => appUpdate.notice())
  handle('update:state', () => updateState())
  handle('update:check', () => updater.check())
  handle('update:install', () => {
    // opening the download page (the portable copy, or a Mac copy that can't replace itself) needs nothing to finish first
    if (UPDATE_MANUAL || updateState().status === 'available') return updater.install()
    const waits = busy()
    if (waits.length) throw new Error(`Restart when it's done: ${waits.join(' and ')}.`)
    return updater.install()
  })

  // ---------- Incognito ----------
  // Switching restarts the app into the other set of data (see BASE / DATA). Leaving Incognito also takes
  // its renders out of ComfyUI's history, whose queue panel would show them; the files stay in Techlit Private.
  handle('incognito:set', async (on) => {
    if (!!on === INCOGNITO) return { on: INCOGNITO }
    const waits = [...busy(), pending.size && 'a render is running'].filter(Boolean)
    if (waits.length) throw new Error(`Switch when it's done: ${waits.join(' and ')}.`)
    if (INCOGNITO && !studio.comfy.remote) {
      const dir = path.join(DATA, 'jobs')
      const promptOf = (f) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).promptId || []
        } catch {
          return []
        }
      }
      await studio.comfy.deleteHistory(fs.existsSync(dir) ? fs.readdirSync(dir).flatMap(promptOf) : []).catch(() => {})
    }
    writeSettings({ incognito: !!on }, BASE)
    setTimeout(() => (app.relaunch(), app.exit(0)), 200)
    return { on: !!on, restarting: true }
  })
  createWindow()
  // Start ComfyUI when Techlit Studio opens (Settings → ComfyUI), only for a ComfyUI on this PC that isn't up yet.
  const boot = readSettings(BASE)
  if (boot.comfyAutoStart !== false && boot.target !== 'cloud' && isLocalUrl(boot.comfyUrl) && (!TEST_COPY || process.env.IV_STUDIO_COMFY_AUTOSTART === '1'))
    comfyUp(boot.comfyUrl).then((up) => up || startComfy().catch(() => {}))
})

app.on('second-instance', (_event,args) => {
  pendingWorkspaceArgs=args;ivWorkspace?.capture(args)
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})
app.on('window-all-closed', () => app.quit())
// Quitting deletes the cloud pod (stopCloudPodsOnQuit): hold the quit for it once, then go.
let cloudStoppedOnQuit = false
app.on('before-quit', (e) => {
  if (cloudStoppedOnQuit) return
  const stopping = stopCloudPodsOnQuit?.()
  if (!stopping) return
  cloudStoppedOnQuit = true
  e.preventDefault()
  stopping.finally(() => app.quit())
})
// the voice engine is a Python process of ours: stop it with the app
app.on('will-quit', () => voices?.release())
