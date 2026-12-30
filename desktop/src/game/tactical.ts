import * as T from 'three'
import { solveArm } from './arm-ik'
import { buildTacticalFPHands } from './fp-hands'
import { reloadPose } from './handling'
import { hostileSkin, operatorSkin } from './skins'
import { createOperatorGrip } from './operator-grip'
import * as SkeletonModule from 'three/examples/jsm/utils/SkeletonUtils.js'
const { clone } = SkeletonModule as unknown as { clone(source: T.Object3D): T.Object3D }

let sharedShadow: { geometry: T.PlaneGeometry; texture: T.DataTexture; material: T.MeshBasicMaterial; refs: number } | undefined
let sharedMuzzleFlash: { frontGeo: T.PlaneGeometry; sideGeo: T.PlaneGeometry; texture: T.DataTexture; material: T.MeshBasicMaterial; refs: number } | undefined

function acquireThirdPersonFlash() {
  if (!sharedMuzzleFlash) {
    const size = 32
    const data = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (x - 15.5) / 15.5, dy = (y - 15.5) / 15.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx)
      const edge = .44 + .28 * Math.pow(Math.cos(a * 4), 8), alpha = Math.max(0, 1 - r / edge)
      const i = (y * size + x) * 4
      data[i] = 255; data[i + 1] = 192 + 63 * alpha; data[i + 2] = 75 + 175 * alpha; data[i + 3] = Math.round(alpha * 255)
    }
    const texture = new T.DataTexture(data, size, size, T.RGBAFormat); texture.needsUpdate = true
    const frontGeo = new T.PlaneGeometry(.28, .28)
    const sideGeo = new T.PlaneGeometry(.34, .14); sideGeo.rotateY(Math.PI / 2)
    const material = new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false })
    sharedMuzzleFlash = { frontGeo, sideGeo, texture, material, refs: 0 }
  }
  sharedMuzzleFlash.refs++
  const group = new T.Group()
  const front = new T.Mesh(sharedMuzzleFlash.frontGeo, sharedMuzzleFlash.material)
  const side = new T.Mesh(sharedMuzzleFlash.sideGeo, sharedMuzzleFlash.material); side.position.z = -.08
  group.add(front, side); group.visible = false
  return { group, front }
}

function releaseThirdPersonFlash() {
  if (!sharedMuzzleFlash) return
  sharedMuzzleFlash.refs--
  if (sharedMuzzleFlash.refs <= 0) {
    sharedMuzzleFlash.frontGeo.dispose()
    sharedMuzzleFlash.sideGeo.dispose()
    sharedMuzzleFlash.texture.dispose()
    sharedMuzzleFlash.material.dispose()
    sharedMuzzleFlash = undefined
  }
}

function acquireContactShadow() {
  if (!sharedShadow) {
    const size = 64
    const data = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x / (size - 1)) * 2 - 1
        const dy = (y / (size - 1)) * 2 - 1
        const r = Math.hypot(dx, dy)
        const falloff = r >= 1 ? 0 : Math.pow(1 - r * r, 2.2)
        const i = (y * size + x) * 4
        data[i] = 12; data[i + 1] = 15; data[i + 2] = 20
        data[i + 3] = Math.round(falloff * 128)
      }
    }
    const texture = new T.DataTexture(data, size, size, T.RGBAFormat)
    texture.needsUpdate = true
    const geometry = new T.PlaneGeometry(.92, .92)
    geometry.rotateX(-Math.PI / 2)
    const material = new T.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })
    sharedShadow = { geometry, texture, material, refs: 0 }
  }
  sharedShadow.refs++
  const mesh = new T.Mesh(sharedShadow.geometry, sharedShadow.material)
  mesh.name = 'OperatorContactShadow'
  mesh.position.y = .015
  mesh.castShadow = false
  mesh.receiveShadow = false
  mesh.renderOrder = 2
  return mesh
}

function releaseContactShadow() {
  if (!sharedShadow) return
  sharedShadow.refs--
  if (sharedShadow.refs <= 0) {
    sharedShadow.geometry.dispose()
    sharedShadow.texture.dispose()
    sharedShadow.material.dispose()
    sharedShadow = undefined
  }
}

