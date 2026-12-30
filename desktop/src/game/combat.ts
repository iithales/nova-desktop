import * as T from 'three'
import { CombatAudio } from './audio'
import { M4, WEAPONS, getWeaponProfile, createRifleHandling, rifleSpread, reloadCues, type WeaponId } from './handling'
import { createImpacts } from './impacts'
import { createImpactParticles } from './particles'
import { createTracers } from './tracers'
import { createTacticalRadar, type RadarContact } from './radar'
import { createPostProcess } from './postprocess'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'
import { prepareWorld, type GameWorld } from './world'
import { createTacticalOperator as createOperator, createTacticalViewmodel, prepareTacticalAsset } from './tactical'
import { createAnimatedViewmodel, type AnimatedViewmodelConfig } from './animated-viewmodel'
import { partitionMap } from './map-render'
import { upgradeMapMaterials } from './map-materials'
import { createAtmosphericSky, SKY_PRESETS } from './sky'
import { DEFAULT_MAP_ID, loadMapAsset, type LoadedMap, type MapId } from './maps'
import { retargetOperatorAnimations } from './operator-rig'
type Operator = ReturnType<typeof createOperator>
import { connectPlayers } from './multiplayer'
import { createPlayerController } from './player'
import type { PlayerState } from '../network/protocol'

export interface KillFeedItem {
  id: number
  killer: string
  victim: string
  weapon: string
  headshot: boolean
  ttl: number
  self: boolean
}

