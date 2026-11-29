import { useEffect, useRef, useState } from 'react'
import { ask } from './Confirm'

// Create's saved shots (src/service/savedshots.js): the whole shot — prompt, cast, LoRAs, RefMods, camera pick,
// beats, seed, every setting — kept under a name. Load one back here to keep editing, and pick them all on the
// Render queue page to render them at once. Saving under an existing name replaces that shot (its queue renders
// keep their project).
const M = () => window.ivstudio.savedShots

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  const d = Math.round(s / 86400)
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString()
}

export default function SavedShotsBar({ form, suggest, onLoad, notify }) {
  const [shots, setShots] = useState([])
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const box = useRef(null)
  const input = useRef(null)
  useEffect(() => {
    M().list().then(setShots, () => {})
  }, [])
  useEffect(() => {
    if (!open) return
    const away = (e) => !box.current?.contains(e.target) && setOpen(false)
    const key = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => (window.removeEventListener('pointerdown', away), window.removeEventListener('keydown', key))
  }, [open])
  useEffect(() => {
    if (saving) setTimeout(() => input.current?.select(), 0)
  }, [saving])

  async function save() {
    const clean = name.trim()
    if (!clean) return
    try {
      const exists = shots.some((s) => s.name.toLowerCase() === clean.toLowerCase())
      if (exists && !(await ask({ title: `Replace "${clean}"?`, message: 'A saved shot with that name exists. Saving replaces its setup with what’s here now; its queue renders keep their project.', confirm: 'Replace' }))) return
      await M().save({ name: clean, form, note: note.trim() || undefined })
      setShots(await M().list())
      setSaving(false)
      notify?.(`Saved "${clean}" with every setting. Render it from the Render queue page.`, 'ok')
    } catch (err) {
      notify?.(err.message)
    }
  }
  async function move(s, dir) {
    try {
      setShots(await M().move(s.id, dir))
    } catch (err) {
      notify?.(err.message)
    }
  }
  async function load(s) {
    try {
      onLoad(await M().get(s.id))
      setOpen(false)
    } catch (err) {
      notify?.(err.message)
    }
  }
  async function remove(s) {
    if (!(await ask({ title: `Delete "${s.name}"?`, message: 'Only the saved setup goes. Anything it already rendered stays in its project.', confirm: 'Delete', danger: true }))) return
    try {
      await M().remove(s.id)
      setShots(await M().list())
    } catch (err) {
      notify?.(err.message)
    }
  }

  return (
    <div className="template-bar savedshots-bar">
      <div className="template-menu" ref={box}>
        <button className={`btn btn-small template-open ${open ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          Saved shots{shots.length ? <span className="template-count mono">{shots.length}</span> : null} <span aria-hidden="true">▾</span>
        </button>
        {open && (
          <div className="template-pop" role="menu">
            {shots.length ? (
              shots.map((s, idx) => (
                <div key={s.id} className="template-row">
                  <button role="menuitem" className="template-use" onClick={() => load(s)}>
                    <b>{s.name}</b>
                    <span className="small dim">
                      {[s.engine === 'seedance' ? 'Seedance 2.5' : s.engine === 'ltx' ? 'LTX 2.5' : 'MiniMax H3', s.mode, s.seconds && `${s.seconds} s`, s.enhance && 'enhanced prompt', ago(s.updatedAt)].filter(Boolean).join(' · ')}
                    </span>
                    {s.note && <span className="small dim"> — {s.note}</span>}
                  </button>
                  {/* the queue renders in this order */}
                  <button className="template-del" title="Earlier in the queue" aria-label={`Move ${s.name} up`} disabled={idx === 0} onClick={() => move(s, -1)}>
                    ↑
                  </button>
                  <button className="template-del" title="Later in the queue" aria-label={`Move ${s.name} down`} disabled={idx === shots.length - 1} onClick={() => move(s, 1)}>
                    ↓
                  </button>
                  <button className="template-del" title={`Delete "${s.name}"`} aria-label={`Delete ${s.name}`} onClick={() => remove(s)}>
                    ×
                  </button>
                </div>
              ))
            ) : (
              <p className="small dim template-empty">No saved shots yet. Set a shot up — prompt, cast, LoRAs, camera, everything — then Save shot. The Render queue page renders them all at once.</p>
            )}
          </div>
        )}
      </div>
      <button className="btn btn-small template-save-btn" disabled={!String(form.prompt || '').trim()} title={String(form.prompt || '').trim() ? 'Keep this whole setup — prompt, cast, LoRAs, RefMods, camera, beats, seed, every setting — under a name' : 'Write the prompt first'} onClick={() => (setName(suggest || ''), setNote(''), setSaving(true))}>
        Save shot
      </button>
      {saving && (
        <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setSaving(false)}>
          <div className="modal template-save" role="dialog" aria-modal="true" aria-labelledby="savedshot-save-title">
            <p className="mono label">Saved shot</p>
            <h2 id="savedshot-save-title">Save shot</h2>
            <p className="small dim" data-plain="Keeps everything: prompt, cast, LoRAs, RefMods, camera, beats, seed and every setting.">
              Keeps <b>everything</b> as it is now — prompt, cast, LoRAs, RefMods, camera, beats, seed and every setting — so the Render queue page can render it later, exactly like this.
            </p>
            <input ref={input} className="confirm-input" value={name} placeholder="A name, like “Gate argument, wide, night”" maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
            <input className="confirm-input" value={note} placeholder="A note for the slate (optional): why this shot, shown in the queue" maxLength={200} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
            <div className="modal-foot">
              <span className="spacer" />
              <button className="btn btn-small" onClick={() => setSaving(false)}>
                Cancel
              </button>
              <button className="btn btn-primary btn-small" disabled={!name.trim()} onClick={save}>
                Save shot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
