import fs from 'node:fs'
import assert from 'node:assert/strict'
import { moduleURL } from './load-game-module.mjs'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
globalThis.ProgressEvent ??= class {}
const { prepareTacticalAsset, createTacticalOperator, createTacticalViewmodel } = await import(moduleURL('tactical'))
async function load(name) {
  const b = fs.readFileSync(`public/vendor/tactical/${name}.glb`), n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n))
  if (name === 'soldier-tactical') {
    const triangles = json.meshes.flatMap(mesh => mesh.primitives).reduce((sum, primitive) => sum + json.accessors[primitive.indices].count / 3, 0)
    assert.ok(triangles > 30000 && triangles < 40000, 'use the detailed tactical mesh, not the old untextured soldier')
    assert.ok(json.images.length >= 15, 'keep the embedded PBR texture set')
    for (const material of json.materials) assert.ok(material.pbrMetallicRoughness?.baseColorTexture, `${material.name} retains its authored texture`)
  }
  for (const image of json.images || []) if (image.uri) assert.ok(fs.statSync(`public/vendor/tactical/${image.uri}`).size > 100, `external texture ${image.uri}`)
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + b.subarray(28 + n).toString('base64')
  // CPU geometry/rig verification; texture rendering requires a browser GPU.
  json.images = []; json.textures = []; json.materials = json.materials.map(m => ({
    name: m.name, doubleSided: m.doubleSided,
    pbrMetallicRoughness: {
      baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor,
      roughnessFactor: m.pbrMetallicRoughness?.roughnessFactor,
      metallicFactor: m.pbrMetallicRoughness?.metallicFactor,
    },
  }))
  json.extensionsRequired = json.extensionsRequired?.filter(e => e !== 'EXT_texture_webp')
  const asset = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(JSON.stringify(json), '')
  prepareTacticalAsset(asset.scene)
  return asset
}
function posedBounds(root) {
  root.updateMatrixWorld(true)
  const box = new T.Box3(), v = new T.Vector3()
  root.traverse(o => { if (o.isMesh && o.visible && o.material.visible !== false) for (let i = 0; i < o.geometry.attributes.position.count; i++) {
    v.fromBufferAttribute(o.geometry.attributes.position, i)
    if (o.isSkinnedMesh) o.boneTransform(i, v)
    box.expandByPoint(v.applyMatrix4(o.matrixWorld))
  } })
  return box
}
function bounds(root) { return posedBounds(root).getSize(new T.Vector3()) }
const soldier = await load('soldier-tactical'), animationSource = await load('soldier-animations'), gun = await load('m4a1')
const { retargetOperatorAnimations } = await import(moduleURL('operator-rig'))
soldier.animations = retargetOperatorAnimations(animationSource.scene, soldier.scene, animationSource.animations)
assert.deepEqual(soldier.animations.map(clip => clip.name).sort(), ['aim_idle', 'aim_walk', 'death', 'hit', 'reload', 'shoot'])
for (const clip of soldier.animations) for (const track of clip.tracks) {
  const [name, property] = track.name.split('.')
  assert.ok(soldier.scene.getObjectByName(name), `${clip.name} targets a real new-model bone`)
  assert.ok(property === 'quaternion' || name === 'mixamorigHips', 'retargeting preserves target limb lengths')
}
const operator = createTacticalOperator(soldier.scene, soldier.animations, gun.scene)
const standing = posedBounds(operator.root)
assert.ok(Math.abs(standing.min.y) < .01 && Math.abs(standing.max.y - 1.8) < .01, 'new operator stands at ground level and human height')
function checkGrip(actor, support = true) {
  actor.root.updateMatrixWorld(true)
  const find = name => actor.root.getObjectByName(name)
  const position = name => find(name).getWorldPosition(new T.Vector3())
  const mount = find('RifleMount')
  const finger = name => mount.worldToLocal(position(name))
  assert.ok(position('mixamorigRightHand').distanceTo(position('TriggerWrist')) < .001, 'right wrist remains seated behind the pistol grip')
  const index = finger('mixamorigRightHandIndex4')
  assert.ok(Math.abs(index.x) < .08 && index.y > -.13 && index.y < .02 && index.z > .12 && index.z < .28, 'index finger reaches the trigger guard instead of hanging below the grip')
  for (const name of ['Middle', 'Ring', 'Pinky', 'Thumb']) {
    const tip = finger(`mixamorigRightHand${name}4`)
    assert.ok(Math.abs(tip.x) < .09 && tip.y > -.22 && tip.y < .06 && tip.z > .25 && tip.z < .43, `${name} closes around the pistol grip`)
  }
  assert.ok(position('StockContact').distanceTo(position('mixamorigRightArm')) < .15, 'stock stays in the shoulder pocket')
  if (support) {
    assert.ok(position('mixamorigLeftHand').distanceTo(position('SupportWrist')) < .015, 'left palm can reach the handguard')
    for (const name of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
      const tip = finger(`mixamorigLeftHand${name}4`)
      assert.ok(Math.abs(tip.x) < .12 && tip.y > .04 && tip.y < .21 && tip.z > -.3 && tip.z < -.02, `${name} wraps over the handguard without sticking up`)
    }
  }
}
checkGrip(operator)
const shoulderPose = operator.root.getObjectByName('mixamorigLeftShoulder').quaternion.clone()
for (let i = 0; i < 120; i++) operator.update(0, false)
assert.ok(shoulderPose.angleTo(operator.root.getObjectByName('mixamorigLeftShoulder').quaternion) < .0001, 'procedural shoulder correction does not accumulate on a static animation frame')
for (const moving of [false, true, false]) {
  for (let i = 0; i < 60; i++) { operator.update(1 / 60, moving); checkGrip(operator) }
  const size = bounds(operator.root)
  const support = operator.root.getObjectByName('SupportWrist').getWorldPosition(new T.Vector3())
  const leftHand = operator.root.getObjectByName('mixamorigLeftHand').getWorldPosition(new T.Vector3())
  assert.ok(support.distanceTo(leftHand) < .025, `left hand stays on foregrip: ${support.distanceTo(leftHand)}`)
  assert.ok(size.y > 1.5 && size.y < 2.3, `human height ${size.y}`)
  assert.ok(size.x < 3 && size.z < 3, 'gun and rig remain near body')
}
assert.equal(operator.hitTargets.length, 2)
const ray = new T.Raycaster(new T.Vector3(0, .8, 3), new T.Vector3(0, 0, -1))
assert.ok(ray.intersectObjects(operator.hitTargets).length > 0, 'hidden hit proxies remain raycastable')
for (const reaction of ['shoot', 'hit', 'reload', 'death']) {
  operator.reset(); operator.react(reaction)
  for (let i = 0; i < 180; i++) { operator.update(1 / 60, false); if (reaction !== 'death') checkGrip(operator, reaction !== 'reload') }
  const size = bounds(operator.root)
  assert.ok(Number.isFinite(size.length()) && size.length() < 5, `${reaction} remains a valid posed rig`)
}
operator.reset(); assert.ok(bounds(operator.root).y > 1.5, 'restart restores standing soldier')
const viewmodel = createTacticalViewmodel(gun.scene)
function materialsByName(root) {
  const materials = new Map()
  root.traverse(o => { if (o.isMesh) for (const material of Array.isArray(o.material) ? o.material : [o.material]) materials.set(material.name, material) })
  return materials
}
const sourceMaterials = materialsByName(soldier.scene), sourceArms = materialsByName(gun.scene)
const bodyMaterials = materialsByName(operator.root), firstPersonMaterials = materialsByName(viewmodel.root)
const sourceColors = new Map([...sourceMaterials, ...sourceArms].map(([name, material]) => [name, material.color.clone()]))
const otherOperator = createTacticalOperator(soldier.scene, soldier.animations, gun.scene, 0)
const otherViewmodel = createTacticalViewmodel(gun.scene, 0)
const otherBodyColor = materialsByName(otherOperator.root).get('Mil_Suit_R5').color.clone()
const otherArmColor = materialsByName(otherViewmodel.root).get('arms').color.clone()
const appearances = []
for (const skin of [0, 1, 2, 0]) {
  operator.setSkin(skin); viewmodel.setSkin(skin)
  const colors = ['Mil_Suit_R5', 'Mil_Suit_R5_Puches', 'Mil_Suit_R5__Plate'].map(name => bodyMaterials.get(name).color.clone())
  colors.push(firstPersonMaterials.get('arms').color.clone()); appearances.push(colors)
  for (const [name, source] of sourceMaterials) {
    assert.ok(source.color.equals(sourceColors.get(name)), 'skin must not mutate the shared soldier asset')
    if (!['Mil_Suit_R5', 'Mil_Suit_R5_Puches', 'Mil_Suit_R5__Plate', 'GreenCap'].includes(name)) assert.ok(bodyMaterials.get(name).color.equals(source.color), `${name} retains its authored color`)
  }
  for (const [name, source] of sourceArms) assert.ok(source.color.equals(sourceColors.get(name)), 'skin must not mutate the shared weapon asset')
  assert.strictEqual(firstPersonMaterials.get('M_M4A1'), sourceArms.get('M_M4A1'), 'weapon material remains unchanged')
  assert.ok(materialsByName(otherOperator.root).get('Mil_Suit_R5').color.equals(otherBodyColor), 'other actors keep their skin')
  assert.ok(materialsByName(otherViewmodel.root).get('arms').color.equals(otherArmColor), 'other viewmodels keep their skin')
}
for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
  for (let part = 0; part < 4; part++) {
    const distance = new T.Vector3(...appearances[a][part].toArray()).distanceTo(new T.Vector3(...appearances[b][part].toArray()))
    assert.ok(distance > .045, `skins ${a}/${b} visibly separate material ${part}: ${distance}`)
  }
}
appearances[0].forEach((color, i) => assert.ok(color.equals(appearances[3][i]), 'returning to a skin must not accumulate tint'))
operator.setSkin(-1); viewmodel.setSkin(-1)
assert.ok(bodyMaterials.get('Mil_Suit_R5').color.equals(appearances[0][0]), 'invalid skin falls back to forest')
assert.ok(firstPersonMaterials.get('arms').color.equals(appearances[0][3]), 'first-person fallback matches preview')
const initialDesert = createTacticalViewmodel(gun.scene, 2)
assert.ok(materialsByName(initialDesert.root).get('arms').color.equals(appearances[2][3]), 'selection before asset loading applies on creation')
let armDisposed = false
firstPersonMaterials.get('arms').addEventListener('dispose', () => { armDisposed = true })
otherOperator.dispose(); otherViewmodel.dispose(); initialDesert.dispose()
for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
  for (let i = 0; i < 120; i++) viewmodel.update(1 / 60, false, 0, 0, false, 0)
  viewmodel.root.updateMatrixWorld(true)
  const shoulder = viewmodel.root.getObjectByName('UpArm_L').getWorldPosition(new T.Vector3())
  const muzzle = viewmodel.root.getObjectByName('MuzzleSocket').getWorldPosition(new T.Vector3())
  assert.ok(shoulder.z > 0, `left shoulder stays behind camera: ${shoulder.z}`)
  assert.ok(muzzle.z < -.1, 'barrel stays in front of camera')
  const camera = new T.PerspectiveCamera(65, aspect, .025, 10)
  const screen = muzzle.clone().project(camera)
  assert.ok(screen.x > 0 && screen.x < .75 && screen.y > -.6 && screen.y < 0, `muzzle stays below/right of reticle at aspect ${aspect}`)
}
for (const moving of [false, true]) {
  viewmodel.update(.016, moving, .05, 1, true, 1)
  const size = bounds(viewmodel.root)
  assert.ok(size.length() < 2 && size.length() > .4, `fitted arms and gun bounds ${size.toArray()}`)
}
// Rotated/translated actors still keep the support hand on the same weapon socket.
operator.root.position.set(4, 2, -6); operator.root.rotation.y = 1.3
for (let i = 0; i < 180; i++) {
  operator.update(1 / 60, i < 90)
  checkGrip(operator)
  const hand = operator.root.getObjectByName('mixamorigLeftHand').getWorldPosition(new T.Vector3())
  const support = operator.root.getObjectByName('SupportWrist').getWorldPosition(new T.Vector3())
  assert.ok(hand.distanceTo(support) < .025, 'support hand survives world transforms and walk blend')
}
for (let remaining = 2.45; remaining > 0; remaining -= 1 / 60) {
  viewmodel.update(1 / 60, false, 0, remaining, false, 2.45 - remaining)
  assert.ok(bounds(viewmodel.root).length() < 2, 'reload keeps arm, hand and magazine in plausible bounds')
  const wrist = viewmodel.root.getObjectByName('FPLeftWristEnd').getWorldPosition(new T.Vector3())
  const hand = viewmodel.root.getObjectByName('Hand_L').getWorldPosition(new T.Vector3())
  assert.ok(wrist.distanceTo(hand) < .015, `reload must not detach wrist at ${remaining}: ${wrist.distanceTo(hand)}`)
  for (const name of ['UpArm_L', 'UpArm_R']) assert.ok(viewmodel.root.getObjectByName(name).getWorldPosition(new T.Vector3()).z > 0, 'reload keeps open shoulder ends behind camera')
}
viewmodel.update(1 / 60, false, 0, 0, false, 3)
assert.ok(Math.abs(viewmodel.root.getObjectByName('Magazine').position.y - gun.scene.getObjectByName('Magazine').position.y) < .0001, 'reload seats magazine')
operator.dispose(); viewmodel.dispose()
assert.ok(armDisposed, 'owned arm material is disposed')
const swat = await load('soldier-swat')
swat.animations = retargetOperatorAnimations(animationSource.scene, swat.scene, animationSource.animations)
const swatOp = createTacticalOperator(swat.scene, swat.animations, gun.scene, 1)
checkGrip(swatOp)
const swatStanding = posedBounds(swatOp.root)
assert.ok(Math.abs(swatStanding.min.y) < .01 && Math.abs(swatStanding.max.y - 1.8) < .01, 'SWAT operator stands at ground level and 1.8m height')
swatOp.dispose()
for (const rifleName of ['ak47', 'scarl']) {
  const rifleAsset = await load(rifleName)
  const rifleVm = createTacticalViewmodel(rifleAsset.scene, 0)
  for (let remaining = 2.45; remaining >= 0; remaining -= .2) {
    rifleVm.update(1 / 60, false, 0, remaining, false, 2.45 - remaining)
    const wrist = rifleVm.root.getObjectByName('FPLeftWristEnd').getWorldPosition(new T.Vector3())
    const hand = rifleVm.root.getObjectByName('Hand_L').getWorldPosition(new T.Vector3())
    assert.ok(wrist.distanceTo(hand) < .015, `${rifleName} reload wrist stays attached`)
    assert.ok(rifleVm.root.getObjectByName('UpArm_L').getWorldPosition(new T.Vector3()).z > 0, `${rifleName} keeps shoulder behind camera`)
  }
  rifleVm.dispose()
}
const { createAnimatedViewmodel } = await import(moduleURL('animated-viewmodel'))
const ak74Anim = await load('ak74m-animated')
const ak74Vm = createAnimatedViewmodel(ak74Anim.scene, ak74Anim.animations, {
  name: 'AK74M', scale: .45, rotY: Math.PI, cameraNode: 'Camera', offset: [.072, .052, -.055], muzzleOffset: [.08, -.03, -.78],
  clips: { idle: 'Rig|AK_Idle', walk: 'Rig|AK_Walk', draw: 'Rig|AK_Draw', shoot: 'Rig|AK_Shot', reload: 'Rig|AK_Reload' }, reloadDuration: 2.55,
})
ak74Vm.draw(); ak74Vm.update(.1, false, 0, 0, false, .1); ak74Vm.eject(); ak74Vm.update(.1, true, .04, 2.0, true, .2); ak74Vm.dispose()
const glockAnim = await load('glock-animated')
const glockVm = createAnimatedViewmodel(glockAnim.scene, glockAnim.animations, {
  name: 'Glock19', scale: 1, rotY: Math.PI, offset: [.045, -1.565, -.065], muzzleOffset: [.09, -.05, -.42],
  clips: { idle: 'Idle', walk: 'Run', draw: 'Take', shoot: 'Shoot', reload: 'Reload' }, reloadDuration: 1.88,
})
glockVm.draw(); glockVm.update(.1, false, 0, 0, false, .1); glockVm.eject(); glockVm.update(.1, true, .03, 1.5, true, .2); glockVm.dispose()
console.log('PASS: tactical assets, SWAT & masked operators, native-animated AK-74M & Glock-19, M4A1/SCAR-L viewmodels, three skins, and fitted grips.')
