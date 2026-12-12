import { useEffect, useMemo, useRef, useState } from 'react'
import Stage from './Stage'
import { ask } from './Confirm'
import { DIRECTOR_TYPE, TIMELINE_WIDGET, setWidgetValue, widgetValue } from '../../../service/muse'
import { SPEEDS } from '../../../service/speed'
import './MuseEditor.css'

const M = () => window.ivstudio.muse
const copy = (value) => JSON.parse(JSON.stringify(value))
const base = (file) => String(file || '').split(/[\\/]/).pop()
const DIRECTOR_LABELS = {
  0: 'Mode', 1: 'Aspect ratio', 2: 'Megapixels', 3: 'Resolution multiple', 4: 'Reference fit', 5: 'Total seconds', 6: 'Chunk seconds',
  7: 'Reference image size', 8: 'Hybrid continuation', 9: 'Seam interpolation frames', 10: 'VAE re-encode carry', 11: 'Carry frames',
  12: 'Seed', 13: 'After seed', 14: 'Seed Hunt (all 4 candidates)', 15: 'Use prompt override', 16: 'Steps', 17: 'Sampler', 18: 'Scheduler',
  19: 'Two-stage sampling', 20: 'First-pass steps', 21: 'Upscale factor', 22: 'Upscale method', 23: 'Latent-only scouting',
  24: 'Shift video', 25: 'Shift audio', 27: 'Candidate 2', 28: 'Candidate 3', 29: 'Candidate 4', 30: 'Timeline UI state'
}

function timelineOf(graph) {
  const node = graph.nodes.find((n) => n.type === DIRECTOR_TYPE)
  const raw = widgetValue(node, TIMELINE_WIDGET)
  return { node, timeline: typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {} }
}

