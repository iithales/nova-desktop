import * as T from 'three'
import { solveArm } from './arm-ik'

// Use the weapon's authored FPS hands as anatomical references. A wrist socket
// alone does not define where a palm faces or where its fingers close.
function frame(along: T.Vector3, across: T.Vector3) {
  const y = along.clone().normalize()
  const x = across.clone().addScaledVector(y, -across.dot(y)).normalize()
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, new T.Vector3().crossVectors(x, y)))
}

export function createOperatorGrip(root: T.Group, weapon: T.Group) {
  weapon.updateMatrixWorld(true); root.updateMatrixWorld(true)
  const sourceGun = weapon.getObjectByName('Gun_m4a1')!
  const gun = sourceGun.clone(true), mount = new T.Group()
  mount.name = 'RifleMount'; mount.scale.setScalar(.5); mount.rotation.y = Math.PI
  mount.add(gun); root.add(mount)
  const sourcePosition = (name: string) => sourceGun.worldToLocal(weapon.getObjectByName(name)!.getWorldPosition(new T.Vector3()))
  const reference = (side: 'Left' | 'Right') => {
    const suffix = side === 'Left' ? 'L' : 'R'
    const hand = root.getObjectByName(`mixamorig${side}Hand`)!
    const sourceWrist = sourcePosition(`Hand_${suffix}`)
    const index = sourcePosition(`Bone_${suffix}005`), middle = sourcePosition(`Bone_${suffix}009`), pinky = sourcePosition(`Bone_${suffix}017`)
    const across = index.clone().sub(pinky)
    const localPosition = (finger: string) => hand.worldToLocal(root.getObjectByName(`mixamorig${side}Hand${finger}1`)!.getWorldPosition(new T.Vector3()))
    const localFrame = frame(localPosition('Middle'), localPosition('Index').sub(localPosition('Pinky')))
    const rotation = (side === 'Left'
      ? frame(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, -1))
      : frame(middle.sub(sourceWrist), across)).multiply(localFrame.invert())
    const fingers: { bone: T.Object3D; rotation: T.Quaternion }[] = []
    for (const [finger, first] of [['Index', 5], ['Middle', 9], ['Ring', 13], ['Pinky', 17], ['Thumb', 20]] as const) {
      for (let joint = 1; joint <= 3; joint++) {
        const bone = root.getObjectByName(`mixamorig${side}Hand${finger}${joint}`)!
        const child = bone.children.find(object => object instanceof T.Bone)!
        const n = first + joint - 1, name = `Bone_${suffix}${String(n).padStart(3, '0')}`
        const next = joint === 3 ? `${name}_end` : `Bone_${suffix}${String(n + 1).padStart(3, '0')}`
        const direction = sourcePosition(next).sub(sourcePosition(name))
        // The donor's left thumb is raised for its original weapon. Close it
        // over this handguard; wrap the right fingers around the M4 pistol grip.
        const rightCurl = finger === 'Index'
          ? [[-.3, -.05, -.95], [-.6, -.2, -.75], [-.8, -.1, .2]]
          : [[-.85, 0, -.53], [-.9, 0, .44], [-.2, 0, 1]]
        if (side === 'Right' && finger !== 'Thumb') direction.fromArray(rightCurl[joint - 1]!)
        if (side === 'Right' && finger === 'Thumb') direction.fromArray([[-.45, .1, -.89], [-.65, -.35, -.68], [0, -.9, .44]][joint - 1]!)
        if (side === 'Left') direction.fromArray((finger === 'Thumb'
          ? [[.4, .8, .4], [.8, .4, .3], [.9, -.2, .2]]
          : [[.4, .9, 0], [-.4, .9, 0], [-.95, .2, 0]])[joint - 1]!)
        const local = frame(child.position, new T.Vector3(1, 0, 0))
        const hinge = side === 'Left' ? new T.Vector3(0, 0, 1) : across
        const desired = frame(direction, hinge).multiply(local.invert())
        fingers.push({ bone, rotation: desired })
      }
    }
    return { hand, wrist: sourceWrist, rotation, fingers }
  }
  const right = reference('Right'), left = reference('Left')
  right.wrist.add(new T.Vector3(0, -.05, .07))
  // Bring the support hand back along the handguard for this body's arm span.
  left.wrist.set(-.21, -.015, -.16)
  const support = new T.Object3D(); support.name = 'SupportWrist'; support.position.copy(left.wrist); mount.add(support)
  const trigger = new T.Object3D(); trigger.name = 'TriggerWrist'; trigger.position.copy(right.wrist); mount.add(trigger)
  const stock = new T.Object3D(); stock.name = 'StockContact'; stock.position.set(0, .09, .84); mount.add(stock)
  const shoulder = root.getObjectByName('mixamorigLeftShoulder')!, upper = root.getObjectByName('mixamorigLeftArm')!, forearm = root.getObjectByName('mixamorigLeftForeArm')!
  const rightUpper = root.getObjectByName('mixamorigRightArm')!, rightForearm = root.getObjectByName('mixamorigRightForeArm')!
  const animatedRotations = new Map([shoulder, upper, forearm, rightUpper, rightForearm, right.hand, left.hand, ...right.fingers.map(finger => finger.bone), ...left.fingers.map(finger => finger.bone)]
    .map(bone => [bone, bone.quaternion.clone()] as const))
  const target = new T.Vector3(), pole = new T.Vector3(), worldRotation = new T.Quaternion(), desired = new T.Quaternion()
  function orient(bone: T.Object3D, rotation: T.Quaternion) {
    desired.copy(worldRotation).multiply(rotation)
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(desired)).normalize()
    bone.updateWorldMatrix(false, true)
  }
  function poseHand(reference: typeof right) {
    orient(reference.hand, reference.rotation)
    for (const finger of reference.fingers) orient(finger.bone, finger.rotation)
  }
  return {
    mount,
    // AnimationMixer can skip writes when a track's sampled value is unchanged.
    // Restore the unmodified pose first so clavicle/IK corrections never accumulate.
    restorePose() { for (const [bone, rotation] of animatedRotations) bone.quaternion.copy(rotation) },
    update(reloading: boolean) {
      for (const [bone, rotation] of animatedRotations) rotation.copy(bone.quaternion)
      root.updateWorldMatrix(true, true)
      if (mount.parent !== root) root.attach(mount)
      // Seat the stock in the shoulder pocket, then solve both arms to the gun.
      // Donor shooting/reaction wrist tracks were authored for another weapon
      // and would otherwise pull this rifle beyond the support arm's reach.
      mount.rotation.set(0, Math.PI, 0); mount.scale.setScalar(.5)
      mount.position.copy(root.worldToLocal(rightUpper.getWorldPosition(target))).add(new T.Vector3(.02, -.07, .025))
        .sub(stock.position.clone().multiplyScalar(.5).applyQuaternion(mount.quaternion))
      mount.updateWorldMatrix(false, true); mount.getWorldQuaternion(worldRotation)
      trigger.getWorldPosition(target)
      pole.set(-.45, 1.05, .12); root.localToWorld(pole)
      solveArm(rightUpper, rightForearm, right.hand, target, pole)
      poseHand(right)
      if (!reloading) {
        support.getWorldPosition(target)
        // Let the clavicle move forward before extending the elbow; forcing a
        // shorter arm to reach with only wrist IK leaves the hand off the rail.
        const origin = shoulder.getWorldPosition(new T.Vector3())
        const from = upper.getWorldPosition(new T.Vector3()).sub(origin).normalize()
        const to = target.clone().sub(origin).normalize()
        const reach = new T.Quaternion().setFromUnitVectors(from, to)
        const angle = reach.angleTo(new T.Quaternion())
        if (angle > .3) reach.slerp(new T.Quaternion(), 1 - .3 / angle)
        const shoulderRotation = shoulder.getWorldQuaternion(new T.Quaternion()).premultiply(reach)
        shoulder.quaternion.copy(shoulder.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(shoulderRotation)).normalize()
        shoulder.updateWorldMatrix(false, true)
        pole.set(.4, 1.05, .18); root.localToWorld(pole)
        solveArm(upper, forearm, left.hand, target, pole)
        poseHand(left)
      }
    },
    release() { right.hand.attach(mount) },
  }
}
