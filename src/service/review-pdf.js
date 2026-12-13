import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { renderReviewHtml } from './review-document.js'

const execFileAsync = promisify(execFile)
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const mimeOf = (file) => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' })[path.extname(file).toLowerCase()] || 'application/octet-stream'

export function assetFiles(document) {
  const files = new Set()
  if (document.coverImage) files.add(document.coverImage)
  for (const person of document.cast) if (person.face) files.add(person.face)
  for (const person of document.characterBible || []) for (const picture of person.pictures) if (picture.file) files.add(picture.file)
  for (const location of document.locations) for (const file of location.pictures || []) files.add(file)
  for (const prop of document.props) for (const file of prop.pictures || []) files.add(file)
  for (const scene of document.scenes) {
    const location = document.locations.find((item) => item.name.toLowerCase() === (scene.location || '').toLowerCase())
    if (location?.pictures?.[0]) files.add(location.pictures[0])
    for (const shot of scene.shots) {
      if (shot.sketch) files.add(shot.sketch)
      for (const beat of shot.beats) if (beat.image) files.add(beat.image)
    }
  }
  return [...files]
}

export async function thumbnailImage(file, index, { ffmpeg, tempDir }) {
  if (!fs.existsSync(file)) return null
  if (!ffmpeg) return `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`
  const target = path.join(tempDir, `asset-${index}.jpg`)
  try {
    await execFileAsync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', file, '-vf', 'scale=1400:1400:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '4', target], { windowsHide: true, timeout: 30000 })
    return `data:image/jpeg;base64,${fs.readFileSync(target).toString('base64')}`
  } catch {
    try {
      return `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`
    } catch {
      return null
    }
  }
}

export async function writeReviewPdf({ document, destination, BrowserWindow, ffmpeg = null, onProgress = null }) {
  const report = (stage, detail, progress) => onProgress?.({ stage, detail, progress })
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-review-pdf-'))
  let window = null
  try {
    const urls = new Map()
    const files = assetFiles(document)
    if (files.length) {
      report('images', `Preparing images (0/${files.length})…`, 5)
      for (const [index, file] of files.entries()) {
        const url = await thumbnailImage(file, index, { ffmpeg, tempDir })
        if (url) urls.set(file, url)
        const done = index + 1
        report('images', `Preparing images (${done}/${files.length})…`, 5 + Math.round((done / files.length) * 40))
      }
    } else {
      report('images', 'Preparing review layout…', 25)
    }
    report('html', 'Building cinematic review book…', 50)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const html = renderReviewHtml(document, { assetUrl: (file) => urls.get(file) || null })
    const htmlFile = path.join(tempDir, 'review.html')
    fs.writeFileSync(htmlFile, html)
    report('loading', 'Loading pages and fonts…', 65)
    window = new BrowserWindow({
      show: false,
      width: 1240,
      height: 1754,
      webPreferences: { sandbox: true, contextIsolation: true }
    })
    await window.loadFile(htmlFile)
    await window.webContents.executeJavaScript(`(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.complete ? Promise.resolve() : new Promise((resolve) => { img.addEventListener('load', resolve, { once: true }); img.addEventListener('error', resolve, { once: true }) })))
    })()`)
    report('rendering', 'Rendering PDF pages…', 80)
    const pdf = await window.webContents.printToPDF({
      pageSize: 'A4',
      preferCSSPageSize: true,
      printBackground: true,
      generateDocumentOutline: true,
      generateTaggedPDF: true,
      displayHeaderFooter: true,
      headerTemplate: '<div style="font-size:1px"></div>',
      footerTemplate: `<div style="box-sizing:border-box;width:100%;padding:0 14mm;color:#766b70;font:8px Arial,sans-serif;display:flex;justify-content:space-between"><span>${escapeHtml(document.title)} · PREPRODUCTION REVIEW</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margins: { top: 0, bottom: 0.42, left: 0, right: 0 }
    })
    if (pdf.length < 1000 || pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('The PDF renderer returned no valid document.')
    report('writing', 'Saving PDF file…', 95)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    const temp = `${destination}.${process.pid}.tmp`
    fs.writeFileSync(temp, pdf)
    fs.renameSync(temp, destination)
    report('done', 'PDF saved.', 100)
    return { file: destination, summary: document.summary, bytes: pdf.length }
  } finally {
    if (window && !window.isDestroyed()) window.destroy()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}
