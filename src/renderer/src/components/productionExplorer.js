export const SCENE_PAGE_SIZE = 50
export const SHOT_PAGE_SIZE = 50

export const EXPLORER_FILTERS = [
  ['all', 'All scenes'],
  ['attention', 'Needs attention'],
  ['planning', 'Needs planning'],
  ['unsketched', 'Missing storyboard'],
  ['todo', 'Ready to film'],
  ['filming', 'Filming'],
  ['pick', 'Needs a take'],
  ['done', 'Finished'],
  ['error', 'Errors']
]

export function shotStatus(shot) {
  return shot?.state?.status || 'draft'
}

function matchesStatus(sc, status) {
  const shots = sc.shots || []
  if (status === 'all') return true
  if (status === 'planning') return !!sc.stale || shots.length === 0
  if (status === 'unsketched') return shots.some((sh) => !sh.sketch && !sh.sketchSet)
  return shots.some((sh) => {
    const state = shotStatus(sh)
    if (status === 'attention') return ['draft', 'error', 'pick'].includes(state)
    if (status === 'todo') return state === 'ready'
    if (status === 'filming') return ['speaking', 'queued', 'rendering', 'finishing'].includes(state)
    if (status === 'pick') return state === 'pick'
    if (status === 'done') return state === 'finished'
    if (status === 'error') return state === 'error'
    return true
  })
}

function matchesQuery(sc, index, rawQuery, actTitle) {
  const query = String(rawQuery || '').trim().toLowerCase()
  if (!query) return true
  const numbered = query.match(/^(?:s(?:cene)?\s*)?(\d+)(?:\.(\d+))?$/)
  if (numbered) {
    if (Number(numbered[1]) !== index + 1) return false
    return !numbered[2] || (sc.shots || []).some((_, i) => i + 1 === Number(numbered[2]))
  }
  const sceneText = `${index + 1} ${sc.heading || ''} ${sc.location || ''} ${sc.animatorNotes || ''} ${actTitle || ''}`.toLowerCase()
  if (sceneText.includes(query)) return true
  return (sc.shots || []).some((sh) => `${sh.action || ''} ${sh.camera || ''} ${sh.speaker || ''} ${sh.line || ''} ${sh.prompt || ''}`.toLowerCase().includes(query))
}

export function filterScenes(scenes, { query = '', status = 'all', actId = '', acts = [] } = {}) {
  const actTitles = new Map(acts.map((act) => [act.id, act.title || ''])
  )
  return (scenes || []).map((sc, index) => ({ sc, index })).filter(({ sc, index }) =>
    (!actId || sc.actId === actId) && matchesStatus(sc, status) && matchesQuery(sc, index, query, actTitles.get(sc.actId))
  )
}

export function pageOf(items, page, size) {
  const total = items.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(0, Number(page) || 0), pages - 1)
  const start = current * size
  return {
    page: current,
    pages,
    items: items.slice(start, start + size),
    start: total ? start + 1 : 0,
    end: Math.min(start + size, total),
    total
  }
}

export function groupByAct(entries, acts) {
  const groups = acts.map((act) => ({ act, scenes: [] }))
  const byId = new Map(groups.map((group) => [group.act.id, group]))
  const unassigned = { act: { id: '', title: 'Unassigned' }, scenes: [] }
  for (const entry of entries) {
    const group = byId.get(entry.sc.actId) || unassigned
    group.scenes.push(entry)
  }
  return [...groups, unassigned].filter((group) => group.scenes.length)
}

export function explorerStats(entries) {
  const shots = entries.flatMap(({ sc }) => sc.shots || [])
  return {
    scenes: entries.length,
    shots: shots.length,
    finished: shots.filter((sh) => shotStatus(sh) === 'finished').length,
    seconds: shots.reduce((total, sh) => total + (Number(sh.seconds) || 0), 0)
  }
}
