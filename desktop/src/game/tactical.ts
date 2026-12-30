import * as T from 'three'
import { solveArm } from './arm-ik'
import { reloadPose } from './handling'
import { operatorSkin } from './skins'
import { createOperatorGrip } from './operator-grip'
import * as SkeletonModule from 'three/examples/jsm/utils/SkeletonUtils.js'
const { clone } = SkeletonModule as unknown as { clone(source: T.Object3D): T.Object3D }

let sharedShadow: { geometry: T.PlaneGeometry; texture: T.DataTexture; material: T.MeshBasicMaterial; refs: number } | undefined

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
  let moving = false
  function setSkin(index: number) {
    const palette = operatorSkin(index)
    for (const [source, material] of materials) {
      material.color.copy((source as T.MeshStandardMaterial).color)
      const tint = ['Mil_Suit_R5', 'GreenCap', 'VanguardBodyMat'].includes(source.name) ? palette.uniformTint
        : ['Mil_Suit_R5_Puches', 'Mil_Suit_R5__Plate'].includes(source.name) ? palette.gearTint : undefined
      if (tint) material.color.multiply(new T.Color().setRGB(tint[0], tint[1], tint[2]))
    }
  }
  setSkin(skin)
  return {
    root, head, hitTargets: [bodyHit, headHit], setSkin,
    react(name: 'shoot' | 'hit' | 'reload' | 'death') {
      if (dead) return
      dead = name === 'death'
      if (dead) { grip.release(); contactShadow.visible = false }
      reaction?.fadeOut(.08)
      reaction = reactions.get(name)!
      reaction.reset().setEffectiveWeight(1).fadeIn(.08).play()
      reactionTime = reaction.getClip().duration
      actions.forEach(a => a.fadeOut(.08))
    },
    reset() {
      grip.restorePose()
      mixer.stopAllAction(); reaction = undefined; reactionTime = 0; dead = false; moving = false; contactShadow.visible = true
      actions[0]!.reset().setEffectiveWeight(1).play(); mixer.update(0); fitSupport()
    },
    update(dt: number, walking: boolean) {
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
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); root.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() }); materials.forEach(m => m.dispose()); hitMaterial.dispose(); bodyGeometry.dispose(); headGeometry.dispose(); releaseContactShadow() },
  }
}

export function createTacticalViewmodel(template: T.Group, skin = 0) {
  const root = new T.Group(), rig = clone(template) as T.Group
  root.name = 'M4Viewmodel'; rig.scale.setScalar(.5); root.add(rig)
  const armMaterials = new Map<T.Material, T.MeshStandardMaterial>()
  rig.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    const copied = (Array.isArray(object.material) ? object.material : [object.material]).map(material => {
      if (material.name !== 'arms') return material
      if (!armMaterials.has(material)) {
        const cloned = material.clone() as T.MeshStandardMaterial
        cloned.metalness = .03
        cloned.roughness = .88
        cloned.envMapIntensity = .35
        armMaterials.set(material, cloned)
      }
      return armMaterials.get(material)!
    })
    object.material = Array.isArray(object.material) ? copied : copied[0]!
  })
  function setSkin(index: number) {
    const palette = operatorSkin(index)
    // Lift the dark authored sleeve/glove texture without blowing out highlights.
    for (const material of armMaterials.values()) material.color.setHex(palette.clothes).convertSRGBToLinear().multiplyScalar(2.35)
  }
  setSkin(skin)
  const spareMag = rig.getObjectByName('SpareMagazine')
  if (spareMag) spareMag.visible = false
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
  if (initialUpperZ < .18) {
    rig.position.z += (.205 - initialUpperZ)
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
  let swayX = 0, swayY = 0, movement = 0, landDip = 0
  const baseX = .116, baseY = -.128, baseZ = -.155
  root.position.set(baseX, baseY, baseZ)
  return {
    root, setSkin,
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
    reset() { swayX = swayY = movement = landDip = 0; casings.forEach(c => { c.life = 0; c.mesh.visible = false }); smokes.forEach(s => { s.active = false; s.sprite.visible = false }); root.position.set(baseX, baseY, baseZ); root.rotation.set(0, 0, 0) },
    update(dt: number, moving: boolean, kick: number, reloadRemaining: number, fire: boolean, time: number) {
      const pose = reloadPose(reloadRemaining)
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
      swayX *= Math.exp(-12 * dt); swayY *= Math.exp(-12 * dt); landDip *= Math.exp(-11 * dt)
      const bobX = Math.sin(time * 9) * .0032 * movement, bobY = Math.cos(time * 18) * .0022 * movement
      target.set(baseX + swayX + bobX - pose.lower * .022, baseY + swayY + bobY - landDip + pose.lower * .026, baseZ + kick * .95 - pose.lower * .045)
      root.position.lerp(target, 1 - Math.exp(-26 * dt))
      root.rotation.set(kick * .85 - landDip * 1.4 + pose.lower * .1, -swayX * .85 + pose.lower * .4, -.025 - kick * .28 + pose.lower * .35)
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
    dispose() { rig.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() }); armMaterials.forEach(material => material.dispose()); casingGeometry.dispose(); casingMaterial.dispose(); smokes.forEach(s => s.mat.dispose()); smokeTexture.dispose(); flashTexture.dispose(); flashGeometry.dispose(); flashSideGeometry.dispose(); flashMaterial.dispose() },
  }
}
