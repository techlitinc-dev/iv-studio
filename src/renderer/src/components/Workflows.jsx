import { useEffect, useState } from 'react'
import Stage from './Stage'
import { WORKFLOWS, DIRECTOR_WORKFLOWS } from '../workflows'

// Design mode (src/service/designcomfy.js): a local, CPU-only ComfyUI — every node the cloud has, no
// models, no GPU. Design the graph here free; run it on the pod unchanged. Renders nothing when the
// running app predates the design:* handlers (an old build serving a new page).
function DesignOffline({ notify, go }) {
  const api = window.ivstudio.designComfy
  const [st, setSt] = useState(null) // { state: missing|installing|starting|installed|ready, detail, url }
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!api) return
    let off = false
    api.status().then((s) => !off && setSt(s)).catch(() => {})
    const offP = api.onProgress((p) => setSt(p))
    return () => {
      off = true
      offP?.()
    }
  }, [])
  if (!api) return null
  const start = async () => {
    setBusy(true)
    try {
      setSt(await api.start())
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  const state = st?.state || 'missing'
  const working = busy || state === 'installing' || state === 'starting'
  return (
    <section className="group design-offline">
      <div className="group-head">
        <h2>Local ComfyUI — edit workflows free, on this PC</h2>
        <div className="local-comfy-actions">
          <button className="btn btn-small" onClick={() => go('local-comfy')}>Configure &amp; manage</button>
          <button className="btn btn-small" onClick={start} disabled={working || state === 'ready'}>
            {working ? 'Working…' : state === 'ready' ? 'Canvas is running' : state === 'installed' ? 'Open the design canvas' : 'Set up the design canvas'}
          </button>
        </div>
      </div>
      <div className="group-body">
        <p className="small dim">
          A CPU-only clone of your RunPod ComfyUI — the same version, node packs and mirrored model list, with no GPU billing. Design or edit a Muse Director workflow here; it saves straight back to Techlit Studio and is reused on RunPod. First setup downloads about 1 GB (Python, CPU PyTorch, node packs), once.
        </p>
        {working && st?.detail && <p className="small mono dim">{st.detail}</p>}
        {state === 'ready' && st?.url && (
          <p className="small dim">
            Running at <span className="mono">{st.url}</span> — leave this app open; the canvas stops with it. Director presets save straight back to Techlit Studio: open or queue them on RunPod when you’re ready to render.
          </p>
        )}
      </div>
    </section>
  )
}

// The Muse Minimax Director example(s) (workflows.js, pinned with the pack): the same card look as the tools,
// but instead of a page here it opens the workflow inside the cloud ComfyUI — cloud:openWorkflow loads the
// canvas with the file's address in the URL hash, and the IV Studio pack's js on the pod fetches and loads the
// graph. On an old build without that handler, the card just opens the JSON.
function openDirectorWorkflow(w, notify) {
  if (window.ivstudio.cloud?.openWorkflow) window.ivstudio.cloud.openWorkflow(w.url).catch((err) => notify(err.message))
  else window.ivstudio.links.open(w.url)
}

// Each tool card's own art (assets/workflows/<page>.webp), drawn in the page banners' style and faded behind the
// card's text (docs/art/README.md). A tool without a picture just shows the plain card.
const CARD_ART = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/workflows/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url])
)

// Tools that take a video further. Each is its own page; they and what each needs are in workflows.js.
const TOOLS = WORKFLOWS

export default function Workflows({ go, notify }) {
  return (
    <div className="workflows">
      <Stage effect="cogs" art="workflows" title="Workflows" kicker="Take a video further" />
      <p className="lede">
        Tools for what comes after a render.
        <span className="lede-small dim">Each one works with your Techlit Studio renders and characters, and agents can use them through Techlit Studio's MCP.</span>
      </p>
      <DesignOffline notify={notify} go={go} />
      <div className="workflow-cards">
        {DIRECTOR_WORKFLOWS.map((w) => (
          <button
            key={w.name}
            className="workflow-card"
            title="Opens in your cloud ComfyUI — the cloud GPU must be up"
            onClick={() => openDirectorWorkflow(w, notify)}
          >
            <span className="mono pink">Open in your cloud ComfyUI</span>
            <span className="workflow-name">{w.title}</span>
            <span className="small dim">{w.about}</span>
            <span className="workflow-needs small">
              <span className="mono pink">Needs</span> the cloud GPU up (menu → ComfyUI Cloud)
            </span>
          </button>
        ))}
        {TOOLS.map((t) => (
          <button key={t.page} className="workflow-card" onClick={() => go(t.page)}>
            {CARD_ART[t.page] && <span className="workflow-art" aria-hidden="true" style={{ '--card-art': `url("${CARD_ART[t.page]}")` }} />}
            <span className="mono pink">{t.tag}</span>
            <span className="workflow-name">{t.name}</span>
            <span className="small dim">{t.about}</span>
            <span className="workflow-needs small">
              <span className="mono pink">Needs</span> {t.needs.join(' · ')}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
