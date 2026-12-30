import * as T from 'three'
import { MeshBVH, CENTER } from 'three-mesh-bvh'
import { Octree } from 'three/examples/jsm/math/Octree.js'
import { Capsule } from 'three/examples/jsm/math/Capsule.js'

// Merge only positions/indices in world space: textures and render meshes are untouched.
// BVH avoids expanding the 1.2M-triangle map into millions of JS triangle objects.
export function createCollision(root: T.Object3D) {
  const meshes: { mesh: T.Mesh; matrices: T.Matrix4[] }[] = []
  let vertexCount = 0, indexCount = 0
  const instMatrix = new T.Matrix4(), worldMatrix = new T.Matrix4()
  root.traverse(object => {
    if (!(object instanceof T.Mesh) || object.userData.noCollision) return
    const vCount = object.geometry.attributes.position!.count
    const iCount = object.geometry.index?.count ?? vCount
    if (object instanceof T.InstancedMesh) {
      const matrices: T.Matrix4[] = []
      for (let k = 0; k < object.count; k++) {
        object.getMatrixAt(k, instMatrix)
        matrices.push(worldMatrix.copy(object.matrixWorld).multiply(instMatrix).clone())
      }
      meshes.push({ mesh: object, matrices })
      vertexCount += vCount * matrices.length
      indexCount += iCount * matrices.length
    } else {
      meshes.push({ mesh: object, matrices: [object.matrixWorld] })
      vertexCount += vCount
      indexCount += iCount
    }
  })
  const positions = new Float32Array(vertexCount * 3), indices = new Uint32Array(indexCount), point = new T.Vector3()
  let vertexOffset = 0, indexOffset = 0
  for (const { mesh, matrices } of meshes) {
    const attribute = mesh.geometry.attributes.position!, index = mesh.geometry.index
    const count = index?.count ?? attribute.count
    for (const mat of matrices) {
      for (let i = 0; i < attribute.count; i++) {
        point.fromBufferAttribute(attribute, i).applyMatrix4(mat)
        point.toArray(positions, (vertexOffset + i) * 3)
      }
      for (let i = 0; i < count; i++) indices[indexOffset + i] = vertexOffset + (index ? index.getX(i) : i)
      vertexOffset += attribute.count; indexOffset += count
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3)); geometry.setIndex(new T.BufferAttribute(indices, 1))
  const bvh = new MeshBVH(geometry, { strategy: CENTER, maxLeafTris: 12 })
  const narrowPhase = new Octree(), copy = new Capsule(), bounds = new T.Box3(), offset = new T.Vector3()
  return {
    rayIntersect(ray: T.Ray) {
      const hit = bvh.raycastFirst(ray, T.FrontSide)
      return hit ? { distance: hit.distance, position: hit.point, normal: hit.face!.normal } : false
    },
    capsuleIntersect(capsule: Capsule) {
      copy.copy(capsule)
      bounds.makeEmpty().expandByPoint(copy.start).expandByPoint(copy.end).expandByScalar(copy.radius)
      bvh.shapecast({
        intersectsBounds: box => bounds.intersectsBox(box),
        intersectsTriangle: triangle => {
          const result = narrowPhase.triangleCapsuleIntersect(copy, triangle)
          if (result) copy.translate(result.normal.multiplyScalar(result.depth))
        },
      })
      offset.copy(copy.start).sub(capsule.start)
      const depth = offset.length()
      return depth > .000001 ? { normal: offset.clone().divideScalar(depth), depth } : false
    },
    dispose() { geometry.dispose() },
  }
}
