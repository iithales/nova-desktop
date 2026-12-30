import * as T from 'three'

type MaterialPreset = { roughness: number; metalness: number; envMapIntensity: number; normalScale?: number }

function classifyMaterial(name: string): MaterialPreset {
  const lower = name.toLowerCase()
  if (/glass|window|screen|monitor|readout|hud|lens|light/.test(lower)) {
    return { roughness: .22, metalness: .15, envMapIntensity: 1.15 }
  }
  if (/diamond_plate|floorplate|catwalk|grate|pipe|chrome|steel|iron|rail|trim|door|metal/.test(lower)) {
    return { roughness: .42, metalness: .62, envMapIntensity: .9, normalScale: 1.15 }
  }
  if (/floor|tile|deck|step|stair/.test(lower)) {
    return { roughness: .56, metalness: .28, envMapIntensity: .65, normalScale: 1.1 }
  }
  if (/wire|cable|rubber|hose|cloth|fabric|bag/.test(lower)) {
    return { roughness: .82, metalness: .05, envMapIntensity: .35 }
  }
  return { roughness: .74, metalness: .12, envMapIntensity: .5, normalScale: 1.0 }
}

function isLegacyFlatSG(material: T.Material): boolean {
  const mat = material as T.Material & { isGLTFSpecularGlossinessMaterial?: boolean; specular?: T.Color; glossiness?: number }
  if (mat.isGLTFSpecularGlossinessMaterial) return true
  if (mat.specular instanceof T.Color && typeof mat.glossiness === 'number') {
    return mat.glossiness <= .02 && mat.specular.r <= .02 && mat.specular.g <= .02 && mat.specular.b <= .02
  }
  return false
}

function configureTextures(material: T.MeshStandardMaterial, anisotropy: number) {
  const colorMaps: (T.Texture | null | undefined)[] = [material.map, material.emissiveMap]
  const dataMaps: (T.Texture | null | undefined)[] = [material.normalMap, material.roughnessMap, material.metalnessMap, material.aoMap, material.alphaMap]
  for (const tex of colorMaps) {
    if (!tex) continue
    tex.encoding = T.sRGBEncoding
    tex.anisotropy = anisotropy
    tex.needsUpdate = true
  }
  for (const tex of dataMaps) {
    if (!tex) continue
    tex.anisotropy = anisotropy
    tex.needsUpdate = true
  }
}

/**
 * Normalizes legacy map materials (especially flat KHR_materials_pbrSpecularGlossiness
 * exports with zero specular/glossiness) into calibrated MeshStandardMaterial instances
 * and applies anisotropic filtering to all map textures.
 */
export function upgradeMapMaterials(root: T.Object3D, anisotropy: number) {
  const upgraded = new Map<T.Material, T.Material>()
  const replaced: T.Material[] = []

  const convert = (source: T.Material): T.Material => {
    const cached = upgraded.get(source)
    if (cached) return cached

    if (isLegacyFlatSG(source)) {
      const legacy = source as T.MeshStandardMaterial & { diffuse?: T.Color; diffuseMap?: T.Texture | null }
      const preset = classifyMaterial(source.name || '')
      const standard = new T.MeshStandardMaterial({
        name: source.name,
        color: (legacy.diffuse ?? legacy.color ?? new T.Color(0xffffff)).clone(),
        map: legacy.diffuseMap ?? legacy.map ?? null,
        normalMap: legacy.normalMap ?? null,
        normalScale: legacy.normalScale ? legacy.normalScale.clone().multiplyScalar(preset.normalScale ?? 1) : new T.Vector2(preset.normalScale ?? 1, preset.normalScale ?? 1),
        aoMap: legacy.aoMap ?? null,
        aoMapIntensity: legacy.aoMapIntensity ?? 1,
        emissive: legacy.emissive ? legacy.emissive.clone() : new T.Color(0x000000),
        emissiveMap: legacy.emissiveMap ?? null,
        emissiveIntensity: legacy.emissiveMap ? Math.min(legacy.emissiveIntensity ?? 1, .85) : (legacy.emissiveIntensity ?? 1),
        alphaMap: legacy.alphaMap ?? null,
        transparent: legacy.transparent,
        opacity: legacy.opacity,
        alphaTest: legacy.alphaTest,
        side: legacy.side,
        vertexColors: legacy.vertexColors,
        roughness: preset.roughness,
        metalness: preset.metalness,
        envMapIntensity: preset.envMapIntensity,
      })
      configureTextures(standard, anisotropy)
      upgraded.set(source, standard)
      replaced.push(source)
      return standard
    }

    if (source instanceof T.MeshStandardMaterial) {
      configureTextures(source, anisotropy)
      upgraded.set(source, source)
      return source
    }

    upgraded.set(source, source)
    return source
  }

  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    object.material = Array.isArray(object.material) ? object.material.map(convert) : convert(object.material)
  })

  for (const oldMaterial of replaced) oldMaterial.dispose()
  return { upgradedCount: replaced.length }
}
