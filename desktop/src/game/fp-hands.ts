import * as T from 'three'

/**
 * Splits a first-person SkinnedMesh's single `arms` material into two distinct
 * Counter-Strike material groups by bone weight while PRESERVING the original
 * artist-baked PBR albedo, normal seams, and metallicRoughness maps (so finger
 * creases, wrist folds, and baked AO stay photorealistic):
 *   Group 0 (`arms`): combat sleeves tinted by operator skin
 *   Group 1 (`gloves`): matte charcoal-black tactical leather gloves
 */
export function buildTacticalFPHands(rig: T.Object3D) {
  const sleeveMaterials: T.MeshStandardMaterial[] = []
  const gloveMaterials: T.MeshStandardMaterial[] = []
  const geometries: T.BufferGeometry[] = []

  rig.traverse(object => {
    if (object instanceof T.Mesh) {
      object.castShadow = true
      object.receiveShadow = true
    }
    if (!(object instanceof T.SkinnedMesh)) return
    const mats = Array.isArray(object.material) ? object.material : [object.material]
    const armSource = mats.find(m => m.name === 'arms') as T.MeshStandardMaterial | undefined
    if (!armSource) return

    const skeleton = object.skeleton
    const sourceGeo = object.geometry
    const skinIndex = sourceGeo.attributes.skinIndex
    const skinWeight = sourceGeo.attributes.skinWeight
    if (!skinIndex || !skinWeight) return

    const geometry = sourceGeo.clone()
    geometries.push(geometry)

    const idx = geometry.index
    const triVertCount = idx ? idx.count : geometry.attributes.position!.count
    const sleeveTris: number[] = []
    const gloveTris: number[] = []

    const handWeightOf = (v: number) => {
      let w = 0
      const bi = [skinIndex.getX(v), skinIndex.getY(v), skinIndex.getZ(v), skinIndex.getW(v)]
      const bw = [skinWeight.getX(v), skinWeight.getY(v), skinWeight.getZ(v), skinWeight.getW(v)]
      for (let k = 0; k < 4; k++) {
        const boneName = skeleton.bones[bi[k]!]?.name || ''
        if (/Hand|Bone_L|Bone_R/i.test(boneName)) w += bw[k]!
      }
      return w
    }

    for (let i = 0; i < triVertCount; i += 3) {
      const a = idx ? idx.getX(i) : i
      const b = idx ? idx.getX(i + 1) : i + 1
      const c = idx ? idx.getX(i + 2) : i + 2
      const avgHand = (handWeightOf(a) + handWeightOf(b) + handWeightOf(c)) / 3
      if (avgHand >= .42) gloveTris.push(a, b, c)
      else sleeveTris.push(a, b, c)
    }

    geometry.setIndex([...sleeveTris, ...gloveTris])
    geometry.clearGroups()
    geometry.addGroup(0, sleeveTris.length, 0)
    geometry.addGroup(sleeveTris.length, gloveTris.length, 1)

    // Keep original baked albedo + normal + metallicRoughness maps with natural matte roughness
    // so fingers, thumb tips, and sleeves never produce glossy plastic highlights.
    const sleeveMat = armSource.clone() as T.MeshStandardMaterial
    sleeveMat.name = 'arms'
    sleeveMat.metalness = .01
    sleeveMat.roughness = .94
    sleeveMat.envMapIntensity = .24
    sleeveMat.needsUpdate = true

    const gloveMat = armSource.clone() as T.MeshStandardMaterial
    gloveMat.name = 'gloves'
    gloveMat.color.setRGB(.38, .40, .44)
    gloveMat.metalness = .02
    gloveMat.roughness = .86
    gloveMat.envMapIntensity = .26
    gloveMat.needsUpdate = true

    sleeveMaterials.push(sleeveMat)
    gloveMaterials.push(gloveMat)
    object.geometry = geometry
    object.material = [sleeveMat, gloveMat]
  })

  return {
    sleeveMaterials,
    gloveMaterials,
    setSleeveColor(hex: number) {
      for (const mat of sleeveMaterials) {
        mat.color.setHex(hex).convertSRGBToLinear().multiplyScalar(2.2)
      }
    },
    dispose() {
      geometries.forEach(g => g.dispose())
      sleeveMaterials.forEach(m => m.dispose())
      gloveMaterials.forEach(m => m.dispose())
    },
  }
}
