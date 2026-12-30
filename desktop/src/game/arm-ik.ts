import * as T from 'three'

// Two-bone solve preserves limb lengths and keeps the elbow on its authored side.
// Run after the mixer so locomotion still drives shoulders, torso and legs.
export function solveArm(upper: T.Object3D, forearm: T.Object3D, hand: T.Object3D, target: T.Vector3, pole: T.Vector3) {
  const a = upper.getWorldPosition(new T.Vector3()), b = forearm.getWorldPosition(new T.Vector3()), c = hand.getWorldPosition(new T.Vector3())
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c), axis = target.clone().sub(a)
  const distance = T.MathUtils.clamp(axis.length(), Math.abs(l1 - l2) + .0001, l1 + l2 - .0001)
  axis.normalize()
  const bend = pole.clone().sub(a); bend.addScaledVector(axis, -bend.dot(axis))
  if (bend.lengthSq() < .000001) bend.set(1, 0, 0).addScaledVector(axis, -axis.x)
  bend.normalize()
  const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance)
  const elbow = a.clone().addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)))
  function rotate(bone: T.Object3D, from: T.Vector3, to: T.Vector3) {
    const rotation = new T.Quaternion().setFromUnitVectors(from.normalize(), to.normalize())
    const world = bone.getWorldQuaternion(new T.Quaternion()).premultiply(rotation)
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(world))
    bone.updateWorldMatrix(false, true)
  }
  rotate(upper, b.sub(a), elbow.clone().sub(a))
  const fore = forearm.getWorldPosition(new T.Vector3())
  rotate(forearm, hand.getWorldPosition(new T.Vector3()).sub(fore), a.addScaledVector(axis, distance).sub(fore))
}
