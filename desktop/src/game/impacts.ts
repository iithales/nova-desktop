import * as T from 'three'
import type { SurfaceKind } from './tactical-materials'

const POOL_SIZE = 84
const DECAL_LIFETIME = 24
const FADE_DURATION = 4

function createBulletHoleTexture(): T.DataTexture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1
      const dy = (y / (size - 1)) * 2 - 1
      const r = Math.hypot(dx, dy)
      const angle = Math.atan2(dy, dx)
      // Jagged chipped concrete/plaster fracture edge
      const jag = Math.sin(angle * 7 + .4) * .08 + Math.cos(angle * 13 - 1.1) * .05 + Math.sin(angle * 5) * .04
      const coreR = .28 + jag * .7
      const chipR = .58 + jag * 1.3
      const scorchR = .92 + jag * .5

      let lum = 20, alpha = 0
      if (r < coreR) {
        lum = 12
        alpha = 1
      } else if (r < chipR) {
        const t = (r - coreR) / Math.max(.01, chipR - coreR)
        // Brighter chipped plaster/concrete collar transitioning to dark scorch
        lum = Math.round(48 + Math.sin(t * Math.PI) * 95)
        alpha = .92 - t * .32
      } else if (r < scorchR) {
        const t = (r - chipR) / Math.max(.01, scorchR - chipR)
        lum = 28
        alpha = Math.pow(1 - t, 1.8) * .45
      }
      const i = (y * size + x) * 4
      data[i] = lum
      data[i + 1] = Math.round(lum * .96)
      data[i + 2] = Math.round(lum * .9)
      data[i + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)))
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.needsUpdate = true
  return tex
}

const SURFACE_TINTS: Record<SurfaceKind, number> = {
  stone: 0xe6d8c0,
  sand: 0xd8c39d,
  concrete: 0xdadbd6,
  wood: 0xb9966b,
  metal: 0x9aa4b0,
}

export function createImpacts(scene: T.Scene) {
  const texture = createBulletHoleTexture()
  const geometry = new T.PlaneGeometry(1, 1)
  const up = new T.Vector3(0, 0, 1)
  const marks = Array.from({ length: POOL_SIZE }, () => {
    const material = new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 1,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      depthWrite: false,
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.visible = false
    mesh.renderOrder = 3
    scene.add(mesh)
    return { mesh, material, age: 0, active: false }
  })
  let next = 0

  return {
    add(position: T.Vector3, normal: T.Vector3, surface: SurfaceKind = 'concrete') {
      const mark = marks[next++ % marks.length]!
      mark.mesh.position.copy(position).addScaledVector(normal, .004)
      mark.mesh.quaternion.setFromUnitVectors(up, normal)
      mark.mesh.rotateZ(Math.random() * Math.PI * 2)
      const size = .052 + Math.random() * .026
      mark.mesh.scale.setScalar(size)
      mark.material.color.setHex(SURFACE_TINTS[surface] ?? SURFACE_TINTS.concrete)
      mark.material.opacity = .95
      mark.age = 0
      mark.active = true
      mark.mesh.visible = true
    },
    update(dt: number) {
      for (const mark of marks) {
        if (!mark.active) continue
        mark.age += dt
        if (mark.age >= DECAL_LIFETIME) {
          mark.active = false
          mark.mesh.visible = false
        } else if (mark.age > DECAL_LIFETIME - FADE_DURATION) {
          const remain = (DECAL_LIFETIME - mark.age) / FADE_DURATION
          mark.material.opacity = Math.max(0, remain * .95)
        }
      }
    },
    reset() {
      for (const mark of marks) {
        mark.active = false
        mark.age = 0
        mark.mesh.visible = false
      }
      next = 0
    },
    dispose() {
      for (const mark of marks) {
        scene.remove(mark.mesh)
        mark.material.dispose()
      }
      geometry.dispose()
      texture.dispose()
    },
  }
}
