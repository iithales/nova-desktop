import * as T from 'three'
import type { TacticalMaterialLibrary } from '../tactical-materials'

export interface PropTransform {
  x: number
  y: number
  z: number
  rotY?: number
  scale?: number
}

function addInstanced(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material,
  transforms: PropTransform[],
  options: { name: string; noCollision?: boolean; castShadow?: boolean; receiveShadow?: boolean },
) {
  if (!transforms.length) return null
  const mesh = new T.InstancedMesh(geometry, material, transforms.length)
  mesh.name = options.name
  mesh.castShadow = options.castShadow ?? true
  mesh.receiveShadow = options.receiveShadow ?? true
  if (options.noCollision) mesh.userData.noCollision = true
  const dummy = new T.Object3D()
  transforms.forEach((tr, i) => {
    dummy.position.set(tr.x, tr.y, tr.z)
    dummy.rotation.set(0, tr.rotY ?? 0, 0)
    dummy.scale.setScalar(tr.scale ?? 1)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
  })
  mesh.instanceMatrix.needsUpdate = true
  parent.add(mesh)
  return mesh
}

function createJerseyBarrierGeometry(): T.BufferGeometry {
  const shape = new T.Shape()
  shape.moveTo(-.34, 0)
  shape.lineTo(.34, 0)
  shape.lineTo(.32, .18)
  shape.lineTo(.16, .42)
  shape.lineTo(.13, .92)
  shape.lineTo(-.13, .92)
  shape.lineTo(-.16, .42)
  shape.lineTo(-.32, .18)
  shape.closePath()
  const geo = new T.ExtrudeGeometry(shape, { depth: 2.3, bevelEnabled: false })
  geo.translate(0, 0, -1.15)
  geo.computeVertexNormals()
  return geo
}

/**
 * Populates the Dust Arena with instanced CS-style tactical props and
 * architectural storytelling details while keeping draw calls low.
 */
