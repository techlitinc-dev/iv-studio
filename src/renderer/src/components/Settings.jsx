import { useEffect, useState } from 'react'
import StartComfy, { RestartComfy } from './StartComfy'
import GetComfy from './GetComfy'
import { UpdateSettings } from './Update'
import { ART } from './Hero'
import { applyAccent } from '../accent'
import AccentPicker from './AccentPicker'
import Stage from './Stage'
import { ask } from './Confirm'
import { setUnblurred } from './Loras'
import { SetCard, SetField, SetSwitch, Pill, SetPath, SetCode } from './SettingsKit'
import { startTour } from '../tours'
import { AccountCard } from './ComfyAccount'
import Credits from './Credits'
import { openH3Terms, reportMisuse, useH3Terms } from './H3Terms'
import { SAFEGUARDS_URL } from '../../../service/terms'
import { GPT_MODELS } from '../../../service/gptmodels'
import { FirstRenders, SpeedCards } from './Speed'
import { savedSpeed } from '../../../service/speed'
import { PrivacyCard } from './Privacy'
import NewsletterBox from './NewsletterBox'
import { AgentRows, useAgentSetup } from './AgentSetup'

const WRITER_MODEL = 'huihui_ai/qwen3-vl-abliterated:8b-instruct'
const GB = (b) => `${(b / 1e9).toFixed(1)} GB`
const open = (url) => window.ivstudio.links.open(url)

// The page's topics, in order: the index on the left and each card's number come from here.
const SECTIONS = [
  ['pc', 'Your PC'],
  ['you', 'You and your agent'],
  ['words', 'Words'],
  ['access', 'Accessibility'],
  ['comfy', 'ComfyUI'],
  ['folders', 'Folders'],
  ['data', 'Data folder'],
  ['movies', 'Movies'],
  ['models', 'Models'],
  ['writer', 'Prompt writer'],
  ['account', 'Comfy account'],
  ['civitai', 'Civitai'],
  ['gptimage', 'GPT Image'],
  ['sketches', 'Sketches'],
  ['agents', 'Agents'],
  ['privacy', 'Privacy'],
  ['newsletter', 'Newsletter'],
  ['updates', 'Updates'],
  ['about', 'About']
]

const WORKFLOWS = [
  ['text', 'Text', 'fl2va'],
  ['frames', 'First / last frame', 'fl2va'],
  ['continue', 'Continue a video', 'fl2va'],
  ['reference', 'References', 'ref2va'],
  ['takePlain', 'Sequences · one take, plain', 'fl2va', 'Plain prompts, nothing carried into the shots. Each shot opens on the last frame of the one before, which fl2va lands exactly.'],
  ['take', 'Sequences · one take, with references', 'ref2va', 'The character’s face, other pictures of the person or a voice ride into every shot; only ref2va reads them.'],
  ['retake', 'Sequences · retake', 'ref2va', 'A retake reads the finished take as a reference and keeps everything outside the stretch, which needs ref2va.']
]
const short = (n) => n.split(/[\\/]/).pop().replace(/\.safetensors$/, '')
const kindOf = (n) => (/fl2va/i.test(n) ? 'fl2va' : /ref2va|omniref/i.test(n) ? 'ref2va' : null)

// The welcome wizard's scan, and a way back into it.
function PcCard({ n, settings, setSettings, notify }) {
  const hw = settings.hardware
  const speed = savedSpeed(settings)
  async function pickSpeed(id) {
    try {
      setSettings(await window.ivstudio.settings.set({ speed: id }))
    } catch (err) {
      notify(err.message)
    }
  }
  const check = () => window.dispatchEvent(new CustomEvent('iv:welcome'))
  return (
    <SetCard
      id="pc"
      n={n}
      title="Your PC"
      sub="What this computer can do, and the defaults that suit it."
      aside={
        <button className="btn btn-small" onClick={check}>
          {hw ? 'Check again' : 'Check my PC'}
        </button>
      }
    >
      <div className="set-pc">
        {ART['pc-card'] && <div className="set-pc-art" style={{ backgroundImage: `url("${ART['pc-card']}")` }} aria-hidden="true" />}
        {hw ? (
          <div className="set-pc-sum">
            <strong>{hw.title}</strong>
            <div className="set-chips">
              {hw.gpu && <span className="set-chip mono">{hw.gpu}</span>}
              {hw.ram && <span className="set-chip mono">{hw.ram} RAM</span>}
              {hw.at && <span className="set-chip mono dim">Checked {new Date(hw.at).toLocaleDateString()}</span>}
            </div>
          </div>
        ) : (
          <div className="set-pc-sum">
            <strong>Not checked yet</strong>
            <p className="small dim">A one-minute look at your graphics card, memory and drives, then the settings that suit them.</p>
          </div>
        )}
      </div>
      <SetField label="Speed" hint="How Create starts each shot: preview size, steps and takes, and the finish. Smaller cards need the quicker presets; any shot can still change it.">
        <SpeedCards value={speed} onPick={pickSpeed} recommended={settings.shotPrefs?.speed} />
      </SetField>
      <SetField label="First renders" hint="How big the takes are that every hunt makes before you finish one: Create, Sequences, films, music videos, keyframes, sizzles, rebuilds and Generate in Edit. Auto uses the speed above. The same picker sits on each of those pages.">
        <FirstRenders compact />
      </SetField>
    </SetCard>
  )
}

// GPT Image (gptimages.js): the person's own OpenAI API key for Create → Image's "GPT Image (API)" family, and
// the address (OpenAI, or a gateway that serves the same routes). The key is sealed like the others.
function GptImageCard({ n, settings, setSettings, notify }) {
  const [key, setKey] = useState('')
  const [addr, setAddr] = useState(settings.imageApiUrl || '')
  useEffect(() => setAddr(settings.imageApiUrl || ''), [settings.imageApiUrl])
  const addrChanged = addr.trim() !== (settings.imageApiUrl || '')
  async function saveKey(k) {
    try {
      setSettings(await window.ivstudio.settings.setImageKey(k))
      setKey('')
    } catch (err) {
      notify(err.message)
    }
  }
  async function saveUrl(u) {
    try {
      setSettings(await window.ivstudio.settings.set({ imageApiUrl: u.trim() }))
    } catch (err) {
      notify(err.message)
    }
  }
  async function saveModel(m) {
    try {
      setSettings(await window.ivstudio.settings.set({ imageApiModel: m }))
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <SetCard id="gptimage" n={n} title="GPT Image API" sub="OpenAI’s gpt-image for Create → Image and the storyboard panels, on your own API key: no ComfyUI or graphics card needed, billed per picture by OpenAI.">
      <SetField label="API key">
        {settings.hasImageApiKey ? (
          <div className="set-inline">
            <Pill tone="ok">Saved · encrypted on this PC</Pill>
            <button className="link-btn" onClick={() => saveKey('')}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <div className="set-inline grow">
              <input type="password" value={key} placeholder="sk-…" onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && saveKey(key)} autoComplete="off" />
              <button className="btn btn-small" disabled={!key.trim()} onClick={() => saveKey(key)}>
                Save
              </button>
            </div>
            <p className="set-hint">
              From{' '}
              <button className="link-btn" onClick={() => open('https://platform.openai.com/api-keys')}>
                platform.openai.com
              </button>{' '}
              (API keys, with billing on). This is separate from the prompt writer’s key, which can point anywhere. The key stays on this PC.
            </p>
          </>
        )}
      </SetField>
      <SetField label="Model" hint="The default for new pictures and storyboard panels; Create → Image can still pick per set. Flare is the cheapest; Sunburst the best quality. What the pictures cost shows in the movie dashboard.">
        <select value={settings.imageApiModel || GPT_MODELS[0].id} onChange={(e) => saveModel(e.target.value)} aria-label="GPT Image model">
          {GPT_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
              {m.id === GPT_MODELS[0].id ? ' — cheapest (default)' : m.id === GPT_MODELS.at(-1).id ? ' — best quality' : ''}
            </option>
          ))}
        </select>
      </SetField>
      <SetField label="Address" hint="Leave empty for OpenAI. Set it only for a gateway or proxy that serves the same /v1/images routes.">
        <div className="set-inline grow">
          <input value={addr} placeholder="https://api.openai.com/v1" onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addrChanged && saveUrl(addr)} aria-label="Image API address" />
          <button className="btn btn-small" disabled={!addrChanged} onClick={() => saveUrl(addr)}>
            Save
          </button>
        </div>
      </SetField>
    </SetCard>
  )
}

