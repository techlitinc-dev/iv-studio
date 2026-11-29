// Saved shots (saved-shots.json in the data folder): a Create shot kept whole — the prompt, the character and
// cast, the media, the LoRAs and RefMods, the camera pick, the beats, the seed, the speed fields, the enhancer
// toggle — so the person configures every shot up front and the Render queue page renders them all at once.
// A saved shot remembers the project its renders join (set on its first queue run), so re-renders gather in
// one place. Forms are stored as Create sends them, minus what only makes sense right now (createmem.js).
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { cleanForm } from './createmem.js'

const MAX_SHOTS = 200
const now = () => new Date().toISOString()

export class SavedShots {
  constructor({ dataDir }) {
    this.dir = dataDir
    this.file = path.join(dataDir, 'saved-shots.json')
  }

  read() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return Array.isArray(d.shots) ? d.shots : []
    } catch {
      return []
    }
  }
  write(shots) {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ shots }, null, 1))
    fs.renameSync(tmp, this.file)
  }

  // What the queue page and Create's picker list: no forms, just what identifies a shot.
  list() {
    return this.read().map((s) => ({
      id: s.id,
      name: s.name,
      note: s.note || null,
      seconds: s.form?.seconds ?? null,
      engine: s.form?.engine || 'h3',
      mode: s.form?.mode || 'text',
      enhance: !!s.form?.enhance,
      hasPrompt: !!String(s.form?.prompt || '').trim(),
      projectId: s.projectId || null,
      updatedAt: s.updatedAt
    }))
  }

  get(id) {
    const s = this.read().find((x) => x.id === id)
    if (!s) throw new Error(`No saved shot ${id}.`)
    return s
  }

  // A new shot, or an overwrite: by id, else by name (any case) — an overwrite keeps the shot's id and its
  // project, so the queue's renders keep gathering in the same place. note: the slate — one line on why the
  // shot exists, shown in the queue; undefined keeps the note it had.
  save({ id = null, name, form, note = undefined }) {
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!clean) throw new Error('Give the shot a name.')
    const shots = this.read()
    const at = now()
    const i = id ? shots.findIndex((x) => x.id === id) : shots.findIndex((x) => x.name.toLowerCase() === clean.toLowerCase())
    if (i >= 0) {
      shots[i] = { ...shots[i], name: clean, form: cleanForm(form), ...(note !== undefined ? { note: String(note || '').trim().slice(0, 200) || null } : {}), updatedAt: at }
      this.write(shots)
      return shots[i]
    }
    if (shots.length >= MAX_SHOTS) throw new Error(`You have ${MAX_SHOTS} saved shots already. Delete one first.`)
    const shot = { id: randomUUID().slice(0, 8), name: clean, note: String(note || '').trim().slice(0, 200) || null, form: cleanForm(form), projectId: null, createdAt: at, updatedAt: at }
    shots.push(shot)
    this.write(shots)
    return shot
  }

  // The queue renders in list order: move a shot up or down (dir -1 or 1).
  move(id, dir) {
    const shots = this.read()
    const i = shots.findIndex((x) => x.id === id)
    if (i < 0) throw new Error(`No saved shot ${id}.`)
    const j = i + (dir < 0 ? -1 : 1)
    if (j < 0 || j >= shots.length) return shots
    ;[shots[i], shots[j]] = [shots[j], shots[i]]
    this.write(shots)
    return this.list()
  }

  // The queue's first render of a shot made its project: remembered, so the next renders join it.
  setProject(id, projectId) {
    const shots = this.read()
    const s = shots.find((x) => x.id === id)
    if (!s) return
    s.projectId = projectId
    this.write(shots)
  }

  remove(id) {
    const shots = this.read()
    if (!shots.some((x) => x.id === id)) throw new Error(`No saved shot ${id}.`)
    this.write(shots.filter((x) => x.id !== id))
    return { deleted: id }
  }
}
