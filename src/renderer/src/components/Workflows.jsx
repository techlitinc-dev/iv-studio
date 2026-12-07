import { useEffect, useState } from 'react'
import Stage from './Stage'
import { WORKFLOWS } from '../workflows'

// Design mode (src/service/designcomfy.js): a local, CPU-only ComfyUI — every node the cloud has, no
// models, no GPU. Design the graph here free; run it on the pod unchanged. Renders nothing when the
// running app predates the design:* handlers (an old build serving a new page).
function DesignOffline({ notify }) {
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
        <h2>Design a workflow — free, on this PC</h2>
        <button className="btn btn-small" onClick={start} disabled={working || state === 'ready'}>
          {working ? 'Working…' : state === 'ready' ? 'Canvas is running' : state === 'installed' ? 'Open the design canvas' : 'Set up the design canvas'}
        </button>
      </div>
      <div className="group-body">
        <p className="small dim">
          A ComfyUI canvas that runs here with every node your cloud has — no graphics card, no RunPod billing. It can’t render (no models, CPU only): design the graph, save it, and run it on the cloud where your models live. The first setup downloads about 1 GB (Python, CPU PyTorch, the node packs), once.
        </p>
        {working && st?.detail && <p className="small mono dim">{st.detail}</p>}
        {state === 'ready' && st?.url && (
          <p className="small dim">
            Running at <span className="mono">{st.url}</span> — leave this app open; the canvas stops with it. To run the workflow: save it in the canvas, then load that file on your pod’s ComfyUI (Cloud page → Open ComfyUI).
          </p>
        )}
      </div>
    </section>
  )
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
      <DesignOffline notify={notify} />
      <div className="workflow-cards">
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
