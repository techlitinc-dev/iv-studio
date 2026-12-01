import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const safe = (id) => String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)

export class Animator {
  constructor({ dataDir, films, ffmpeg, exec = run }) {
    this.dir = path.join(dataDir, 'animator')
    this.projectsDir = path.join(this.dir, 'projects')
    this.rendersDir = path.join(this.dir, 'renders')
    this.films = films
    this.ffmpeg = ffmpeg
    this.exec = exec
    this.sessions = new Map()
  }

  target(filmId, shotId) {
    const film = this.films().get(filmId)
    const { sc, sh } = this.films().find(film, shotId)
    return { film, sc, sh }
  }

  projectPath(filmId, shotId) {
    return path.join(this.projectsDir, safe(filmId), `${safe(shotId)}.3dcp`)
  }

  loadProject(filmId, shotId) {
    const { film, sc, sh } = this.target(filmId, shotId)
    const file = this.projectPath(filmId, shotId)
    return {
      film: { id: film.id, name: film.name, aspect: film.aspect || '16:9' },
      scene: { id: sc.id, name: sc.heading || '', number: film.scenes.indexOf(sc) + 1 },
      shot: { id: sh.id, name: sh.action || 'Untitled shot', number: sc.shots.indexOf(sh) + 1, seconds: Number(sh.seconds) || 5, prompt: sh.prompt || '', guidance: sh.guidance || null },
      file,
      text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null,
      updatedAt: fs.existsSync(file) ? fs.statSync(file).mtime.toISOString() : null
    }
  }

  saveProject(filmId, shotId, text) {
    this.target(filmId, shotId)
    let project
    try {
      project = JSON.parse(text)
    } catch {
      throw new Error('The 3D project is not valid JSON.')
    }
    if (!['project-v1', 'project-v2'].includes(project?.format)) throw new Error('The 3D project has an unsupported format.')
    const file = this.projectPath(filmId, shotId)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${randomUUID()}.tmp`
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, file)
    return { file, updatedAt: fs.statSync(file).mtime.toISOString() }
  }

  startRender(filmId, shotId, { fps = 24 } = {}) {
    this.target(filmId, shotId)
    fps = Number(fps)
    if (!Number.isFinite(fps) || fps < 1 || fps > 60) throw new Error('Previz frame rate must be between 1 and 60 fps.')
    if ([...this.sessions.values()].some((s) => s.filmId === filmId && s.shotId === shotId)) throw new Error('This shot is already rendering a previz.')
    const id = randomUUID()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-animator-'))
    this.sessions.set(id, { id, filmId, shotId, fps, dir, frames: 0 })
    return { id, fps }
  }

  writeFrame(id, index, bytes) {
    const session = this.sessions.get(id)
    if (!session) throw new Error('That previz render is no longer active.')
    if (!Number.isInteger(index) || index < 0 || index > 10000) throw new Error('Invalid previz frame number.')
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes?.buffer || bytes, bytes?.byteOffset || 0, bytes?.byteLength)
    if (!data.length || data.length > 50 * 1024 * 1024) throw new Error('The rendered frame is empty or too large.')
    fs.writeFileSync(path.join(session.dir, `f${String(index).padStart(5, '0')}.png`), data)
    session.frames = Math.max(session.frames, index + 1)
    return { index, frames: session.frames }
  }

  async finishRender(id) {
    const session = this.sessions.get(id)
    if (!session) throw new Error('That previz render is no longer active.')
    try {
      if (!session.frames) throw new Error('No previz frames were rendered.')
      if (!this.ffmpeg) throw new Error('FFmpeg is not available in this install.')
      const { film, sc, sh } = this.target(session.filmId, session.shotId)
      fs.mkdirSync(this.rendersDir, { recursive: true })
      const file = path.join(this.rendersDir, `${safe(film.name)}_${safe(sc.shots.indexOf(sh) + 1)}_${Date.now().toString(36)}.mp4`)
      await this.exec(this.ffmpeg, ['-v', 'error', '-y', '-framerate', String(session.fps), '-i', path.join(session.dir, 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', file])
      if (!fs.existsSync(file)) throw new Error('FFmpeg finished without writing the previz.')
      this.films().setShotGuidance(session.filmId, session.shotId, file)
      return { file, frames: session.frames, fps: session.fps, duration: +(session.frames / session.fps).toFixed(3), guidance: file }
    } finally {
      this.sessions.delete(id)
      fs.rmSync(session.dir, { recursive: true, force: true })
    }
  }

  cancelRender(id) {
    const session = this.sessions.get(id)
    if (!session) return false
    this.sessions.delete(id)
    fs.rmSync(session.dir, { recursive: true, force: true })
    return true
  }
}
