import * as T from 'three'

/** Calibrate the existing textured rifle to the character's two-handed hold. */
export function attachRifle(root: T.Object3D, rifle: T.Group, length = .94) {
  root.updateMatrixWorld(true)
  const right = root.getObjectByName('mixamorigRightHand')!, left = root.getObjectByName('mixamorigLeftHand')!
  const rightPosition = right.getWorldPosition(new T.Vector3()), leftPosition = left.getWorldPosition(new T.Vector3())
  const model = rifle.clone(true), bounds = new T.Box3().setFromObject(model), size = bounds.getSize(new T.Vector3())
  const grip = new T.Vector3((bounds.min.x + bounds.max.x) / 2, bounds.min.y + size.y * .35, bounds.min.z + size.z * .39)
  const mount = new T.Group(); mount.add(model); model.position.sub(grip)
  mount.scale.setScalar(length / size.z)
  mount.position.copy(rightPosition)
  mount.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), leftPosition.sub(rightPosition).normalize())
  mount.updateMatrixWorld(true); right.attach(mount)
  const muzzle = new T.Object3D(); muzzle.position.set(grip.x, grip.y + size.y * .13, bounds.max.z); model.add(muzzle)
  return { mount, model, muzzle }
}
