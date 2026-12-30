import * as T from 'three'

interface TracerBeam {
  mesh: T.Mesh
  material: T.MeshBasicMaterial
  start: T.Vector3
  dir: T.Vector3
  totalDist: number
  traveled: number
  speed: number
  length: number
  active: boolean
}

const POOL_SIZE = 28

export function createTracers(scene: T.Scene) {
  const geometry = new T.CylinderGeometry(.0055, .0055, 1, 5)
  geometry.rotateX(Math.PI / 2)
  const forward = new T.Vector3(0, 0, 1)

  const beams: TracerBeam[] = Array.from({ length: POOL_SIZE }, () => {
    const material = new T.MeshBasicMaterial({
      color: 0xffe6a8,
      transparent: true,
      opacity: .85,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    scene.add(mesh)
    return {
      mesh, material,
      start: new T.Vector3(), dir: new T.Vector3(),
      totalDist: 0, traveled: 0, speed: 185, length: 2.6, active: false,
    }
  })

  let next = 0
  const delta = new T.Vector3()

  return {
    spawn(from: T.Vector3, to: T.Vector3, options: { enemy?: boolean } = {}) {
      delta.subVectors(to, from)
      const dist = delta.length()
      if (dist < 1.2) return
      const b = beams[next++ % beams.length]!
      b.start.copy(from)
      b.dir.copy(delta).divideScalar(dist)
      b.totalDist = dist
      b.traveled = 0
      b.speed = options.enemy ? 150 : 210
      b.length = Math.min(options.enemy ? 3.2 : 2.2, dist * .65)
      b.material.color.setHex(options.enemy ? 0xffa648 : 0xfff0c2)
      b.material.opacity = options.enemy ? .9 : .62
      b.mesh.quaternion.setFromUnitVectors(forward, b.dir)
      b.mesh.scale.set(options.enemy ? 1.25 : .9, options.enemy ? 1.25 : .9, b.length)
      b.mesh.position.copy(from).addScaledVector(b.dir, b.length * .5)
      b.active = true
      b.mesh.visible = true
    },
    update(dt: number) {
      for (const b of beams) {
        if (!b.active) continue
        b.traveled += b.speed * dt
        if (b.traveled >= b.totalDist) {
          b.active = false
          b.mesh.visible = false
          continue
        }
        const tail = Math.max(0, b.traveled - b.length)
        const head = Math.min(b.totalDist, b.traveled)
        const segLen = Math.max(.05, head - tail)
        b.mesh.scale.z = segLen
        b.mesh.position.copy(b.start).addScaledVector(b.dir, tail + segLen * .5)
        const remain = 1 - b.traveled / b.totalDist
        b.material.opacity = Math.min(1, remain * 2.5) * .85
      }
    },
    reset() {
      for (const b of beams) { b.active = false; b.mesh.visible = false }
      next = 0
    },
    dispose() {
      for (const b of beams) { scene.remove(b.mesh); b.material.dispose() }
      geometry.dispose()
    },
  }
}
