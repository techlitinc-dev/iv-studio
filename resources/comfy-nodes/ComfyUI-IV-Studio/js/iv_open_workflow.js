const { app } = window.comfyAPI.app

// IV Studio's "open this workflow in ComfyUI" links (Techlit Studio → Workflows → Director workflow, and the
// Muse Director bridge's per-scene workflows): the app opens the canvas with the workflow's address in the URL
// hash (#iv-workflow=<url>). This extension picks that up, fetches the workflow JSON (a pinned raw.githubusercontent
// file, the RunPod gate's /iv/flow, or the CPU-only editor's /iv/muse-flow), loads it into the graph, and
// clears the hash.
//
// Saved scene/shot workflows are written back to the same address (debounced), on RunPod or this PC, so the app
// reopens the edited version. Nothing happens on canvases opened without the hash.
const workflowStore = () => {
  const vue = document.querySelector('#vue-app')?.__vue_app__ || document.querySelector('#app')?.__vue_app__
  return vue?.config?.globalProperties?.$pinia?._s?.get('workflow') || null
}

// ComfyUI restores the previous session's tabs asynchronously after extensions load (GraphCanvas.vue). Loading
// before that finishes lets the session restore paint an old tab over ours — which an autosave would then write
// back over the saved scene/shot file.
async function whenTabsRestored() {
  const store = workflowStore()
  if (!store || store.tabsRestored !== false) return
  const start = Date.now()
  while (store.tabsRestored === false && Date.now() - start < 15000) {
    await new Promise((r) => setTimeout(r, 100))
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

app.registerExtension({
  name: 'ivstudio.openWorkflow',
  setup() {
    if (!location.hash.startsWith('#iv-workflow=')) return
    const url = decodeURIComponent(location.hash.slice('#iv-workflow='.length))
    history.replaceState(null, '', location.pathname + location.search)
    if (!url) return
    whenTabsRestored()
      .then(() => fetch(url))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(async (graph) => {
        // Scene/shot workflows carry iv_muse.title: open them through the workflow store so the tab
        // shows "Kitchen · Scene 3" like the app's editor, not "Unsaved Workflow". Falls back to a plain load.
        const named = await openNamed(graph)
        const loaded = named || (await app.loadGraphData(graph))
        if (!loaded) return
        restoreNamedWidgets(graph)
        if (url.includes('/iv/flow?') || url.includes('/iv/muse-flow?')) {
          const path = typeof loaded === 'object' ? loaded.path : null
          watchAndSave(url, graph.revision || null, Array.isArray(graph.nodes) ? graph.nodes.length : 0, path, graph)
        }
      })
      .catch((err) => console.error('[iv-studio] opening the workflow failed:', err))

const CONTROL_VALUES = new Set(['fixed', 'increment', 'decrement', 'randomize'])
const rawAt = (node, index) => {
  const v = node?.widgets_values?.[index]
  return Array.isArray(v) && v[0] === index && v.length === 2 ? v[1] : v
}

// Positional widget restore can drift when a frontend version changes which widgets serialize (e.g.
// control_after_generate). After loadGraphData, re-apply every saved widget by its widget NAME and rebuild
// the Muse Director's DOM timeline editor from the file's timeline_data so images, references and CUTs show.
function restoreNamedWidgets(graph) {
  const root = app.rootGraph || app.graph
  if (!root?.getNodeById) return
  for (const saved of graph.nodes || []) {
    const live = root.getNodeById(saved.id)
    if (!live?.widgets) continue
    const byName = new Map(live.widgets.map((w) => [w.name, w]))
    const named = saved.widgets_values_named && typeof saved.widgets_values_named === 'object' ? saved.widgets_values_named : null
    if (named) {
      for (const [name, value] of Object.entries(named)) {
        const w = byName.get(name)
        if (w && w.serialize !== false && name !== 'mmd_timeline_ui') w.value = value
      }
    } else if (Array.isArray(saved.widgets_values)) {
      const includesControl = saved.widgets_values.length === live.widgets.length
      const targets = includesControl ? live.widgets : live.widgets.filter((w) => w.serialize !== false)
      targets.forEach((w, at) => {
        if (w.name === 'mmd_timeline_ui' || w.serialize === false || at >= saved.widgets_values.length) return
        w.value = rawAt(saved, at)
      })
    }
    if (live.type === 'MuseMinimaxDirectorV1_2' || live._museMinimaxEditor) {
      let timeline = named?.timeline_data
      if (typeof timeline !== 'string') {
        const at = CONTROL_VALUES.has(rawAt(saved, 13)) ? 26 : 25
        timeline = rawAt(saved, at)
      }
      const tw = byName.get('timeline_data')
      if (tw && typeof timeline === 'string' && timeline.trim()) tw.value = timeline
      const editor = live._museMinimaxEditor
      if (editor) {
        try {
          editor.timeline = editor._loadState()
          editor.build()
          editor._scheduleNodeResize?.()
        } catch (err) {
          console.error('[iv-studio] rebuilding the Director timeline UI failed:', err)
        }
      }
    }
    live.setDirtyCanvas?.(true, true)
  }
}

function directorTimelinesBlank(graph) {
  const directors = (graph?.nodes || []).filter((n) => n.type === 'MuseMinimaxDirectorV1_2')
  if (!directors.length) return false
  return directors.every((n) => {
    try {
      const named = n.widgets_values_named?.timeline_data ?? rawAt(n, CONTROL_VALUES.has(rawAt(n, 13)) ? 26 : 25)
      const t = typeof named === 'string' ? JSON.parse(named) : named
      const hasChar = (t?.characters || []).some((c) => c && (c.file || c.image_b64))
      const hasBg = !!(t?.background && (t.background.file || t.background.image_b64))
      const hasCuts = (t?.chunks || []).some((c) => (c.segments || []).some((s) => String(s?.prompt || '').trim()))
      return !(hasChar || hasBg || hasCuts)
    } catch {
      return false
    }
  })
}

// Opens a temporary tab named after the scene/shot and paints its graph onto the canvas. Selecting a tab
// through workflowStore.openWorkflow alone does NOT load the graph in newer ComfyUI frontends (the canvas
// would stay on the blank startup graph), so loadGraphData paints it explicitly, as workflowService does.
async function openNamed(graph) {
  const title = String(graph?.iv_muse?.title || '').trim()
  if (!title) return null
  try {
    const store = workflowStore()
    if (!store?.openWorkflow || !(store.createNewTemporary || store.createTemporary)) return null
    const file = `${title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.json`
    const temp = store.createNewTemporary ? store.createNewTemporary(file, graph) : store.createTemporary(file, graph)
    const loaded = (await store.openWorkflow(temp)) || temp
    const state = loaded.activeState || graph
    const painted = await app.loadGraphData(state, true, true, loaded, { checkForRerouteMigration: false, deferWarnings: true })
    if (painted === false) throw new Error('ComfyUI reported the workflow did not load')
    loaded.changeTracker?.reset?.(state)
    return loaded
  } catch (err) {
    console.error('[iv-studio] naming the workflow tab failed; loading it unnamed:', err)
    return null
  }
}
  }
})

// Debounced write-back: PUT the serialized workflow to its /iv/flow or /iv/muse-flow address. The cloud cookie
// authenticates on RunPod; the local route listens only on 127.0.0.1. Polls — ComfyUI's facade has no save event —
// but only PUTs on real change while our own tab is active, and only after the canvas has shown nodes once when
// the saved workflow had nodes (so neither another tab nor a blank startup canvas can overwrite it).
function watchAndSave(url, revision = null, expectedNodes = 0, workflowPath = null, sourceGraph = null) {
  let last = null
  let sawNodes = expectedNodes === 0
  let saving = false
  const sourceHadTimeline = !!sourceGraph && !directorTimelinesBlank(sourceGraph)
  setInterval(async () => {
    if (saving || !app.graph) return
    if (workflowPath && workflowStore()?.activeWorkflow?.path !== workflowPath) return
    let data
    let now
    try {
      data = app.graph.serialize()
      now = JSON.stringify(data)
    } catch {
      return
    }
    const count = Array.isArray(data?.nodes) ? data.nodes.length : 0
    if (count > 0) sawNodes = true
    if (!sawNodes) return
    if (sourceHadTimeline && directorTimelinesBlank(data)) {
      console.warn('[iv-studio] skipped saving: the Director timeline on canvas is blank while the saved workflow has content')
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
