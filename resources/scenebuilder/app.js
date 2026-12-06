// IV Studio's Scene Builder render page (scenebuilder.js drives it in headless Edge/Chrome): the document's
// stage, cast and cuts drawn with three.js, one timeline second at a time. With naturalMotion the figures are
// soft dark silhouettes without labels — the video model reads camera, cuts and blocking but invents the
// body motion instead of copying the mannequins.
import * as THREE from 'three'
import { GLTFLoader } from './loaders/GLTFLoader.js'

let renderer, scene, cam
let doc = null
let natural = false
let figures = [] // { group, cast, mixer, clipDuration, glb }
const loaders = new Map()

const keyLerp = (keys, t, fields) => {
  if (!keys.length) return null
  let a = keys[0]
  let b = keys[0]
  for (const k of keys) {
    if (k.t <= t) a = k
    if (k.t >= t) {
      b = k
      break
    }
    b = k
  }
  const span = b.t - a.t
  const f = span > 0.0001 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0
  const out = {}
  for (const name of fields) out[name] = (a[name] ?? 0) + ((b[name] ?? 0) - (a[name] ?? 0)) * f
  return out
}

const moveKeysOf = (castId) => (doc.moves || []).find((m) => m.who === castId)?.keys || []

function castAt(cast, t) {
  const keys = moveKeysOf(cast.id)
  if (!keys.length) return { x: cast.x, z: cast.z, facing: cast.facing || 0, moving: false }
  const p = keyLerp(keys, t, ['x', 'z'])
  const ahead = keyLerp(keys, Math.min(t + 0.12, keys[keys.length - 1].t), ['x', 'z'])
  const dx = ahead.x - p.x
  const dz = ahead.z - p.z
  const moving = Math.hypot(dx, dz) > 0.004
  const key = keys.find((k) => Math.abs(k.t - t) < 0.05 && k.facing != null)
  const facing = key ? key.facing : moving ? (Math.atan2(dx, dz) * 180) / Math.PI : cast.facing || 0
  return { x: p.x, z: p.z, facing, moving }
}

function cameraAt(t) {
  const cuts = doc.cuts || []
  const cut = cuts.find((c) => t >= c.from && t < c.to) || cuts[cuts.length - 1]
  const keys = cut?.camera?.keys || []
  if (!keys.length) return { x: 0, y: 4.5, z: 11, lx: 0, ly: 1, lz: 0, fov: 45 }
  return keyLerp(keys, Math.min(t, cut.to), ['x', 'y', 'z', 'lx', 'ly', 'lz', 'fov'])
}

function label(text, color) {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 64
  const g = cv.getContext('2d')
  g.font = '600 30px system-ui, sans-serif'
  g.textAlign = 'center'
  g.fillStyle = 'rgba(10,12,16,0.55)'
  const w = g.measureText(text).width + 26
  g.beginPath()
  g.roundRect((256 - w) / 2, 8, w, 46, 12)
  g.fill()
  g.fillStyle = color
  g.fillText(text, 128, 42)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }))
  sprite.scale.set(1.7, 0.42, 1)
  sprite.position.y = 2.15
  return sprite
}

async function applyPose(root, group, poseId) {
  const res = await fetch(`/pose/${encodeURIComponent(poseId)}`)
  if (!res.ok) return
  const data = await res.json()
  const norm = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const byNorm = new Map()
  root.traverse((o) => {
    if (o.name && !byNorm.has(norm(o.name))) byNorm.set(norm(o.name), o)
  })
  const assigned = new Map()
  for (const [name, q] of Object.entries(data.bones || {})) {
    const bone = byNorm.get(norm(name))
    if (bone && !assigned.has(bone)) assigned.set(bone, q)
  }
  if (!assigned.size) return
  // The library quats are world-space deltas (D): desired world = D * rest world, sampled with the
  // root at identity orientation (D does not commute with a facing yaw), parents before children.
  const savedYaw = group.rotation.y
  group.rotation.y = 0
  group.updateMatrixWorld(true)
  const restWorld = new Map()
  root.traverse((o) => restWorld.set(o, o.getWorldQuaternion(new THREE.Quaternion())))
  const delta = new THREE.Quaternion()
  const desired = new THREE.Quaternion()
  const parentQ = new THREE.Quaternion()
  const applyOne = (obj) => {
    const q = assigned.get(obj)
    if (q) {
      delta.set(q[0], q[1], q[2], q[3])
      desired.copy(delta).multiply(restWorld.get(obj))
      if (obj.parent) {
        obj.parent.getWorldQuaternion(parentQ)
        obj.quaternion.copy(parentQ.invert().multiply(desired))
      } else obj.quaternion.copy(desired)
      obj.updateWorldMatrix(true, false)
    }
    for (const child of obj.children) applyOne(child)
  }
  applyOne(root)
  group.rotation.y = savedYaw
  group.updateMatrixWorld(true)
  if (Array.isArray(data.hips)) root.position.add(new THREE.Vector3(data.hips[0], data.hips[1], data.hips[2]).multiplyScalar(root.scale.x))
}

