// Breakdown, stripboard and day-out-of-days (production.md §3.2): the pre-production layer over a
// production's scenes. The setup (INT/EXT × location × time-of-day), the scene's cast and its speakers
// are read off the parsed screenplay (screenplay.js) — deterministic, free, instant. The optional writer
// pass adds what only reading comprehension finds: props, wardrobe, VFX and a crew note, one call per
// changed scene, kept on the scene as scene.breakdown. The stripboard re-groups a production's scenes by
// setup (the order an assistant director schedules in; the saved order is production.stripOrder) and
// autoPlan schedules by it. The DOOD flips the feature's schedule: each cast member and location against
// the days it is needed. Pure helpers plus runBreakdown, which stores through Productions' own patch.
import { sceneText } from './screenplay.js'

const INT_EXT = /^(INT\.?\/EXT|I\/E|INT|EXT|EST)\.?/i

const titleish = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase())
    .trim()

// A scene's setup: where and when it plays, as one key for grouping. The scene's own location/time fields
// win; the heading ("INT. BUS STOP - DAY") fills whichever is missing (hand-written scenes often have only
// the heading).
export function setupOf(scene) {
  const heading = String(scene?.heading || '')
  const m = heading.match(INT_EXT)
  const raw = (m?.[1] || '').toUpperCase()
  const intExt = !m ? null : raw === 'I/E' || raw.startsWith('INT/EXT') || raw.startsWith('INT./EXT') ? 'INT/EXT' : raw.replace('.', '')
  let location = String(scene?.location || '').trim() || null
  let time = String(scene?.time || '').trim() || null
  if (m && (!location || !time)) {
    const parts = heading.slice(m[0].length).trim().split(/\s+[-–—]\s+/)
    if (!location) location = titleish(parts[0]) || null
    if (!time && parts[1]) time = titleish(parts.slice(1).join(' - ')) || null
  }
  return {
    intExt,
    location,
    time,
    key: `${intExt || '?'}|${(location || '?').toLowerCase()}|${(time || '').toLowerCase()}`,
    label: [intExt || 'INT', location || 'Somewhere', time].filter(Boolean).join(' · ')
  }
}

const words = (text) => String(text || '').toLowerCase()

// Who is in a scene: its dialogue speakers, plus cast members (the production's "as" names) whose name
// appears in the action or the lines. Cast order first, then anyone else who speaks.
export function sceneCast(scene, cast = []) {
  const text = words((scene?.elements || []).map((e) => e.text).join('\n'))
  const named = (cast || []).map((m) => m?.as).filter(Boolean).filter((name) => new RegExp(`\\b${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\b`, 'i').test(text))
  const speakers = (scene?.elements || []).filter((e) => e.type === 'dialogue').map((e) => e.who)
  return [...new Set([...named, ...speakers])]
}

// The stripboard: the production's scenes grouped by setup, groups in the saved stripOrder (new setups
// keep their script order at the end). Shots and seconds add up per strip.
export function stripboard(production) {
  const strips = new Map()
  for (const [index, sc] of (production?.scenes || []).entries()) {
    const setup = setupOf(sc)
    if (!strips.has(setup.key)) strips.set(setup.key, { key: setup.key, intExt: setup.intExt, location: setup.location, time: setup.time, label: setup.label, scenes: [], shots: 0, seconds: 0 })
    const strip = strips.get(setup.key)
    strip.scenes.push({ id: sc.id, index, heading: sc.heading, shots: (sc.shots || []).length, seconds: (sc.shots || []).reduce((n, sh) => n + (Number(sh.seconds) || 0), 0) })
    strip.shots += (sc.shots || []).length
    strip.seconds += (sc.shots || []).reduce((n, sh) => n + (Number(sh.seconds) || 0), 0)
  }
  const saved = Array.isArray(production?.stripOrder) ? production.stripOrder : []
  const rank = (key) => {
    const i = saved.indexOf(key)
    return i === -1 ? saved.length + [...strips.keys()].indexOf(key) : i
  }
  return [...strips.values()].sort((a, b) => rank(a.key) - rank(b.key))
}

// The scenes in stripboard order (setups consecutive, scenes in script order inside each setup): the
// order autoPlan schedules when asked for by: 'stripboard'.
export function stripOrderedScenes(production) {
  const byId = new Map((production?.scenes || []).map((sc) => [sc.id, sc]))
  return stripboard(production).flatMap((strip) => strip.scenes.map((s) => byId.get(s.id)).filter(Boolean))
}

const hashOf = (scene) => {
  const s = JSON.stringify([scene?.heading, scene?.elements])
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return h
}

// The scene's script changed since its breakdown was made: its elements no longer say what the
// breakdown read. Shown as "script changed" in the window; redo re-reads it.
export const breakdownStale = (scene) => !!scene?.breakdown && scene.breakdown.hash !== hashOf(scene)

export const BREAKDOWN_RULES = `You are the script breakdown assistant on a film. Read the scene and list only what its text says or clearly implies — never invent. Answer as JSON:
- props: objects someone handles or that matter to the scene (not furniture every room has).
- wardrobe: what a named person wears, only when stated or obvious from the text.
- vfx: anything that can't be filmed practically: weather, fire, screens with content, creatures, stunts.
- notes: one line for the crew — anything that needs planning (animals, children, vehicles, crowds, night work). Empty when there is nothing.`

