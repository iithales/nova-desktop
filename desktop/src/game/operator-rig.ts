import * as T from 'three'

// The textured suit uses the same Mixamo joint axes, with FBX namespace/index
// suffixes and a different armature transform. Keep its own limb proportions.
export function retargetOperatorAnimations(source: T.Group, target: T.Group, clips: T.AnimationClip[]) {
  const key = (name: string) => name.replace(/^mixamorig:?/, '').replace(/_\d+$/, '')
  const sourceBones = new Map<string, T.Bone>(), targetBones = new Map<string, T.Bone>()
  source.traverse(object => { if (object instanceof T.Bone) sourceBones.set(key(object.name), object) })
  target.traverse(object => {
    if (!(object instanceof T.Bone) || !object.name.startsWith('mixamorig')) return
    object.name = `mixamorig${key(object.name)}`
    targetBones.set(key(object.name), object)
  })
  source.updateMatrixWorld(true); target.updateMatrixWorld(true)
  const sourceHips = sourceBones.get('Hips')!, targetHips = targetBones.get('Hips')!
  const position = (bone: T.Bone) => bone.getWorldPosition(new T.Vector3())
  const sourceLeg = position(sourceHips).y - position(sourceBones.get('LeftFoot')!).y
  const targetLeg = position(targetHips).y - position(targetBones.get('LeftFoot')!).y
  const ratio = targetLeg / sourceLeg
  const sourceParent = sourceHips.parent!, targetParent = targetHips.parent!
  const rotation = targetParent.getWorldQuaternion(new T.Quaternion()).invert().multiply(sourceParent.getWorldQuaternion(new T.Quaternion()))
  const targetInverse = targetParent.matrixWorld.clone().invert()
  const quaternion = new T.Quaternion(), vector = new T.Vector3()
  return clips.filter(clip => ['aim_idle', 'aim_walk', 'shoot', 'hit', 'reload', 'death'].includes(clip.name)).map(clip => {
    const tracks: T.KeyframeTrack[] = []
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.'), boneKey = key(track.name.slice(0, dot)), property = track.name.slice(dot + 1)
      const bone = targetBones.get(boneKey)
      if (!bone) continue
      const values = track.values.slice()
      if (property === 'quaternion') {
        if (boneKey === 'Hips') for (let i = 0; i < values.length; i += 4) quaternion.fromArray(values, i).premultiply(rotation).toArray(values, i)
        tracks.push(new T.QuaternionKeyframeTrack(`${bone.name}.quaternion`, Array.from(track.times), Array.from(values)))
      } else if (property === 'position' && boneKey === 'Hips') {
        for (let i = 0; i < values.length; i += 3) vector.fromArray(values, i).applyMatrix4(sourceParent.matrixWorld).multiplyScalar(ratio).applyMatrix4(targetInverse).toArray(values, i)
        tracks.push(new T.VectorKeyframeTrack(`${bone.name}.position`, Array.from(track.times), Array.from(values)))
      }
    }
    return new T.AnimationClip(clip.name, clip.duration, tracks)
  })
}