export interface CombatState {
  triangles: number; renderScale: number; connection: string; mapTag: string; weaponId: WeaponId; weaponName: string; weaponCaliber: string; loading: boolean; loadError: string; health: number; ammo: number; reserve: number; kills: number; total: number
  seconds: number; active: boolean; started: boolean; result: string
  reloading: boolean; spread: number; reloadProgress: number; hit: number; hurt: number; hurtAngle: number; fps: number; message: string
  killfeed: KillFeedItem[]
}
type Enemy = { name: string; root: T.Group; health: number; cooldown: number; spotted: number; fireFlash: number; operator: Operator; home: T.Vector3; path: T.Vector3[]; pathTimer: number }
export function createCombat(host: HTMLElement, state: CombatState) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  const postProcess = createPostProcess(renderer)
  let postProcessEnabled = true
  const dpr = () => Math.max(1, window.devicePixelRatio || 1)
  const targetPixelRatio = (preset: string) => {
    const ratio = dpr()
    if (preset === 'low') return Math.min(ratio, .9)
    if (preset === 'balanced') return Math.min(ratio, 1.5)
    if (preset === 'high') return Math.min(ratio, 2)
    return Math.min(ratio, 1.25)
  }
  let quality = 'auto', renderScale = targetPixelRatio('auto'), slowSeconds = 0, fastSeconds = 0, backgroundDirty = true, previewElapsed = 0
  renderer.setPixelRatio(renderScale); renderer.outputEncoding = T.sRGBEncoding
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap
  state.renderScale = Math.round(renderScale * 100)
  host.appendChild(renderer.domElement)
  const scene = new T.Scene(); scene.matrixAutoUpdate = false
  const camera = new T.PerspectiveCamera(M4.fov, 1, .05, 320); camera.rotation.order = 'YXZ'; scene.add(camera)
  const hemiLight = new T.HemisphereLight(0x9ec6ef, 0x6e5c46, .52); scene.add(hemiLight)
  const sunOffset = new T.Vector3(36, 52, 26)
  const sun = new T.DirectionalLight(0xfff1d6, 2.35); sun.position.copy(sunOffset); sun.castShadow = true
  const shadowExtent = 34
  sun.shadow.camera.left = -shadowExtent; sun.shadow.camera.right = shadowExtent
  sun.shadow.camera.top = shadowExtent; sun.shadow.camera.bottom = -shadowExtent
  sun.shadow.camera.near = 2; sun.shadow.camera.far = 155
  sun.shadow.bias = -.00045; sun.shadow.normalBias = .032
  scene.add(sun); scene.add(sun.target)
  const configureShadows = (preset: string) => {
    const maxTex = renderer.capabilities.maxTextureSize || 2048
    const size = preset === 'low' ? 1024 : preset === 'high' ? Math.min(4096, maxTex) : 2048
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size)
      sun.shadow.map?.dispose()
      sun.shadow.map = null as unknown as T.WebGLRenderTarget
    }
  }
  configureShadows(quality)
  const updateSunShadowFocus = (focus: T.Vector3) => {
    const texel = (shadowExtent * 2) / Math.max(512, sun.shadow.mapSize.x)
    const sx = Math.round(focus.x / texel) * texel
    const sy = Math.round(focus.y / texel) * texel
    const sz = Math.round(focus.z / texel) * texel
    sun.target.position.set(sx, sy, sz)
    sun.position.set(sx + sunOffset.x, sy + sunOffset.y, sz + sunOffset.z)
    sun.target.updateMatrixWorld()
  }
  const fillBounce = new T.DirectionalLight(0x8bb6e8, .28); fillBounce.position.set(-28, 16, -24); scene.add(fillBounce)
  const worldMuzzleLight = new T.PointLight(0xffb85c, 0, 8); scene.add(worldMuzzleLight)
  const sky = createAtmosphericSky(sun.position, SKY_PRESETS.desert)
  sky.applyPreset(SKY_PRESETS.desert, scene)
  scene.add(sky.mesh)
  const audio = new CombatAudio(), handling = createRifleHandling(), enemies: Enemy[] = []
  const impacts = createImpacts(scene)
  const particles = createImpactParticles(scene)
  const tracers = createTracers(scene)
  let playerShotCount = 0, killFeedSeq = 0
  function pushKill(killer: string, victim: string, headshot: boolean, weaponLabel = activeWeapon().name) {
    state.killfeed.push({ id: ++killFeedSeq, killer, victim, weapon: weaponLabel, headshot, ttl: 5.5, self: killer === 'YOU' || victim === 'YOU' })
    if (state.killfeed.length > 5) state.killfeed.shift()
  }
  type ActiveViewmodel = ReturnType<typeof createTacticalViewmodel> | ReturnType<typeof createAnimatedViewmodel>
  let player: ReturnType<typeof createPlayerController> | undefined, viewmodel: ActiveViewmodel | undefined
  let renderMap: ReturnType<typeof partitionMap> | undefined
  let activeMap: LoadedMap | undefined
  let currentMapId: MapId = DEFAULT_MAP_ID
  let assetsReady = false
  let environment: T.WebGLRenderTarget | undefined
  let world: GameWorld | undefined, previewOperator: Operator | undefined, skinIndex = 0
  let operatorVariant: 'swat' | 'masked' = 'swat'
  let operatorTemplates: Record<'swat' | 'masked', { body: T.Group; clips: T.AnimationClip[] }> | undefined
  let activeWeaponTemplate: T.Group | undefined
  let weaponAssets: Record<WeaponId, { scene: T.Group; animations: T.AnimationClip[] }> | undefined
  let activeWeaponId: WeaponId = 'ak74m'
  const weaponAmmo: Record<WeaponId, { ammo: number; reserve: number }> = {
    ak74m: { ammo: 30, reserve: 120 },
    glock: { ammo: 18, reserve: 90 },
    m4a1: { ammo: 30, reserve: 120 },
    scarl: { ammo: 30, reserve: 120 },
  }
  const ANIMATED_CONFIGS: Partial<Record<WeaponId, AnimatedViewmodelConfig>> = {
    ak74m: {
      name: 'AK74M',
      scale: .45,
      rotY: Math.PI,
      cameraNode: 'Camera',
      offset: [.072, .052, -.055],
      muzzleOffset: [.08, -.03, -.78],
      clips: { idle: 'Rig|AK_Idle', walk: 'Rig|AK_Walk', draw: 'Rig|AK_Draw', shoot: 'Rig|AK_Shot', reload: 'Rig|AK_Reload' },
      reloadDuration: 2.55,
    },
    glock: {
      name: 'Glock19',
      scale: 1,
      rotY: Math.PI,
      offset: [.045, -1.565, -.065],
      muzzleOffset: [.09, -.05, -.42],
      clips: { idle: 'Idle', walk: 'Run', draw: 'Take', shoot: 'Shoot', reload: 'Reload' },
      reloadDuration: 1.88,
    },
  }
  function buildViewmodel(id: WeaponId): ActiveViewmodel {
    const asset = weaponAssets![id]
    const animCfg = ANIMATED_CONFIGS[id]
    if (animCfg) return createAnimatedViewmodel(asset.scene, asset.animations, animCfg)
    return createTacticalViewmodel(asset.scene, skinIndex)
  }
  const activeWeapon = () => getWeaponProfile(activeWeaponId)
  const loadedAssets: T.Object3D[] = []
  let network: ReturnType<typeof connectPlayers> | undefined
  const peers = new Map<string, { operator: Operator; target: PlayerState }>()
  const draco = new DRACOLoader().setDecoderPath("/vendor/wasm/")
  const gltf = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder)
  const weaponScene = new T.Scene(), weaponCamera = new T.PerspectiveCamera(70, 1, .015, 10)
  const weaponHemi = new T.HemisphereLight(0x9ec6ef, 0x6e5c46, .38)
  const weaponLight = new T.DirectionalLight(0xfff1d6, 2.35); weaponLight.position.set(2, 3, 2)
  weaponLight.castShadow = true
  weaponLight.shadow.mapSize.set(1024, 1024)
  weaponLight.shadow.camera.left = -.9; weaponLight.shadow.camera.right = .9
  weaponLight.shadow.camera.top = .9; weaponLight.shadow.camera.bottom = -.9
  weaponLight.shadow.camera.near = .2; weaponLight.shadow.camera.far = 8
  weaponLight.shadow.bias = -.0008; weaponLight.shadow.normalBias = .008
  const weaponRim = new T.DirectionalLight(0x9ec6ef, .22); weaponRim.position.set(-2, 1, -2)
  weaponScene.add(weaponCamera, weaponHemi, weaponLight, weaponLight.target, weaponRim)
  const invCamQuat = new T.Quaternion(), localSunDir = new T.Vector3()
  const sunProbeRay = new T.Ray(), sunDirWorld = new T.Vector3(), muzzleLightForward = new T.Vector3()
  let baseWeaponSunIntensity = 2.35, baseWeaponHemiIntensity = .38, sunVisibility = 1
  let wasGrounded = true
  const previewScene = new T.Scene()
  previewScene.add(new T.HemisphereLight(0xd2e8ff, 0x6c604e, 1.45))
  const rim = new T.DirectionalLight(0xfff0d4, 2.2); rim.position.set(-2, 4, 3); previewScene.add(rim)
  const backRim = new T.DirectionalLight(0x88b4e6, .9); backRim.position.set(2.5, 2.5, -3); previewScene.add(backRim)
  const preview = new T.Group(); preview.position.set(0, -.96, 0); previewScene.add(preview)
  const previewShadowPixels = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const dx = (x / 63) * 2 - 1, dy = (y / 63) * 2 - 1, r = Math.hypot(dx, dy)
    const a = r >= 1 ? 0 : Math.pow(1 - r * r, 2.2)
    const i = (y * 64 + x) * 4; previewShadowPixels[i] = 6; previewShadowPixels[i + 1] = 8; previewShadowPixels[i + 2] = 12; previewShadowPixels[i + 3] = Math.round(a * 175)
  }
  const previewShadowTex = new T.DataTexture(previewShadowPixels, 64, 64, T.RGBAFormat); previewShadowTex.needsUpdate = true
  const previewShadowGeo = new T.PlaneGeometry(1.45, 1.45); previewShadowGeo.rotateX(-Math.PI / 2)
  const previewShadowMat = new T.MeshBasicMaterial({ map: previewShadowTex, transparent: true, depthWrite: false })
  const previewShadowMesh = new T.Mesh(previewShadowGeo, previewShadowMat); previewShadowMesh.position.y = -.955; previewScene.add(previewShadowMesh)
  const previewCamera = new T.PerspectiveCamera(32, 1, .1, 20); previewCamera.position.set(.06, .18, 4.15); previewCamera.lookAt(0, -.04, 0)
  let previewRenderer: T.WebGLRenderer | undefined
  let tacticalRadar: ReturnType<typeof createTacticalRadar> | undefined
  let radarElapsed = 0
  const radarContacts: RadarContact[] = []
  const ray = new T.Raycaster(), keys = new Set<string>(), direction = new T.Vector3()
  let firing = false, yaw = 0, pitch = 0, shotTimer = 0, reloadTimer = 0, flashTimer = 0, stepTimer = 0, shotRoll = 0
  let movementSpeed = 0, reloadCue = 0
  let hurtSource: { x: number; z: number } | null = null
  const previousFeet = new T.Vector3(), listenerForward = new T.Vector3()
  let frame = 0, last = performance.now(), fpsTime = 0, frames = 0, elapsed = 0, disposed = false
  function reset() {
    impacts.reset(); particles.reset(); tracers.reset(); playerShotCount = 0
    state.killfeed.splice(0, state.killfeed.length)
    for (const w of WEAPONS) { weaponAmmo[w.id].ammo = w.magazine; weaponAmmo[w.id].reserve = w.reserve }
    const current = activeWeapon()
    Object.assign(state, { weaponId: current.id, weaponName: current.name, weaponCaliber: current.caliber, health: 100, ammo: current.magazine, reserve: current.reserve, kills: 0, total: 5, seconds: 120, result: '', reloading: false, spread: .0015, reloadProgress: 0, hit: 0, hurt: 0, hurtAngle: 0, message: '清除地图内的 5 名敌人' })
    hurtSource = null
    camera.position.copy(world?.spawn || new T.Vector3()).add(new T.Vector3(0, 1.65, 0)); player?.reset(); yaw = pitch = elapsed = reloadTimer = shotTimer = flashTimer = stepTimer = movementSpeed = shotRoll = 0; firing = false; keys.clear(); direction.set(0, 0, 0); handling.reset(); viewmodel?.reset(); camera.rotation.set(0, 0, 0)
    enemies.forEach((e, i) => { e.health = 100; e.spotted = 0; e.fireFlash = 0; e.operator.reset(); e.root.visible = true; e.root.position.copy(e.home); e.cooldown = 2.5 + i * .3; e.path = []; e.pathTimer = i * .23 })
  }
  function pause() { state.active = false; backgroundDirty = true; firing = false; keys.clear(); direction.set(0, 0, 0); flashTimer = 0; handling.reset(); audio.stop() }
  function finish(message: string) { state.result = message; pause(); document.exitPointerLock(); if (state.health > 0) audio.play('win') }
  async function start() {
    if (disposed || state.loading || state.loadError || !world) return
    const fresh = !state.started || !!state.result
    if (fresh) reset()
    state.started = true
    if (fresh) viewmodel?.draw()
    const sound = audio.unlock().catch(() => { state.message = '音频未能启用，可以静音继续游戏' })
    try { await renderer.domElement.requestPointerLock() } catch { state.message = '鼠标锁定失败，请再次点击开始' }
    await sound
  }
  function switchWeapon(id: WeaponId) {
    if (disposed || id === activeWeaponId || !weaponAssets) return
    weaponAmmo[activeWeaponId].ammo = state.ammo
    weaponAmmo[activeWeaponId].reserve = state.reserve
    activeWeaponId = id
    const profile = activeWeapon()
    state.weaponId = profile.id
    state.weaponName = profile.name
    state.weaponCaliber = profile.caliber
    state.ammo = weaponAmmo[id].ammo
    state.reserve = weaponAmmo[id].reserve
    state.reloading = false; reloadTimer = 0; reloadCue = 0; state.reloadProgress = 0; flashTimer = 0
    handling.reset()
    if (viewmodel) { weaponCamera.remove(viewmodel.root); viewmodel.dispose() }
    viewmodel = buildViewmodel(id)
    viewmodel.draw()
    weaponCamera.add(viewmodel.root)
    state.message = `切换武器 · ${profile.name} (${profile.caliber})`
    backgroundDirty = true
  }
  function reload() {
    const profile = activeWeapon()
    if (!state.active || state.reloading || state.ammo === profile.magazine || state.reserve === 0) return
    state.reloading = true; reloadTimer = profile.reload; reloadCue = 0; state.reloadProgress = 0; flashTimer = 0
  }
  function shoot() {
    if (shotTimer > 0 || state.reloading) return
    const profile = activeWeapon()
    if (state.ammo === 0) { shotTimer = .3; audio.play('empty'); reload(); return }
    state.ammo--; weaponAmmo[activeWeaponId].ammo = state.ammo; shotTimer += profile.interval; flashTimer = .035; shotRoll = (Math.random() > .5 ? 1 : -1) * .0065 * profile.recoilScale; audio.play('shot'); viewmodel?.eject()
    scene.updateMatrixWorld(true)
    const spread = rifleSpread(movementSpeed, !!player?.grounded, handling.heat) * profile.spreadScale
    // Uniform angular disk, independent of aspect ratio and resolution.
    const radius = Math.sqrt(Math.random()) * spread, angle = Math.random() * Math.PI * 2
    const shotDirection = new T.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, -1).normalize().applyQuaternion(camera.quaternion)
    ray.set(camera.position, shotDirection)
    handling.fire()
    const hits = ray.intersectObjects(enemies.filter(e => e.health > 0).flatMap(e => e.operator.hitTargets), true)
    const obstruction = world?.tree.rayIntersect(ray.ray)
    const hit = hits.find(h => !obstruction || h.distance < obstruction.distance), enemyIndex = hit?.object.userData.enemyIndex
    const enemy = typeof enemyIndex === "number" ? enemies[enemyIndex] : undefined
    playerShotCount++
    if (playerShotCount % 2 === 1) {
      const barrelStart = camera.position.clone()
        .addScaledVector(new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), .14)
        .addScaledVector(new T.Vector3(0, -1, 0).applyQuaternion(camera.quaternion), .11)
        .addScaledVector(shotDirection, .65)
      const endPoint = enemy ? hit!.point : obstruction ? obstruction.position : camera.position.clone().addScaledVector(shotDirection, 48)
      tracers.spawn(barrelStart, endPoint)
    }
    if (!enemy && obstruction) {
      impacts.add(obstruction.position, obstruction.normal)
      particles.wallImpact(obstruction.position, obstruction.normal)
    }
    if (enemy) {
      let headObject: T.Object3D | null = hit!.object
      let headshot = false
      while (headObject && headObject !== enemy.root) { if (headObject.userData.head || headObject.name === 'mixamorigHead') headshot = true; headObject = headObject.parent }
      particles.hitImpact(hit!.point, shotDirection.clone().negate(), headshot)
      enemy.health -= headshot ? profile.headDamage : profile.bodyDamage; state.hit = .15; audio.play('hit')
      state.message = headshot ? '爆头命中' : '命中目标'
      enemy.operator.react(enemy.health <= 0 ? 'death' : 'hit')
      if (enemy.health <= 0) {
        state.kills++
        state.message = headshot ? '爆头击杀 +1' : '击杀 +1'
        pushKill('YOU', enemy.name, headshot, profile.name)
        if (state.kills === state.total) finish('行动成功')
      }
    }
  }
  function tick(now: number) {
    if (disposed) return
    frame = requestAnimationFrame(tick)
    const realDt = Math.max(0, (now - last) / 1000), dt = Math.min(realDt, .1); last = now; frames++; fpsTime += realDt
    if (fpsTime >= .5) {
      state.fps = Math.round(frames / fpsTime)
      if (quality === 'auto' && state.active && elapsed > 4) {
        const autoMax = Math.min(dpr(), 1.5)
        slowSeconds = state.fps < 42 ? slowSeconds + fpsTime : 0
        fastSeconds = state.fps >= 56 ? fastSeconds + fpsTime : 0
        if (slowSeconds >= 3 && renderScale > .8) {
          renderScale = Math.max(.8, Math.round((renderScale - .08) * 100) / 100)
          renderer.setPixelRatio(renderScale); slowSeconds = 0; backgroundDirty = true
        } else if (fastSeconds >= 6 && renderScale < autoMax) {
          renderScale = Math.min(autoMax, Math.round((renderScale + .08) * 100) / 100)
          renderer.setPixelRatio(renderScale); fastSeconds = 0; backgroundDirty = true
        }
      }
      state.renderScale = Math.round(renderScale * 100); frames = fpsTime = 0
    }
    if (state.active) {
      elapsed += dt; state.seconds = Math.max(0, Math.ceil(120 - elapsed)); if (!state.seconds) { finish('时间到 · 行动结束'); return }
      shotTimer = Math.max(-dt, shotTimer - dt); flashTimer -= dt; stepTimer -= dt; state.hit = Math.max(0, state.hit - dt); state.hurt = Math.max(0, state.hurt - dt)
      if (state.hurt > 0 && hurtSource) {
        const dx = hurtSource.x - camera.position.x, dz = hurtSource.z - camera.position.z
        const forwardDot = dx * -Math.sin(yaw) + dz * -Math.cos(yaw)
        const rightDot = dx * Math.cos(yaw) + dz * -Math.sin(yaw)
        state.hurtAngle = Math.atan2(rightDot, forwardDot) * 180 / Math.PI
      }
      handling.update(dt)
      shotRoll *= Math.exp(-22 * dt)
      const recoilScale = activeWeapon().recoilScale
      camera.rotation.set(T.MathUtils.clamp(pitch + handling.pitch * recoilScale, -1.48, 1.48), yaw + handling.yaw * recoilScale, shotRoll)
      const dx = Number(keys.has('KeyD')) - Number(keys.has('KeyA')), dz = Number(keys.has('KeyS')) - Number(keys.has('KeyW'))
      direction.set(dx, 0, dz).normalize().applyAxisAngle(new T.Vector3(0, 1, 0), yaw).multiplyScalar(keys.has('ShiftLeft') || keys.has('ShiftRight') ? M4.walkSpeed : M4.speed)
      if (player) {
        previousFeet.copy(player.position)
        camera.position.copy(player.update(dt, direction))
        if (player.grounded && !wasGrounded) viewmodel?.land(1)
        wasGrounded = player.grounded
        const measuredSpeed = Math.hypot(player.position.x - previousFeet.x, player.position.z - previousFeet.z) / Math.max(dt, .001)
        movementSpeed += (measuredSpeed - movementSpeed) * (1 - Math.exp(-18 * dt))
        if (world && player.position.y < world.spawn.y - 30) { player.reset(); state.health = Math.max(0, state.health - 20); if (!state.health) finish('行动失败') }
      }
      camera.getWorldDirection(listenerForward); audio.listener(camera.position, listenerForward)
      if (movementSpeed > .5 && stepTimer <= 0 && player?.grounded) { audio.play('step', undefined, 0, keys.has('ShiftLeft') || keys.has('ShiftRight')); stepTimer = movementSpeed < 2.5 ? .52 : .34 }
      if (state.reloading) {
        const profile = activeWeapon()
        reloadTimer = Math.max(0, reloadTimer - dt)
        const progress = profile.reload - reloadTimer; state.reloadProgress = progress / profile.reload
        while (reloadCue < reloadCues.length && progress >= reloadCues[reloadCue]!.at) audio.play(reloadCues[reloadCue++]!.sound)
        if (reloadTimer <= 0) {
          const count = Math.min(profile.magazine - state.ammo, state.reserve)
          state.ammo += count; state.reserve -= count
          weaponAmmo[activeWeaponId].ammo = state.ammo; weaponAmmo[activeWeaponId].reserve = state.reserve
          state.reloading = false; state.reloadProgress = 0
        }
      }
      if (firing && state.active) shoot()
      else shotTimer = Math.max(0, shotTimer)
      impacts.update(dt); particles.update(dt); tracers.update(dt)
      for (let i = state.killfeed.length - 1; i >= 0; i--) {
        state.killfeed[i]!.ttl -= dt
        if (state.killfeed[i]!.ttl <= 0) state.killfeed.splice(i, 1)
      }
      state.spread = rifleSpread(movementSpeed, !!player?.grounded, handling.heat) * activeWeapon().spreadScale
      camera.rotation.set(T.MathUtils.clamp(pitch + handling.pitch * recoilScale, -1.48, 1.48), yaw + handling.yaw * recoilScale, shotRoll)
      const enemyMuzzle = new T.Vector3()
      for (const enemy of enemies) {
        if (enemy.health <= 0) { enemy.operator.update(dt, false); continue }
        if (!state.active) continue
        const origin = enemy.root.position.clone().add(new T.Vector3(0, 1.5, 0)), target = camera.position.clone().sub(origin), distance = target.length()
        enemy.cooldown -= dt
        ray.set(origin, target.clone().normalize()); const obstruction = world?.tree.rayIntersect(ray.ray)
        const visible = !obstruction || obstruction.distance > distance
        enemy.spotted = visible ? 2.4 : Math.max(0, enemy.spotted - dt)
        enemy.fireFlash = Math.max(0, enemy.fireFlash - dt)
        let moving = false
        let desiredYaw = Math.atan2(target.x, target.z)
        enemy.pathTimer -= dt
        if (distance > 5 || !visible) {
          if (enemy.pathTimer <= 0) { enemy.path = world?.path(enemy.root.position, player?.position || camera.position) || []; enemy.pathTimer = 1.5 }
          const waypoint = enemy.path[0]
          if (waypoint) {
            const delta = waypoint.clone().sub(enemy.root.position)
            if (delta.length() < .2) enemy.path.shift()
            else {
              if (!visible && (delta.x * delta.x + delta.z * delta.z) > .01) desiredYaw = Math.atan2(delta.x, delta.z)
              const next = enemy.root.position.clone().addScaledVector(delta.normalize(), Math.min(dt * 1.7, enemy.root.position.distanceTo(waypoint)))
              const valid = world?.walk(enemy.root.position, next.x, next.z)
              if (valid) { enemy.root.position.copy(valid); moving = true }
            }
          }
        }
        const turnRate = visible ? 12 : 7.5
        const yawDiff = Math.atan2(Math.sin(desiredYaw - enemy.root.rotation.y), Math.cos(desiredYaw - enemy.root.rotation.y))
        enemy.root.rotation.y += yawDiff * (1 - Math.exp(-turnRate * dt))
        enemy.operator.update(dt, moving)
        if (visible && distance < 30 && enemy.cooldown <= 0) {
          enemy.cooldown = 1.1 + Math.random() * .8; enemy.spotted = 3.0; enemy.fireFlash = .45; enemy.operator.react('shoot'); audio.play('enemy', origin, distance)
          const hitPlayer = Math.random() < .65
          enemy.operator.muzzleWorldPosition(enemyMuzzle)
          const tracerEnd = camera.position.clone().add(new T.Vector3((Math.random() - .5) * (hitPlayer ? .25 : 1.1), -.15 + (Math.random() - .5) * .35, (Math.random() - .5) * (hitPlayer ? .25 : 1.1)))
          tracers.spawn(enemyMuzzle, tracerEnd, { enemy: true })
          if (hitPlayer) {
            state.health = Math.max(0, state.health - 9); state.hurt = .65
            hurtSource = { x: enemy.root.position.x, z: enemy.root.position.z }
            if (!state.health) { pushKill(enemy.name, 'YOU', false, 'M4A1'); finish('行动失败') }
          }
        }
      }
      if (state.ammo === 0 && state.reserve === 0 && !state.result) finish('弹药耗尽 · 行动结束')
      viewmodel?.update(dt, movementSpeed > .5 && !!player?.grounded, handling.kick, state.reloading ? reloadTimer : 0, flashTimer > 0, elapsed, dx)
    }
    if (world && state.started) network?.send({ x: (player?.position.x ?? camera.position.x) * 200, y: (player?.position.y ?? camera.position.y - 1.65) * 200, z: (player?.position.z ?? camera.position.z) * 200, rotationX: 0, rotationY: (yaw + Math.PI) * 180 / Math.PI, rotationZ: 0, animation: state.active && direction.lengthSq() > 0 ? 'running' : 'idle' }, now)
    for (const peer of peers.values()) {
      const t = peer.target, root = peer.operator.root
      root.position.lerp(new T.Vector3(t.x / 200, t.y / 200, t.z / 200), 1 - Math.exp(-15 * dt))
      const angle = t.rotationY * Math.PI / 180
      root.rotation.y += Math.atan2(Math.sin(angle - root.rotation.y), Math.cos(angle - root.rotation.y)) * (1 - Math.exp(-15 * dt))
      peer.operator.update(dt, t.animation !== 'idle')
    }
    // Gentle live cinematic camera drift over the sunlit arena while on the title screen.
    let menuAnimate = false
    if (!state.active && !state.started && world) {
      menuAnimate = true
      const t = now * .00018
      const base = world.spawn
      camera.position.set(base.x + Math.sin(t) * 3.8, base.y + 3.1 + Math.cos(t * 1.3) * .25, base.z - 2.2 + Math.cos(t * .7) * 1.8)
      camera.lookAt(base.x + Math.sin(t * .8) * 2.5, base.y + 1.5, base.z - 18)
    }
    // Static map nodes have matrixAutoUpdate disabled; camera and animated actors still need world matrices each frame.
    const shouldRenderScene = state.active || backgroundDirty || menuAnimate
    const shouldRenderWeapon = !!(viewmodel && state.active)
    if (shouldRenderScene || shouldRenderWeapon) {
      if (state.active && world) {
        sunDirWorld.copy(sunOffset).normalize()
        sunProbeRay.set(camera.position, sunDirWorld)
        const sunBlocked = world.tree.rayIntersect(sunProbeRay)
        const targetVis = sunBlocked && sunBlocked.distance < 120 ? .24 : 1
        sunVisibility += (targetVis - sunVisibility) * (1 - Math.exp(-8 * dt))
      }
      if (flashTimer > 0 && state.active) {
        camera.getWorldDirection(muzzleLightForward)
        worldMuzzleLight.position.copy(camera.position).addScaledVector(muzzleLightForward, .65)
        worldMuzzleLight.intensity = 2.6
      } else {
        worldMuzzleLight.intensity = 0
      }
      const drawWorld = () => {
        if (shouldRenderScene) {
          sky.update(camera.position); updateSunShadowFocus(camera.position); scene.updateMatrixWorld()
          renderer.render(scene, camera)
          backgroundDirty = false; state.triangles = renderer.info.render.triangles
        }
        if (shouldRenderWeapon) {
          invCamQuat.copy(camera.quaternion).invert()
          localSunDir.copy(sunOffset).normalize().applyQuaternion(invCamQuat)
          weaponLight.position.copy(localSunDir).multiplyScalar(4)
          weaponLight.intensity = baseWeaponSunIntensity * sunVisibility
          weaponHemi.intensity = baseWeaponHemiIntensity * (1.28 - .28 * sunVisibility)
          weaponRim.position.copy(localSunDir).multiplyScalar(-3).add(new T.Vector3(0, 1.5, 0))
          renderer.autoClear = false; renderer.clearDepth(); renderer.render(weaponScene, weaponCamera); renderer.autoClear = true
        }
      }
      if (postProcessEnabled && quality !== 'low') {
        postProcess.setSize(host.clientWidth, host.clientHeight, renderScale)
        postProcess.render(drawWorld)
      } else {
        drawWorld()
      }
    }
    if (tacticalRadar && state.active) {
      radarElapsed += dt
      if (radarElapsed >= 1 / 30) {
        radarElapsed = 0
        radarContacts.length = 0
        for (const peer of peers.values()) {
          radarContacts.push({ x: peer.operator.root.position.x, z: peer.operator.root.position.z, kind: 'ally', alpha: 1 })
        }
        for (const enemy of enemies) {
          if (enemy.health > 0 && enemy.spotted > 0) {
            radarContacts.push({ x: enemy.root.position.x, z: enemy.root.position.z, kind: 'enemy', alpha: Math.min(1, enemy.spotted / .8), firing: enemy.fireFlash > 0 })
          }
        }
        const px = player?.position.x ?? camera.position.x
        const pz = player?.position.z ?? camera.position.z
        tacticalRadar.render(px, pz, yaw, radarContacts)
      }
    }
    previewElapsed = state.active ? 0 : Math.min(previewElapsed + dt, .1)
    if (previewRenderer && !state.active && previewElapsed >= 1 / 30) {
      previewOperator?.update(previewElapsed, false); previewElapsed = 0
      preview.rotation.y = Math.sin(now * .0003) * .3 - .3
      const canvas = previewRenderer.domElement, w = canvas.clientWidth, h = canvas.clientHeight
      if (w && h) { const size = previewRenderer.getSize(new T.Vector2()); if (size.x !== w || size.y !== h) previewRenderer.setSize(w, h, false); previewCamera.aspect = w / h; previewCamera.updateProjectionMatrix(); previewRenderer.render(previewScene, previewCamera) }
    }
  }
  const resize = () => {
    backgroundDirty = true
    if (quality !== 'auto') renderScale = targetPixelRatio(quality)
    else renderScale = Math.min(renderScale, Math.min(dpr(), 1.5))
    renderer.setPixelRatio(renderScale)
    state.renderScale = Math.round(renderScale * 100)
    camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix()
    weaponCamera.aspect = camera.aspect; weaponCamera.updateProjectionMatrix()
    renderer.setSize(host.clientWidth, host.clientHeight)
    postProcess.setSize(host.clientWidth, host.clientHeight, renderScale)
  }
  const lock = () => {
    if (document.pointerLockElement === renderer.domElement) state.active = true
    else if (state.active) pause()
  }
  const move = (e: MouseEvent) => { if (state.active) { yaw -= e.movementX * .002; pitch = T.MathUtils.clamp(pitch - e.movementY * .002, -1.4, 1.4); viewmodel?.look(e.movementX, e.movementY) } }
  const down = (e: MouseEvent) => { if (!state.active) return; if (e.button === 0) firing = true; if (e.button === 2) state.message = 'M4 无瞄准镜 · 使用准星肩射，停步短点射更精准' }
  const up = (e: MouseEvent) => { if (e.button === 0) firing = false }
  const keydown = (e: KeyboardEvent) => {
    if (!state.active) return
    if (e.code === 'Escape') { pause(); document.exitPointerLock(); return }
    if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'ShiftLeft', 'ShiftRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) e.preventDefault()
    keys.add(e.code); if (e.code === 'KeyR') reload(); if (e.code === 'Space' && !e.repeat) player?.jump()
    if (!e.repeat && e.code === 'Digit1') switchWeapon('ak74m')
    if (!e.repeat && e.code === 'Digit2') switchWeapon('glock')
    if (!e.repeat && e.code === 'Digit3') switchWeapon('m4a1')
    if (!e.repeat && e.code === 'Digit4') switchWeapon('scarl')
  }
  const keyup = (e: KeyboardEvent) => { keys.delete(e.code) }
  const blur = () => { pause(); if (document.pointerLockElement === renderer.domElement) document.exitPointerLock() }
  const context = (e: Event) => e.preventDefault()
  window.addEventListener('resize', resize); window.addEventListener('blur', blur); document.addEventListener('pointerlockchange', lock)
  window.addEventListener('mousemove', move); window.addEventListener('mousedown', down); window.addEventListener('mouseup', up)
  window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup); host.addEventListener('contextmenu', context)
  function unmountWorld() {
    if (world) { scene.remove(world.root); world.tree.dispose(); world = undefined }
    renderMap?.dispose(); renderMap = undefined
    activeMap?.dispose(); activeMap = undefined
  }
  async function mountMap(id: MapId) {
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    const loaded = await loadMapAsset(id, gltf, anisotropy)
    if (disposed) { loaded.dispose(); return }
    unmountWorld()
    activeMap = loaded
    currentMapId = loaded.definition.id
    state.mapTag = loaded.definition.tag
    sunOffset.set(...loaded.definition.sunOffset)
    sun.color.setHex(loaded.definition.sunColor); sun.intensity = loaded.definition.sunIntensity
    hemiLight.color.setHex(loaded.definition.hemiSky); hemiLight.groundColor.setHex(loaded.definition.hemiGround); hemiLight.intensity = loaded.definition.hemiIntensity
    baseWeaponSunIntensity = loaded.definition.sunIntensity * 1.02
    baseWeaponHemiIntensity = Math.max(.34, loaded.definition.hemiIntensity * .72)
    weaponLight.color.setHex(loaded.definition.sunColor); weaponLight.intensity = baseWeaponSunIntensity
    weaponHemi.color.setHex(loaded.definition.hemiSky); weaponHemi.groundColor.setHex(loaded.definition.hemiGround); weaponHemi.intensity = baseWeaponHemiIntensity
    sunVisibility = 1
    sky.setSunDirection(sunOffset); sky.applyPreset(loaded.definition.sky, scene)
    world = prepareWorld(loaded.scene, loaded.prepareOptions)
    upgradeMapMaterials(world.root, anisotropy)
    world.root.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      const firstMat = Array.isArray(object.material) ? object.material[0] : object.material
      const isTransparent = !!(firstMat && firstMat.transparent && firstMat.opacity < .5)
      object.receiveShadow = true
      object.castShadow = !object.userData.noShadowCast && !isTransparent
    })
    scene.add(world.root); player = createPlayerController(world); renderMap = partitionMap(world.root)
    tacticalRadar?.setWorld(world.cells)
    // The map never moves: stop rebuilding its hierarchy's world matrices every frame.
    world.root.traverse(object => { object.matrixAutoUpdate = false })
    enemies.forEach((enemy, index) => {
      const nextHome = world!.enemySpawns[index] ?? world!.enemySpawns[0]!
      enemy.home.copy(nextHome); enemy.root.position.copy(nextHome)
    })
    state.started = false
    reset()
    backgroundDirty = true
  }
  async function switchMap(id: MapId) {
    if (disposed || state.loading || !assetsReady || id === currentMapId) return
    pause()
    state.loading = true; state.loadError = ''
    try { await mountMap(id) }
    catch (error) { if (!disposed) state.loadError = `地图切换失败：${error instanceof Error ? error.message : String(error)}` }
    finally { state.loading = false }
  }
  async function load() {
    state.loading = true; state.loadError = ''
    try {
      // allSettled keeps fulfilled assets available for cleanup if another load fails.
      const results = await Promise.allSettled([
        gltf.loadAsync('/vendor/tactical/ak74m-animated.glb'),
        gltf.loadAsync('/vendor/tactical/glock-animated.glb'),
        gltf.loadAsync('/vendor/tactical/m4a1.glb'),
        gltf.loadAsync('/vendor/tactical/scarl.glb'),
        gltf.loadAsync('/vendor/tactical/soldier-swat.glb'),
        gltf.loadAsync('/vendor/tactical/soldier-tactical.glb'),
        gltf.loadAsync('/vendor/tactical/soldier-animations.glb'),
      ])
      for (const result of results) if (result.status === 'fulfilled') loadedAssets.push('scene' in result.value ? result.value.scene : result.value)
      if (disposed) { disposeAssets(); return }
      const failure = results.find(r => r.status === 'rejected')
      if (failure?.status === 'rejected') throw failure.reason
      const [ak74Result, glockResult, m4Result, scarResult, swatResult, maskedResult, animationResult] = results
      if (ak74Result.status !== 'fulfilled' || glockResult.status !== 'fulfilled' || m4Result.status !== 'fulfilled' || scarResult.status !== 'fulfilled' || swatResult.status !== 'fulfilled' || maskedResult.status !== 'fulfilled' || animationResult.status !== 'fulfilled') return
      const ak74Asset = ak74Result.value, glockAsset = glockResult.value, m4Asset = m4Result.value, scarAsset = scarResult.value
      const swatBody = swatResult.value.scene, maskedBody = maskedResult.value.scene
      prepareTacticalAsset(swatBody); prepareTacticalAsset(maskedBody)
      prepareTacticalAsset(ak74Asset.scene); prepareTacticalAsset(glockAsset.scene); prepareTacticalAsset(m4Asset.scene); prepareTacticalAsset(scarAsset.scene)
      const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
      for (const asset of [swatBody, maskedBody, ak74Asset.scene, glockAsset.scene, m4Asset.scene, scarAsset.scene]) asset.traverse(object => { if (object instanceof T.Mesh) for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        for (const value of Object.values(material)) if (value instanceof T.Texture) { value.anisotropy = anisotropy; value.needsUpdate = true }
      } })
      operatorTemplates = {
        swat: { body: swatBody, clips: retargetOperatorAnimations(animationResult.value.scene, swatBody, animationResult.value.animations) },
        masked: { body: maskedBody, clips: retargetOperatorAnimations(animationResult.value.scene, maskedBody, animationResult.value.animations) },
      }
      weaponAssets = {
        ak74m: { scene: ak74Asset.scene, animations: ak74Asset.animations },
        glock: { scene: glockAsset.scene, animations: glockAsset.animations },
        m4a1: { scene: m4Asset.scene, animations: m4Asset.animations },
        scarl: { scene: scarAsset.scene, animations: scarAsset.animations },
      }
      activeWeaponTemplate = m4Asset.scene
      const currentTemplate = () => operatorTemplates![operatorVariant]
      await mountMap(currentMapId)
      if (disposed || !world) return
      for (const [index, position] of world.enemySpawns.entries()) {
        const tpl = currentTemplate()
        const operator = createOperator(tpl.body, tpl.clips, activeWeaponTemplate, 2)
        operator.setHostileStyle()
        operator.root.position.copy(position); operator.root.traverse(o => { o.userData.enemyIndex = index }); scene.add(operator.root)
        enemies.push({ name: `BOT 0${index + 1}`, root: operator.root, operator, home: position.clone(), health: 100, cooldown: 2.5, spotted: 0, fireFlash: 0, path: [], pathTimer: 0 })
      }
      {
        const tpl = currentTemplate()
        previewOperator = createOperator(tpl.body, tpl.clips, activeWeaponTemplate, skinIndex); preview.add(previewOperator.root)
      }
      viewmodel = buildViewmodel(activeWeaponId); weaponCamera.add(viewmodel.root)
      const hdr = await new RGBELoader().loadAsync('/env.hdr')
      if (disposed) { hdr.dispose(); return }
      const pmrem = new T.PMREMGenerator(renderer)
      pmrem.compileEquirectangularShader()
      environment = pmrem.fromEquirectangular(hdr)
      hdr.dispose(); pmrem.dispose()
      scene.environment = environment.texture
      weaponScene.environment = environment.texture
      previewScene.environment = environment.texture
      assetsReady = true
      reset(); backgroundDirty = true
      network = connectPlayers((players, self) => {
        for (const [id, peer] of peers) if (!players[id]) { scene.remove(peer.operator.root); peer.operator.dispose(); peers.delete(id) }
        for (const [id, player] of Object.entries(players)) {
          if (id === self || !player) continue
          let peer = peers.get(id)
          if (!peer) {
            const tpl = currentTemplate()
            const operator = createOperator(tpl.body, tpl.clips, activeWeaponTemplate!, 1)
            operator.root.position.set(player.x / 200, player.y / 200, player.z / 200); scene.add(operator.root)
            peer = { operator, target: player }; peers.set(id, peer)
          }
          peer.target = player
        }
      }, status => state.connection = status)
    } catch (error) { if (!disposed) state.loadError = `地图或人物加载失败：${error instanceof Error ? error.message : String(error)}` }
    finally { state.loading = false }
  }
  function disposeAssets() {
    const geometries = new Set<T.BufferGeometry>(), mats = new Set<T.Material>(), textures = new Set<T.Texture>()
    loadedAssets.forEach(root => root.traverse(o => { if (o instanceof T.Mesh) { geometries.add(o.geometry); for (const mat of Array.isArray(o.material) ? o.material : [o.material]) { mats.add(mat); for (const value of Object.values(mat)) if (value instanceof T.Texture) textures.add(value) } } }))
    textures.forEach(t => t.dispose()); mats.forEach(m => m.dispose()); geometries.forEach(g => g.dispose()); loadedAssets.length = 0
  }
  reset(); resize(); frame = requestAnimationFrame(tick); void load()
  return {
    start,
    map: switchMap,
    weapon: switchWeapon,
    reconnect() { network?.reconnect() },
    quality(value: string) {
      quality = value; slowSeconds = fastSeconds = 0
      renderScale = targetPixelRatio(value)
      renderer.setPixelRatio(renderScale)
      postProcess.setSize(host.clientWidth, host.clientHeight, renderScale)
      configureShadows(value)
      state.renderScale = Math.round(renderScale * 100)
      backgroundDirty = true
    },
    postProcess(enabled: boolean) { postProcessEnabled = enabled; backgroundDirty = true },
    preview(element: HTMLElement) {
      previewRenderer = new T.WebGLRenderer({ antialias: true, alpha: true })
      previewRenderer.setClearColor(0x000000, 0)
      previewRenderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
      previewRenderer.outputEncoding = T.sRGBEncoding
      previewRenderer.toneMapping = T.ACESFilmicToneMapping
      previewRenderer.toneMappingExposure = 1.05
      previewRenderer.domElement.style.cssText = 'width:100%;height:100%;display:block'
      element.appendChild(previewRenderer.domElement)
    },
    radar(canvas: HTMLCanvasElement) { tacticalRadar?.dispose(); tacticalRadar = createTacticalRadar(canvas); if (world) tacticalRadar.setWorld(world.cells) },
    skin(index: number) { skinIndex = index; previewOperator?.setSkin(index); viewmodel?.setSkin(index) },
    operatorModel(variant: 'swat' | 'masked') {
      if (disposed || !operatorTemplates || !activeWeaponTemplate || operatorVariant === variant) return
      operatorVariant = variant
      const tpl = operatorTemplates[variant]
      if (previewOperator) { preview.remove(previewOperator.root); previewOperator.dispose() }
      previewOperator = createOperator(tpl.body, tpl.clips, activeWeaponTemplate, skinIndex)
      preview.add(previewOperator.root)
      enemies.forEach((enemy, index) => {
        const pos = enemy.root.position.clone(), rotY = enemy.root.rotation.y, alive = enemy.health > 0
        scene.remove(enemy.root); enemy.operator.dispose()
        const nextOp = createOperator(tpl.body, tpl.clips, activeWeaponTemplate!, 2)
        nextOp.setHostileStyle()
        nextOp.root.position.copy(pos); nextOp.root.rotation.y = rotY
        nextOp.root.traverse(o => { o.userData.enemyIndex = index })
        if (!alive) nextOp.react('death')
        scene.add(nextOp.root)
        enemy.root = nextOp.root; enemy.operator = nextOp
      })
      for (const peer of peers.values()) {
        const pos = peer.operator.root.position.clone(), rotY = peer.operator.root.rotation.y
        scene.remove(peer.operator.root); peer.operator.dispose()
        const nextOp = createOperator(tpl.body, tpl.clips, activeWeaponTemplate!, 1)
        nextOp.root.position.copy(pos); nextOp.root.rotation.y = rotY
        scene.add(nextOp.root)
        peer.operator = nextOp
      }
      backgroundDirty = true
    },
    mute(value: boolean) { audio.muted = value },
    dispose() {
      disposed = true; network?.dispose(); blur(); cancelAnimationFrame(frame); audio.dispose(); impacts.dispose(); particles.dispose(); tracers.dispose()
      window.removeEventListener('resize', resize); window.removeEventListener('blur', blur); document.removeEventListener('pointerlockchange', lock)
      window.removeEventListener('mousemove', move); window.removeEventListener('mousedown', down); window.removeEventListener('mouseup', up)
      window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); host.removeEventListener('contextmenu', context)
      previewRenderer?.dispose(); previewRenderer?.domElement.remove(); previewShadowGeo.dispose(); previewShadowMat.dispose(); previewShadowTex.dispose(); tacticalRadar?.dispose(); postProcess.dispose(); enemies.forEach(e => e.operator.dispose()); previewOperator?.dispose(); unmountWorld(); draco.dispose(); sky.dispose(); environment?.dispose(); disposeAssets(); viewmodel?.dispose(); renderer.dispose(); renderer.domElement.remove()
    },
  }
}
