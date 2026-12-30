import * as T from 'three'
import * as SkeletonModule from 'three/examples/jsm/utils/SkeletonUtils.js'
// Runtime 0.142 exports named functions; installed 0.141 declarations use a namespace.
const { clone } = SkeletonModule as unknown as { clone(source: T.Object3D): T.Object3D }
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { attachRifle } from './weapon'
import { fabricTextures } from './fabric'

export const skins = [
  { name: '森林游骑兵', fabric: ['#425346', '#25392e', '#788166', '#28312b'], armor: 0x26342d, patch: 0xd5bc7b },
  { name: '午夜特勤', fabric: ['#354b60', '#1c2c40', '#526677', '#202e3b'], armor: 0x192a37, patch: 0x92c9de },
  { name: '沙漠先锋', fabric: ['#a99570', '#73654d', '#c9b98e', '#8b7e5e'], armor: 0x665941, patch: 0xe4c880 },
]
export function createOperator(template: T.Group, clips: T.AnimationClip[], rifle: T.Group, skinIndex = 0) {
  const root = clone(template) as T.Group
  const fabric = new T.MeshStandardMaterial({ roughness: .94 })
  const armor = new T.MeshStandardMaterial({ roughness: .82 })
  const trim = new T.MeshStandardMaterial({ color: 0x171f24, roughness: .8 })
  const glass = new T.MeshStandardMaterial({ color: 0x7298a2, metalness: .65, roughness: .2 })
  const patch = new T.MeshStandardMaterial({ color: 0xd5bc7b })
  const rounded = new RoundedBoxGeometry(1, 1, 1, 3, .16)
  const helmetGeometry = new T.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * .62)
  const plateShape = new T.Shape()
  plateShape.moveTo(-.45, -.5); plateShape.lineTo(-.5, .22); plateShape.lineTo(-.28, .5)
  plateShape.lineTo(.28, .5); plateShape.lineTo(.5, .22); plateShape.lineTo(.45, -.5); plateShape.closePath()
  const plateGeometry = new T.ExtrudeGeometry(plateShape, { depth: .7, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .06, bevelThickness: .12 })
  plateGeometry.translate(0, 0, -.35)
  const headGeometry = new T.SphereGeometry(13, 12, 8)
  const invisible = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  root.traverse(o => { if (o instanceof T.Mesh) { o.material = fabric; o.frustumCulled = false } })
  root.updateMatrixWorld(true)
  // Attach equipment in bind pose so it follows the existing Mixamo skeleton.
  function equipment(boneName: string, size: number[], offset: number[], material: T.Material, geometry: T.BufferGeometry = rounded) {
    const bone = root.getObjectByName(boneName)
    if (!bone) throw new Error(`人物骨骼缺失：${boneName}`)
    const mesh = new T.Mesh(geometry, material)
    mesh.scale.set(size[0]!, size[1]!, size[2]!)
    mesh.position.copy(bone.getWorldPosition(new T.Vector3())).add(new T.Vector3(...offset))
    root.add(mesh); root.updateMatrixWorld(true); bone.attach(mesh); return mesh
  }
  equipment('mixamorigHead', [14, 15, 15], [0, 13, 1], armor, helmetGeometry)
  equipment('mixamorigHead', [25, 9, 6], [0, 10, 12], trim)
  equipment('mixamorigHead', [22, 6, 2], [0, 10, 15], glass)
  equipment('mixamorigHead', [21, 10, 9], [0, 0, 9], trim)
  equipment('mixamorigHead', [6, 9, 9], [-13, 6, 0], trim)
  equipment('mixamorigHead', [6, 9, 9], [13, 6, 0], trim)
  const head = equipment('mixamorigHead', [1, 1, 1], [0, 8, 0], invisible, headGeometry); head.userData.head = true
  equipment('mixamorigSpine2', [34, 34, 18], [0, -10, 0], armor, plateGeometry)
  equipment('mixamorigSpine2', [29, 28, 5], [0, -7, 13], armor, plateGeometry)
  for (const x of [-14, 14]) equipment('mixamorigSpine2', [4, 39, 3], [x, -3, 13], trim)
  for (let row = 0; row < 4; row++) equipment('mixamorigSpine2', [26, 1.1, 1], [0, -12 + row * 4, 16], trim)
  for (const x of [-14, 14]) equipment('mixamorigSpine2', [5, 5, 2], [x, 7, 15], armor)
  for (const x of [-10, 0, 10]) {
    equipment('mixamorigSpine2', [8, 13, 6], [x, -20, 18], armor)
    equipment('mixamorigSpine2', [7, 3, 1], [x, -15, 21], trim)
  }
  equipment('mixamorigSpine2', [10, 6, 1], [-8, 5, 14], patch)
  equipment('mixamorigSpine2', [7, 12, 6], [13, 8, 10], trim)
  equipment('mixamorigSpine2', [1, 17, 1], [13, 20, 10], trim)
  equipment('mixamorigSpine2', [27, 31, 11], [0, -7, -14], armor, plateGeometry)
  equipment('mixamorigHips', [35, 7, 25], [0, -2, 0], trim)
  for (const side of ['Left', 'Right']) {
    equipment(`mixamorig${side}Leg`, [12, 14, 8], [0, -1, 7], armor)
    equipment(`mixamorig${side}Foot`, [13, 12, 25], [0, -2, 4], trim)
  }
  root.scale.setScalar(.0105)
  const mixer = new T.AnimationMixer(root)
  const actions = clips.map(clip => mixer.clipAction(clip))
  actions[0]?.play(); mixer.update(0); root.updateMatrixWorld(true)
  attachRifle(root, rifle)
  let running = false, texture: T.CanvasTexture | undefined
  function setSkin(index: number) {
    const skin = skins[index] || skins[0]!
    texture?.dispose(); texture = fabricTextures(skin.fabric)
    fabric.map = texture; fabric.needsUpdate = true; armor.color.setHex(skin.armor); patch.color.setHex(skin.patch)
  }
  setSkin(skinIndex)
  return {
    root, fabric, setSkin,
    update(dt: number, moving: boolean) {
      if (moving !== running) { const from = actions[running ? 1 : 0], to = actions[moving ? 1 : 0]; from?.fadeOut(.18); to?.reset().fadeIn(.18).play(); running = moving }
      mixer.update(dt)
    },
    dispose() { root.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() }); mixer.stopAllAction(); mixer.uncacheRoot(root); texture?.dispose(); fabric.dispose(); armor.dispose(); trim.dispose(); glass.dispose(); patch.dispose(); invisible.dispose(); rounded.dispose(); plateGeometry.dispose(); helmetGeometry.dispose(); headGeometry.dispose() },
  }
}
export type Operator = ReturnType<typeof createOperator>
