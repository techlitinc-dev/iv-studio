import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vendor = path.join(root, 'src', 'renderer', 'vendor', 'mesh2motion-app')
const output = path.join(root, 'src', 'renderer', 'mesh2motion')
const theme = fs.readFileSync(path.join(output, 'theme.css'), 'utf8')
const tippy = fs.readFileSync(path.join(root, 'node_modules', 'tippy.js', 'dist', 'tippy.css'), 'utf8')
const entries = [
  ['src/index.html', 'index.html'],
  ['src/create.html', 'create.html'],
  ['src/retarget/index.html', 'retarget/index.html'],
  ['src/composer/index.html', 'composer/index.html']
]

const local = (file) => file.split(path.sep).join('/')
const route = (from, destination, target) => path.relative(path.dirname(destination), path.join(output, target)).replace(/\\/g, '/') || './'

for (const [sourceName, destinationName] of entries) {
  const source = path.join(vendor, sourceName)
  const destination = path.join(output, destinationName)
  let html = fs.readFileSync(source, 'utf8')
  html = html.replace(/<link\b[^>]*>/g, (tag) => {
    if (!/rel=["']stylesheet["']/.test(tag)) return tag
    const href = tag.match(/href=["']([^"']+\.css)["']/)?.[1]
    if (!href) return tag
    const css = fs.readFileSync(path.resolve(path.dirname(source), href), 'utf8')
    return `<style>${css}</style>`
  })
  html = html.replace(/(href|src)=(["'])([^"']+)\2/g, (match, attribute, quote, value) => {
    if (/^(?:https?:|data:|#)/.test(value)) return match
    if (value === '/') return `${attribute}=${quote}${route(source, destination, 'index.html')}${quote}`
    if (value === '/create.html') return `${attribute}=${quote}${route(source, destination, 'create.html')}${quote}`
    if (value === '/retarget/index.html') return `${attribute}=${quote}${route(source, destination, 'retarget/index.html')}${quote}`
    if (value === '/composer/index.html') return `${attribute}=${quote}${route(source, destination, 'composer/index.html')}${quote}`
    if (value === '/favicon.ico') return `${attribute}=${quote}./favicon.ico${quote}`
    if (/\.(?:css|ts|js)$/.test(value)) {
      const resolved = path.resolve(path.dirname(source), value)
      return `${attribute}=${quote}${local(path.relative(path.dirname(destination), resolved))}${quote}`
    }
    return match
  })
  const hostScript = route(source, destination, 'host.js')
  html = html.replace('</head>', `    <style>${tippy}\n${theme}</style>\n    <script type="module" src="${hostScript}"></script>\n  </head>`)
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, html)
}

console.log(`Integrated ${entries.length} Mesh2Motion workspaces.`)
