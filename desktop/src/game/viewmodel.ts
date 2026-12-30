import * as T from 'three'
import * as SkeletonModule from 'three/examples/jsm/utils/SkeletonUtils.js'
import { attachRifle } from './weapon'
const { clone } = SkeletonModule as unknown as { clone(source: T.Object3D): T.Object3D }

export function createViewmodel(body: T.Group, idle: T.AnimationClip, rifle: T.Group) {
  const root = new T.Group(), rig = clone(body) as T.Group
  const fabric = new T.MeshStandardMaterial({ roughness: .9 })
  const gloves = new T.MeshStandardMaterial({ color: 0x242b2c, roughness: .7 })
  const geometries: T.BufferGeometry[] = []
  // Preserve the actual skinned fingers/forearms, hide torso/head rather than using box arms.
  rig.traverse(object => {
    if (!(object instanceof T.SkinnedMesh)) return
    const skeleton = object.skeleton
    const geometry = object.geometry.clone(), skinIndices = geometry.attributes.skinIndex!, weights = geometry.attributes.skinWeight!
    const source = geometry.index, count = source?.count ?? geometry.attributes.position!.count
    const sleeves: number[] = [], hands: number[] = []
    function influence(vertex: number, expression: RegExp) {
      let weight = 0
      for (let slot = 0; slot < 4; slot++) {
        const boneIndex = [skinIndices.getX(vertex), skinIndices.getY(vertex), skinIndices.getZ(vertex), skinIndices.getW(vertex)][slot]!
        if (expression.test(skeleton.bones[boneIndex]?.name || '')) weight += [weights.getX(vertex), weights.getY(vertex), weights.getZ(vertex), weights.getW(vertex)][slot]!
      }
      return weight
    }
    for (let i = 0; i < count; i += 3) {
      const vertices = [0, 1, 2].map(n => source ? source.getX(i + n) : i + n)
      if (!vertices.every(v => influence(v, /Arm|Hand/) > .65)) continue
      const target = vertices.some(v => influence(v, /Hand/) > .45) ? hands : sleeves
      target.push(...vertices)
    }
    geometry.setIndex([...sleeves, ...hands]); geometry.clearGroups()
    geometry.addGroup(0, sleeves.length, 0); geometry.addGroup(sleeves.length, hands.length, 1)
    object.geometry = geometry; object.material = [fabric, gloves]; object.frustumCulled = false; geometries.push(geometry)
  })
  rig.scale.setScalar(.0105)
  const mixer = new T.AnimationMixer(rig); mixer.clipAction(idle).play(); mixer.update(.1)
  rig.updateMatrixWorld(true)
  const weapon = attachRifle(rig, rifle)
  const rightHand = rig.getObjectByName('mixamorigRightHand')!.getWorldPosition(new T.Vector3())
  const leftHand = rig.getObjectByName('mixamorigLeftHand')!.getWorldPosition(new T.Vector3())
  const hold = leftHand.sub(rightHand)
  rig.rotation.y = Math.PI - Math.atan2(hold.x, hold.z); rig.position.set(0, -1.58, -.22); root.add(rig)
  root.updateMatrixWorld(true)
  const aimPoint = weapon.muzzle.getWorldPosition(new T.Vector3())
  const magazine = weapon.model.getObjectByName('mag'), magazineOrigin = magazine?.position.clone()
  const flashGeometry = new T.ConeGeometry(.025, .13, 7), flashMaterial = new T.MeshBasicMaterial({ color: 0xffd6a0, transparent: true, opacity: .9, depthWrite: false })
  const flash = new T.Mesh(flashGeometry, flashMaterial); flash.rotation.x = Math.PI / 2; flash.visible = false; root.add(flash)
  const muzzlePosition = new T.Vector3(), sight = new T.Vector3()
  return {
    root,
    setFabric(map: T.Texture | null) { fabric.map = map; fabric.needsUpdate = true },
    update(dt: number, aiming: boolean, moving: boolean, recoil: number, reloadRemaining: number, flashVisible: boolean, time: number) {
      // Idle motion is subtle in first person; do not apply full-body running animation to the view.
      mixer.update(dt * .35)
      const reload = reloadRemaining > 0 ? Math.sin((1 - reloadRemaining / 2.1) * Math.PI) : 0
      const bob = moving && !aiming ? Math.sin(time * 10) * .004 : 0
      sight.set(aiming ? -aimPoint.x : .035, (aiming ? -aimPoint.y - .025 : -.035) + bob - reload * .16, (aiming ? .06 : 0) + recoil * .65)
      root.position.lerp(sight, 1 - Math.exp(-18 * dt)); root.rotation.z = -.28 * reload
      root.rotation.x = recoil * .35
      if (magazine && magazineOrigin) { magazine.position.copy(magazineOrigin); magazine.position.y -= 15 * reload }
      root.updateMatrixWorld(true)
      flash.visible = flashVisible
      if (flashVisible) { weapon.muzzle.getWorldPosition(muzzlePosition); flash.position.copy(root.worldToLocal(muzzlePosition)); flash.rotation.z = Math.random() * Math.PI }
    },
    dispose() {
      mixer.stopAllAction(); mixer.uncacheRoot(rig)
      rig.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() })
      geometries.forEach(g => g.dispose()); fabric.dispose(); gloves.dispose(); flashGeometry.dispose(); flashMaterial.dispose()
    },
  }
}
