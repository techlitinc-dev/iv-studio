const { app } = window.comfyAPI.app

// IV Studio's "open this workflow in ComfyUI" links (Techlit Studio → Workflows → Director workflow, and the
// Muse Director bridge's per-scene workflows): the app opens the canvas with the workflow's address in the URL
// hash (#iv-workflow=<url>). This extension picks that up, fetches the workflow JSON (a pinned raw.githubusercontent
// file, the RunPod gate's /iv/flow, or the CPU-only editor's /iv/muse-flow), loads it into the graph, and
// clears the hash.
//
// Saved scene/shot workflows are written back to the same address (debounced), on RunPod or this PC, so the app
// reopens the edited version. Nothing happens on canvases opened without the hash.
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
        // Scene/shot workflows carry iv_muse.title: open them through the workflow store so the tab
        // shows "Kitchen · Scene 3" like the app's editor, not "Unsaved Workflow". Falls back to a plain load.
        const opened = await openNamed(graph)
        if (!opened) await app.loadGraphData(graph)
        if (url.includes('/iv/flow?') || url.includes('/iv/muse-flow?')) watchAndSave(url, graph.revision || null)
      })
      .catch((err) => console.error('[iv-studio] opening the workflow failed:', err))

// The frontend's own way of opening a workflow object (what its job viewer does): a temporary tab named
// after the scene/shot. Reaching the Pinia store goes through the Vue app on the mount element; anything
// missing there (older frontend) returns false and the caller loads the graph unnamed.
async function openNamed(graph) {
  const title = String(graph?.iv_muse?.title || '').trim()
  if (!title) return false
  try {
    const vue = document.querySelector('#vue-app')?.__vue_app__ || document.querySelector('#app')?.__vue_app__
    const store = vue?.config?.globalProperties?.$pinia?._s?.get('workflow')
    if (!store?.createTemporary || !store?.openWorkflow) return false
    const file = `${title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.json`
    await store.openWorkflow(store.createTemporary(file, graph))
    return true
  } catch (err) {
    console.error('[iv-studio] naming the workflow tab failed; loading it unnamed:', err)
    return false
  }
}
  }
})

// Debounced write-back: PUT the serialized workflow to its /iv/flow or /iv/muse-flow address. The cloud cookie
// authenticates on RunPod; the local route listens only on 127.0.0.1. Polls — ComfyUI's facade has no save event —
// but only PUTs on real change, so an idle canvas costs nothing.
function watchAndSave(url, revision = null) {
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
      const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(revision ? { 'iv-muse-revision': String(revision) } : {}) }, body: now })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const saved = await response.json().catch(() => ({}))
      revision = saved.revision || revision
    } catch (err) {
      console.error('[iv-studio] saving the workflow back failed:', err)
    } finally {
      saving = false
    }
  }, 8000)
}
