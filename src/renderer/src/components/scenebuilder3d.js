// The Scene Builder page's three.js viewport: an editor scene (figures, props, path lines, camera ghosts,
// orbit controls, ground dragging) over the same document the headless render page draws
// (resources/scenebuilder/app.js) — keep the two posing rules in step.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export const keyLerp = (keys, t, fields) => {
  if (!keys?.length) return null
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

export const moveKeysOf = (doc, castId) => (doc.moves || []).find((m) => m.who === castId)?.keys || []

export function castAt(doc, cast, t) {
  const keys = moveKeysOf(doc, cast.id)
  if (!keys.length) return { x: cast.x, z: cast.z, facing: cast.facing || 0, moving: false }
  const p = keyLerp(keys, t, ['x', 'z'])
  const ahead = keyLerp(keys, Math.min(t + 0.12, keys[keys.length - 1].t), ['x', 'z'])
  const dx = ahead.x - p.x
  const dz = ahead.z - p.z
  const moving = Math.hypot(dx, dz) > 0.004
  const key = keys.find((k) => Math.abs(k.t - t) < 0.05 && k.facing != null)
  return { x: p.x, z: p.z, facing: key ? key.facing : moving ? (Math.atan2(dx, dz) * 180) / Math.PI : cast.facing || 0, moving }
}

export function activeCut(doc, t) {
  const cuts = doc.cuts || []
  return cuts.find((c) => t >= c.from && t < c.to) || cuts[cuts.length - 1] || null
}

export function cameraAt(doc, t) {
  const cut = activeCut(doc, t)
  const keys = cut?.camera?.keys || []
  if (!keys.length) return { x: 0, y: 4.5, z: 11, lx: 0, ly: 1, lz: 0, fov: 45, cut }
  return { ...keyLerp(keys, Math.min(t, cut.to), ['x', 'y', 'z', 'lx', 'ly', 'lz', 'fov']), cut }
}

const label = (text, color) => {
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

function figure(cast) {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cast.color || '#e8734a'), roughness: 0.85 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.95, 6, 16), mat)
  body.position.y = 0.95
  body.castShadow = true
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), mat)
  head.position.y = 1.67
  head.castShadow = true
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 12), mat)
  nose.rotation.x = Math.PI / 2
  nose.position.set(0, 1.67, 0.17)
  const tag = label(cast.name, cast.color || '#fff')
  group.add(body, head, nose, tag)
  group.userData = { kind: 'cast', id: cast.id }
  return group
}

function propMesh(p) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color || '#8a8f98'), roughness: 0.9 })
  const mesh = p.shape === 'cylinder' ? new THREE.Mesh(new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, 20), mat) : new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), mat)
  mesh.position.set(p.x, p.h / 2, p.z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.userData = { kind: 'prop', id: p.id }
  return mesh
}

// The viewport: renderer + editor camera + orbit controls + a content group rebuilt from the document.
export function createViewport(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.shadowMap.enabled = true
  container.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x14161b)
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400)
  camera.position.set(7, 6, 11)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 1, 0)
  controls.enableDamping = true
  const sun = new THREE.DirectionalLight(0xffffff, 2.1)
  sun.position.set(6, 10, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  scene.add(sun, new THREE.AmbientLight(0xbfd0e0, 0.75))
  const content = new THREE.Group()
  scene.add(content)
  const raycaster = new THREE.Raycaster()
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container
    if (!w || !h) return
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()
  return {
    renderer,
    scene,
    camera,
    controls,
    content,
    raycaster,
    groundPlane,
    // the doc object or prop mesh under the pointer, or null
    pick(clientX, clientY) {
      const r = renderer.domElement.getBoundingClientRect()
      raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
      const hit = raycaster.intersectObjects(content.children, true).find((h) => {
        for (let o = h.object; o; o = o.parent) if (o.userData?.kind) return true
      })
      if (!hit) return null
      for (let o = hit.object; o; o = o.parent) if (o.userData?.kind) return o.userData
      return null
    },
    // where the pointer ray meets the ground
    ground(clientX, clientY) {
      const r = renderer.domElement.getBoundingClientRect()
      raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
      const at = new THREE.Vector3()
      return raycaster.ray.intersectPlane(groundPlane, at) ? { x: +at.x.toFixed(2), z: +at.z.toFixed(2) } : null
    },
    dispose() {
      observer.disconnect()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }
}

const glbCache = new Map() // path -> Promise<THREE.Group template>

export async function loadModel(file, readModel) {
  if (!glbCache.has(file)) {
    glbCache.set(
      file,
      readModel(file).then(async (buf) => {
        const loader = new GLTFLoader()
        const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '')
        const box = new THREE.Box3().setFromObject(gltf.scene)
        const size = box.getSize(new THREE.Vector3())
        const scale = size.y > 0.01 ? 1.7 / size.y : 1
        gltf.scene.scale.setScalar(scale)
        gltf.scene.position.y = -box.min.y * scale
        return { template: gltf.scene, animations: gltf.animations || [] }
      }).catch(() => null)
    )
  }
  return glbCache.get(file)
}

