import * as T from 'three'
import * as SkeletonModule from 'three/examples/jsm/utils/SkeletonUtils.js'
const { clone } = SkeletonModule as unknown as { clone(source: T.Object3D): T.Object3D }

export interface AnimatedViewmodelConfig {
  name: string
  scale: number
  /** Local rotation [x, y, z] applied to align the model's authored forward axis to camera -Z. */
  rotY: number
  /** Camera-space placement offset [x, y, z] after optional camera-node alignment. */
  offset: [number, number, number]
  /** Optional node name to align directly to camera origin before applying `offset`. */
  cameraNode?: string
  /** Muzzle position in root-local coordinates for flash & muzzle smoke. */
  muzzleOffset: [number, number, number]
  clips: {
    idle: string
    walk: string
    draw?: string
    shoot: string
    reload: string
  }
  reloadDuration: number
}

export function createAnimatedViewmodel(template: T.Group, animations: T.AnimationClip[], config: AnimatedViewmodelConfig) {
  const root = new T.Group()
  root.name = `AnimatedVM_${config.name}`
  const holder = new T.Group()
  const rig = clone(template) as T.Group
  holder.rotation.y = config.rotY
  holder.scale.setScalar(config.scale)
  holder.add(rig)
  root.add(holder)

  const ownedMaterials: T.Material[] = []
  rig.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
    if (object instanceof T.SkinnedMesh) object.frustumCulled = false
    const list = Array.isArray(object.material) ? object.material : [object.material]
    const cloned = list.map(mat => {
      if (!(mat instanceof T.MeshStandardMaterial)) return mat
      const copy = mat.clone()
      // Calibrate matte human skin/fabric vs crisp metallic receiver/slide specular response.
      const lname = copy.name.toLowerCase()
      if (/hand/.test(lname)) {
        copy.roughness = Math.max(copy.roughness, .68)
        copy.metalness = Math.min(copy.metalness, .04)
        copy.envMapIntensity = .35
      } else if (/arm|shirt|gear/.test(lname)) {
        copy.roughness = Math.max(copy.roughness, .82)
        copy.metalness = Math.min(copy.metalness, .08)
        copy.envMapIntensity = .38
      } else {
        copy.envMapIntensity = .95
        if (copy.normalScale) copy.normalScale.set(1.15, 1.15)
      }
      ownedMaterials.push(copy)
      return copy
    })
    object.material = Array.isArray(object.material) ? cloned : cloned[0]!
  })

  const mixer = new T.AnimationMixer(rig)
  const findClip = (clipName?: string) => (clipName ? animations.find(a => a.name === clipName) : undefined)
  const idleClip = findClip(config.clips.idle) ?? animations[0]
  const walkClip = findClip(config.clips.walk) ?? idleClip
  const drawClip = findClip(config.clips.draw)
  const shootClip = findClip(config.clips.shoot)
  const reloadClip = findClip(config.clips.reload)

  const idleAction = idleClip ? mixer.clipAction(idleClip) : undefined
  const walkAction = walkClip ? mixer.clipAction(walkClip) : undefined
  const drawAction = drawClip ? mixer.clipAction(drawClip).setLoop(T.LoopOnce, 1) : undefined
  const shootAction = shootClip ? mixer.clipAction(shootClip).setLoop(T.LoopOnce, 1) : undefined
  const reloadAction = reloadClip ? mixer.clipAction(reloadClip).setLoop(T.LoopOnce, 1) : undefined

  if (drawAction) drawAction.clampWhenFinished = false
  if (shootAction) shootAction.clampWhenFinished = false
  if (reloadAction) {
    reloadAction.clampWhenFinished = false
    if (reloadClip && reloadClip.duration > .1) {
      reloadAction.timeScale = reloadClip.duration / config.reloadDuration
    }
  }

  // Evaluate idle pose once so cameraNode alignment uses the posed camera reference.
  idleAction?.play()
  mixer.update(.05)
  root.updateMatrixWorld(true)

  if (config.cameraNode) {
    const camNode = rig.getObjectByName(config.cameraNode)
    if (camNode) {
      const camPos = camNode.getWorldPosition(new T.Vector3())
      holder.position.sub(camPos)
    }
  }
  holder.position.add(new T.Vector3(...config.offset))
  root.updateMatrixWorld(true)

  // Muzzle flash & smoke sprites at barrel tip
  const flashGeo = new T.PlaneGeometry(.13, .13)
  const flashSideGeo = new T.PlaneGeometry(.18, .07); flashSideGeo.rotateY(Math.PI / 2)
  const flashPixels = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const dx = (x - 15.5) / 15.5, dy = (y - 15.5) / 15.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx)
    const edge = .45 + .26 * Math.pow(Math.cos(a * 4), 8), alpha = Math.max(0, 1 - r / edge)
    const i = (y * 32 + x) * 4; flashPixels[i] = 255; flashPixels[i + 1] = 192 + 63 * alpha; flashPixels[i + 2] = 75 + 175 * alpha; flashPixels[i + 3] = Math.round(alpha * 255)
  }
  const flashTex = new T.DataTexture(flashPixels, 32, 32, T.RGBAFormat); flashTex.needsUpdate = true
  const flashMat = new T.MeshBasicMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false })
  const flash = new T.Group()
  const flashFront = new T.Mesh(flashGeo, flashMat)
  const flashSide = new T.Mesh(flashSideGeo, flashMat); flashSide.position.z = -.045
  flash.add(flashFront, flashSide)
  flash.position.set(...config.muzzleOffset)
  flash.visible = false
  root.add(flash)
  const flashLight = new T.PointLight(0xffb85c, 0, 2.6)
  flashLight.position.set(...config.muzzleOffset)
  root.add(flashLight)

  const smokePixels = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const dx = (x - 15.5) / 15.5, dy = (y - 15.5) / 15.5, r = Math.hypot(dx, dy)
    const a = r >= 1 ? 0 : Math.pow(1 - r, 2.2)
    const i = (y * 32 + x) * 4; smokePixels[i] = 220; smokePixels[i + 1] = 220; smokePixels[i + 2] = 216; smokePixels[i + 3] = Math.round(a * 160)
  }
  const smokeTex = new T.DataTexture(smokePixels, 32, 32, T.RGBAFormat); smokeTex.needsUpdate = true
  const smokes = Array.from({ length: 6 }, () => {
    const mat = new T.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false })
    const sprite = new T.Sprite(mat); sprite.visible = false; root.add(sprite)
    return { sprite, mat, vel: new T.Vector3(), age: 0, life: .4, active: false }
  })

  let smokeIndex = 0
  let swayX = 0, swayY = 0, landDip = 0, strafeTilt = 0
  let isWalking = false, wasReloading = false, oneShotTimer = 0
  const basePos = new T.Vector3()
  const targetPos = new T.Vector3()

  function playBase(walking: boolean) {
    isWalking = walking
    if (walking && walkAction && walkAction !== idleAction) {
      idleAction?.fadeOut(.14)
      walkAction.reset().setEffectiveWeight(1).fadeIn(.14).play()
    } else if (idleAction) {
      if (walkAction && walkAction !== idleAction) walkAction.fadeOut(.14)
      idleAction.reset().setEffectiveWeight(1).fadeIn(.14).play()
    }
  }

  function triggerOneShot(action: T.AnimationAction | undefined, duration: number) {
    if (!action) return
    idleAction?.fadeOut(.05)
    if (walkAction && walkAction !== idleAction) walkAction.fadeOut(.05)
    drawAction?.stop(); shootAction?.stop(); reloadAction?.stop()
    action.reset().setEffectiveWeight(1).fadeIn(.04).play()
    oneShotTimer = duration
  }

  return {
    root,
    setSkin(_index: number) {
      // Preserve authentic artist-baked Substance Painter hand/weapon textures.
    },
    draw() {
      if (drawAction && drawClip) triggerOneShot(drawAction, drawClip.duration)
    },
    land(strength = 1) { landDip = Math.min(.022, landDip + .015 * strength) },
    eject() {
      if (shootAction && shootClip) triggerOneShot(shootAction, Math.min(shootClip.duration, .26))
      const smoke = smokes[smokeIndex++ % smokes.length]!
      smoke.sprite.position.set(...config.muzzleOffset)
      smoke.vel.set((Math.random() - .5) * .05, .15 + Math.random() * .07, -.06)
      smoke.age = 0; smoke.life = .36 + Math.random() * .14; smoke.active = true; smoke.sprite.visible = true
      smoke.sprite.scale.setScalar(.03); smoke.mat.opacity = .22
    },
    look(x: number, y: number) {
      swayX = T.MathUtils.clamp(swayX + x * .00008, -.016, .016)
      swayY = T.MathUtils.clamp(swayY + y * .00006, -.012, .012)
    },
    reset() {
      swayX = swayY = landDip = strafeTilt = oneShotTimer = 0
      wasReloading = false; isWalking = false
      mixer.stopAllAction()
      idleAction?.reset().setEffectiveWeight(1).play()
      smokes.forEach(s => { s.active = false; s.sprite.visible = false })
      root.position.copy(basePos); root.rotation.set(0, 0, 0)
    },
    update(dt: number, moving: boolean, kick: number, reloadRemaining: number, fire: boolean, time: number, strafe = 0) {
      const reloading = reloadRemaining > 0
      if (reloading && !wasReloading) {
        triggerOneShot(reloadAction, reloadRemaining)
      } else if (!reloading && wasReloading) {
        reloadAction?.fadeOut(.1)
        oneShotTimer = 0
        playBase(moving)
      }
      wasReloading = reloading

      if (oneShotTimer > 0) {
        oneShotTimer -= dt
        if (oneShotTimer <= 0 && !reloading) playBase(moving)
      } else if (!reloading && moving !== isWalking) {
        playBase(moving)
      }

      mixer.update(dt)

      swayX *= Math.exp(-10 * dt); swayY *= Math.exp(-10 * dt); landDip *= Math.exp(-11 * dt)
      strafeTilt += (strafe - strafeTilt) * (1 - Math.exp(-9 * dt))
      // Organic human breathing so even single-frame idle rigs (e.g. Glock-19) stay alive.
      const breathScale = moving ? .35 : 1
      const breathX = Math.sin(time * 1.35) * .0016 * breathScale
      const breathY = (Math.sin(time * 2.15) * .002 + Math.cos(time * .95) * .0009) * breathScale
      const breathPitch = Math.cos(time * 2.15) * .0045 * breathScale
      targetPos.set(swayX + breathX - strafeTilt * .009, swayY + breathY - landDip, kick * .38)
      root.position.lerp(targetPos, 1 - Math.exp(-22 * dt))
      root.rotation.set(
        kick * .3 + breathPitch - landDip * 1.1 + swayY * .65,
        -swayX * 1.05,
        -swayX * .75 - strafeTilt * .034,
      )

      for (const s of smokes) if (s.active) {
        s.age += dt
        if (s.age >= s.life) { s.active = false; s.sprite.visible = false; continue }
        const t = s.age / s.life
        s.sprite.position.addScaledVector(s.vel, dt)
        s.sprite.scale.setScalar(.03 + t * .11)
        s.mat.opacity = .2 * (1 - t) * (1 - t)
      }

      flash.visible = fire; flashLight.intensity = fire ? 3.2 : 0
      if (fire) {
        flashFront.rotation.z = Math.random() * Math.PI
        flash.scale.setScalar(.8 + Math.random() * .45)
      }
      root.updateMatrixWorld(true)
    },
    dispose() {
      mixer.stopAllAction(); mixer.uncacheRoot(rig)
      rig.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() })
      ownedMaterials.forEach(m => m.dispose())
      smokes.forEach(s => s.mat.dispose()); smokeTex.dispose()
      flashGeo.dispose(); flashSideGeo.dispose(); flashTex.dispose(); flashMat.dispose()
    },
  }
}
