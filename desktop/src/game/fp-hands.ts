import * as T from 'three'

function makeRipstopTexture(): T.DataTexture {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Crisp 8px ripstop tactical fabric crosshatch + fine twill weave
      const ripX = x % 8 === 0 ? -14 : 0
      const ripY = y % 8 === 0 ? -14 : 0
      const twill = ((x + y) & 1) ? 5 : -5
      const micro = Math.sin(x * 1.7 + y * 2.3) * 4
      const v = Math.max(150, Math.min(235, Math.round(206 + ripX + ripY + twill + micro)))
      const i = (y * size + x) * 4
      data[i] = v
      data[i + 1] = v
      data[i + 2] = Math.max(145, v - 4)
      data[i + 3] = 255
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(4, 4)
  tex.encoding = T.sRGBEncoding
  tex.needsUpdate = true
  return tex
}

function makeTacticalGloveTexture(): T.DataTexture {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Matte charcoal-black synthetic leather + tactical mesh grip micro-dots
      const meshDot = ((x % 4 === 1) && (y % 4 === 1)) ? -10 : 0
      const grain = Math.sin(x * 3.1 + y * 1.9) * 3 + Math.cos(x * 1.3 - y * 2.7) * 3
      const v = Math.max(24, Math.min(64, Math.round(44 + meshDot + grain)))
      const i = (y * size + x) * 4
      data[i] = v
      data[i + 1] = v + 2
      data[i + 2] = v + 5
      data[i + 3] = 255
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(5, 5)
  tex.encoding = T.sRGBEncoding
  tex.needsUpdate = true
  return tex
}

/**
 * Splits a first-person SkinnedMesh's single `arms` material into two distinct
 * Counter-Strike material groups by bone weight:
 *   Group 0 (`arms`): crisp ripstop combat sleeves tinted by operator skin
 *   Group 1 (`gloves`): matte charcoal-black synthetic-leather tactical gloves
 */
export function buildTacticalFPHands(rig: T.Object3D) {
  const sleeveMap = makeRipstopTexture()
  const gloveMap = makeTacticalGloveTexture()
  const sleeveMaterials: T.MeshStandardMaterial[] = []
  const gloveMaterials: T.MeshStandardMaterial[] = []
  const geometries: T.BufferGeometry[] = []

  rig.traverse(object => {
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

    const sleeveMat = armSource.clone() as T.MeshStandardMaterial
    sleeveMat.name = 'arms'
    sleeveMat.map = sleeveMap
    sleeveMat.roughnessMap = null
    sleeveMat.metalnessMap = null
    sleeveMat.roughness = .9
    sleeveMat.metalness = .02
    sleeveMat.envMapIntensity = .35
    if (sleeveMat.normalScale) sleeveMat.normalScale.set(.9, .9)
    sleeveMat.needsUpdate = true

    const gloveMat = armSource.clone() as T.MeshStandardMaterial
    gloveMat.name = 'gloves'
    gloveMat.map = gloveMap
    gloveMat.color.setHex(0xffffff)
    gloveMat.roughnessMap = null
    gloveMat.metalnessMap = null
    gloveMat.roughness = .54
    gloveMat.metalness = .09
    gloveMat.envMapIntensity = .62
    if (gloveMat.normalScale) gloveMat.normalScale.set(1.15, 1.15)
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
        mat.color.setHex(hex).convertSRGBToLinear().multiplyScalar(1.35)
      }
    },
    dispose() {
      geometries.forEach(g => g.dispose())
      sleeveMaterials.forEach(m => m.dispose())
      gloveMaterials.forEach(m => m.dispose())
      sleeveMap.dispose()
      gloveMap.dispose()
    },
  }
}
