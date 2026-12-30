process.on('uncaughtException', error => { console.error(error.message); process.exit(1) })
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import ts from 'typescript'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
const module = { exports: {} }
vm.runInNewContext(fs.readFileSync(new URL('../public/vendor/wasm/draco_wasm_wrapper.js', import.meta.url), 'utf8'), { module, exports: module.exports, console, setTimeout, clearTimeout, performance, TextDecoder, WebAssembly })
const { draco } = await new Promise(resolve => module.exports({ wasmBinary: fs.readFileSync(new URL('../public/vendor/wasm/draco_decoder.wasm', import.meta.url)), onModuleLoaded: draco => resolve({ draco }) }))
const decoder = {
  preload() {},
  decodeDracoFile(buffer, done, attributes) {
    const d = new draco.Decoder(), b = new draco.DecoderBuffer(), mesh = new draco.Mesh()
    b.Init(new Int8Array(buffer), buffer.byteLength)
    const status = d.DecodeBufferToMesh(b, mesh); assert.ok(status.ok())
    const geometry = new T.BufferGeometry()
    for (const [name, id] of Object.entries(attributes)) {
      const a = d.GetAttributeByUniqueId(mesh, id), values = new draco.DracoFloat32Array()
      d.GetAttributeFloatForAllPoints(mesh, a, values)
      const array = Float32Array.from({ length: values.size() }, (_, i) => values.GetValue(i))
      geometry.setAttribute(name, new T.BufferAttribute(array, a.num_components())); draco.destroy(values)
    }
    const faces = new draco.DracoInt32Array(), indices = []
    for (let i = 0; i < mesh.num_faces(); i++) { d.GetFaceFromMesh(mesh, i, faces); indices.push(faces.GetValue(0), faces.GetValue(1), faces.GetValue(2)) }
    geometry.setIndex(indices); draco.destroy(faces); draco.destroy(mesh); draco.destroy(b); draco.destroy(d); done(geometry)
  },
}
globalThis.ProgressEvent ??= class {}
async function loadModel(name) {
  const b = fs.readFileSync(new URL(`../public/${name}.glb`, import.meta.url)), length = b.readUInt32LE(12)
  const json = JSON.parse(b.subarray(20, 20 + length))
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + b.subarray(28 + length).toString('base64')
  // Geometry/physics test runs without a GPU or browser image decoders.
  json.images = []; json.textures = []; json.materials = json.materials.map(m => ({ name: m.name }))
  return (await new GLTFLoader().setDRACOLoader(decoder).parseAsync(JSON.stringify(json), '')).scene
}
function moduleSource(name, replacements = {}) {
  let source = ts.transpile(fs.readFileSync(new URL(`../src/game/${name}.ts`, import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })
  source = source.replace(/from ['"]([^'"]+)['"]/g, (_, name) => `from '${replacements[name] || import.meta.resolve(name)}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const { prepareWorld } = await import(moduleSource('world', { './collision': moduleSource('collision') }))
console.log('decoder ready'); const map = await loadModel('map'); console.log('map decoded'); console.time('world'); let world; try { world = prepareWorld(map) } catch (error) { console.error(error.message); process.exit(1) }; console.timeEnd('world')
assert.equal(world.enemySpawns.length, 5)
assert.ok(world.cells.length > 50)
for (const position of [world.spawn, ...world.enemySpawns]) {
  assert.ok(world.floor(position.x, position.z, position.y + .5) !== undefined, 'spawn has a floor')
  const hit = world.tree.capsuleIntersect(world.capsule(position)); assert.ok(!hit || hit.depth < .035 || (hit.normal.y > .55 && hit.depth < .3), 'spawn clears walls and ceiling')
}
for (const position of world.enemySpawns) assert.ok(world.path(position, world.spawn).length > 0, 'enemy can reach player')
const standing = world.capsule(world.spawn)
for (let i = 0; i < 180; i++) {
  standing.translate(new T.Vector3(0, -.01, 0))
  for (let pass = 0; pass < 3; pass++) { const hit = world.tree.capsuleIntersect(standing); if (hit) standing.translate(hit.normal.multiplyScalar(hit.depth + .001)); else break }
}
assert.ok(Math.abs(standing.start.y - world.spawn.y - .36) < .15, 'player remains on real map floor')
const floorHit = world.tree.rayIntersect(new T.Ray(world.spawn.clone().add(new T.Vector3(0, 1.65, 0)), new T.Vector3(0, -1, 0)))
assert.ok(floorHit && floorHit.distance < 1.8, 'projectile ray hits map geometry')
const hdrBytes = fs.readFileSync(new URL('../public/env.hdr', import.meta.url))
const hdr = new RGBELoader().parse(hdrBytes.buffer.slice(hdrBytes.byteOffset, hdrBytes.byteOffset + hdrBytes.byteLength))
assert.ok(hdr.width > 0 && hdr.height > 0, 'original HDR environment decodes')
const model = await loadModel('gun'); assert.ok(new T.Box3().setFromObject(model).getSize(new T.Vector3()).length() > 0)
const characters = []
for (const name of ['ybot', 'rifle-idle', 'rifle-running']) {
  const b = fs.readFileSync(new URL(`../public/vendor/dummy/${name}.fbx`, import.meta.url))
  const asset = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
  characters.push(asset)
  if (name === 'ybot') assert.ok(asset.getObjectByName('mixamorigHead'))
  else assert.ok(asset.animations.length > 0)
}
console.log(`PASS: original map, ${world.cells.length} navigation cells, safe player/5 enemy spawns, reachable paths, gun and character animations.`, world.spawn.toArray())

// Exercise skeleton cloning, equipment attachment, animation and skin changes without WebGL.
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, fillStyle: '' }) }) }
const { createOperator } = await import(moduleSource('operator', { './weapon': moduleSource('weapon'), './fabric': moduleSource('fabric') }))
const clips = characters.slice(1).map(asset => { const clip = asset.animations[0].clone(); clip.tracks = clip.tracks.filter(t => !t.name.endsWith('.position') || !t.name.includes('Hips')); return clip })
const operator = createOperator(characters[0], clips, model)
for (let skin = 0; skin < 3; skin++) { operator.setSkin(skin); operator.update(.5, skin === 1); operator.root.updateMatrixWorld(true) }
const posedBounds = new T.Box3(), vertex = new T.Vector3()
operator.root.traverse(object => {
  if (!(object instanceof T.Mesh)) return
  const position = object.geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i)
    if (object.isSkinnedMesh) object.boneTransform(i, vertex)
    posedBounds.expandByPoint(vertex.applyMatrix4(object.matrixWorld))
  }
})
const size = posedBounds.getSize(new T.Vector3())
assert.ok(size.y > 1.5 && size.y < 2.5, `human scale: ${size.toArray()}`)
assert.ok(size.x < 2 && size.z < 2, `equipment stays attached: ${size.toArray()}`)
const { createViewmodel } = await import(moduleSource('viewmodel', { './weapon': moduleSource('weapon') }))
const view = createViewmodel(characters[0], clips[0], model)
view.setFabric(operator.fabric.map)
for (let i = 0; i < 120; i++) view.update(1 / 60, i > 60, true, .02, Math.max(0, 2.1 - i / 60), i % 10 === 0, i / 60)
let armTriangles = 0, fullTriangles = 0
view.root.traverse(o => { if (o.isSkinnedMesh) { armTriangles += o.geometry.index.count / 3; assert.ok(o.geometry.groups.length === 2, 'separate sleeve and glove materials') } })
characters[0].traverse(o => { if (o.isSkinnedMesh) fullTriangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 })
assert.ok(armTriangles > 100 && armTriangles < fullTriangles * .7, 'first-person view uses detailed hands/arms without torso')
view.dispose(); operator.dispose()
console.log('PASS: animated skeleton, attached equipment, three skins, human proportions.')

const { createPlayerController } = await import(moduleSource('player'))
const { createCollision } = await import(moduleSource('collision'))
const floorMesh = new T.Mesh(new T.BoxGeometry(80, 1, 80)); floorMesh.position.y = -.5; floorMesh.updateMatrixWorld(true)
const flatTree = createCollision(floorMesh)
const flatWorld = { ...world, tree: flatTree, spawn: new T.Vector3(), floor: (x, z, ceiling, drop) => { const hit = flatTree.rayIntersect(new T.Ray(new T.Vector3(x, ceiling, z), new T.Vector3(0, -1, 0))); return hit && hit.distance <= drop ? hit.position.y : undefined } }
const distances = []
for (const fps of [30, 60, 144]) {
  const controller = createPlayerController(flatWorld), speed = new T.Vector3(0, 0, -4), heights = []
  for (let i = 0; i < fps * 3; i++) { controller.update(1 / fps, speed); if (i > fps) heights.push(controller.eye.y) }
  const jitter = Math.max(...heights) - Math.min(...heights)
  assert.ok(jitter < .002, `flat-ground eye jitter ${fps}FPS: ${jitter}`)
  assert.ok(controller.grounded, 'walking retains floor contact')
  distances.push(controller.position.z)
  controller.jump(); let peak = controller.position.y
  for (let i = 0; i < fps * 2; i++) { controller.update(1 / fps, new T.Vector3()); peak = Math.max(peak, controller.position.y) }
  assert.ok(peak > .8 && controller.grounded, 'jump rises and lands')
}
assert.ok(Math.max(...distances) - Math.min(...distances) < .04, `frame-rate independent movement: ${distances}`)
const actualPlayer = createPlayerController(world)
const timings = []
for (let i = 0; i < 360; i++) {
  const before = performance.now(); actualPlayer.update(1 / 60, new T.Vector3(0, 0, -2)); timings.push(performance.now() - before)
  assert.ok(Number.isFinite(actualPlayer.eye.y), 'finite position on real map')
}
timings.sort((a, b) => a - b)
console.log(`PASS: walking at 30/60/144FPS, <2mm flat-ground jitter, jump/landing; real-map controller p95 ${timings[Math.floor(timings.length * .95)].toFixed(2)}ms. Detailed first-person arms: ${armTriangles} triangles.`)
const { partitionMap } = await import(moduleSource('map-render'))
const triangleCount = root => { let count = 0; root.traverse(o => { if (o.isMesh) count += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 }); return count }
const beforePartition = triangleCount(world.root), partition = partitionMap(world.root)
assert.equal(triangleCount(world.root), beforePartition, 'render partition preserves every map triangle')
assert.ok(partition.chunks > 1, 'large map is split for frustum culling')
world.root.traverse(o => { if (o.isMesh && o.parent.name.endsWith('_render_chunks')) {
  const p = new T.Vector3()
  for (let i = 0; i < o.geometry.index.count; i++) {
    p.fromBufferAttribute(o.geometry.attributes.position, o.geometry.index.getX(i))
    assert.ok(o.geometry.boundingBox.containsPoint(p), 'chunk bounds contain all indexed vertices')
  }
} })
console.log(`PASS: map render partition preserves ${beforePartition} triangles across ${partition.chunks} chunks with valid bounds.`)
partition.dispose(); flatTree.dispose(); world.tree.dispose(); floorMesh.geometry.dispose(); floorMesh.material.dispose()

const tacticalMaterialsUrl = moduleSource('tactical-materials')
const dustPropsUrl = moduleSource('maps/props', { '../tactical-materials': tacticalMaterialsUrl })
const { buildDustArenaMap } = await import(moduleSource('maps/dust-arena', { '../tactical-materials': tacticalMaterialsUrl, './props': dustPropsUrl }))
const dust = buildDustArenaMap(4)
const dustWorld = prepareWorld(dust.scene, { scaleToWidth: null, spawnHint: dust.spawnHint, enemySpawnHints: dust.enemySpawnHints })
assert.equal(dustWorld.enemySpawns.length, 5, 'Dust Arena places 5 tactical enemy spawns')
assert.ok(dustWorld.cells.length > 600, `Dust Arena walkable coverage: ${dustWorld.cells.length} cells`)
const elevatedCells = dustWorld.cells.filter(c => c.point.y > 1.0)
assert.ok(elevatedCells.length > 20, `Dust Arena elevated Bombsite A/B platforms reachable via stairs (${elevatedCells.length} elevated cells)`)
for (const pos of dustWorld.enemySpawns) {
  assert.ok(dustWorld.path(pos, dustWorld.spawn).length > 0, 'Dust Arena enemy spawn reaches player')
}
const dustPlayer = createPlayerController(dustWorld)
for (let i = 0; i < 120; i++) dustPlayer.update(1 / 60, new T.Vector3(0, 0, -4))
assert.ok(Number.isFinite(dustPlayer.eye.y) && dustPlayer.grounded, 'player walks smoothly on Dust Arena')
dustWorld.tree.dispose(); dust.dispose()
console.log(`PASS: Dust Arena CS tactical map (${dustWorld.cells.length} nav cells, ${elevatedCells.length} elevated site cells, 5 connected spawns).`)