export default function MuseEditor({ target, go, notify, openMuseBrowser, openMuseLocal }) {
  const [graph, setGraph] = useState(null)
  const [tab, setTab] = useState('timeline')
  const [busy, setBusy] = useState('loading')
  const [dirty, setDirty] = useState(false)
  const [check, setCheck] = useState(null)
  const [selected, setSelected] = useState(null)
  const [json, setJson] = useState('')
  const meta = graph?.iv_muse || {}

  const load = async (regen = false) => {
    setBusy(regen ? 'rebuilding' : 'loading')
    try {
      const next = await M().get({ filmId: target.filmId, sceneId: target.sceneId, shotId: target.shotId || null, regen })
      setGraph(next)
      setCheck(await M().validate(next))
      setSelected(next.nodes.find((n) => n.type === DIRECTOR_TYPE)?.id || next.nodes[0]?.id || null)
      setDirty(false)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  useEffect(() => { load(!!target.regen) }, [])

  const change = (fn) => {
    setGraph((current) => {
      const next = copy(current)
      fn(next)
      return next
    })
    setDirty(true)
    setCheck(null)
  }

  const persist = async () => {
    const checked = await M().validate(graph)
    setCheck(checked)
    setBusy('saving')
    try {
      const saved = await M().save({ filmId: target.filmId, sceneId: meta.sceneId || target.sceneId, shotId: meta.shotId || target.shotId || null, graph, expectedRevision: graph.revision || null })
      setGraph(saved)
      setDirty(false)
      return { graph: saved, checked }
    } catch (err) {
      notify(err.message)
      return null
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    const saved = await persist()
    if (saved) notify('Director workflow saved on this PC.', 'ok')
  }

  const rebuild = async () => {
    if (!(await ask({ title: 'Rebuild this Director workflow?', message: 'This replaces the timeline, node layout and widget edits with the current project data.', confirm: 'Rebuild' }))) return
    await load(true)
  }

  const generate = async () => {
    const saved = await persist()
    if (!saved) return
    if (saved.checked.issues.length) return notify(`Fix these before rendering: ${saved.checked.issues.join(' ')}`)
    const usage = await window.ivstudio.cloud.usage().catch(() => null)
    const estimate = Math.max(1, saved.checked.shots) * SPEEDS.balanced.estimate.hunt
    const minutes = Math.max(1, Math.round(estimate / 60))
    const cost = usage?.perHour ? ` At the selected GPU’s $${usage.perHour}/h, that is about $${((estimate / 3600) * usage.perHour).toFixed(2)}.` : ''
    if (!(await ask({ title: 'Generate this Director workflow on RunPod?', message: `Rough GPU estimate: ${minutes} min.${cost} RunPod starts if it is off and shuts down when the queue ends.`, confirm: 'Start RunPod & Generate' }))) return
    setBusy('generating')
    try {
      await M().generate({ filmId: target.filmId, sceneId: meta.sceneId || target.sceneId, shotId: meta.shotId || target.shotId || null })
      notify('Director render started on RunPod. Follow it in Render queue.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const queue = async () => {
    const saved = await persist()
    if (!saved) return
    if (saved.checked.issues.length) return notify(`Fix these before queueing: ${saved.checked.issues.join(' ')}`)
    setBusy('queueing')
    try {
      await M().queue({ filmId: target.filmId, sceneIds: [meta.sceneId || target.sceneId], shotIds: meta.shotId || target.shotId ? [meta.shotId || target.shotId] : null, scope: meta.shotId || target.shotId ? 'shot' : 'scene' })
      notify('Saved in the offline Director queue. Open Render queue when you are ready to start RunPod.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const openBrowser = async () => {
    const saved = await persist()
    if (saved) await openMuseBrowser({ filmId: target.filmId, sceneId: meta.sceneId || target.sceneId, shotId: meta.shotId || target.shotId || null })
  }

  const openLocal = async () => {
    const saved = await persist()
    if (saved) await openMuseLocal({ filmId: target.filmId, sceneId: meta.sceneId || target.sceneId, shotId: meta.shotId || target.shotId || null })
  }

  if (!graph) return <div className="page"><Stage art="previz" title="Director workflow" kicker={busy === 'rebuilding' ? 'Rebuilding from the project' : 'Opening the local workflow'} /><p className="dim">Loading…</p></div>

  return (
    <div className="muse-editor flow-page">
      <Stage
        art="previz"
        title={meta.title || 'Director workflow'}
        kicker={`${meta.scope === 'shot' ? 'Single shot' : 'Scene'} · ${meta.filmName || ''} · saved on this PC${dirty ? ' · unsaved changes' : ''}`}
        back={{ label: 'Back', onClick: () => go(target.returnPage || 'director') }}
      />
      <div className="muse-toolbar">
        <div className="segmented">
          {['timeline', 'canvas', 'json', 'preflight'].map((id) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => { if (id === 'json') setJson(JSON.stringify(graph, null, 2)); setTab(id) }}>{id === 'json' ? 'JSON' : id[0].toUpperCase() + id.slice(1)}</button>)}
        </div>
        <span className="scenebuilder-spacer" />
        <button className="btn btn-small" disabled={!!busy} onClick={rebuild}>{busy === 'rebuilding' ? 'Rebuilding…' : 'Rebuild'}</button>
        <button className="btn btn-small" disabled={!!busy} onClick={queue}>{busy === 'queueing' ? 'Queueing…' : 'Add to queue'}</button>
        <button className="btn btn-small" disabled={!!busy} onClick={save}>{busy === 'saving' ? 'Saving…' : 'Save offline'}</button>
        <button className="btn btn-small" disabled={!!busy} onClick={openLocal}>Local ComfyUI ↗</button>
        <button className="btn btn-small" disabled={!!busy} onClick={openBrowser}>Open in ComfyUI ↗</button>
        <button className="btn btn-small btn-primary" disabled={!!busy} onClick={generate}>{busy === 'generating' ? 'Starting RunPod…' : 'Generate on RunPod'}</button>
      </div>
      {meta.notes?.length > 0 && <p className="notice">{meta.notes.join(' ')}</p>}
      {tab === 'timeline' && <Timeline graph={graph} change={change} />}
      {tab === 'canvas' && <Canvas graph={graph} change={change} selected={selected} setSelected={setSelected} />}
      {tab === 'json' && <div className="muse-json"><p className="small dim">Advanced editor: the complete ComfyUI GUI workflow. Apply checks the JSON before replacing the local draft.</p><textarea value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} /><button className="btn btn-primary" onClick={() => { try { const next = JSON.parse(json); timelineOf(next); setGraph(next); setDirty(true); setCheck(null); setTab('timeline') } catch (err) { notify(`Workflow JSON: ${err.message}`) } }}>Apply JSON</button></div>}
      {tab === 'preflight' && <Preflight graph={graph} check={check} setCheck={setCheck} />}
    </div>
  )
}

function Timeline({ graph, change }) {
  const { node, timeline } = timelineOf(graph)
  const update = (fn) => change((next) => {
    const current = timelineOf(next).timeline
    fn(current)
    setWidgetValue(next.nodes.find((n) => n.type === DIRECTOR_TYPE), TIMELINE_WIDGET, JSON.stringify(current))
  })
  const setWidget = (index, value) => change((next) => setWidgetValue(next.nodes.find((n) => n.type === DIRECTOR_TYPE), index, value))
  const chunks = timeline.chunks || []
  return (
    <div className="muse-timeline">
      <section className="muse-section">
        <div className="muse-section-head"><h3>Timeline</h3><button className="btn btn-small" onClick={() => update((t) => (t.chunks ||= []).push({ segments: [{ prompt: '', weight: 1, duration_hint: '7.5', speakerCharIdxs: [] }], style_line: '\n', overall_soundscape: '\n', non_diegetic_music: '\n' }))}>+ Chunk</button></div>
        <div className="muse-duration-row"><label>Total seconds<input type="number" min="0.1" step="0.5" value={Number(widgetValue(node, 5)) || 0} onChange={(e) => setWidget(5, Number(e.target.value))} /></label><label>Seconds per H3 chunk<input type="number" min="0.1" max="15" step="0.5" value={Number(widgetValue(node, 6)) || 0} onChange={(e) => setWidget(6, Number(e.target.value))} /></label></div>
        {chunks.map((chunk, ci) => <div className="muse-chunk" key={ci}>
          <div className="muse-section-head"><strong>Chunk {ci + 1}</strong><span className="scenebuilder-spacer" /><button className="link-btn small" onClick={() => update((t) => t.chunks[ci].segments.push({ prompt: '', weight: 1, duration_hint: '7.5', speakerCharIdxs: [] }))}>+ CUT</button>{chunks.length > 1 && <button className="link-btn small" onClick={() => update((t) => t.chunks.splice(ci, 1))}>Delete chunk</button>}</div>
          {(chunk.segments || []).map((segment, si) => <div className="muse-cut" key={si}>
            <div className="muse-cut-head"><span className="mono small">CUT {si + 1}</span><label>Seconds<input type="number" min="0.1" step="0.5" value={Number(segment.duration_hint) || 0} onChange={(e) => update((t) => (t.chunks[ci].segments[si].duration_hint = String(e.target.value)))} /></label><button className="link-btn small" disabled={chunk.segments.length === 1} onClick={() => update((t) => t.chunks[ci].segments.splice(si, 1))}>Remove</button></div>
            <textarea rows="3" value={segment.prompt || ''} placeholder="Action, camera, performance and quoted dialogue" onChange={(e) => update((t) => (t.chunks[ci].segments[si].prompt = e.target.value))} />
            {!!timeline.characters?.filter(Boolean).length && <div className="muse-speakers"><span className="small dim">Speakers</span>{timeline.characters.map((person, pi) => person && <label key={pi} className="small"><input type="checkbox" checked={(segment.speakerCharIdxs || []).includes(pi)} onChange={(e) => update((t) => { const s = t.chunks[ci].segments[si]; s.speakerCharIdxs ||= []; s.speakerCharIdxs = e.target.checked ? [...new Set([...s.speakerCharIdxs, pi])] : s.speakerCharIdxs.filter((i) => i !== pi) })} />{person.name || `Character ${pi + 1}`}</label>)}</div>}
          </div>)}
          <div className="muse-sound-grid"><label>Style<textarea rows="2" value={chunk.style_line || ''} onChange={(e) => update((t) => (t.chunks[ci].style_line = e.target.value))} /></label><label>Overall soundscape<textarea rows="2" value={chunk.overall_soundscape || ''} onChange={(e) => update((t) => (t.chunks[ci].overall_soundscape = e.target.value))} /></label><label>Music<textarea rows="2" value={chunk.non_diegetic_music || ''} onChange={(e) => update((t) => (t.chunks[ci].non_diegetic_music = e.target.value))} /></label></div>
        </div>)}
      </section>
      <section className="muse-section"><References timeline={timeline} update={update} /></section>
      <section className="muse-section"><div className="muse-section-head"><h3>Director settings</h3><span className="small dim">Seed Hunt, sampling, continuity and refinement</span></div><WidgetList node={node} exclude={[TIMELINE_WIDGET]} labels={DIRECTOR_LABELS} onChange={setWidget} /></section>
    </div>
  )
}

function References({ timeline, update }) {
  const pick = async (kind, onFile) => {
    const files = await window.ivstudio.files.pick(kind)
    if (files?.[0]) onFile(files[0])
  }
  const list = (key, label, kind, limit) => {
    const items = timeline[key] || []
    return <div className="muse-ref-list"><div className="muse-section-head"><h3>{label}</h3><button className="btn btn-small" disabled={items.length >= limit} onClick={() => pick(kind, (file) => update((t) => (t[key] ||= []).push(kind === 'picture' ? { name: base(file).replace(/\.[^.]+$/, ''), file, description: '' } : { file, name: base(file), description: '' })))}>+ Add</button></div>{items.map((item, i) => item && <div className="muse-ref" key={i}><input value={item.name || ''} placeholder={`${label} ${i + 1}`} onChange={(e) => update((t) => (t[key][i].name = e.target.value))} /><button className="btn btn-small" title={item.file} onClick={() => pick(kind, (file) => update((t) => (t[key][i].file = file)))}>{base(item.file) || 'Choose file'}</button><input value={item.description || ''} placeholder="Description (optional)" onChange={(e) => update((t) => (t[key][i].description = e.target.value))} /><button className="link-btn small" onClick={() => update((t) => t[key].splice(i, 1))}>Remove</button></div>)}</div>
  }
  return <><div className="muse-section-head"><h3>References</h3><span className="small dim">Local files upload only when a render starts</span></div>{list('characters', 'Characters', 'picture', 9)}<div className="muse-ref-list"><div className="muse-section-head"><h3>Location</h3><button className="btn btn-small" onClick={() => pick('picture', (file) => update((t) => (t.background = { file, description: '' })))}>{timeline.background ? 'Change' : '+ Add'}</button></div>{timeline.background && <div className="muse-ref"><span className="small" title={timeline.background.file}>{base(timeline.background.file)}</span><input value={timeline.background.description || ''} placeholder="Location description" onChange={(e) => update((t) => (t.background.description = e.target.value))} /><button className="link-btn small" onClick={() => update((t) => (t.background = null))}>Remove</button></div>}</div>{list('refVideos', 'Reference videos', 'video', 3)}{list('refAudios', 'Reference audio', 'audio', 3)}</>
}

function WidgetList({ node, exclude = [], labels = {}, onChange }) {
  return <div className="muse-widgets">{(node.widgets_values || []).map((raw, index) => {
    if (exclude.includes(index)) return null
    const value = widgetValue(node, index)
    const label = labels[index] || `Widget ${index}`
    if (typeof value === 'boolean') return <label key={index} className="muse-widget check"><span>{label}</span><input type="checkbox" checked={value} onChange={(e) => onChange(index, e.target.checked)} /></label>
    if (typeof value === 'number') return <label key={index} className="muse-widget"><span>{label}</span><input type="number" step="any" value={value} onChange={(e) => onChange(index, Number(e.target.value))} /></label>
    if (typeof value === 'string') return <label key={index} className={`muse-widget ${value.length > 70 ? 'wide' : ''}`}><span>{label}</span><textarea rows={value.length > 70 ? 3 : 1} value={value} onChange={(e) => onChange(index, e.target.value)} /></label>
    return <JsonWidget key={index} label={label} value={value} onChange={(next) => onChange(index, next)} />
  })}</div>
}

function JsonWidget({ label, value, onChange }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2))
  useEffect(() => setText(JSON.stringify(value, null, 2)), [value])
  return <label className="muse-widget wide"><span>{label}</span><textarea rows="3" value={text} onChange={(e) => { setText(e.target.value); try { onChange(JSON.parse(e.target.value)) } catch {} }} /></label>
}

function Canvas({ graph, change, selected, setSelected }) {
  const svg = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState({ x: 0, y: 0, w: 1400, h: 750 })
  const nodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph])
  const selectedNode = nodes.get(selected)
  const setWidget = (index, value) => change((next) => setWidgetValue(next.nodes.find((n) => n.id === selected), index, value))
  const move = (e) => {
    if (!drag.current || !svg.current) return
    const d = drag.current
    const rect = svg.current.getBoundingClientRect()
    const x = d.x + ((e.clientX - d.clientX) * view.w) / rect.width
    const y = d.y + ((e.clientY - d.clientY) * view.h) / rect.height
    change((next) => { next.nodes.find((n) => n.id === d.id).pos = [Math.round(x), Math.round(y)] })
  }
  return <div className="muse-canvas-wrap"><p className="small dim">Drag nodes to arrange the graph. Select a node to edit every widget; mouse wheel zooms.</p><svg ref={svg} className="muse-canvas" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)} onWheel={(e) => { e.preventDefault(); const scale = e.deltaY > 0 ? 1.12 : 0.89; setView((v) => ({ ...v, w: Math.max(500, Math.min(8000, v.w * scale)), h: Math.max(270, Math.min(4300, v.h * scale)) })) }}>
    {(graph.links || []).map((link) => { const a = nodes.get(link[1]); const b = nodes.get(link[3]); if (!a || !b) return null; const ax = (a.pos?.[0] || 0) + 190; const ay = (a.pos?.[1] || 0) + 35 + (link[2] || 0) * 8; const bx = b.pos?.[0] || 0; const by = (b.pos?.[1] || 0) + 35 + (link[4] || 0) * 8; return <path key={link[0]} d={`M ${ax} ${ay} C ${(ax + bx) / 2} ${ay}, ${(ax + bx) / 2} ${by}, ${bx} ${by}`} className="muse-link" /> })}
    {graph.nodes.map((node) => <g key={node.id} transform={`translate(${node.pos?.[0] || 0},${node.pos?.[1] || 0})`} className={`muse-node ${selected === node.id ? 'selected' : ''} ${node.type === DIRECTOR_TYPE ? 'director' : ''}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setSelected(node.id); drag.current = { id: node.id, clientX: e.clientX, clientY: e.clientY, x: node.pos?.[0] || 0, y: node.pos?.[1] || 0 } }}><rect width="190" height={Math.max(62, 44 + (node.inputs?.length || 0) * 8)} rx="8" /><text x="10" y="22">{String(node.type || 'Node').slice(0, 26)}</text><text x="10" y="42" className="muse-node-id">#{node.id} · {(node.widgets_values || []).length} widgets</text></g>)}
  </svg>{selectedNode && <section className="muse-section muse-node-settings"><div className="muse-section-head"><h3>{selectedNode.type} <span className="mono dim">#{selectedNode.id}</span></h3><span className="small dim">Position {Math.round(selectedNode.pos?.[0] || 0)}, {Math.round(selectedNode.pos?.[1] || 0)}</span></div><WidgetList node={selectedNode} exclude={selectedNode.type === DIRECTOR_TYPE ? [TIMELINE_WIDGET] : []} labels={selectedNode.type === DIRECTOR_TYPE ? DIRECTOR_LABELS : {}} onChange={setWidget} /></section>}</div>
}

function Preflight({ graph, check, setCheck }) {
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { setCheck(await M().validate(graph)) } finally { setBusy(false) } }
  return <section className="muse-section muse-preflight"><div className="muse-section-head"><h3>Offline preflight</h3><button className="btn btn-small" disabled={busy} onClick={run}>{busy ? 'Checking…' : 'Check saved draft'}</button></div>{!check ? <p className="dim">Run preflight against the current draft.</p> : <><div className="muse-facts"><span>{check.shots} CUTs</span><span>{check.seconds}s total</span><span>{check.chunkSeconds}s chunks</span><span>{graph.nodes.length} nodes</span></div>{!check.issues.length && <p className="notice success">Local workflow checks passed. RunPod checks live model and node availability when the GPU starts.</p>}{check.issues.map((issue) => <p className="notice error" key={issue}>{issue}</p>)}{check.warnings.map((warning) => <p className="notice" key={warning}>{warning}</p>)}<h4>Model files named by this workflow</h4><div className="muse-models">{check.models.map((model) => <span className="mono small" key={model}>{model}</span>)}</div></>}</section>
}
