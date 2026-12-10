const { app } = window.comfyAPI.app

// IV Studio's "open this workflow in ComfyUI" links (Techlit Studio → Workflows → Director workflow, and the
// Muse Director bridge's per-scene workflows): the app opens the canvas with the workflow's address in the URL
// hash (#iv-workflow=<url>). This extension picks that up, fetches the workflow JSON (a pinned raw.githubusercontent
// file, or the gate's /iv/flow for a scene workflow — both carry CORS/cookie auth), loads it into the graph, and
// clears the hash.
//
// A workflow loaded from the gate's /iv/flow is one the app saved for a scene: edits made in the canvas are
// written back to the same address (debounced), so what the app reopens later is the edited version. Nothing
// happens on canvases opened without the hash.
app.registerExtension({
  name: 'ivstudio.openWorkflow',
  setup() {
    if (!location.hash.startsWith('#iv-workflow=')) return
    const url = decodeURIComponent(location.hash.slice('#iv-workflow='.length))
    history.replaceState(null, '', location.pathname + location.search)
    if (!url) return
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(async (graph) => {
        await app.loadGraphData(graph)
        if (url.includes('/iv/flow?')) watchAndSave(url)
      })
      .catch((err) => console.error('[iv-studio] opening the workflow failed:', err))
  }
})

// Debounced write-back: when the graph changes, PUT the serialized workflow to the same /iv/flow address the app
// saved it at (same-origin, the canvas's cookie authenticates). Polls — ComfyUI's facade has no save event — but
// only PUTs on real change, so an idle canvas costs nothing.
function watchAndSave(url) {
  let last = null
  let saving = false
  setInterval(async () => {
    if (saving || !app.graph) return
    let now
    try {
      now = JSON.stringify(app.graph.serialize())
    } catch {
      return
    }
    if (last === null) {
      last = now
      return
    }
    if (now === last) return
    last = now
    saving = true
    try {
      await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: now })
    } catch (err) {
      console.error('[iv-studio] saving the workflow back failed:', err)
    } finally {
      saving = false
    }
  }, 8000)
}