// Older Three CPU skinning/raycasting does not normalize interleaved integer weights.
export function prepareTacticalAsset(root: T.Object3D) {
  const visited = new Set<T.BufferGeometry>()
  root.traverse(object => {
    if (!(object instanceof T.Mesh) || visited.has(object.geometry)) return
    visited.add(object.geometry)
    for (const [name, attribute] of Object.entries(object.geometry.attributes) as [string, T.BufferAttribute | T.InterleavedBufferAttribute][]) {
      if (!attribute.normalized || name === 'skinIndex') continue
      const array = attribute.array
      const divisor = array instanceof Uint16Array ? 65535 : array instanceof Uint8Array ? 255 : array instanceof Int16Array ? 32767 : 127
      const data = new Float32Array(attribute.count * attribute.itemSize)
      const getters = ['getX', 'getY', 'getZ', 'getW'] as const
      for (let i = 0; i < attribute.count; i++) for (let k = 0; k < attribute.itemSize; k++) data[i * attribute.itemSize + k] = Math.max(-1, attribute[getters[k]!](i) / divisor)
      object.geometry.setAttribute(name, new T.BufferAttribute(data, attribute.itemSize))
    }
    if (object instanceof T.SkinnedMesh) object.frustumCulled = false
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
      if (mat instanceof T.MeshStandardMaterial && mat.name === 'M_M4A1') {
        mat.roughness = .48
        mat.metalness = .68
        mat.envMapIntensity = .85
      }
    }
  })
}

const OPERATOR_PBR: Record<string, { metalness: number; roughness: number; envMapIntensity: number }> = {
  Mil_Suit_R5: { metalness: .03, roughness: .93, envMapIntensity: .32 },
  Mil_Suit_R5_Puches: { metalness: .05, roughness: .91, envMapIntensity: .34 },
  Mil_Suit_R5__Plate: { metalness: .1, roughness: .84, envMapIntensity: .42 },
  Mil_Suit_R5_Head: { metalness: 0, roughness: .96, envMapIntensity: .22 },
  GreenCap: { metalness: 0, roughness: .94, envMapIntensity: .28 },
  Mil_Suit_Pads__R5: { metalness: .08, roughness: .62, envMapIntensity: .5 },
  VanguardBodyMat: { metalness: .16, roughness: .68, envMapIntensity: .58 },
  Vanguard_VisorMat: { metalness: .28, roughness: .16, envMapIntensity: 1.15 },
}