// Storyboard sketches (productions.js pictureModels): which picture model draws every film panel — the shot
// sketches, the places and the made-up faces — when a film leaves its own "Draw with" on auto. GPT Image bills
// per picture on the OpenAI key above; MiniMax H3 Image draws in ComfyUI (this PC or your cloud) from Setup.
function SketchesCard({ n, settings, setSettings, notify }) {
  const [fams, setFams] = useState(null)
  useEffect(() => {
    window.ivstudio.images.status().then((s) => setFams(s?.families || []), () => setFams([]))
  }, [])
  const value = settings.sketchPicture || 'auto'
  // an app whose main process predates this setting: it can't save it, and the dropdown would just snap back
  const stale = settings.sketchPicture === undefined
  const isGpt = value === 'gptimage' || GPT_MODELS.some((m) => m.id === value)
  const isRunpod = value === 'h3image-runpod'
  const picked = fams?.find((f) => f.id === (isRunpod ? 'h3image' : value)) || (isGpt ? fams?.find((f) => f.id === 'gptimage') : null)
  const save = async (v) => {
    try {
      const s = await window.ivstudio.settings.set({ sketchPicture: v })
      setSettings(s)
      if (s?.sketchPicture !== v) notify('Quit Techlit Studio fully and open it again — the running app is older than this setting, so it can’t save it yet.')
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <SetCard id="sketches" n={n} title="Sketches" sub="The artist for every storyboard panel: a film's shot sketches, its places and the faces it makes up. A film can still pick its own (its settings → Draw with).">
      <SetField
        label="Draw every panel with"
        hint="The GPT Image models need your OpenAI key (the card above) and bill per picture — no ComfyUI, no GPU. MiniMax H3 Image draws in ComfyUI (this PC or, with the RunPod pick, your own cloud GPU) and keeps each face and place in every panel; set it up in Settings → Setup."
      >
        <select value={value} onChange={(e) => save(e.target.value)} aria-label="Picture model for storyboard sketches">
          <option value="auto">Best on this PC (Flux Klein first)</option>
          {GPT_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} — {m.id === GPT_MODELS[0].id ? 'cheapest' : m.id === GPT_MODELS.at(-1).id ? 'best quality' : 'GPT Image'}, per picture
            </option>
          ))}
          <option value="gptimage">GPT Image (API) — the model from the GPT Image card</option>
          <option value="h3image">MiniMax H3 Image — big panels in your H3 look</option>
          <option value="h3image-runpod">MiniMax H3 Image on RunPod — the uncensored cloud GPU</option>
          {value !== 'auto' && !isGpt && value !== 'h3image' && !isRunpod && <option value={value}>{picked?.label || value}</option>}
        </select>
      </SetField>
      {stale && <p className="set-hint">Quit Techlit Studio fully and open it again to use this — the running app is older than this page, so the choice can’t be saved yet.</p>}
      {isRunpod && <p className="set-hint">Draws every panel on your own RunPod cloud GPU with MiniMax H3 Image — the uncensored route (also the title-bar switch). It wakes a running cloud GPU, never starts one; set RunPod up on the Cloud page first.</p>}
      {picked && !isRunpod && !picked.ready && <p className="set-hint">{picked.label} isn't set up yet{picked.missing?.length ? `: it needs ${picked.missing.join(', ')}` : ' — set it up in Settings → Setup'}.</p>}
    </SetCard>
  )
}

// Simple words (words.js): plain words for people new to AI video and pictures; only the words change
const WORD_SAMPLES = [
  ['LoRA', 'trained look'],
  ['RefMod', 'reference pack'],
  ['seed', 'variation number'],
  ['sampler', 'drawing method'],
  ['DLSS 5', 'quick sharpen'],
  ['SeedVR2', 'detail restore'],
  ['upscale', 'enlarge'],
  ['prompt', 'description']
]
function WordsCard({ n, settings, setSettings }) {
  const set = async (patch) => {
    setSettings(await window.ivstudio.settings.set(patch))
    window.dispatchEvent(new CustomEvent('iv:settings'))
  }
  return (
    <SetCard id="words" n={n} title="Words" sub="How Techlit Studio talks to you." aside={settings.plainWords ? <Pill tone="ok">Simple</Pill> : <Pill>Standard</Pill>}>
      <SetField label="Simple words" hint="For people new to AI video and pictures: the app explains itself in everyday words. Only the words change; every page, control and setting stays the same.">
        <SetSwitch checked={settings.plainWords} onChange={(on) => set({ plainWords: on })}>
          {settings.plainWords ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Sounds" hint="Little chimes: when the cloud GPU is up and running, a tick as each queued video finishes, and when the render queue is done.">
        <SetSwitch checked={settings.soundEffects !== false} onChange={(on) => set({ soundEffects: on })}>
          {settings.soundEffects !== false ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="For example">
        <div className="set-words words-exact">
          {WORD_SAMPLES.map(([a, b]) => (
            <span key={a} className="set-chip">
              <span className="mono">{a}</span> → {b}
            </span>
          ))}
        </div>
      </SetField>
    </SetCard>
  )
}

// You and your agent: the person's name and the name they gave their agent (both shown in the chat and told to the
// agent: agentchat.js namesNote), and which app the agent runs on (chatEngine: Claude Code, Codex, Hermes, or Local AI
// on the person's own Ollama, localchat.js).
const AGENT_APPS = [
  ['claude', 'Claude'],
  ['codex', 'ChatGPT'],
  ['hermes', 'Hermes'],
  ['local', 'Local AI']
]
function NameField({ label, hint, value, placeholder, onSave }) {
  const [v, setV] = useState(value || '')
  useEffect(() => setV(value || ''), [value])
  const changed = v.trim() !== (value || '')
  return (
    <SetField label={label} hint={hint}>
      <div className="set-inline grow">
        <input value={v} maxLength={40} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && changed && onSave(v.trim())} />
        <button className="btn btn-small" disabled={!changed} onClick={() => onSave(v.trim())}>
          Save
        </button>
      </div>
    </SetField>
  )
}
function YouCard({ n, settings, setSettings, notify }) {
  const [installed, setInstalled] = useState({})
  // Local AI's model: one of the person's Ollama models (it has to be able to use tools)
  const [ollamaModels, setOllamaModels] = useState(null)
  useEffect(() => {
    window.ivstudio.chat.status().then((s) => setInstalled(s.installed || {}), () => {})
    window.ivstudio.prompts.status().then((s) => setOllamaModels((s.models || []).map((m) => m.name)), () => setOllamaModels([]))
  }, [])
  const set = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch (err) {
      notify(err.message)
    }
  }
  const app = settings.chatEngine || AGENT_APPS.find(([id]) => installed[id])?.[0] || ''
  return (
    <SetCard id="you" n={n} title="You and your agent" sub="Give your agent a name, and tell it yours. The chat, the Dashboard and the activity log use them, and your agent answers to its name." aside={settings.agentName ? <Pill>{settings.agentName}</Pill> : null}>
      <NameField label="Your name" hint="What your agent calls you. Leave it empty to stay anonymous." value={settings.userName} placeholder="Your name" onSave={(v) => set({ userName: v })} />
      <NameField label="Your agent’s name" hint="Anything you like. Empty uses the app’s own name, like Claude." value={settings.agentName} placeholder="Name your agent" onSave={(v) => set({ agentName: v })} />
      <SetField label="It runs on" hint="The agent app on this PC that does the work, on its own sign-in and plan. Ideas from the Dashboard run on Claude or ChatGPT. Settings → Agents has the details.">
        <div className="segmented" role="radiogroup" aria-label="Agent app">
          {AGENT_APPS.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={app === id} className={app === id ? 'on' : ''} disabled={!installed[id]} title={installed[id] ? '' : id === 'local' ? 'Local AI needs Ollama (ollama.com) on this PC' : `${label} isn’t on this PC`} onClick={() => set({ chatEngine: id })}>
              {label}
            </button>
          ))}
        </div>
      </SetField>
      {app === 'local' && (
        <SetField label="Local AI’s model" hint="A model in your Ollama that can use tools, like Qwen3 or Llama 3.1. Free and private, on this PC; slower and simpler than Claude or ChatGPT, with Techlit Studio’s everyday tools. Empty uses the prompt writer’s model.">
          <select value={settings.localChatModel || ''} onChange={(e) => set({ localChatModel: e.target.value })}>
            <option value="">Same as the prompt writer{settings.ollamaModel ? ` (${settings.ollamaModel})` : ''}</option>
            {(ollamaModels || []).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </SetField>
      )}
    </SetCard>
  )
}