// Break a production down: every scene gets scene.breakdown = { intExt, location, time, key, label, cast,
// speakers, props, wardrobe, vfx, notes, hash, at, writer }. Scenes whose script didn't change since the
// last pass are skipped unless redo. The writer pass (props/wardrobe/vfx/notes) runs only when a writer is
// given; without one the deterministic fields are still filled. Patches per scene, so the window fills in
// as it goes. Returns { scenes, done, skipped, errors }.
export async function runBreakdown(productions, id, { writer = null, redo = false, cpu = false, onScene = () => {} } = {}) {
  const p = productions.get(id)
  const scenes = p.scenes || []
  let done = 0
  let skipped = 0
  const errors = []
  for (const sc of scenes) {
    const hash = hashOf(sc)
    if (!redo && sc.breakdown?.hash === hash) {
      skipped++
      continue
    }
    const setup = setupOf(sc)
    const base = {
      ...setup,
      cast: sceneCast(sc, p.cast),
      speakers: [...new Set((sc.elements || []).filter((e) => e.type === 'dialogue').map((e) => e.who))],
      props: sc.breakdown?.props || [],
      wardrobe: sc.breakdown?.wardrobe || [],
      vfx: sc.breakdown?.vfx || [],
      notes: sc.breakdown?.notes || '',
      hash,
      at: new Date().toISOString(),
      writer: sc.breakdown?.writer || null
    }
    if (writer && (sc.elements || []).length) {
      try {
        const { askWriter } = await import('./filmcraft.js')
        const out = await askWriter(writer, {
          system: BREAKDOWN_RULES,
          user: [`Scene: ${sc.heading}`, `Cast: ${base.cast.join(', ') || 'none named'}`, '', sceneText(sc), '', 'Answer as JSON: { "props": [...], "wardrobe": [...], "vfx": [...], "notes": "..." }.'].join('\n'),
          schema: { type: 'object', properties: { props: { type: 'array', items: { type: 'string' } }, wardrobe: { type: 'array', items: { type: 'string' } }, vfx: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' } }, required: ['props', 'wardrobe', 'vfx', 'notes'] },
          cpu,
          temperature: 0.2
        })
        base.props = (out?.props || []).map(String).filter(Boolean).slice(0, 12)
        base.wardrobe = (out?.wardrobe || []).map(String).filter(Boolean).slice(0, 12)
        base.vfx = (out?.vfx || []).map(String).filter(Boolean).slice(0, 12)
        base.notes = String(out?.notes || '').slice(0, 300)
        base.writer = writer.engine || 'local'
      } catch (err) {
        errors.push(`${sc.heading || 'A scene'}: ${err.message}`)
      }
    }
    productions.patch(id, (q) => {
      const t = q.scenes.find((x) => x.id === sc.id)
      if (t) t.breakdown = base
    })
    done++
    onScene({ scene: sc.id, done, total: scenes.length })
  }
  return { scenes: scenes.length, done, skipped, errors }
}

// The day-out-of-days core: parts ([{ title, scenes, cast }]) against the shoot days each cast member and
// location is needed on (the plan dates of the shots in the scenes it appears in). Days are ISO dates;
// shots counts the element's shots that day. The title column reads as sequences for a feature, as acts
// for a project.
function doodOf(parts) {
  const cast = new Map()
  const locations = new Map()
  let unscheduled = 0
  const add = (map, name, date, shots, partTitle) => {
    if (!map.has(name)) map.set(name, { name, days: new Map(), sequences: new Set(), shots: 0 })
    const el = map.get(name)
    if (!el.days.has(date)) el.days.set(date, { date, shots: 0 })
    el.days.get(date).shots += shots
    el.shots += shots
    el.sequences.add(partTitle)
  }
  for (const part of parts) {
    for (const sc of part.scenes || []) {
      const who = sc.breakdown?.cast?.length ? sc.breakdown.cast : sceneCast(sc, part.cast)
      const where = sc.breakdown?.location || setupOf(sc).location || 'Somewhere'
      const perDay = new Map()
      for (const sh of sc.shots || []) {
        if (!sh.plan?.start) continue
        const from = Date.parse(`${sh.plan.start}T00:00:00Z`)
        const to = Date.parse(`${sh.plan.end || sh.plan.start}T00:00:00Z`)
        for (let d = from; d <= to; d += 86400000) {
          const date = new Date(d).toISOString().slice(0, 10)
          perDay.set(date, (perDay.get(date) || 0) + 1)
        }
      }
      if (!perDay.size) {
        if ((sc.shots || []).length) unscheduled++
        continue
      }
      for (const [date, shots] of perDay) {
        for (const name of who) add(cast, name, date, shots, part.title)
        add(locations, where, date, shots, part.title)
      }
    }
  }
  const finish = (map) =>
    [...map.values()]
      .map((el) => {
        const days = [...el.days.values()].sort((a, b) => a.date.localeCompare(b.date))
        return { name: el.name, days, dayCount: days.length, shots: el.shots, sequences: [...el.sequences], first: days[0]?.date || null, last: days[days.length - 1]?.date || null }
      })
      .sort((a, b) => b.dayCount - a.dayCount || a.name.localeCompare(b.name))
  return { cast: finish(cast), locations: finish(locations), unscheduled }
}

// The day-out-of-days for a whole feature: each cast member and each location against the shoot days it
// is needed on, across every sequence. getProduction reads one sequence's production.
export function dood(feature, getProduction) {
  const parts = []
  for (const seq of feature?.sequences || []) {
    const p = getProduction(seq.id)
    if (!p) continue
    parts.push({ title: seq.title || p.name, scenes: p.scenes || [], cast: p.cast || [] })
  }
  return doodOf(parts)
}

// The same report for one project with acts: the title column is the act each scene belongs to.
export function doodActs(production) {
  const acts = production?.acts?.length ? production.acts : [{ id: null, title: production?.name || 'The film' }]
  const parts = acts.map((a) => ({ title: a.title, scenes: (production?.scenes || []).filter((sc) => sc.actId === a.id || (!sc.actId && a === acts[0])), cast: production?.cast || [] }))
  return doodOf(parts)
}
