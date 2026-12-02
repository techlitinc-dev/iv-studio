const nested = /\/(?:retarget|composer)\//.test(window.location.pathname)
const staticRoot = nested ? '../' : './'
window.MESH2MOTION_STATIC_ROOT = staticRoot

const assetPath = (value) => {
  if (/^\/(?:images|assets|models|variation-previews|rig-reference|animpreviews)\//.test(value)) return `${staticRoot}${value.slice(1)}`
  if (staticRoot === './' && /^\.\.\/(?:(?:images|models|variation-previews|rig-reference|animpreviews)\/|assets\/[^/]+\/)/.test(value)) return `./${value.slice(3)}`
  return value
}

function localize(root = document) {
  for (const element of root.querySelectorAll?.('[src], [href]') || []) {
    for (const attribute of ['src', 'href']) {
      const value = element.getAttribute(attribute)
      if (value) {
        const updated = assetPath(value)
        if (updated !== value) element.setAttribute(attribute, updated)
      }
    }
  }
}

localize()
const observer = new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      if (node.matches?.('[src], [href]')) {
        for (const attribute of ['src', 'href']) {
          const value = node.getAttribute(attribute)
          if (value) node.setAttribute(attribute, assetPath(value))
        }
      }
      localize(node)
    }
    if (record.type === 'attributes') localize(record.target.ownerDocument || document)
  }
})
observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href'] })
window.addEventListener('DOMContentLoaded', () => localize())
