import * as T from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { SKY_PRESETS, type SkyPreset } from '../sky'
import type { PrepareWorldOptions } from '../world'
import { buildDustArenaMap } from './dust-arena'

export type MapId = 'dust-arena' | 'legacy-base'

export interface MapDefinition {
  id: MapId
  name: string
  tag: string
  sky: SkyPreset
  sunOffset: [number, number, number]
  sunColor: number
  sunIntensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
}

export const MAPS: readonly MapDefinition[] = [
  {
    id: 'dust-arena',
    name: '沙城交战区 (Dust Arena)',
    tag: 'DUST ARENA',
    sky: SKY_PRESETS.desert,
    sunOffset: [36, 52, 26],
    sunColor: 0xfff1d6,
    sunIntensity: 2.35,
    hemiSky: 0x9ec6ef,
    hemiGround: 0x6e5c46,
    hemiIntensity: .52,
  },
  {
    id: 'legacy-base',
    name: '废弃基地 (Legacy Base)',
    tag: 'LEGACY BASE',
    sky: SKY_PRESETS.industrial,
    sunOffset: [24, 46, 18],
    sunColor: 0xffe8c6,
    sunIntensity: 1.95,
    hemiSky: 0xaec8e2,
    hemiGround: 0x54595c,
    hemiIntensity: .68,
  },
] as const

export const DEFAULT_MAP_ID: MapId = 'dust-arena'

export function getMapDefinition(id: string): MapDefinition {
  return MAPS.find(m => m.id === id) ?? MAPS[0]!
}

export interface LoadedMap {
  definition: MapDefinition
  scene: T.Group
  prepareOptions: PrepareWorldOptions
  dispose(): void
}

function disposeObjectTree(root: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>()
  const materials = new Set<T.Material>()
  const textures = new Set<T.Texture>()
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    geometries.add(object.geometry)
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(mat)
      for (const value of Object.values(mat)) if (value instanceof T.Texture) textures.add(value)
    }
  })
  textures.forEach(t => t.dispose())
  materials.forEach(m => m.dispose())
  geometries.forEach(g => g.dispose())
}

export async function loadMapAsset(id: MapId, gltf: GLTFLoader, anisotropy: number): Promise<LoadedMap> {
  const definition = getMapDefinition(id)
  if (definition.id === 'dust-arena') {
    const built = buildDustArenaMap(anisotropy)
    return {
      definition,
      scene: built.scene,
      prepareOptions: { scaleToWidth: null, spawnHint: built.spawnHint, enemySpawnHints: built.enemySpawnHints },
      dispose: built.dispose,
    }
  }
  const loaded = await gltf.loadAsync('/map.glb')
  return {
    definition,
    scene: loaded.scene,
    prepareOptions: { scaleToWidth: 121.25, spawnHint: [5.9, -3, 9.1] },
    dispose() { disposeObjectTree(loaded.scene) },
  }
}