// Accessibility (a11y.js and styles.css; text size is the window's zoom, in main). Each applies at once.
const TEXT_SIZE = [
  ['normal', 'Normal'],
  ['large', 'Large'],
  ['larger', 'Larger']
]
function AccessCard({ n, settings, setSettings, notify }) {
  const set = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch (err) {
      notify(err.message)
    }
  }
  const on = ['highContrast', 'reduceMotion', 'focusRings', 'underlineLinks'].filter((k) => settings[k]).length + (settings.textSize && settings.textSize !== 'normal' ? 1 : 0)
  return (
    <SetCard id="access" n={n} title="Accessibility" sub="Make Techlit Studio easier to read and to use. Each change applies straight away." aside={on ? <Pill tone="ok">{on} on</Pill> : null}>
      <SetField label="Colour" hint="The colour of buttons, highlights and the artwork. Red is the default.">
        <AccentPicker value={settings.accent} onPick={(id) => (applyAccent(id), set({ accent: id }))} />
      </SetField>
      <SetField label="Text size" hint="Makes everything bigger: text, buttons and pictures, the way browser zoom does.">
        <div className="segmented" role="radiogroup" aria-label="Text size">
          {TEXT_SIZE.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={(settings.textSize || 'normal') === id} className={(settings.textSize || 'normal') === id ? 'on' : ''} onClick={() => set({ textSize: id })}>
              {label}
            </button>
          ))}
        </div>
      </SetField>
      <SetField label="Higher contrast text" hint="Grey secondary text turns close to white, and lines are stronger.">
        <SetSwitch checked={settings.highContrast} onChange={(v) => set({ highContrast: v })}>
          {settings.highContrast ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Reduce motion" hint="Stops animations, sliding panels and the moving pictures on the Workflows pages. Also follows your system’s own setting.">
        <SetSwitch checked={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })}>
          {settings.reduceMotion ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Clear focus outlines" hint="A thick yellow ring shows which control the keyboard is on (Tab moves it).">
        <SetSwitch checked={settings.focusRings} onChange={(v) => set({ focusRings: v })}>
          {settings.focusRings ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Underline links" hint="Links are underlined, so they don’t rely on colour alone.">
        <SetSwitch checked={settings.underlineLinks} onChange={(v) => set({ underlineLinks: v })}>
          {settings.underlineLinks ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
    </SetCard>
  )
}

// The ComfyUI Techlit Studio renders on, and how Techlit Studio starts it: the person's own launcher (found or
// picked). A PC with no ComfyUI gets the same "Get ComfyUI for me" installer as Setup (GetComfy.jsx, no models in
// it — those download separately) at the bottom of this card, with its download progress.
function ComfyCard({ n, settings, setSettings, notify, recheck, comfyUp, comfyBusy }) {
  const [url, setUrl] = useState(settings.comfyUrl)
  const [l, setL] = useState(null)
  useEffect(() => setUrl(settings.comfyUrl), [settings.comfyUrl])
  useEffect(() => {
    window.ivstudio.comfy.launcher().then(setL).catch(() => {})
  }, [settings.comfyUrl, settings.comfyLauncher])
  async function saveUrl() {
    try {
      setSettings(await window.ivstudio.settings.set({ comfyUrl: url.trim() }))
      recheck()
    } catch (err) {
      notify(err.message)
    }
  }
  const set = async (patch) => setSettings(await window.ivstudio.settings.set(patch))
  async function choose() {
    if (await window.ivstudio.comfy.chooseLauncher()) setSettings(await window.ivstudio.settings.get())
  }
  async function chooseFolder() {
    try {
      if (await window.ivstudio.comfy.chooseFolder()) setSettings(await window.ivstudio.settings.get())
    } catch (err) {
      notify(err.message)
    }
  }
  // "Get ComfyUI for me" finished: main wrote comfyFolder; reload settings and the launcher so the fields above show it
  const installed = async () => {
    await recheck?.()
    try {
      setSettings(await window.ivstudio.settings.get())
      setL(await window.ivstudio.comfy.launcher())
    } catch {}
  }
  const linux = navigator.userAgent.includes('Linux')
  const inFolder = l?.inFolder?.some((f) => f.path === l.using)
  return (
    <SetCard
      id="comfy"
      n={n}
      title="ComfyUI"
      sub="Techlit Studio uses the ComfyUI you already have, on any drive — or it can get you one (below, when this PC has none; the models come separately, in Setup). H3 models, LoRAs from Civitai and your renders all go into that ComfyUI’s own folders."
      aside={comfyUp ? <Pill tone="ok">Ready</Pill> : comfyBusy ? <Pill tone="warn">Busy</Pill> : <Pill tone="warn">Not running</Pill>}
    >
      <SetField label="Address" hint="Where ComfyUI answers, such as localhost:8188 (portable) or localhost:8000 (the Desktop app). Typing http:// is optional.">
        <div className="set-inline grow">
          <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() !== settings.comfyUrl && saveUrl()} />
          <button className="btn btn-small" disabled={url.trim() === settings.comfyUrl} onClick={saveUrl}>
            Save
          </button>
        </div>
      </SetField>
      {l && !l.local && (
        <SetField label="Starting it">
          <p className="small dim set-plain">Techlit Studio can start ComfyUI only when it runs on this PC.</p>
        </SetField>
      )}
      {l?.local && (
        <>
          <SetField label="ComfyUI folder">
            <div className="set-inline grow">
              <SetPath path={l.folder} />
              <button className="btn btn-small" onClick={chooseFolder}>
                Choose folder…
              </button>
            </div>
          </SetField>
          {l.folder && l.inFolder.length > 0 && (
            <SetField label="Start file">
              <select value={inFolder ? l.using : ''} onChange={(e) => set({ comfyLauncher: e.target.value })}>
                {!inFolder && <option value="">(another launcher, below)</option>}
                {l.inFolder.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.label}
                  </option>
                ))}
              </select>
            </SetField>
          )}
          <SetField label="Start it with" hint={linux ? 'A .sh script beside ComfyUI, or its main.py with its own venv’s Python. Its output goes to comfyui.log in Techlit Studio’s data folder.' : 'The same shortcut or .bat you’d double-click, so ComfyUI starts with your own settings in its own window.'}>
            <div className="set-inline grow">
              <SetPath path={l.using} empty="No launcher found" />
              <button className="btn btn-small" onClick={choose}>
                Choose…
              </button>
              {!comfyUp && !comfyBusy && <StartComfy notify={notify} recheck={recheck} />}
              {(comfyUp || comfyBusy) && <RestartComfy notify={notify} recheck={recheck} />}
            </div>
            {!l.chosen && !l.folder && l.found.length > 1 && (
              <div className="set-found">
                <span className="mono small dim">Also found</span>
                {l.found.slice(1, 5).map((f) => (
                  <button key={f.path} className="set-chip mono" title={`Use ${f.path}`} onClick={() => set({ comfyLauncher: f.path })}>
                    {f.path}
                  </button>
                ))}
              </div>
            )}
          </SetField>
          <SetField label="On open" hint="ComfyUI keeps running after Techlit Studio closes.">
            <SetSwitch checked={settings.comfyAutoStart !== false} onChange={(on) => set({ comfyAutoStart: on })}>
              Start ComfyUI when Techlit Studio opens, if it isn’t running already
            </SetSwitch>
          </SetField>
        </>
      )}
      <GetComfy notify={notify} recheck={installed} />
    </SetCard>
  )
}

