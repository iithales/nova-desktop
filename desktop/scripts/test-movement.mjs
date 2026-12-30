import fs from 'node:fs'
import assert from 'node:assert/strict'
import ts from 'typescript'
import * as T from 'three'
import { Capsule } from 'three/examples/jsm/math/Capsule.js'
process.on('uncaughtException', error => { console.error(error.message); process.exit(1) })
function moduleURL(name) {
  const source = ts.transpile(fs.readFileSync(new URL(`../src/game/${name}.ts`, import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }).replace(/from ['"]([^'"]+)['"]/g, (_, name) => `from '${import.meta.resolve(name)}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const { createCollision } = await import(moduleURL('collision'))
const { createPlayerController } = await import(moduleURL('player'))
function fixture(rise, ceiling = false) {
  const root = new T.Group()
  function box(w, h, d, x, y, z) { const mesh = new T.Mesh(new T.BoxGeometry(w, h, d)); mesh.position.set(x, y, z); root.add(mesh) }
  box(12, 1, 18, 0, -.5, 0)
  for (let i = 0; i < 6; i++) { const height = (i + 1) * rise; box(6, height, .8, 0, height / 2, -1.4 - i * .8) }
  if (ceiling) box(6, .2, 4, 0, 1.85, -2)
  root.updateMatrixWorld(true)
  const tree = createCollision(root), spawn = new T.Vector3(0, .001, 1)
  const world = { tree, spawn, capsule: p => new Capsule(p.clone().add(new T.Vector3(0, .32, 0)), p.clone().add(new T.Vector3(0, 1.42, 0)), .32), floor(x, z, y, drop) { const hit = tree.rayIntersect(new T.Ray(new T.Vector3(x, y, z), new T.Vector3(0, -1, 0))); return hit && hit.normal.y > .55 && hit.distance <= drop ? hit.position.y : undefined } }
  return { world, dispose() { tree.dispose(); root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose() } }) } }
}
for (const rise of [.15, .3, .45]) for (const fps of [30, 60, 144]) {
  const f = fixture(rise), p = createPlayerController(f.world)
  for (let i = 0; i < fps * 3.2; i++) p.update(1 / fps, new T.Vector3(0, 0, -2))
  assert.ok(p.position.z < -4.8 && p.position.y > rise * 5 - .1, `stairs ${rise}m at ${fps}FPS: ${p.position.toArray()}`)
  for (let i = 0; i < fps * 3.2; i++) p.update(1 / fps, new T.Vector3(0, 0, 2))
  assert.ok(p.position.y < .1 && p.position.z > .3, 'walk down stairs without getting stuck')
  f.dispose()
}
for (const [rise, ceiling] of [[.8, false], [.3, true]]) {
  const f = fixture(rise, ceiling), p = createPlayerController(f.world)
  for (let i = 0; i < 240; i++) p.update(1 / 60, new T.Vector3(0, 0, -2))
  assert.ok(p.position.z > -1.1, `must not climb tall walls / pass low ceilings: ${p.position.toArray()}`)
  f.dispose()
}
console.log('PASS: 15/30/45cm stairs up/down at 30/60/144 FPS without jumping; tall walls and low ceilings stay solid.')
