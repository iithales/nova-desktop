import * as T from 'three'
import { applyWorldBoxUV, createTacticalMaterials, type TacticalMaterialLibrary } from '../tactical-materials'
import { populateDustArenaProps } from './props'

export interface ProceduralMapBuild {
  scene: T.Group
  materials: TacticalMaterialLibrary
  spawnHint: [number, number, number]
  enemySpawnHints: [number, number, number][]
  dispose(): void
}

/**
 * Counter-Strike inspired sunlit sandstone tactical arena (Dust2 / Mirage rhythm):
 * - 52m x 52m 1:1 metre layout
 * - South CT Courtyard -> Mid Double Doors / A Long / B Short -> North Alley
 * - Elevated Bombsite A (west, 1.2m platform + 30cm steps) & Bombsite B (east, container courtyard)
 * - Layered architectural silhouettes & sky parapet framing
 */
export function buildDustArenaMap(anisotropy = 4): ProceduralMapBuild {
  const materials = createTacticalMaterials(anisotropy)
  const scene = new T.Group()
  scene.name = 'DustArenaMap'
  const geometries: T.BufferGeometry[] = []

  function addBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: T.Material,
    options: { tile?: number; rotY?: number; castShadow?: boolean; receiveShadow?: boolean; name?: string } = {},
  ) {
    const geo = new T.BoxGeometry(w, h, d)
    if (options.tile !== 0) applyWorldBoxUV(geo, w, h, d, options.tile ?? 3.2)
    geometries.push(geo)
    const mesh = new T.Mesh(geo, material)
    mesh.position.set(x, y + h * .5, z)
    if (options.rotY) mesh.rotation.y = options.rotY
    mesh.castShadow = options.castShadow ?? true
    mesh.receiveShadow = options.receiveShadow ?? true
    if (options.name) mesh.name = options.name
    scene.add(mesh)
    return mesh
  }

  /** Two-tone CS sandstone wall with ashlar stone wainscot, sunlit upper plaster, and cornice cap. */
  function addWall(w: number, h: number, d: number, x: number, y: number, z: number, name = 'wall') {
    const lowerH = Math.min(1.15, h * .4)
    const upperH = Math.max(.2, h - lowerH)
    addBox(w, lowerH, d, x, y, z, materials.sandstoneLower, { tile: 2.8, name: `${name}_base` })
    addBox(w, upperH, d, x, y + lowerH, z, materials.sandstoneWall, { tile: 3.4, name: `${name}_upper` })
    addBox(w + .14, .22, d + .14, x, y + h, z, materials.sandstoneTrim, { tile: 2.6, name: `${name}_cap` })
  }

  /** Builds smooth stairs compatible with the 50cm capsule auto-step physics (30cm steps). */
  function addStairs(
    x: number,
    y: number,
    z: number,
    width: number,
    totalHeight: number,
    totalRun: number,
    steps: number,
    axis: 'north' | 'south' | 'east' | 'west',
  ) {
    const stepH = totalHeight / steps
    const stepD = totalRun / steps
    for (let i = 0; i < steps; i++) {
      const h = stepH * (i + 1)
      const offset = -totalRun * .5 + stepD * (i + .5)
      if (axis === 'north') addBox(width, h, stepD, x, y, z - offset, materials.concrete, { tile: 2.4, name: 'stair' })
      else if (axis === 'south') addBox(width, h, stepD, x, y, z + offset, materials.concrete, { tile: 2.4, name: 'stair' })
      else if (axis === 'east') addBox(stepD, h, width, x + offset, y, z, materials.concrete, { tile: 2.4, name: 'stair' })
      else addBox(stepD, h, width, x - offset, y, z, materials.concrete, { tile: 2.4, name: 'stair' })
    }
  }

  function addDecal(w: number, h: number, x: number, y: number, z: number, rotY: number, mat: T.Material) {
    const geo = new T.PlaneGeometry(w, h)
    geometries.push(geo)
    const mesh = new T.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.rotation.y = rotY
    mesh.castShadow = false
    mesh.receiveShadow = true
    mesh.userData.noShadowCast = true
    mesh.userData.noCollision = true
    scene.add(mesh)
  }

  // -------------------------------------------------------------------------
  // 1. Ground Floor & Concrete Courtyards
  // -------------------------------------------------------------------------
  addBox(56, .6, 56, 0, -.6, 0, materials.sandGround, { tile: 4.5, castShadow: false, name: 'ground_sand' })
  // Paved central Mid road & Spawn pads for crisp visual zone framing
  addBox(9, .05, 36, 0, 0, 2, materials.concrete, { tile: 3.4, castShadow: false, name: 'mid_road' })
  addBox(18, .05, 8.5, 0, 0, 20.5, materials.concrete, { tile: 3.4, castShadow: false, name: 'ct_plaza' })
  addBox(18, .05, 7.5, 0, 0, -20.5, materials.concreteDark, { tile: 3.4, castShadow: false, name: 't_plaza' })

  // -------------------------------------------------------------------------
  // 2. Perimeter Arena Walls & Distant Desert Skyline Towers
  // -------------------------------------------------------------------------
  const half = 26
  addWall(53, 5.2, 1.2, 0, 0, half, 'perimeter_south')
  addWall(53, 5.2, 1.2, 0, 0, -half, 'perimeter_north')
  addWall(1.2, 5.2, 53, -half, 0, 0, 'perimeter_west')
  addWall(1.2, 5.2, 53, half, 0, 0, 'perimeter_east')

  // Background skyline buildings outside perimeter (non-playable visual silhouette)
  addWall(14, 11, 10, -34, 0, -18, 'skyline_nw')
  addWall(12, 9.5, 12, 35, 0, -14, 'skyline_ne')
  addWall(16, 10, 9, -6, 0, -35, 'skyline_n')
  addWall(11, 8.5, 11, 34, 0, 18, 'skyline_se')
  addWall(13, 9, 10, -35, 0, 15, 'skyline_sw')

  // -------------------------------------------------------------------------
  // 3. Mid Lane Architecture & Iconic Olive Double Doors
  // -------------------------------------------------------------------------
  // West & East Mid corridor walls separating Mid from A-Long and B-Short
  addWall(1.2, 4.4, 13, -7.2, 0, 6.5, 'mid_west_south')
  addWall(1.2, 4.4, 13, 7.2, 0, 6.5, 'mid_east_south')
  addWall(1.2, 4.4, 11, -7.2, 0, -10.5, 'mid_west_north')
  addWall(1.2, 4.4, 11, 7.2, 0, -10.5, 'mid_east_north')

  // Overhead Sandstone Arch spanning Mid (casts sharp iconic shadow across Mid road)
  addBox(15.6, 1.35, 2.2, 0, 3.8, -1.5, materials.sandstoneWall, { tile: 3.2, name: 'mid_arch_lintel' })
  addBox(15.8, .25, 2.4, 0, 5.15, -1.5, materials.sandstoneTrim, { tile: 2.6, name: 'mid_arch_cap' })

  // Mid Green Steel Double Doors (angled slightly with classic center crack & flank opening)
  addBox(2.8, 3.4, .22, -4.4, 0, -1.5, materials.metalDoor, { tile: 2.6, rotY: .14, name: 'mid_door_left' })
  addBox(2.8, 3.4, .22, 4.4, 0, -1.5, materials.metalDoor, { tile: 2.6, rotY: -.14, name: 'mid_door_right' })
  // Center pillar & tactical cover box in Mid
  addBox(1.5, 1.5, 1.5, -1.8, 0, 5.2, materials.woodCrate, { tile: 1.5, name: 'mid_crate_south' })
  addBox(1.5, 1.5, 1.5, 2.2, 0, -7.5, materials.woodCrate, { tile: 1.5, name: 'mid_crate_north' })

  // -------------------------------------------------------------------------
  // 4. West Wing — Bombsite A (Elevated 1.2m Platform + Stairs + Cover)
  // -------------------------------------------------------------------------
  // Elevated concrete A platform
  addBox(12.5, 1.2, 13.5, -18.5, 0, -13.5, materials.concrete, { tile: 3.2, name: 'site_a_platform' })
  // Low tactical parapet walls along A site edge (crouch cover)
  addBox(5.2, 1.05, .45, -14.8, 1.2, -6.9, materials.sandstoneLower, { tile: 2.4, name: 'site_a_parapet_s' })
  addBox(.45, 1.05, 5.0, -12.4, 1.2, -16.8, materials.sandstoneLower, { tile: 2.4, name: 'site_a_parapet_e' })
  // Two wide, smooth stairways up to Site A (4 x 0.30m steps)
  addStairs(-21.2, 0, -5.2, 4.2, 1.2, 3.2, 4, 'north')
  addStairs(-10.8, 0, -10.8, 4.0, 1.2, 3.2, 4, 'west')
  // Classic Site A double-stacked wood crates
  addBox(1.6, 1.6, 1.6, -18.2, 1.2, -13.8, materials.woodCrate, { tile: 1.6, name: 'site_a_crate_1' })
  addBox(1.5, 1.5, 1.5, -19.8, 1.2, -13.5, materials.woodCrate, { tile: 1.5, rotY: .18, name: 'site_a_crate_2' })
  addBox(1.3, 1.3, 1.3, -18.2, 2.8, -13.8, materials.woodCrate, { tile: 1.3, rotY: -.08, name: 'site_a_crate_top' })
  // A-Long divider wall & corner cover
  addWall(8.5, 3.8, 1.1, -16.5, 0, 5.5, 'a_long_divider')
  addBox(1.6, 1.6, 1.6, -15.5, 0, 13.5, materials.woodCrate, { tile: 1.6, name: 'a_long_cover' })
  // Painted Bombsite A wall marker
  addDecal(2.2, 2.2, -25.32, 2.8, -13.5, Math.PI / 2, materials.siteAMarker)

  // -------------------------------------------------------------------------
  // 5. East Wing — Bombsite B (Container Courtyard + Elevated Balcony)
  // -------------------------------------------------------------------------
  // Blue & Rust Corrugated Shipping Containers
  addBox(2.5, 2.6, 6.2, 17.5, 0, -12.5, materials.metalContainerBlue, { tile: 2.6, rotY: .06, name: 'site_b_container_blue' })
  addBox(6.0, 2.5, 2.5, 15.8, 0, -3.5, materials.metalContainerRust, { tile: 2.6, rotY: -.04, name: 'site_b_container_rust' })
  // Elevated B Back Balcony + Stairs
  addBox(9.5, 1.2, 5.0, 20.0, 0, -22.2, materials.concreteDark, { tile: 3.0, name: 'site_b_balcony' })
  addStairs(13.6, 0, -22.2, 3.4, 1.2, 3.2, 4, 'east')
  // B-Short archway divider & crates
  addWall(8.5, 3.8, 1.1, 16.5, 0, 6.5, 'b_short_divider')
  addBox(1.5, 1.5, 1.5, 13.2, 0, -14.8, materials.woodCrate, { tile: 1.5, rotY: .22, name: 'site_b_crate_1' })
  addBox(1.5, 1.5, 1.5, 17.2, 0, 14.0, materials.woodCrate, { tile: 1.5, name: 'b_short_crate' })
  // Painted Bombsite B wall marker
  addDecal(2.2, 2.2, 25.32, 2.7, -12.5, -Math.PI / 2, materials.siteBMarker)

  // -------------------------------------------------------------------------
  // 6. South & North Tactical Cover Islands (Prevent Instant Spawn-to-Spawn Line)
  // -------------------------------------------------------------------------
  addWall(6.2, 2.6, 1.0, 0, 0, 14.2, 'ct_mid_screen')
  addWall(6.2, 2.6, 1.0, 0, 0, -16.0, 't_mid_screen')
  addBox(1.4, 1.1, 3.6, -7.8, 0, 18.2, materials.concreteDark, { tile: 2.4, name: 'ct_cover_west' })
  addBox(1.4, 1.1, 3.6, 7.8, 0, 18.2, materials.concreteDark, { tile: 2.4, name: 'ct_cover_east' })

  const props = populateDustArenaProps(scene, materials)
  scene.updateMatrixWorld(true)

  return {
    scene,
    materials,
    spawnHint: [0, 3, 20.5],
    enemySpawnHints: [
      [-17.2, 4, -10.2], // Bombsite A platform
      [14.2, 3, -11.5],  // Bombsite B container flank
      [0, 3, -11.2],     // Mid North doors
      [-17.5, 3, 1.2],   // A Long mid-point
      [19.2, 4, -21.5],  // Bombsite B balcony
    ],
    dispose() {
      props.dispose()
      geometries.forEach(g => g.dispose())
      materials.dispose()
    },
  }
}