export function createTacticalOperator(template: T.Group, clips: T.AnimationClip[], weaponTemplate: T.Group, skin = 0) {
  const root = new T.Group(), model = clone(template) as T.Group
  root.name = 'TacticalOperator'; root.add(model)
  const materials = new Map<T.Material, T.MeshStandardMaterial>()
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    // Hide the floating headset and broken-skinned elbow pads that tear through bent sleeves.
    if ((!Array.isArray(object.material) && object.material.name === 'HeadphonesT') || object.name.includes('Pads_Hands')) {
      object.visible = false
    }
    const copied = (Array.isArray(object.material) ? object.material : [object.material]).map(material => {
      if (!materials.has(material)) {
        const cloned = material.clone() as T.MeshStandardMaterial
        const pbr = OPERATOR_PBR[material.name]
        if (pbr) {
          cloned.metalness = pbr.metalness
          cloned.roughness = pbr.roughness
          cloned.envMapIntensity = pbr.envMapIntensity
        }
        materials.set(material, cloned)
      }
      return materials.get(material)!
    })
    object.material = Array.isArray(object.material) ? copied : copied[0]!
    object.castShadow = object.visible
    object.receiveShadow = object.visible
    if (object instanceof T.SkinnedMesh) object.frustumCulled = false
  })
  const mixer = new T.AnimationMixer(root)
  const idle = clips.find(c => c.name === 'aim_idle'), walk = clips.find(c => c.name === 'aim_walk')
  if (!idle || !walk) throw new Error('战术人物缺少持枪动画')
  const actions = [mixer.clipAction(idle), mixer.clipAction(walk)]
  const reactions = new Map<string, T.AnimationAction>()
  for (const name of ['shoot', 'hit', 'reload', 'death']) {
    const clip = clips.find(c => c.name === name)
    if (!clip) throw new Error(`战术人物缺少 ${name} 动作`)
    const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1)
    action.clampWhenFinished = true; reactions.set(name, action)
  }
  let reaction: T.AnimationAction | undefined, reactionTime = 0, dead = false
  actions[0]!.play(); mixer.update(.01); root.updateMatrixWorld(true)
  // Measure the posed skin, not its quantized bind-pose bounds. Normalize the
  // actual visible body to 1.8 m and put the soles on the actor's ground origin.
  const vertex = new T.Vector3()
  function normalizeHeight() {
    root.updateMatrixWorld(true)
    let bottom = Infinity, top = -Infinity
    model.traverseVisible(object => {
      if (!(object instanceof T.Mesh)) return
      for (let i = 0; i < object.geometry.attributes.position!.count; i++) {
        vertex.fromBufferAttribute(object.geometry.attributes.position!, i)
        if (object instanceof T.SkinnedMesh) object.boneTransform(i, vertex)
        vertex.applyMatrix4(object.matrixWorld)
        bottom = Math.min(bottom, vertex.y); top = Math.max(top, vertex.y)
      }
    })
    const scale = 1.8 / (top - bottom)
    model.scale.multiplyScalar(scale); model.position.multiplyScalar(scale); model.position.y -= bottom * scale
    root.updateMatrixWorld(true)
  }
  normalizeHeight()
  const grip = createOperatorGrip(root, weaponTemplate)
  root.traverse(o => { if (o instanceof T.Mesh && o.visible) { o.castShadow = true; o.receiveShadow = true } })
  function fitSupport() { if (!dead) grip.update(reaction === reactions.get('reload')) }
  fitSupport()
  // Re-normalize after upright head/neck posture correction so standing height remains exact 1.8 m.
  normalizeHeight()
  grip.restorePose(); fitSupport()
  const head = root.getObjectByName('mixamorigHead')!
  const hitMaterial = new T.MeshBasicMaterial({ visible: false })
  const bodyGeometry = new T.BoxGeometry(.6, 1.35, .4), headGeometry = new T.SphereGeometry(.16, 10, 8)
  const bodyHit = new T.Mesh(bodyGeometry, hitMaterial); bodyHit.position.set(0, .85, 0); root.add(bodyHit)
  const headHit = new T.Mesh(headGeometry, hitMaterial); headHit.userData.head = true
  headHit.position.copy(head.getWorldPosition(new T.Vector3())).add(new T.Vector3(0, .09, 0)); headHit.updateMatrixWorld(true); head.attach(headHit)
  const contactShadow = acquireContactShadow()
  root.add(contactShadow)
  const muzzleSocket = grip.mount.getObjectByName('MuzzleSocket')
  const muzzleFlash = acquireThirdPersonFlash()
  if (muzzleSocket) muzzleSocket.add(muzzleFlash.group)
  else grip.mount.add(muzzleFlash.group)
  let moving = false, muzzleFlashTimer = 0
  function applyTint(uniformTint: readonly [number, number, number], gearTint: readonly [number, number, number]) {
    for (const [source, material] of materials) {
      material.color.copy((source as T.MeshStandardMaterial).color)
      const tint = ['Mil_Suit_R5', 'GreenCap', 'VanguardBodyMat'].includes(source.name) ? uniformTint
        : ['Mil_Suit_R5_Puches', 'Mil_Suit_R5__Plate'].includes(source.name) ? gearTint : undefined
      if (tint) material.color.multiply(new T.Color().setRGB(tint[0], tint[1], tint[2]))
    }
  }
  function setSkin(index: number) {
    const palette = operatorSkin(index)
    applyTint(palette.uniformTint, palette.gearTint)
  }
  function setHostileStyle() {
    applyTint(hostileSkin.uniformTint, hostileSkin.gearTint)
  }
  setSkin(skin)
  return {
    root, head, hitTargets: [bodyHit, headHit], setSkin, setHostileStyle,
    muzzleWorldPosition(out: T.Vector3) {
      if (muzzleSocket) return muzzleSocket.getWorldPosition(out)
      return root.getWorldPosition(out).add(new T.Vector3(0, 1.45, 0))
    },
    react(name: 'shoot' | 'hit' | 'reload' | 'death') {
      if (dead) return
      dead = name === 'death'
      if (dead) { grip.release(); contactShadow.visible = false; muzzleFlash.group.visible = false; muzzleFlashTimer = 0 }
      if (name === 'shoot') {
        muzzleFlashTimer = .055
        muzzleFlash.group.visible = true
        muzzleFlash.front.rotation.z = Math.random() * Math.PI
        muzzleFlash.group.scale.setScalar(.85 + Math.random() * .45)
      }
      reaction?.fadeOut(.08)
      reaction = reactions.get(name)!
      reaction.reset().setEffectiveWeight(1).fadeIn(.08).play()
      reactionTime = reaction.getClip().duration
      actions.forEach(a => a.fadeOut(.08))
    },
    reset() {
      grip.restorePose()
      mixer.stopAllAction(); reaction = undefined; reactionTime = 0; dead = false; moving = false; contactShadow.visible = true
      muzzleFlashTimer = 0; muzzleFlash.group.visible = false
      actions[0]!.reset().setEffectiveWeight(1).play(); mixer.update(0); fitSupport()
    },
    update(dt: number, walking: boolean) {
      if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt
        if (muzzleFlashTimer <= 0) muzzleFlash.group.visible = false
      }
      if (reaction && !dead) {
        reactionTime -= dt
        if (reactionTime <= .15) {
          reaction.fadeOut(.15); reaction = undefined; moving = walking
          actions[moving ? 1 : 0]!.reset().fadeIn(.15).play()
        }
      }
      if (!reaction && !dead && walking !== moving) { actions[moving ? 1 : 0]!.fadeOut(.18); actions[walking ? 1 : 0]!.reset().fadeIn(.18).play(); moving = walking }
      if (!dead) grip.restorePose()
      mixer.update(dt); fitSupport()
    },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); root.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() }); materials.forEach(m => m.dispose()); hitMaterial.dispose(); bodyGeometry.dispose(); headGeometry.dispose(); releaseContactShadow(); releaseThirdPersonFlash() },
  }
}