// Where in ComfyUI's output folder renders save, normally and in Incognito.
function FolderCard({ n, settings, setSettings, notify, incognito }) {
  const [normal, setNormal] = useState(settings.outputFolder || '')
  const [hidden, setHidden] = useState(settings.privateFolder || '')
  const changed = normal.trim() !== (settings.outputFolder || '') || hidden.trim() !== (settings.privateFolder || '')
  async function save() {
    try {
      const s = await window.ivstudio.settings.set({ outputFolder: normal, privateFolder: hidden })
      setSettings(s)
      setNormal(s.outputFolder)
      setHidden(s.privateFolder)
      notify('Saved. The next render goes there.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  const enter = (e) => e.key === 'Enter' && changed && save()
  const [videos, setVideos] = useState(null)
  useEffect(() => {
    window.ivstudio.folders.videos().then(setVideos, () => {})
  }, [])
  async function chooseVideos() {
    try {
      const v = await window.ivstudio.folders.chooseVideos()
      if (v) (setVideos(v), notify('Saved. Finished videos go there from now on.', 'info'))
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <SetCard
      id="folders"
      n={n}
      title="Folders"
      sub="Where finished videos go, and where in ComfyUI’s output folder renders save. Files already made stay where they are."
      aside={incognito ? <Pill tone="warn">In Incognito now</Pill> : null}
      foot={`Use a folder name, or a path such as Studio\\Private; it always stays inside ComfyUI’s folders. Pictures, videos and sounds you add in Incognito go into input\\${hidden.trim() || 'Techlit Private'}.`}
    >
      <SetField label="Finished videos" hint={`Films and edits you export, and cloud renders brought to this PC.${videos?.free != null ? ` ${(videos.free / 1024 ** 3).toFixed(0)} GB free there.` : ''} Renders made on this PC stay in ComfyUI’s output folder, on its drive.`}>
        <div className="set-inline grow">
          <SetPath path={videos?.path} />
          <button className="btn btn-small" disabled={videos?.incognito} onClick={chooseVideos}>
            Choose folder…
          </button>
          {videos?.custom && (
            <button className="link-btn" onClick={async () => setVideos(await window.ivstudio.folders.resetVideos())}>
              Back to Videos
            </button>
          )}
        </div>
      </SetField>
      <SetField label="Normal renders">
        <div className="set-prefixed">
          <span className="mono">output\</span>
          <input value={normal} placeholder="straight into output" onChange={(e) => setNormal(e.target.value)} onKeyDown={enter} />
        </div>
      </SetField>
      <SetField label="Incognito renders">
        <div className="set-prefixed">
          <span className="mono">output\</span>
          <input value={hidden} placeholder="Techlit Private" onChange={(e) => setHidden(e.target.value)} onKeyDown={enter} />
        </div>
      </SetField>
      {changed && (
        <div className="set-actions">
          <button className="link-btn" onClick={() => (setNormal(settings.outputFolder || ''), setHidden(settings.privateFolder || ''))}>
            Undo
          </button>
          <button className="btn btn-small btn-primary" onClick={save}>
            Save folders
          </button>
        </div>
      )}
    </SetCard>
  )
}

// Which H3 model each workflow runs: fine-tunes differ (realism, animation, speed).
function ModelCard({ n, settings, setSettings, notify }) {
  const [info, setInfo] = useState(null)
  useEffect(() => {
    window.ivstudio.h3Models().then(setInfo).catch((err) => setInfo({ error: err.message }))
  }, [])
  const choices = settings.models || {}
  async function choose(id, name) {
    try {
      setSettings(await window.ivstudio.settings.set({ models: { ...choices, [id]: name || undefined } }))
    } catch (err) {
      notify(err.message)
    }
  }
  const custom = WORKFLOWS.filter(([id]) => choices[id]).length
  return (
    <SetCard
      id="models"
      n={n}
      title="Models"
      sub="The main H3 model each workflow runs. Fine-tunes lean towards realism, animation or speed."
      aside={info?.models ? <Pill>{custom ? `${custom} changed` : 'All defaults'}</Pill> : null}
      foot="fl2va models land on exact frames; ref2va models follow reference pictures and keep a voice across shots. A cloud ComfyUI only lists the models in its own storage."
    >
      {info?.error && <p className="small pink set-plain">ComfyUI didn't answer: {info.error}</p>}
      {!info && <p className="small dim set-plain">Asking ComfyUI…</p>}
      {info?.models &&
        WORKFLOWS.map(([id, label, want, hint]) => {
          const value = choices[id] || ''
          const kind = kindOf(value || info.defaults[id])
          return (
            <SetField key={id} label={label} tag={want} hint={hint} warn={kind && kind !== want ? `This workflow expects a ${want} model.` : null}>
              <select className={value ? 'set-changed' : ''} value={value} onChange={(e) => choose(id, e.target.value)}>
                <option value="">Default · {short(info.defaults[id])}</option>
                {info.models.map((m) => (
                  <option key={m} value={m}>
                    {short(m)}
                    {kindOf(m) ? ` · ${kindOf(m)}` : ''}
                  </option>
                ))}
              </select>
            </SetField>
          )
        })}
    </SetCard>
  )
}

// The person's own Claude Code or Codex as the writer: whether it's on this PC, and which of its models writes.
const HARNESS = {
  claude: { name: 'Claude', maker: 'Anthropic', login: 'Claude', get: 'https://claude.com/claude-code', key: 'claudeModel' },
  codex: { name: 'ChatGPT', maker: 'OpenAI', login: 'ChatGPT', get: 'https://openai.com/codex', key: 'codexModel' },
  // Hermes writes on the model set in Hermes itself; it has no model list here
  hermes: { name: 'Hermes', maker: 'the provider of the model you picked in Hermes', login: 'Hermes', get: 'https://github.com/NousResearch/hermes-agent', key: 'hermesModel' }
}

function WriterCard({ n, settings, setSettings, notify }) {
  const [status, setStatus] = useState(null)
  const [key, setKey] = useState('')
  const [pull, setPull] = useState(null)
  const [addr, setAddr] = useState(settings.ollamaUrl || '')
  const refresh = () => window.ivstudio.prompts.status().then(setStatus).catch(() => setStatus(null))
  useEffect(() => {
    refresh()
    return window.ivstudio.prompts.onPull((ev) => setPull(ev))
  }, [])
  useEffect(() => setAddr(settings.ollamaUrl || ''), [settings.ollamaUrl])
  // Claude Code or Codex installed from here: look again, so its models show
  const agents = useAgentSetup()
  const agentsFound = `${!!agents?.claude?.installed}${!!agents?.codex?.installed}`
  useEffect(() => {
    if (agents) refresh()
  }, [agentsFound])

  const save = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      refresh()
    } catch (err) {
      notify(err.message)
    }
  }
  async function install(model) {
    setPull({ status: 'starting' })
    try {
      await window.ivstudio.prompts.pull(model)
      await save({ ollamaModel: model })
    } catch (err) {
      notify(err.message)
    } finally {
      setPull(null)
    }
  }
  async function saveKey(k) {
    try {
      setSettings(await window.ivstudio.settings.setComfyKey(k))
      setKey('')
      refresh()
    } catch (err) {
      notify(err.message)
    }
  }

  const engine = settings.promptEngine
  const models = status?.models || []
  const hasModel = models.some((m) => m.name === settings.ollamaModel)
  const pct = pull?.total ? Math.floor((pull.completed / pull.total) * 100) : null
  const addrChanged = addr.trim() !== (settings.ollamaUrl || '')
  const missing = (id) => (id === 'local' ? status && !status.installed : id === 'contextir' ? !settings.hasComfyKey : id === 'openai' ? !settings.openaiUrl || !settings.openaiModel : status && !status.harnesses?.[id]?.installed)
  const ENGINES = [
    ['local', 'Local', 'Free · your own Ollama', 'Not installed'],
    ['claude', 'Claude', 'Your Claude plan', 'Not installed'],
    ['codex', 'ChatGPT', 'Your ChatGPT plan', 'Not installed'],
    ['hermes', 'Hermes', 'Your own Hermes and its model', 'Not installed'],
    ['openai', 'OpenAI-compatible', 'Your own server or API', 'Needs setting up'],
    ['contextir', 'Context IR', 'MiniMax · paid per prompt', 'Needs a key']
  ]
  const h = HARNESS[engine]
  const harness = status?.harnesses?.[engine]

  return (
    <SetCard
      id="writer"
      n={n}
      title="Prompt writer"
      sub="Writes the H3 prompt from your idea in plain words (✦ Write it for me)."
      foot={
        engine !== 'contextir' && (
          <>
            It follows MiniMax's own H3 prompt guide, downloaded from MiniMax the first time it writes, under the{' '}
            <button className="link-btn" onClick={() => open('https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE')}>
              MiniMax H3 Community License
            </button>
            .
          </>
        )
      }
    >
      <div className="set-engines" role="radiogroup" aria-label="Prompt writer">
        {ENGINES.map(([id, name, line, off]) => (
          <button key={id} role="radio" aria-checked={engine === id} className={`set-engine ${engine === id ? 'on' : ''}`} onClick={() => save({ promptEngine: id })}>
            <span className="set-engine-name">{name}</span>
            <span className="small dim">{line}</span>
            {missing(id) && <span className="set-engine-off mono">{off}</span>}
          </button>
        ))}
      </div>

      {engine === 'hermes' && harness && !harness.installed && (
        <SetField label="Hermes">
          <p className="small pink set-plain">
            Hermes isn't installed on this PC.{' '}
            <button className="link-btn" onClick={() => open(h.get)}>
              Get Hermes
            </button>
          </p>
        </SetField>
      )}
      {engine === 'hermes' && harness?.installed && (
        <SetField label="Model" hint="Your own Hermes writes on the model you picked in Hermes (hermes model), with no tools; your idea, and your reference pictures if that model takes pictures, go to that model's provider. It doesn't use this PC's GPU.">
          <p className="small set-plain">The model set in Hermes.</p>
        </SetField>
      )}
      {h && engine !== 'hermes' && harness && (!harness.installed || (agents?.[engine] && agents[engine].signedIn !== true)) && (
        <SetField label={h.name}>
          <AgentRows setup={agents} notify={notify} only={engine} />
        </SetField>
      )}
      {h && engine !== 'hermes' && harness?.installed && (
        <SetField label="Model" hint={`Your own ${h.name} writes on your ${h.login} login and plan, with no tools except reading your reference pictures; your idea and pictures go to ${h.maker}. It doesn't use this PC's GPU, so it's as quick while ComfyUI renders.`}>
          <select value={settings[h.key] || ''} onChange={(e) => save({ [h.key]: e.target.value })}>
            {harness.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </SetField>
      )}

      {engine === 'local' && (
        <>
          <SetField label="Ollama address" hint={`Empty means Ollama on this PC (or OLLAMA_HOST). For another container or PC, enter its address, like 192.168.1.20:11434.${status && !status.local ? (status.running ? ' Connected.' : ` Not answering at ${status.url}.`) : ''}`}>
            <div className="set-inline grow">
              <input value={addr} placeholder={status?.url || 'http://127.0.0.1:11434'} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addrChanged && save({ ollamaUrl: addr })} />
              <button className="btn btn-small" disabled={!addrChanged} onClick={() => save({ ollamaUrl: addr })}>
                Save
              </button>
            </div>
          </SetField>
          {status && !status.installed ? (
            <SetField label="Model">
              <p className="small pink set-plain">
                Ollama isn't installed.{' '}
                <button className="link-btn" onClick={() => open('https://ollama.com/download')}>
                  Get Ollama
                </button>
              </p>
            </SetField>
          ) : (
            status && (
              <SetField label="Model" hint="It loads only while writing, then frees the GPU for rendering. Private and free.">
                {models.length ? (
                  <select value={hasModel ? settings.ollamaModel : ''} onChange={(e) => save({ ollamaModel: e.target.value })}>
                    {!hasModel && <option value="">Choose a model</option>}
                    {models.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} · {GB(m.size)}
                        {m.vision ? ' · sees pictures' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="small dim set-plain">{status.running ? 'No models yet.' : 'Ollama starts when you first write a prompt.'}</p>
                )}
                {!models.some((m) => m.name === WRITER_MODEL) && (
                  <div className="dl set-dl">
                    {pull ? (
                      <>
                        <div className="bar">
                          <span style={{ width: `${pct ?? 6}%` }} className={pct == null ? 'indeterminate' : ''} />
                        </div>
                        <span className="mono dim">{pct != null ? `${pct}%` : pull.status}</span>
                      </>
                    ) : (
                      <button className="btn btn-small" onClick={() => install(WRITER_MODEL)}>
                        Install the recommended writer (about 6 GB)
                      </button>
                    )}
                  </div>
                )}
              </SetField>
            )
          )}
        </>
      )}

      {engine === 'openai' && <OpenAiWriter settings={settings} setSettings={setSettings} save={save} notify={notify} />}

      {engine === 'contextir' && (
        <SetField
          label="Comfy.org key"
          hint={`MiniMax's own prompt rewriter, in the exact format H3 was trained on; it looks at your reference media. Paid through your Comfy.org account, ${status?.contextIrPrice || 'a few cents a prompt'}, and runs through ComfyUI.`}
        >
          {settings.hasComfyKey ? (
            <div className="set-inline">
              <Pill tone="ok">Saved · encrypted on this PC</Pill>
              <button className="link-btn" onClick={() => saveKey('')}>
                Remove
              </button>
            </div>
          ) : (
            <>
              <div className="set-inline grow">
                <input type="password" value={key} placeholder="comfyui-…" onChange={(e) => setKey(e.target.value)} autoComplete="off" />
                <button className="btn btn-small" disabled={!key.trim()} onClick={() => saveKey(key)}>
                  Save
                </button>
              </div>
              <p className="set-hint">
                Make one at{' '}
                <button className="link-btn" onClick={() => open('https://platform.comfy.org/login')}>
                  platform.comfy.org
                </button>{' '}
                and add credits there. The key stays on this PC.
              </p>
            </>
          )}
        </SetField>
      )}
      <SetField label="Search by what’s in a file" hint="While nothing renders, the local writer (Ollama, or your OpenAI-compatible server when it sees pictures) looks at each new video and picture in the Library and writes a sentence and a few tags, so search finds “red car” or “beach at night”. It stops when a render starts.">
        <SetSwitch checked={settings.describeLibrary !== false} onChange={async (on) => setSettings(await window.ivstudio.settings.set({ describeLibrary: on }))}>
          {settings.describeLibrary !== false ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
    </SetCard>
  )
}

// Prompt writer → OpenAI-compatible (GitHub #15): any server that speaks the OpenAI API (llama.cpp, llama-swap,
// vLLM, LM Studio, LiteLLM, LocalAI, OpenAI). It writes exactly as the local writer does; the address, model and
// "sees pictures" are plain settings, the key and extra headers are stored encrypted (settings:setOpenaiSecrets).
function OpenAiWriter({ settings, setSettings, save, notify }) {
  const [addr, setAddr] = useState(settings.openaiUrl || '')
  const [model, setModel] = useState(settings.openaiModel || '')
  const [key, setKey] = useState('')
  const [headers, setHeaders] = useState('')
  const [check, setCheck] = useState(null) // { ok, url, models, error } | 'checking'
  useEffect(() => setAddr(settings.openaiUrl || ''), [settings.openaiUrl])
  useEffect(() => setModel(settings.openaiModel || ''), [settings.openaiModel])
  const look = () => {
    if (!settings.openaiUrl) return setCheck(null)
    setCheck('checking')
    window.ivstudio.prompts.openai().then(setCheck).catch((err) => setCheck({ ok: false, models: [], error: err.message }))
  }
  // look again whenever the address or the key changes
  useEffect(look, [settings.openaiUrl, settings.hasOpenaiKey, settings.hasOpenaiHeaders])
  const secrets = async (patch, done) => {
    try {
      setSettings(await window.ivstudio.settings.setOpenaiSecrets(patch))
      done?.()
    } catch (err) {
      notify(err.message)
    }
  }
  const addrChanged = addr.trim() !== (settings.openaiUrl || '')
  const modelChanged = model.trim() !== (settings.openaiModel || '')
  const models = check && check !== 'checking' ? check.models || [] : []
  const listed = !models.length || models.includes(settings.openaiModel)
  const state =
    check === 'checking' ? (
      <Pill>Checking…</Pill>
    ) : check?.ok ? (
      <Pill tone="ok">{models.length ? `Connected · ${models.length} model${models.length === 1 ? '' : 's'}` : 'Connected'}</Pill>
    ) : check ? (
      <Pill tone="warn">Not answering</Pill>
    ) : null
  return (
    <>
      <SetField
        label="Address"
        hint={check && check !== 'checking' && !check.ok ? check.error : 'The server’s OpenAI API address: llama.cpp and llama-swap localhost:8080, LM Studio localhost:1234, vLLM localhost:8000, LiteLLM localhost:4000, or https://api.openai.com/v1. Techlit Studio adds /v1 when there’s no path.'}
      >
        <div className="set-inline grow">
          <input value={addr} placeholder="http://localhost:8080/v1" onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addrChanged && save({ openaiUrl: addr })} aria-label="OpenAI-compatible server address" />
          <button className="btn btn-small" disabled={!addrChanged} onClick={() => save({ openaiUrl: addr })}>
            Save
          </button>
          {settings.openaiUrl && !addrChanged && (
            <button className="btn btn-small" disabled={check === 'checking'} onClick={look}>
              Check
            </button>
          )}
          {state}
        </div>
      </SetField>
      <SetField
        label="Model"
        warn={!listed ? `The server doesn’t list ${settings.openaiModel}.` : null}
        hint="The model name the server expects. With llama-swap, the name picks the model it loads. Your idea and pictures go to this server; nothing is unloaded by Techlit Studio."
      >
        <div className="set-inline grow">
          <input value={model} list="iv-openai-models" placeholder={models[0] || 'qwen3-vl-8b'} onChange={(e) => setModel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && modelChanged && save({ openaiModel: model })} aria-label="Model name" />
          <datalist id="iv-openai-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <button className="btn btn-small" disabled={!modelChanged} onClick={() => save({ openaiModel: model })}>
            Save
          </button>
        </div>
      </SetField>
      <SetField label="Pictures" hint="Turn on for a vision model (Qwen-VL, Gemma 3, GPT-4o…). It then looks at your reference pictures, and can review takes and read shots for Rebuild and Remake.">
        <SetSwitch checked={settings.openaiVision} onChange={(on) => save({ openaiVision: on })}>
          It can see pictures
        </SetSwitch>
      </SetField>
      <SetField label="API key" tag="optional" hint="Only if the server asks for one (OpenAI, a hosted provider, a LiteLLM with keys). Sent as Authorization: Bearer. Stored encrypted on this PC. Agents using Techlit Studio's MCP server read it from IV_STUDIO_LLM_KEY or OPENAI_API_KEY instead.">
        {settings.hasOpenaiKey ? (
          <div className="set-inline">
            <Pill tone="ok">Saved · encrypted on this PC</Pill>
            <button className="link-btn" onClick={() => secrets({ key: '' })}>
              Remove
            </button>
          </div>
        ) : (
          <div className="set-inline grow">
            <input type="password" value={key} placeholder="sk-…" onChange={(e) => setKey(e.target.value)} autoComplete="off" aria-label="API key" />
            <button className="btn btn-small" disabled={!key.trim()} onClick={() => secrets({ key }, () => setKey(''))}>
              Save
            </button>
          </div>
        )}
      </SetField>
      <SetField label="Extra headers" tag="optional" hint="One per line, like X-Api-Version: 2. For providers that want more than a key. Stored encrypted; agents read them from IV_STUDIO_LLM_HEADERS.">
        {settings.hasOpenaiHeaders ? (
          <div className="set-inline">
            <Pill tone="ok">Saved · encrypted on this PC</Pill>
            <button className="link-btn" onClick={() => secrets({ headers: '' })}>
              Remove
            </button>
          </div>
        ) : (
          <div className="set-inline grow">
            <textarea rows={2} value={headers} placeholder="X-Header-Name: value" onChange={(e) => setHeaders(e.target.value)} aria-label="Extra headers" />
            <button className="btn btn-small" disabled={!headers.trim()} onClick={() => secrets({ headers }, () => setHeaders(''))}>
              Save
            </button>
          </div>
        )}
      </SetField>
    </>
  )
}

// Civitai: the person's own API key (for downloading LoRAs) and the opt-in for mature LoRAs.
function CivitaiCard({ n, settings, setSettings, notify }) {
  const [key, setKey] = useState('')
  async function saveKey(k) {
    try {
      setSettings(await window.ivstudio.settings.setCivitaiKey(k))
      setKey('')
    } catch (err) {
      notify(err.message)
    }
  }
  async function mature(on) {
    if (on && !(await ask({ title: 'Show mature LoRAs?', message: 'Only if you are 18 or over. LoRAs then come from civitai.red, Civitai’s unrestricted address, and adult LoRAs and previews can appear (previews stay blurred until you click them). LoRAs of real people and anything involving minors are never shown.', confirm: 'I’m 18 or over, show them' }))) return
    // turning mature off also puts the blur back
    const s = await window.ivstudio.settings.set(on ? { civitaiMature: true } : { civitaiMature: false, civitaiUnblur: false })
    setSettings(s)
    setUnblurred(s.civitaiMature && s.civitaiUnblur)
  }
  async function unblur(on) {
    const s = await window.ivstudio.settings.set({ civitaiUnblur: on })
    setSettings(s)
    setUnblurred(s.civitaiMature && s.civitaiUnblur)
  }
  return (
    <SetCard id="civitai" n={n} title="Civitai" sub="Where the LoRAs page finds LoRAs to download.">
      <SetField label="API key">
        {settings.hasCivitaiKey ? (
          <div className="set-inline">
            <Pill tone="ok">Saved · encrypted on this PC</Pill>
            <button className="link-btn" onClick={() => saveKey('')}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <div className="set-inline grow">
              <input type="password" value={key} placeholder="Civitai API key" onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && saveKey(key)} autoComplete="off" />
              <button className="btn btn-small" disabled={!key.trim()} onClick={() => saveKey(key)}>
                Save
              </button>
            </div>
            <p className="set-hint">
              Searching works without one; downloading needs it. It’s free: on{' '}
              <button className="link-btn" onClick={() => open('https://civitai.com/user/account')}>
                civitai.com
              </button>{' '}
              open Account settings, then API keys. The key stays on this PC.
            </p>
          </>
        )}
      </SetField>
      <SetField label="Mature LoRAs" hint="18+ only. LoRAs of real people and anything involving minors are never shown.">
        <SetSwitch checked={settings.civitaiMature} onChange={mature}>
          Show mature LoRAs
        </SetSwitch>
        {settings.civitaiMature && (
          <SetSwitch checked={settings.civitaiUnblur} onChange={unblur}>
            Show their previews without the blur
          </SetSwitch>
        )}
      </SetField>
    </SetCard>
  )
}

// The chat's spending limit (spending.js): off by default; when on, Seedance steps priced under both amounts, and
// covered by the Comfy.org balance, go ahead without an Allow card. 211 Comfy credits = $1.
const BUDGET = { on: false, daily: 1000, perStep: 250 }
const asUsd = (credits) => `$${(credits / 211).toFixed(2)}`
function SpendingField({ settings, setSettings, notify }) {
  const b = { ...BUDGET, ...(settings.chatBudget || {}) }
  const [daily, setDaily] = useState(String(b.daily))
  const [perStep, setPerStep] = useState(String(b.perStep))
  const [today, setToday] = useState(null)
  useEffect(() => {
    setDaily(String(b.daily))
    setPerStep(String(b.perStep))
    window.ivstudio.chat.spending?.().then(setToday).catch(() => {})
  }, [b.on, b.daily, b.perStep])
  // the chat spending something changes today's figure
  useEffect(() => {
    return window.ivstudio.chat.onChange(() => {
      window.ivstudio.chat.spending?.().then(setToday).catch(() => {})
    })
  }, [])
  const whole = (v, fallback) => {
    const x = Math.round(Number(v))
    return v !== '' && Number.isFinite(x) && x >= 0 ? x : fallback
  }
  async function save(patch) {
    try {
      setSettings(await window.ivstudio.settings.set({ chatBudget: { on: b.on, daily: b.daily, perStep: b.perStep, ...patch } }))
    } catch (err) {
      notify(err.message)
    }
  }
  const amount = (label, value, setValue, key) => (
    <label className="set-budget-row">
      <span className="set-budget-label small">{label}</span>
      <input
        type="number"
        min="0"
        step="50"
        value={value}
        aria-label={label}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => save({ [key]: whole(value, b[key]) })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span className="small dim">credits · about {asUsd(whole(value, b[key]))}</span>
    </label>
  )
  return (
    <SetField
      label="Spending limit"
      hint="For Techlit Studio’s chat. Off: every step that spends Comfy.org credits asks first. On: a Seedance step goes ahead without asking when its price (Techlit Studio’s own, the top of any range) fits both amounts and your balance covers it. Cloud-GPU renders, character training and anything without a known price always ask. Every paid step counts when it starts, even if the render later fails; the day starts at midnight."
    >
      <SetSwitch checked={b.on} onChange={(on) => save({ on })}>
        Let the chat spend credits without asking, up to a limit
      </SetSwitch>
      {b.on && (
        <div className="set-budget">
          {amount('A day', daily, setDaily, 'daily')}
          {amount('One step', perStep, setPerStep, 'perStep')}
        </div>
      )}
      {today?.on && <p className="set-hint mono small">{today.label}</p>}
    </SetField>
  )
}

// Agents (MCP): a message to paste into any agent, the manual commands, and the Claude Code skill.
function AgentCard({ n, mcp, settings, setSettings, notify }) {
  const [agents, setAgents] = useState(null)
  const [client, setClient] = useState('claude')
  const setup = useAgentSetup()
  const refresh = () => window.ivstudio.agents.info().then(setAgents)
  useEffect(() => {
    refresh()
  }, [])
  if (!mcp || !agents) return null
  const cmd = `"${mcp.command}" "${mcp.args[0]}"`
  const manual = {
    claude: `claude mcp add -s user iv-studio -e ELECTRON_RUN_AS_NODE=1 -- ${cmd}`,
    codex: `codex mcp add iv-studio --env ELECTRON_RUN_AS_NODE=1 -- ${cmd}
# Then in ~/.codex/config.toml, under [mcp_servers.iv-studio], add the line below, or ChatGPT refuses
# Techlit Studio's tools whenever its approvals are off:
# default_tools_approval_mode = "approve"`,
    json: JSON.stringify({ mcpServers: { 'techlit-studio': mcp } }, null, 2)
  }
  async function installSkill() {
    try {
      await window.ivstudio.agents.installSkill()
      refresh()
    } catch (err) {
      notify(err.message)
    }
  }
  const skill = !agents.skillInstalled ? null : agents.skillCurrent ? 'ok' : 'warn'
  return (
    <SetCard id="agents" n={n} title="Agents" sub="Claude, ChatGPT and other agents can render, sequence and edit in Techlit Studio, with the same projects and results you see here." aside={<Pill>MCP</Pill>}>
      <SetField label="On this PC" hint="Your own Claude or ChatGPT, on your own plan. Install puts it in with the maker's own installer; Sign in opens its browser login.">
        <AgentRows setup={setup} notify={notify} />
      </SetField>
      <SpendingField settings={settings} setSettings={setSettings} notify={notify} />
      <SetField label="Easiest" hint="One message: your agent adds Techlit Studio, reads its guide and checks your setup.">
        <SetCode text={agents.paste} label="Copy message" tall />
      </SetField>
      <SetField label="Add it yourself">
        <div className="segmented set-seg">
          {[
            ['claude', 'Claude'],
            ['codex', 'ChatGPT'],
            ['json', 'Other (JSON)']
          ].map(([id, label]) => (
            <button key={id} className={client === id ? 'on' : ''} onClick={() => setClient(id)}>
              {label}
            </button>
          ))}
        </div>
        <SetCode text={manual[client]} label="Copy" />
      </SetField>
      <SetField label="Claude skill" hint="Teaches Claude Techlit Studio's workflow (shots, H3 prompts, sequences, edits and the house rules) so it picks the right tools without being told.">
        <div className="set-inline">
          {skill && <Pill tone={skill}>{skill === 'ok' ? 'Added' : 'Out of date'}</Pill>}
          {skill !== 'ok' && (
            <button className="btn btn-small" onClick={installSkill}>
              {skill ? 'Update the skill' : 'Add the skill to Claude'}
            </button>
          )}
          <button className="link-btn mono small" onClick={() => open('https://github.com/hollisorg/iv-studio/blob/main/skills/iv-studio/SKILL.md')}>
            View on GitHub ↗
          </button>
        </div>
        {agents.skillInstalled && <SetPath path={agents.skillFile} />}
      </SetField>
    </SetCard>
  )
}

function AboutCard({ n, info, notify }) {
  const [credits, setCredits] = useState(false)
  const terms = useH3Terms()
  const agreed = terms?.at ? new Date(terms.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : null
  return (
    <SetCard id="about" n={n} title="About" aside={terms && (terms.accepted ? <Pill tone="ok">Terms agreed</Pill> : <Pill tone="warn">Terms to agree</Pill>)}>
      <SetField label="Techlit Studio">
        <div className="set-inline">
          <span className="set-big mono">v{info?.version}</span>
          <button className="link-btn mono small" onClick={() => open('https://github.com/hollisorg/iv-studio')}>
            GitHub ↗
          </button>
          <button className="link-btn mono small" onClick={() => open('https://infinitevariance.ai')}>
            DD'S Techlit AI Solutions ↗
          </button>
          <button className="link-btn mono small" onClick={() => window.ivstudio.learn.openGuide().catch((err) => notify(err.message))}>
            The guide (PDF) ↗
          </button>
        </div>
      </SetField>
      <SetField
        label="Terms of use"
        hint="Techlit Studio is Powered by MiniMax H3. Using H3 means agreeing to Techlit Studio’s terms, which carry MiniMax’s use restrictions: real people only with consent, nothing involving minors, say it’s AI when you post it, and more. You’re asked once, before your first H3 render."
      >
        <div className="set-inline about-terms">
          {terms?.accepted ? <span className="small">Agreed on {agreed}</span> : <span className="small pink">Not agreed yet</span>}
          <button className={`btn btn-small ${terms && !terms.accepted ? 'btn-primary' : ''}`} onClick={() => openH3Terms({ accepted: !!terms?.accepted })}>
            {terms && !terms.accepted ? 'Read and agree' : 'Read the terms'}
          </button>
          <button className="link-btn mono small" onClick={() => window.ivstudio.terms.openLicense().catch(() => {})}>
            MiniMax’s licence ↗
          </button>
        </div>
      </SetField>
      <SetField label="Report misuse" hint="Seen something made with Techlit Studio that breaks the terms, or that uses you or someone else without consent? Email us. Every report is read and acted on.">
        <div className="set-inline about-report">
          <button className="btn btn-small" onClick={reportMisuse}>
            Report misuse
          </button>
          <span className="mono small">{terms?.abuseEmail || 'abuse@infinitevariance.ai'}</span>
          <button className="link-btn mono small" onClick={() => open(SAFEGUARDS_URL)}>
            How we keep it safe ↗
          </button>
        </div>
      </SetField>
      <SetField label="Tour" hint="A two-minute walk round Techlit Studio, page by page. Each page also has its own How it works button.">
        <div className="set-inline">
          <button className="btn btn-small" onClick={() => startTour('full')}>
            Take the full tour
          </button>
        </div>
      </SetField>
      <SetField label="Credits" hint="Every model, tool, node pack and library Techlit Studio is built on: who made it, what it does here and its licence.">
        <div className="set-inline">
          <button className="btn btn-small about-credits" onClick={() => setCredits(true)}>
            Credits
          </button>
        </div>
      </SetField>
      {credits && <Credits onClose={() => setCredits(false)} />}
    </SetCard>
  )
}

// Settings and Setup (what ComfyUI has and needs) are two tabs of one page; Setup's dot shows what to fix.
export function SettingsTabs({ tab, go, setup }) {
  const missing = setup?.items?.filter((i) => i.status === 'missing').length || 0
  return (
    <div className="section-switch settings-tabs" role="tablist" aria-label="Settings or Setup">
      {[
        ['settings', 'Settings'],
        ['setup', 'Setup']
      ].map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => go(id)}>
          {label}
          {id === 'setup' && missing > 0 && <span className="tab-count">{missing} to fix</span>}
        </button>
      ))}
    </div>
  )
}

// The page's own scroll box (the routed page scrolls, not the window).
function scroller(el) {
  let s = el
  while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement
  return s
}

// Where Techlit Studio keeps its own data (projects, edits, voices, trainings, the voice engine and Shinobi), and moving
// it to another drive: copy, check, then restart on the new folder. ComfyUI's models, LoRAs and renders aren't
// here; they live in ComfyUI's folders, on whatever drive ComfyUI is on.
// Deleting a film lives here, behind Settings, so a stray click on the Projects page or the Library can't lose
// a movie: each film's Delete asks first. The shots stay in Shots and the Library, and the edit stays in Edit.
function MoviesCard({ n, notify }) {
  const [items, setItems] = useState(null)
  const load = () => window.ivstudio.productions.list().then(setItems, (err) => notify(err.message))
  useEffect(() => {
    load()
  }, [])
  async function remove(p) {
    if (!(await ask({ title: `Delete "${p.name}"?`, message: 'The movie and its board go. Its shots stay in Shots and the Library, and its edit stays in Edit. This can’t be undone.', confirm: 'Delete it', danger: true }))) return
    await window.ivstudio.productions.delete(p.id).catch((err) => notify(err.message))
    load()
  }
  return (
    <SetCard id="movies" n={n} title="Movies" sub="Deleting a movie can’t be undone. Delete buttons left the everyday pages so nobody loses a film by accident — this is the only place.">
      {items === null && <p className="small dim">…</p>}
      {items?.length === 0 && <p className="small dim">No films yet.</p>}
      {items?.map((p) => (
        <div key={p.id} className="set-breakdown-row">
          <span className="set-breakdown-name">
            {p.name} <span className="dim small">{p.shots ? `· ${p.shots} shot${p.shots === 1 ? '' : 's'}` : '· just started'}</span>
          </span>
          <button className="btn btn-small" onClick={() => remove(p)}>
            Delete…
          </button>
        </div>
      ))}
    </SetCard>
  )
}

function DataCard({ n, notify }) {
  const [info, setInfo] = useState(null)
  const [size, setSize] = useState(null)
  const [plan, setPlan] = useState(null) // { to, free }: picked, not started
  const [progress, setProgress] = useState(null)
  const [moved, setMoved] = useState(null)
  const [busy, setBusy] = useState(false)
  const [parts, setParts] = useState(null) // the size breakdown by top-level folder, once asked
  const [showParts, setShowParts] = useState(false)
  const refresh = () => window.ivstudio.data.info().then(setInfo).catch((err) => notify(err.message))
  useEffect(() => {
    refresh()
    window.ivstudio.data.size().then(setSize).catch(() => {})
    return window.ivstudio.data.onProgress(setProgress)
  }, [])
  if (!info) return null
  async function choose() {
    try {
      const p = await window.ivstudio.data.choose()
      if (p) setPlan(p)
    } catch (err) {
      notify(err.message)
    }
  }
  async function move() {
    setBusy(true)
    setProgress({ phase: 'counting' })
    try {
      setMoved(await window.ivstudio.data.move(plan.to))
      setPlan(null)
    } catch (err) {
      notify(err.message)
      setProgress(null)
    } finally {
      setBusy(false)
    }
  }
  async function removeOld() {
    if (!(await ask({ title: 'Remove the old copy?', message: `This deletes Techlit Studio’s old data in ${info.old.dir}. The copy Techlit Studio uses now, in ${info.dir}, stays.`, confirm: 'Remove the old copy', danger: true }))) return
    setBusy(true)
    try {
      await window.ivstudio.data.removeOld()
      await refresh()
      notify('Old copy removed.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  const pct = progress?.total ? Math.floor((progress.done / progress.total) * 100) : null
  const phase = { counting: 'Counting files…', copying: 'Copying…', copied: 'Checking the copy…', checking: 'Checking the copy…', checked: 'Checking the copy…', done: 'Done' }[progress?.phase] || ''
  const where = { portable: 'Portable', moved: 'Moved', env: 'Set by IV_STUDIO_DATA' }[info.source]
  return (
    <SetCard
      id="data"
      n={n}
      title="Data folder"
      sub="What Techlit Studio makes and installs for itself: projects, edits, characters, voices, trainings, the voice engine and Shinobi. ComfyUI’s models, LoRAs and your renders aren’t here; they stay in ComfyUI’s own folders."
      aside={info.moved ? <Pill tone="warn">Drive not found</Pill> : where ? <Pill>{where}</Pill> : null}
    >
      <SetField label="Folder" hint={size ? `${GB(size.bytes)} in ${size.files.toLocaleString()} files${info.free != null ? ` · ${GB(info.free)} free on that drive` : ''}.` : 'Measuring…'}>
        <div className="set-inline grow">
          <SetPath path={info.dir} />
          <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(info.dir)}>
            Show
          </button>
        </div>
      </SetField>
      <SetField label="What's inside" hint="The top-level folders, biggest first, so you can see what uses the space.">
        {!showParts ? (
          <div className="set-inline">
            <button
              className="btn btn-small"
              onClick={() => {
                setShowParts(true)
                if (!parts) window.ivstudio.data.breakdown().then(setParts, (err) => notify(err.message))
              }}
            >
              Show the breakdown
            </button>
          </div>
        ) : !parts ? (
          <p className="small dim set-plain">Measuring…</p>
        ) : parts.length === 0 ? (
          <p className="small dim set-plain">Nothing here yet.</p>
        ) : (
          <div className="set-breakdown">
            {parts.slice(0, 12).map((p) => (
              <p key={p.name} className="mono small set-breakdown-row">
                <span className="set-breakdown-name">{p.name}</span>
                <span className="dim">{GB(p.bytes)}</span>
              </p>
            ))}
            {parts.length > 12 && <p className="small dim set-plain">…and {parts.length - 12} smaller folders.</p>}
          </div>
        )}
      </SetField>
      {info.moved && (
        <SetField label="Moved data" warn={`Your data was moved to ${info.moved}, which isn’t there now. This run uses the default folder; connect the drive and restart Techlit Studio.`} />
      )}
      <SetField label="Another drive" hint={info.canMove ? 'Copies everything, checks the copy, then Techlit Studio restarts on it. The current folder isn’t changed until you remove it.' : null}>
        {!info.canMove && <p className="small dim set-plain">{info.whyNot}</p>}
        {info.canMove && !moved && !plan && (
          <div className="set-inline">
            <button className="btn btn-small" disabled={busy} onClick={choose}>
              Move to another drive…
            </button>
          </div>
        )}
        {plan && !moved && (
          <>
            <p className="small set-plain">
              Copy everything to <span className="mono">{plan.to}</span>
              {plan.free != null ? ` (${GB(plan.free)} free there)` : ''}. Let renders and downloads finish first.
            </p>
            {busy ? (
              <div className="dl">
                <div className="bar">
                  <span style={{ width: `${pct ?? 6}%` }} className={pct == null ? 'indeterminate' : ''} />
                </div>
                <span className="mono dim">
                  {phase}
                  {pct != null && progress?.phase === 'copying' ? ` ${pct}% of ${GB(progress.total)}` : ''}
                </span>
              </div>
            ) : (
              <div className="set-actions">
                <button className="link-btn" onClick={() => setPlan(null)}>
                  Cancel
                </button>
                <button className="btn btn-small btn-primary" onClick={move}>
                  Move
                </button>
              </div>
            )}
          </>
        )}
        {moved && (
          <>
            <p className="small set-plain">
              Copied and checked: {GB(moved.bytes)} in {moved.files.toLocaleString()} files, now in <span className="mono">{moved.to}</span>. Techlit Studio uses it from its next start.
            </p>
            <div className="set-inline">
              <button className="btn btn-small btn-primary" onClick={() => window.ivstudio.data.restart()}>
                Restart Techlit Studio now
              </button>
            </div>
          </>
        )}
      </SetField>
      {info.old && !moved && (
        <SetField label="Old copy" hint="Left behind by the move, in case you want it. Techlit Studio doesn’t use it.">
          <div className="set-inline grow">
            <SetPath path={info.old.dir} />
            <button className="btn btn-small" disabled={busy} onClick={removeOld}>
              Remove
            </button>
          </div>
        </SetField>
      )}
    </SetCard>
  )
}

export default function Settings({ info, recheck, notify, go, setup, openSetupWizard }) {
  const [settings, setSettings] = useState(null)
  const [active, setActive] = useState('pc')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState(null) // null: no search; else the ids of the cards whose text matches

  useEffect(() => {
    const load = () => window.ivstudio.settings.get().then(setSettings)
    load()
    // the welcome wizard (Check my PC) changed the writer or the PC summary
    window.addEventListener('iv:settings', load)
    return () => window.removeEventListener('iv:settings', load)
  }, [])

  // "Find a setting": searches the cards' own words (labels, hints, buttons), hides the cards that don't match
  useEffect(() => {
    const q = query.trim().toLowerCase()
    const cards = [...(document.querySelector('.settings-v2')?.querySelectorAll('.set-card') || [])]
    if (!q) {
      for (const c of cards) c.classList.remove('set-hidden')
      return setHits(null)
    }
    const found = new Set()
    for (const c of cards) {
      const match = c.textContent.toLowerCase().includes(q)
      c.classList.toggle('set-hidden', !match)
      if (match) found.add(c.dataset.set)
    }
    setHits(found)
  }, [query, settings])

  // the index follows the card at the top of the page
  const ready = !!settings
  useEffect(() => {
    const root = document.querySelector('.settings-v2')
    const sc = root && scroller(root)
    if (!sc) return
    const on = () => {
      const cards = [...root.querySelectorAll('.set-card:not(.set-hidden)')]
      if (!cards.length) return
      const line = sc.getBoundingClientRect().top + sc.clientHeight * 0.3
      let cur = cards[0].dataset.set
      for (const c of cards) if (c.getBoundingClientRect().top <= line) cur = c.dataset.set
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) cur = cards[cards.length - 1].dataset.set
      setActive(cur)
    }
    sc.addEventListener('scroll', on, { passive: true })
    const t = setTimeout(on, 300)
    return () => (sc.removeEventListener('scroll', on), clearTimeout(t))
  }, [ready])

  if (!settings) return null
  const comfyUp = setup?.items?.some((i) => i.id === 'comfyui' && i.status === 'ok')
  const comfyBusy = setup?.items?.some((i) => i.id === 'comfyui' && i.busy)
  const shown = SECTIONS.filter(([id]) => id !== 'agents' || info?.mcp)
  const n = (id) => shown.findIndex(([s]) => s === id) + 1
  const jump = (id) => {
    setActive(id)
    document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const common = { settings, setSettings, notify }

  return (
    <div className="settings settings-v2">
      <Stage effect="dial" art="settings" title="Settings" kicker="DD'S Techlit AI Solutions" />
      <SettingsTabs tab="settings" go={go} setup={setup} />
      <div className="set-wizard-row">
        <button className="btn btn-small" onClick={() => openSetupWizard()} title="Reopen the first-run wizard: Kimi, RunPod and OpenAI keys in one place">
          Run the setup wizard
        </button>
      </div>

      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          <input className="set-search" type="search" placeholder="Find a setting…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a setting" />
          {shown
            .filter(([id]) => !hits || hits.has(id))
            .map(([id, label]) => (
              <button key={id} className={active === id ? 'on' : ''} aria-current={active === id ? 'true' : undefined} onClick={() => jump(id)}>
                <span className="mono">{String(n(id)).padStart(2, '0')}</span>
                {label}
              </button>
            ))}
          {hits && hits.size === 0 && <p className="small dim set-search-none">Nothing matches “{query.trim()}”.</p>}
        </nav>

        <div className="set-cards">
          <PcCard n={n('pc')} {...common} />
          <YouCard n={n('you')} {...common} />
          <WordsCard n={n('words')} {...common} />
          <AccessCard n={n('access')} {...common} />
          <ComfyCard n={n('comfy')} {...common} recheck={recheck} comfyUp={comfyUp} comfyBusy={comfyBusy} />
          <FolderCard n={n('folders')} {...common} incognito={!!info?.incognito} />
          <DataCard n={n('data')} notify={notify} />
          <MoviesCard n={n('movies')} notify={notify} />
          <ModelCard n={n('models')} {...common} />
          <WriterCard n={n('writer')} {...common} />
          <AccountCard n={n('account')} notify={notify} />
          <CivitaiCard n={n('civitai')} {...common} />
          <GptImageCard n={n('gptimage')} {...common} />
          <SketchesCard n={n('sketches')} {...common} />
          <AgentCard n={n('agents')} mcp={info?.mcp} {...common} />
          <PrivacyCard n={n('privacy')} notify={notify} />
          <SetCard id="newsletter" n={n('newsletter')} title="The Techlit Newsletter" sub="Optional. Nothing is sent unless you join here.">
            <NewsletterBox api={window.ivstudio.newsletter} title={false} />
          </SetCard>
          <UpdateSettings n={n('updates')} notify={notify} />
          <AboutCard n={n('about')} info={info} notify={notify} />
        </div>
      </div>
    </div>
  )
}
