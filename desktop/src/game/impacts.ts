import * as T from 'three'

export function createImpacts(scene: T.Scene) {
  const geometry = new T.CircleGeometry(.018, 8), material = new T.MeshBasicMaterial({ color: 0x242421, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false })
  const marks = Array.from({ length: 48 }, () => { const mesh = new T.Mesh(geometry, material); mesh.visible = false; scene.add(mesh); return mesh })
  let next = 0
  return {
    add(position: T.Vector3, normal: T.Vector3) {
      const mark = marks[next++ % marks.length]!
      mark.position.copy(position).addScaledVector(normal, .003)
      mark.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), normal)
      mark.rotateZ(Math.random() * Math.PI); mark.visible = true
    },
    reset() { marks.forEach(mark => mark.visible = false); next = 0 },
    dispose() { marks.forEach(mark => scene.remove(mark)); geometry.dispose(); material.dispose() },
  }
}
