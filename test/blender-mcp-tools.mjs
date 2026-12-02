import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createRequire } from 'node:module'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-mcp-protocol-'))
const transport = new StdioClientTransport({
  command: createRequire(import.meta.url)('electron'),
  args: [path.resolve('out/main/mcp.js')],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', IV_STUDIO_DATA: dataDir }
})
const client = new Client({ name: 'blender-design-protocol-test', version: '1' })
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args })
  if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text || 'MCP error'}`)
  return result.structuredContent
}
try {
  await client.connect(transport)
  const { tools } = await client.listTools()
  const names = new Set(tools.map((tool) => tool.name))
  const required = ['begin_scene', 'set_environment', 'create_objects', 'create_curve', 'create_terrain', 'scatter_objects', 'transform_object', 'delete_object', 'set_material', 'create_placeholder', 'pose_character', 'move_character', 'scatter_crowd', 'create_camera', 'set_camera_preset', 'frame_subject', 'set_beat', 'set_focus', 'add_audio_strip', 'add_text_strip', 'write_text_block', 'read_text_block', 'save_blend', 'render_scene', 'render_preview', 'describe_scene', 'validate_scene', 'list_scene_assets', 'save_scene_asset', 'append_scene_asset', 'queue_overnight', 'get_overnight_report']
  assert.deepEqual(required.filter((name) => !names.has(name)), [])
  console.log(`ok  ${required.length} structured Blender design tools are registered`)

  const created = await call('create_film', { name: 'MCP protocol film', script: 'INT. TEST ROOM - DAY\nA cube sits on the floor.' })
  const filmId = created.id || created.film?.id
  const film = await call('get_film', { filmId })
  const sceneId = film.scenes[0].id
  await call('edit_film_shot', { filmId, sceneId, add: true, action: 'Maya points at the cube.', seconds: 5 })
  const withShot = await call('get_film', { filmId })
  const shotId = withShot.scenes[0].shots[0].id
  const design = await call('begin_scene', { filmId, sceneId, brief: 'Protocol test scene', reset: true })
  await call('set_environment', { designId: design.id, environment: { timeOfDay: 'NIGHT', groundSize: 25 } })
  await call('create_objects', { designId: design.id, objects: [{ name: 'Protocol_cube', shape: 'cube', location: [0, 0, 1], scale: [1, 1, 1] }] })
  await call('create_placeholder', { designId: design.id, placeholder: { name: 'Maya', role: 'hero', location: [1, 0, 0] } })
  await call('pose_character', { designId: design.id, name: 'Maya', frame: 24, pose: 'point' })
  await call('frame_subject', { designId: design.id, subject: 'Maya', shotSize: 'close-up', shotId, startFrame: 1, endFrame: 24 })
  await call('set_beat', { designId: design.id, beat: { id: 'protocol-beat', shotId, startFrame: 1, endFrame: 24, camera: `Cam_close-up_Maya`, action: 'Maya points.' } })
  await call('write_text_block', { designId: design.id, name: 'SCENE_BRIEF', content: 'Detailed protocol brief.' })
  const described = await call('describe_scene', { designId: design.id })
  assert.equal(described.design.objects[0].name, 'Protocol_cube')
  assert.equal(described.design.placeholders[0].poses[0].pose, 'point')
  assert.equal(described.design.beats[0].endFrame, 24)
  const asset = await call('save_scene_asset', { designId: design.id, name: 'Protocol set', objectNames: ['Protocol_cube'] })
  const assets = await call('list_scene_assets', { query: 'Protocol' })
  assert.equal(assets.items[0].id, asset.id)
  console.log('ok  MCP calls create, edit, inspect and save a real persistent scene design')
  console.log('\nMCP PROTOCOL CHECKS PASSED')
} finally {
  await client.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
