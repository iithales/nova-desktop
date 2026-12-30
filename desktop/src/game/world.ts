import * as T from 'three'
import { createCollision } from './collision'
import { Capsule } from 'three/examples/jsm/math/Capsule.js'

export function prepareWorld(model: T.Group) {
  // Keep the original map proportions; convert legacy centimetre-like units to metres.
  const bounds = new T.Box3().setFromObject(model)
  const center = bounds.getCenter(new T.Vector3()), scale = 121.25 / bounds.getSize(new T.Vector3()).x
  const root = new T.Group(); root.add(model); model.position.sub(center); root.scale.setScalar(scale)
  root.updateMatrixWorld(true)
  const tree = createCollision(root)
  const ray = new T.Ray(), down = new T.Vector3(0, -1, 0)
  function floor(x: number, z: number, ceiling: number, drop = 4) {
    ray.set(new T.Vector3(x, ceiling, z), down)
    const hit = tree.rayIntersect(ray)
    return hit && hit.distance <= drop && hit.normal.y > .55 ? hit.position.y : undefined
  }
  function capsule(position: T.Vector3) {
    return new Capsule(position.clone().add(new T.Vector3(0, .36, 0)), position.clone().add(new T.Vector3(0, 1.42, 0)), .32)
  }
  function clear(position: T.Vector3) {
    const hit = tree.capsuleIntersect(capsule(position))
    return !hit || hit.depth < .035 || (hit.normal.y > .55 && hit.depth < .3)
  }
  function walk(from: T.Vector3, x: number, z: number) {
    const y = floor(x, z, from.y + .65, 1.4)
    if (y === undefined || Math.abs(y - from.y) > .65) return undefined
    const point = new T.Vector3(x, y + .02, z)
    return clear(point) ? point : undefined
  }
  // Search near the original player's spawn, then build only its reachable floor region.
  let spawn: T.Vector3 | undefined
  for (let radius = 0; radius <= 12 && !spawn; radius += 1.5) {
    for (let angle = 0; angle < Math.PI * 2 && !spawn; angle += Math.PI / 8) {
      const x = 5.9 + Math.cos(angle) * radius, z = 9.1 + Math.sin(angle) * radius
      const y = floor(x, z, -3, 20)
      if (y !== undefined) { const point = new T.Vector3(x, y + .02, z); if (clear(point)) spawn = point }
    }
  }
  if (!spawn) throw new Error('原地图未找到安全出生点，请检查地图资源')
  type Cell = { point: T.Vector3; neighbors: number[]; ix: number; iz: number }
  const cells: Cell[] = [{ point: spawn.clone(), neighbors: [], ix: 0, iz: 0 }]
  const visited = new Map<string, number>([['0,0', 0]])
  const step = .8
  for (let i = 0; i < cells.length && cells.length < 3500; i++) {
    const cell = cells[i]!
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ix = cell.ix + dx!, iz = cell.iz + dz!, key = `${ix},${iz}`
      if (Math.abs(ix) > 40 || Math.abs(iz) > 40) continue
      const x = spawn.x + ix * step, z = spawn.z + iz * step
      // Check the middle as well, so narrow walls cannot be crossed between grid nodes.
      const mid = walk(cell.point, (cell.point.x + x) / 2, (cell.point.z + z) / 2)
      const point = mid && walk(mid, x, z)
      if (!point) continue
      let next = visited.get(key)
      if (next === undefined) { next = cells.length; visited.set(key, next); cells.push({ point, neighbors: [], ix, iz }) }
      if (Math.abs(cells[next]!.point.y - point.y) < .4) cell.neighbors.push(next)
    }
  }
  const enemySpawns: T.Vector3[] = []
  for (const cell of [...cells].sort((a, b) => b.point.distanceToSquared(spawn!) - a.point.distanceToSquared(spawn!))) {
    const distance = cell.point.distanceTo(spawn)
    if (distance < 8 || distance > 30 || enemySpawns.some(p => p.distanceTo(cell.point) < 4)) continue
    enemySpawns.push(cell.point.clone()); if (enemySpawns.length === 5) break
  }
  if (enemySpawns.length !== 5) throw new Error('原地图可通行区域不足，无法安全放置敌人')
  function nearest(position: T.Vector3) {
    let best = 0, distance = Infinity
    cells.forEach((c, i) => { const d = c.point.distanceToSquared(position); if (d < distance) { best = i; distance = d } })
    return best
  }
  function path(from: T.Vector3, to: T.Vector3) {
    const start = nearest(from), end = nearest(to), queue = [start], previous = new Map<number, number>([[start, -1]])
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]!; if (current === end) break
      for (const neighbor of cells[current]!.neighbors) if (!previous.has(neighbor)) { previous.set(neighbor, current); queue.push(neighbor) }
    }
    if (!previous.has(end)) return []
    const result: T.Vector3[] = []
    for (let i = end; i !== start; i = previous.get(i)!) result.push(cells[i]!.point.clone())
    return result.reverse()
  }
  return { root, tree, spawn, enemySpawns, floor, capsule, walk, path, cells }
}
export type GameWorld = ReturnType<typeof prepareWorld>