// Rebuild the content group from the document. figures: Map(castId -> { group, mixer, clipDuration }).
export async function buildContent(vp, doc, { readModel } = {}) {
  vp.content.clear()
  const s = doc.stage || {}
  const room = s.kind !== 'outdoor'
  const w = s.w || 14
  const d = s.d || 10
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: room ? 0x3a3d44 : 0x2f4432, roughness: 1 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  vp.content.add(floor)
  const grid = new THREE.GridHelper(Math.max(w, d), Math.round(Math.max(w, d) / 2), 0x4a5058, 0x2c3138)
  grid.position.y = 0.01
  vp.content.add(grid)
  if (room) {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x4a4e57, roughness: 1, side: THREE.DoubleSide })
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.2), wallMat)
    back.position.set(0, 1.6, -d / 2)
    const left = new THREE.Mesh(new THREE.PlaneGeometry(d, 3.2), wallMat)
    left.rotation.y = Math.PI / 2
    left.position.set(-w / 2, 1.6, 0)
    const right = left.clone()
    right.rotation.y = -Math.PI / 2
    right.position.x = w / 2
    vp.content.add(back, left, right)
  }
  for (const p of s.props || []) vp.content.add(propMesh(p))
  const figures = new Map()
  for (const cast of doc.cast || []) {
    const group = figure(cast)
    group.position.set(cast.x, 0, cast.z)
    group.rotation.y = ((cast.facing || 0) * Math.PI) / 180
    vp.content.add(group)
    const entry = { group, mixer: null, clipDuration: 0 }
    figures.set(cast.id, entry)
    if (cast.glb && readModel) {
      const model = await loadModel(cast.glb, readModel)
      if (model?.template) {
        const clone = model.template.clone(true)
        clone.position.y = model.template.position.y
        clone.scale.copy(model.template.scale)
        group.add(clone)
        for (const child of group.children.slice(0, 3)) child.visible = false
        if (model.animations.length) {
          entry.mixer = new THREE.AnimationMixer(clone)
          const action = entry.mixer.clipAction(model.animations.find((c) => /walk|run|move/i.test(c.name)) || model.animations[0])
          action.play()
          entry.clipDuration = action.getClip().duration
        }
      }
    }
  }
  // walk paths as lines with key dots
  for (const move of doc.moves || []) {
    const keys = move.keys || []
    if (keys.length < 2) continue
    const geo = new THREE.BufferGeometry().setFromPoints(keys.map((k) => new THREE.Vector3(k.x, 0.05, k.z)))
    vp.content.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xe8c776 })))
    for (const k of keys) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe8c776 }))
      dot.position.set(k.x, 0.05, k.z)
      vp.content.add(dot)
    }
  }
  return figures
}

// Pose everything at timeline second t; in shot view the editor camera takes the cut's keyed camera.
export function poseAt(vp, doc, figures, t, { shotView = false } = {}) {
  for (const [id, f] of figures) {
    const cast = (doc.cast || []).find((c) => c.id === id)
    if (!cast) continue
    const p = castAt(doc, cast, t)
    f.group.position.set(p.x, 0, p.z)
    f.group.rotation.y = (p.facing * Math.PI) / 180
    if (f.mixer && f.clipDuration) f.mixer.setTime(p.moving ? t % f.clipDuration : 0)
  }
  if (shotView) {
    const c = cameraAt(doc, t)
    vp.camera.position.set(c.x, c.y, c.z)
    vp.controls.target.set(c.lx, c.ly, c.lz)
    if (Math.abs(vp.camera.fov - c.fov) > 0.01) {
      vp.camera.fov = c.fov
      vp.camera.updateProjectionMatrix()
    }
  }
}
