// The Activity reference contract shared by the producer and both chat windows.
export const ACTIVITY_OPENS = [
  ['editId', 'edit', 'Open the edit'],
  ['projectId', 'shot', 'Open the shot'],
  ['filmId', 'film', 'Open the film'],
  ['sequenceId', 'sequence', 'Open the sequence'],
  ['trainingId', 'character', 'Open character training'],
  ['characterId', 'character', 'Open the character'],
  ['sizzleId', 'sizzle', 'Open the Sizzle project'],
  ['rebuildId', 'rebuild', 'Open the Rebuild project'],
  ['shinobiId', 'shinobi', 'Open the Shinobi film'],
  ['batchId', 'queue', 'Open the render queue'],
  ['jobId', 'queue', 'Open the render queue'],
  ['imageId', 'images', 'Open pictures'],
  ['songId', 'music', 'Open Music'],
  ['lineId', 'lines', 'Open Lines'],
  ['voiceId', 'voices', 'Open Voices']
]

export const ACTIVITY_REFS = ACTIVITY_OPENS.map(([key]) => key)

export function activityOpen(refs = {}) {
  for (const [key, kind, label] of ACTIVITY_OPENS) if (refs[key]) return { kind, id: refs[key], label }
  return null
}