function figure(cast, index) {  const group = new THREE.Group()
  const color = natural ? 0x23262c : new THREE.Color(cast.color || '#e8734a')
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.95, 6, 16), mat)
  body.position.y = 0.95
  body.castShadow = true
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), mat)
  head.position.y = 1.67
  head.castShadow = true
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 12), mat)
  nose.rotation.x = Math.PI / 2
  nose.position.set(0, 1.67, 0.17)
  group.add(body, head, nose)
  if (!natural) group.add(label(cast.name, cast.color || '#fff'))
  group.position.set(cast.x, 0, cast.z)
  group.rotation.y = ((cast.facing || 0) * Math.PI) / 180
  scene.add(group)
  return { group, cast, mixer: null, clipDuration: 0 }
}

function stage() {
  const s = doc.stage || {}
  const room = s.kind !== 'outdoor'
  const w = s.w || 14
  const d = s.d || 10
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: room ? 0x3a3d44 : 0x2f4432, roughness: 1 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  if (room) {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x4a4e57, roughness: 1 })
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.2), wallMat)
    back.position.set(0, 1.6, -d / 2)
    back.receiveShadow = true
    const left = new THREE.Mesh(new THREE.PlaneGeometry(d, 3.2), wallMat)
    left.rotation.y = Math.PI / 2
    left.position.set(-w / 2, 1.6, 0)
    const right = left.clone()
    right.rotation.y = -Math.PI / 2
    right.position.x = w / 2
    scene.add(back, left, right)
  } else {
    scene.fog = new THREE.Fog(0x101216, Math.max(w, d) * 0.7, Math.max(w, d) * 1.6)
    const grid = new THREE.GridHelper(Math.max(w, d), Math.round(Math.max(w, d) / 2), 0x3a4a3d, 0x27332a)
    grid.position.y = 0.01
    scene.add(grid)
  }
  for (const p of s.props || []) {
    const mat = new THREE.MeshStandardMaterial({ color: natural ? 0x2c2f36 : new THREE.Color(p.color || '#8a8f98'), roughness: 0.9 })
    const mesh = p.shape === 'cylinder' ? new THREE.Mesh(new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, 20), mat) : new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), mat)
    mesh.position.set(p.x, p.h / 2, p.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    scene.add(mesh)
  }
}

window.setup = async ({ doc: d, from = 0, width, height, naturalMotion }) => {
  doc = d
  natural = !!naturalMotion
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = true
  document.body.appendChild(renderer.domElement)
  scene = new THREE.Scene()
  scene.background = new THREE.Color(natural ? 0x0c0e12 : doc.stage?.kind === 'outdoor' ? 0x1a2430 : 0x14161b)
  cam = new THREE.PerspectiveCamera(45, width / height, 0.05, 400)
  const sun = new THREE.DirectionalLight(0xffffff, natural ? 1.4 : 2.1)
  sun.position.set(6, 10, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  const size = Math.max(doc.stage?.w || 14, doc.stage?.d || 10)
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, far: 60 })
  scene.add(sun, new THREE.AmbientLight(0xbfd0e0, natural ? 0.5 : 0.75))
  stage()
  figures = (doc.cast || []).map((cast, i) => figure(cast, i))
  // rigged models: normalized to person height, playing their first clip while the timeline runs
  const loader = new GLTFLoader()
  await Promise.all(
    figures.map(async (f, i) => {
      const file = f.cast.glb
      if (!file) return
      try {
        const gltf = await loader.loadAsync(`/glb/${i}`)
        const box = new THREE.Box3().setFromObject(gltf.scene)
        const size3 = box.getSize(new THREE.Vector3())
        const scale = size3.y > 0.01 ? 1.7 / size3.y : 1
        gltf.scene.scale.setScalar(scale)
        const floorY = -box.min.y * scale
        f.group.add(gltf.scene)
        gltf.scene.position.y = floorY
        for (const child of f.group.children.slice(0, 3)) child.visible = false // the mannequin under the model
        if (gltf.animations?.length && !f.cast.pose) {
          const clip = gltf.animations.find((c) => /walk|run|move/i.test(c.name))
          if (clip) {
            f.mixer = new THREE.AnimationMixer(gltf.scene)
            const action = f.mixer.clipAction(clip)
            action.play()
            f.clipDuration = clip.duration
          }
        }
        if (f.cast.pose) await applyPose(gltf.scene, f.group, f.cast.pose)
      } catch {
        /* a model that won't load stays a figure */
      }
    })
  )
  draw(0 + from)
  window.ready = true
}

window.draw = (t) => {
  const at = (window.__from || 0) + t
  for (const f of figures) {
    const p = castAt(f.cast, at)
    f.group.position.set(p.x, 0, p.z)
    f.group.rotation.y = (p.facing * Math.PI) / 180
    if (f.mixer && f.clipDuration) f.mixer.setTime(p.moving ? at % f.clipDuration : 0)
  }
  const c = cameraAt(at)
  cam.position.set(c.x, c.y, c.z)
  cam.lookAt(c.lx, c.ly, c.lz)
  if (Math.abs(cam.fov - c.fov) > 0.01) {
    cam.fov = c.fov
    cam.updateProjectionMatrix()
  }
  renderer.render(scene, cam)
  return renderer.domElement.toDataURL('image/png')
}

// setup() gets `from` (a cut's start): draw(t) draws timeline second from + t
const setup0 = window.setup
window.setup = async (opts) => {
  window.__from = opts.from || 0
  await setup0(opts)
}
// the driver waits for this before calling setup()
window.ready = true
