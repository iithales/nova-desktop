import * as T from 'three'

/** Render culling only. Collision continues to use the full, original map. */
export function partitionMap(root: T.Object3D, cellSize = 12) {
  const originals: T.Mesh[] = [], generated: T.BufferGeometry[] = []
  root.traverse(object => { if (object instanceof T.Mesh) originals.push(object) })
  let originalTriangles = 0, chunks = 0
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), center = new T.Vector3()
  for (const mesh of originals) {
    const geometry = mesh.geometry, positions = geometry.attributes.position!, source = geometry.index
    const count = source?.count ?? positions.count; originalTriangles += count / 3
    if (count < 6000 || Array.isArray(mesh.material)) continue
    const groups = new Map<string, { indices: number[]; bounds: T.Box3 }>()
    for (let i = 0; i < count; i += 3) {
      const ia = source ? source.getX(i) : i, ib = source ? source.getX(i + 1) : i + 1, ic = source ? source.getX(i + 2) : i + 2
      a.fromBufferAttribute(positions, ia); b.fromBufferAttribute(positions, ib); c.fromBufferAttribute(positions, ic)
      center.copy(a).add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld)
      const key = `${Math.floor(center.x / cellSize)},${Math.floor(center.y / cellSize)},${Math.floor(center.z / cellSize)}`
      let group = groups.get(key)
      if (!group) { group = { indices: [], bounds: new T.Box3() }; groups.set(key, group) }
      group.indices.push(ia, ib, ic); group.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c)
    }
    if (groups.size < 2) continue
    const container = new T.Group(); container.name = `${mesh.name}_render_chunks`
    container.position.copy(mesh.position); container.quaternion.copy(mesh.quaternion); container.scale.copy(mesh.scale)
    for (const group of groups.values()) {
      const part = new T.BufferGeometry()
      // Share source attributes; each chunk has only a small independent index buffer.
      for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute)
      part.setIndex(group.indices); part.boundingBox = group.bounds; part.boundingSphere = group.bounds.getBoundingSphere(new T.Sphere())
      const child = new T.Mesh(part, mesh.material); child.name = mesh.name; child.castShadow = mesh.castShadow; child.receiveShadow = mesh.receiveShadow
      container.add(child); generated.push(part); chunks++
    }
    mesh.parent!.add(container); mesh.parent!.remove(mesh)
  }
  root.updateMatrixWorld(true)
  return { originalTriangles, chunks, dispose() { generated.forEach(g => g.dispose()) } }
}