export function populateDustArenaProps(scene: T.Group, materials: TacticalMaterialLibrary) {
  const geometries: T.BufferGeometry[] = []
  const extraMaterials: T.Material[] = []

  // 1. Painted Steel Oil Drums (solid waist-high cover & corner landmarks)
  const barrelGeo = new T.CylinderGeometry(.32, .32, .94, 12)
  barrelGeo.translate(0, .47, 0)
  geometries.push(barrelGeo)
  addInstanced(scene, barrelGeo, materials.metalBarrel, [
    { x: 14.4, y: 0, z: -8.6 },
    { x: 15.1, y: 0, z: -8.2 },
    { x: 19.6, y: 0, z: -7.2 },
    { x: -13.2, y: 1.2, z: -19.2 },
    { x: -12.5, y: 1.2, z: -19.5 },
    { x: -5.8, y: 0, z: 11.4 },
    { x: 5.9, y: 0, z: -13.6 },
    { x: 22.8, y: 0, z: 3.4 },
  ], { name: 'instanced_barrels' })

  // 2. Concrete Jersey Barriers (tapered crouch cover along flanks & spawns)
  const barrierGeo = createJerseyBarrierGeometry()
  geometries.push(barrierGeo)
  addInstanced(scene, barrierGeo, materials.concrete, [
    { x: -12.2, y: 0, z: 17.5, rotY: .18 },
    { x: 12.2, y: 0, z: 17.5, rotY: -.18 },
    { x: -11.5, y: 0, z: -19.8, rotY: Math.PI / 2 },
    { x: 9.8, y: 0, z: -16.8, rotY: .35 },
    { x: 18.8, y: 0, z: 10.6, rotY: Math.PI / 2 },
  ], { name: 'instanced_barriers' })

  // 3. Wooden Shipping Pallets (grounded corner clutter, non-blocking visual props)
  const palletGeo = new T.BoxGeometry(1.25, .14, 1.05)
  palletGeo.translate(0, .07, 0)
  geometries.push(palletGeo)
  addInstanced(scene, palletGeo, materials.woodPlank, [
    { x: -16.4, y: 1.2, z: -16.6, rotY: .15 },
    { x: -16.3, y: 1.34, z: -16.5, rotY: -.06 },
    { x: 21.8, y: 0, z: -16.5, rotY: .32 },
    { x: 21.7, y: .14, z: -16.4, rotY: .18 },
    { x: -21.8, y: 0, z: 15.2, rotY: -.24 },
  ], { name: 'instanced_pallets', noCollision: true })

  // 4. Architectural Wall Pilasters / Buttresses (breaks up flat sandstone planes & casts crisp vertical shadows)
  const pilasterGeo = new T.BoxGeometry(.55, 5.2, .55)
  pilasterGeo.translate(0, 2.6, 0)
  geometries.push(pilasterGeo)
  addInstanced(scene, pilasterGeo, materials.sandstoneTrim, [
    { x: -18, y: 0, z: 25.3 }, { x: -6, y: 0, z: 25.3 }, { x: 6, y: 0, z: 25.3 }, { x: 18, y: 0, z: 25.3 },
    { x: -18, y: 0, z: -25.3 }, { x: -6, y: 0, z: -25.3 }, { x: 6, y: 0, z: -25.3 }, { x: 18, y: 0, z: -25.3 },
    { x: -25.3, y: 0, z: -18 }, { x: -25.3, y: 0, z: -6 }, { x: -25.3, y: 0, z: 6 }, { x: -25.3, y: 0, z: 18 },
    { x: 25.3, y: 0, z: -18 }, { x: 25.3, y: 0, z: -6 }, { x: 25.3, y: 0, z: 6 }, { x: 25.3, y: 0, z: 18 },
  ], { name: 'instanced_pilasters', noCollision: true })

  // 5. Upper-Wall AC / Metal Vent Units (classic Mediterranean Dust2/Mirage skyline detail)
  const acGeo = new T.BoxGeometry(.95, .62, .45)
  geometries.push(acGeo)
  addInstanced(scene, acGeo, materials.concreteDark, [
    { x: -6.4, y: 3.4, z: 6.5, rotY: Math.PI / 2 },
    { x: 6.4, y: 3.5, z: -9.2, rotY: -Math.PI / 2 },
    { x: -25.1, y: 3.6, z: -6.5, rotY: Math.PI / 2 },
    { x: 25.1, y: 3.5, z: -16.8, rotY: -Math.PI / 2 },
    { x: -16.5, y: 3.2, z: 4.8 },
    { x: 16.5, y: 3.2, z: 5.8 },
  ], { name: 'instanced_ac_units', noCollision: true })

  // 6. Overhead Catenary Power Cables spanning Mid and B Courtyard
  const wireMat = new T.MeshStandardMaterial({ color: 0x222528, roughness: .85, metalness: .2 })
  extraMaterials.push(wireMat)
  const cableSpans: [T.Vector3, T.Vector3, number][] = [
    [new T.Vector3(-7.2, 4.35, 8.2), new T.Vector3(7.2, 4.35, 5.4), .55],
    [new T.Vector3(-7.2, 4.35, -8.8), new T.Vector3(7.2, 4.35, -11.4), .52],
    [new T.Vector3(7.2, 4.35, -7.5), new T.Vector3(25.2, 4.85, -10.5), .85],
    [new T.Vector3(-7.2, 4.35, -7.5), new T.Vector3(-25.2, 4.85, -11.0), .85],
  ]
  for (const [start, end, sag] of cableSpans) {
    const mid = start.clone().add(end).multiplyScalar(.5)
    mid.y -= sag
    const curve = new T.QuadraticBezierCurve3(start, mid, end)
    const tube = new T.TubeGeometry(curve, 14, .022, 5, false)
    geometries.push(tube)
    const mesh = new T.Mesh(tube, wireMat)
    mesh.name = 'overhead_cable'
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.userData.noCollision = true
    mesh.userData.noShadowCast = true
    scene.add(mesh)
  }

  return {
    dispose() {
      geometries.forEach(g => g.dispose())
      extraMaterials.forEach(m => m.dispose())
    },
  }
}