export function createTacticalViewmodel(template: T.Group, skin = 0) {
  const root = new T.Group(), rig = clone(template) as T.Group
  root.name = 'M4Viewmodel'; rig.scale.setScalar(.55); root.add(rig)
  const fpHands = buildTacticalFPHands(rig)
  function setSkin(index: number) {
    const palette = operatorSkin(index)
    fpHands.setSleeveColor(palette.clothes)
  }
  setSkin(skin)
  const spareMag = rig.getObjectByName('SpareMagazine')
  if (spareMag) spareMag.visible = false
  // Fold the vertical-foregrip left thumb cleanly down along the handguard rail
  // so it never sticks upright beside the front iron sight.
  root.updateMatrixWorld(true)
  const thumbTargets: [string, string, [number, number, number]][] = [
    ['Bone_L020', 'Bone_L021', [.16, .20, -.96]],
    ['Bone_L021', 'Bone_L022', [.32, .02, -.95]],
    ['Bone_L022', 'Bone_L022_end', [.40, -.18, -.90]],
  ]
  for (const [bName, cName, dirArr] of thumbTargets) {
    const bone = rig.getObjectByName(bName)
    const child = rig.getObjectByName(cName)
    if (!bone || !child || !bone.parent) continue
    const bPos = bone.getWorldPosition(new T.Vector3())
    const cPos = child.getWorldPosition(new T.Vector3())
    const curDir = cPos.sub(bPos).normalize()
    const wantDir = new T.Vector3(...dirArr).normalize()
    const delta = new T.Quaternion().setFromUnitVectors(curDir, wantDir)
    const worldQ = bone.getWorldQuaternion(new T.Quaternion()).premultiply(delta)
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(worldQ)).normalize()
    bone.updateWorldMatrix(false, true)
  }
  const muzzle = rig.getObjectByName('MuzzleSocket') ?? rig.getObjectByName('MuzzleDeviceTip')!
  const magazine = rig.getObjectByName('Magazine')!
  const magazineGrip = rig.getObjectByName('MagazineGripSocket') ?? rig.getObjectByName('MagazineGrip') ?? magazine
  const handle = rig.getObjectByName('ChargingHandle')!
  const magazinePosition = magazine.position.clone(), handlePosition = handle.position.clone()
  const control = rig.getObjectByName('IK_Hand_Cntrl_L')!, upper = rig.getObjectByName('UpArm_L')!, forearm = rig.getObjectByName('Forearm_L')!
  const hand = rig.getObjectByName('Hand_L')!, controlPosition = control.position.clone(), controlRotation = control.quaternion.clone()
  const upperRotation = upper.quaternion.clone(), forearmRotation = forearm.quaternion.clone()
  root.updateMatrixWorld(true)
  // Align rigs whose authored shoulder origin sits forward of the M4A1 standard (e.g. AK-47)
  // so shoulder cuffs stay behind the camera and all rifles share consistent CS framing.
  const initialUpperZ = upper.getWorldPosition(new T.Vector3()).z
  if (initialUpperZ < .20) {
    rig.position.z += (.224 - initialUpperZ)
    root.updateMatrixWorld(true)
  }
  // Capture the artist's authored elbow plane so reload IK enters/exits with zero twist snap.
  const bindUpper = upper.getWorldPosition(new T.Vector3())
  const bindFore = forearm.getWorldPosition(new T.Vector3())
  const bindHand = hand.getWorldPosition(new T.Vector3())
  const bindAxis = bindHand.clone().sub(bindUpper).normalize()
  const bindProj = bindUpper.clone().addScaledVector(bindAxis, bindFore.clone().sub(bindUpper).dot(bindAxis))
  const bindPoleLocal = rig.worldToLocal(bindFore.clone().sub(bindProj).normalize().multiplyScalar(.45).add(bindFore))
  const wrist = new T.Object3D(); wrist.name = 'FPLeftWristEnd'; wrist.position.copy(bindHand); wrist.updateMatrixWorld(true); forearm.attach(wrist)
  const wristTarget = new T.Vector3(), restingWrist = new T.Vector3(), pole = new T.Vector3(), position = new T.Vector3(), target = new T.Vector3()
  const flashGeometry = new T.PlaneGeometry(.12, .12)
  const flashSideGeometry = new T.PlaneGeometry(.16, .06)
  flashSideGeometry.rotateY(Math.PI / 2)
  const pixels = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const dx = (x - 15.5) / 15.5, dy = (y - 15.5) / 15.5, radius = Math.hypot(dx, dy), angle = Math.atan2(dy, dx)
    const edge = .45 + .25 * Math.pow(Math.cos(angle * 4), 8), alpha = Math.max(0, 1 - radius / edge)
    const i = (y * 32 + x) * 4; pixels[i] = 255; pixels[i + 1] = 190 + 65 * alpha; pixels[i + 2] = 80 + 175 * alpha; pixels[i + 3] = Math.round(alpha * 255)
  }
  const flashTexture = new T.DataTexture(pixels, 32, 32); flashTexture.needsUpdate = true
  const flashMaterial = new T.MeshBasicMaterial({ map: flashTexture, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false })
  const flash = new T.Group()
  const flashFront = new T.Mesh(flashGeometry, flashMaterial)
  const flashSide = new T.Mesh(flashSideGeometry, flashMaterial); flashSide.position.z = -.04
  flash.add(flashFront, flashSide); root.add(flash); flash.visible = false
  const flashLight = new T.PointLight(0xffb961, 0, 2.4); root.add(flashLight)
  const port = rig.getObjectByName('EjectionPort') ?? muzzle
  const casingGeometry = new T.CylinderGeometry(.0035, .0035, .019, 6), casingMaterial = new T.MeshStandardMaterial({ color: 0xb3974e, metalness: .75, roughness: .3 })
  const casings = Array.from({ length: 8 }, () => { const mesh = new T.Mesh(casingGeometry, casingMaterial); mesh.visible = false; root.add(mesh); return { mesh, velocity: new T.Vector3(), life: 0 } })
  const smokePixels = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const dx = (x - 15.5) / 15.5, dy = (y - 15.5) / 15.5, r = Math.hypot(dx, dy)
    const a = r >= 1 ? 0 : Math.pow(1 - r, 2.2)
    const i = (y * 32 + x) * 4; smokePixels[i] = 220; smokePixels[i + 1] = 220; smokePixels[i + 2] = 216; smokePixels[i + 3] = Math.round(a * 165)
  }
  const smokeTexture = new T.DataTexture(smokePixels, 32, 32, T.RGBAFormat); smokeTexture.needsUpdate = true
  const smokes = Array.from({ length: 6 }, () => {
    const mat = new T.SpriteMaterial({ map: smokeTexture, transparent: true, opacity: 0, depthWrite: false })
    const sprite = new T.Sprite(mat); sprite.visible = false; root.add(sprite)
    return { sprite, mat, velocity: new T.Vector3(), age: 0, life: .42, active: false }
  })
  let casingIndex = 0, smokeIndex = 0
  let swayX = 0, swayY = 0, movement = 0, landDip = 0, strafeTilt = 0, drawProgress = 1
  // Classic CS canted hip framing: inward yaw pulls UpArm_L safely behind camera while bringing the receiver and gloved grip hands cleanly into view.
  const baseX = .142, baseY = -.136, baseZ = -.192
  const basePitch = .02, baseYaw = .14, baseRoll = -.10
  root.position.set(baseX, baseY, baseZ)
  root.rotation.set(basePitch, baseYaw, baseRoll)
  return {
    root, setSkin,
    draw() { drawProgress = 0 },
    land(strength = 1) { landDip = Math.min(.022, landDip + .016 * strength) },
    eject() {
      const casing = casings[casingIndex++ % casings.length]!
      root.updateWorldMatrix(true, true); port.getWorldPosition(position)
      casing.mesh.position.copy(root.worldToLocal(position)); casing.mesh.visible = true; casing.life = .5
      casing.velocity.set(.8 + Math.random() * .3, .5 + Math.random() * .2, .25)
      const smoke = smokes[smokeIndex++ % smokes.length]!
      muzzle.getWorldPosition(position)
      smoke.sprite.position.copy(root.worldToLocal(position))
      smoke.velocity.set((Math.random() - .5) * .06, .16 + Math.random() * .08, -.08)
      smoke.age = 0; smoke.life = .36 + Math.random() * .16; smoke.active = true; smoke.sprite.visible = true
      smoke.sprite.scale.setScalar(.03); smoke.mat.opacity = .24
    },
    look(x: number, y: number) { swayX = T.MathUtils.clamp(swayX + x * .00009, -.018, .018); swayY = T.MathUtils.clamp(swayY + y * .00007, -.014, .014) },
    reset() { swayX = swayY = movement = landDip = strafeTilt = 0; drawProgress = 1; casings.forEach(c => { c.life = 0; c.mesh.visible = false }); smokes.forEach(s => { s.active = false; s.sprite.visible = false }); root.position.set(baseX, baseY, baseZ); root.rotation.set(basePitch, baseYaw, baseRoll) },
    update(dt: number, moving: boolean, kick: number, reloadRemaining: number, fire: boolean, time: number, strafe = 0) {
      const pose = reloadPose(reloadRemaining)
      drawProgress = Math.min(1, drawProgress + dt / .28)
      const drawEase = Math.pow(1 - drawProgress, 2.4)
      for (const casing of casings) if (casing.life > 0) {
        casing.life -= dt; casing.mesh.visible = casing.life > 0; casing.velocity.y -= 3 * dt
        casing.mesh.position.addScaledVector(casing.velocity, dt); casing.mesh.rotation.x += dt * 19; casing.mesh.rotation.z += dt * 13
      }
      for (const smoke of smokes) if (smoke.active) {
        smoke.age += dt
        if (smoke.age >= smoke.life) { smoke.active = false; smoke.sprite.visible = false; continue }
        const t = smoke.age / smoke.life
        smoke.sprite.position.addScaledVector(smoke.velocity, dt)
        smoke.sprite.scale.setScalar(.03 + t * .11)
        smoke.mat.opacity = .22 * (1 - t) * (1 - t)
      }
      movement += ((moving ? 1 : 0) - movement) * (1 - Math.exp(-10 * dt))
      strafeTilt += (strafe - strafeTilt) * (1 - Math.exp(-9 * dt))
      swayX *= Math.exp(-10 * dt); swayY *= Math.exp(-10 * dt); landDip *= Math.exp(-11 * dt)
      const breathX = Math.sin(time * 1.4) * .0014 * (1 - movement * .6)
      const breathY = Math.sin(time * 2.1) * .0018 * (1 - movement * .6)
      const bobX = Math.sin(time * 9) * .0032 * movement, bobY = Math.cos(time * 18) * .0022 * movement
      target.set(
        baseX + swayX + breathX + bobX - strafeTilt * .008 - pose.lower * .022,
        baseY + swayY + breathY + bobY - landDip - drawEase * .11 + pose.lower * .026,
        baseZ + kick * .95 - pose.lower * .018,
      )
      root.position.lerp(target, 1 - Math.exp(-24 * dt))
      root.rotation.set(
        basePitch + kick * .85 - landDip * 1.4 - drawEase * .32 + swayY * .55 + pose.lower * .1,
        baseYaw - swayX * .95 + pose.lower * .34,
        baseRoll - kick * .28 - strafeTilt * .032 - swayX * .5 + drawEase * .18 + pose.lower * .32,
      )
      magazine.position.copy(magazinePosition); magazine.position.y -= .34 * pose.magazine
      handle.position.copy(handlePosition); handle.position.z += .075 * pose.bolt
      upper.quaternion.copy(upperRotation); forearm.quaternion.copy(forearmRotation)
      control.position.copy(controlPosition); control.quaternion.copy(controlRotation)
      // Keep the artist-authored FPS hand/forearm grip untouched unless actively reloading.
      if (pose.reach > .0001 || pose.bolt > .0001) {
        control.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -.65 * pose.reach - .7 * pose.bolt))
        root.updateMatrixWorld(true)
        control.getWorldPosition(restingWrist)
        magazineGrip.getWorldPosition(wristTarget)
        // Grip the side of the magazine, and keep hand + magazine together during removal/insertion.
        position.set(-.075, -.045, .07).applyQuaternion(rig.getWorldQuaternion(new T.Quaternion())).multiplyScalar(.5)
        wristTarget.add(position); wristTarget.lerpVectors(restingWrist, wristTarget, pose.reach)
        if (pose.bolt > 0) {
          handle.getWorldPosition(position); position.x -= .04
          wristTarget.lerp(position, pose.bolt)
        }
        control.position.copy(control.parent!.worldToLocal(wristTarget.clone()))
        pole.copy(bindPoleLocal); rig.localToWorld(pole)
        solveArm(upper, forearm, wrist, wristTarget, pole)
      }
      root.updateMatrixWorld(true)
      flash.visible = fire; flashLight.intensity = fire ? 3.2 : 0
      if (fire) {
        muzzle.getWorldPosition(position); flash.position.copy(root.worldToLocal(position)); flashLight.position.copy(flash.position)
        flashFront.rotation.z = Math.random() * Math.PI; flash.scale.setScalar(.8 + Math.random() * .5)
      }
    },
    dispose() { rig.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() }); fpHands.dispose(); casingGeometry.dispose(); casingMaterial.dispose(); smokes.forEach(s => s.mat.dispose()); smokeTexture.dispose(); flashTexture.dispose(); flashGeometry.dispose(); flashSideGeometry.dispose(); flashMaterial.dispose() },
  }
}
