import * as T from 'three'

function createSoftPuffTexture(): T.DataTexture {
  const size = 32
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1
      const dy = (y / (size - 1)) * 2 - 1
      const r = Math.hypot(dx, dy)
      const alpha = r >= 1 ? 0 : Math.pow(1 - r, 1.9)
      const i = (y * size + x) * 4
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255
      data[i + 3] = Math.round(alpha * 220)
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.needsUpdate = true
  return tex
}

interface PuffParticle {
  sprite: T.Sprite
  material: T.SpriteMaterial
  velocity: T.Vector3
  age: number
  life: number
  startScale: number
  endScale: number
  baseOpacity: number
  active: boolean
}

interface SparkParticle {
  mesh: T.Mesh
  material: T.MeshBasicMaterial
  velocity: T.Vector3
  age: number
  life: number
  gravity: number
  active: boolean
}

export function createImpactParticles(scene: T.Scene) {
  const puffTex = createSoftPuffTexture()
  const sparkGeo = new T.BoxGeometry(.016, .016, .048)

  const puffs: PuffParticle[] = Array.from({ length: 44 }, () => {
    const material = new T.SpriteMaterial({
      map: puffTex, transparent: true, depthWrite: false, opacity: 0,
    })
    const sprite = new T.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 4
    scene.add(sprite)
    return { sprite, material, velocity: new T.Vector3(), age: 0, life: .4, startScale: .1, endScale: .4, baseOpacity: .5, active: false }
  })

  const sparks: SparkParticle[] = Array.from({ length: 76 }, () => {
    const material = new T.MeshBasicMaterial({ color: 0xffd27d, transparent: true, opacity: 1, toneMapped: false })
    const mesh = new T.Mesh(sparkGeo, material)
    mesh.visible = false
    mesh.renderOrder = 5
    scene.add(mesh)
    return { mesh, material, velocity: new T.Vector3(), age: 0, life: .25, gravity: 11, active: false }
  })

  let nextPuff = 0, nextSpark = 0
  const tmpDir = new T.Vector3(), tangent = new T.Vector3(), bitangent = new T.Vector3(), upAxis = new T.Vector3(0, 1, 0), altAxis = new T.Vector3(1, 0, 0)

  function makeBasis(normal: T.Vector3) {
    const ref = Math.abs(normal.y) > .9 ? altAxis : upAxis
    tangent.crossVectors(normal, ref).normalize()
    bitangent.crossVectors(normal, tangent).normalize()
  }

  function spawnPuff(pos: T.Vector3, vel: T.Vector3, color: number, startScale: number, endScale: number, life: number, opacity: number) {
    const p = puffs[nextPuff++ % puffs.length]!
    p.sprite.position.copy(pos)
    p.velocity.copy(vel)
    p.material.color.setHex(color)
    p.material.opacity = opacity
    p.baseOpacity = opacity
    p.startScale = startScale
    p.endScale = endScale
    p.sprite.scale.setScalar(startScale)
    p.age = 0
    p.life = life
    p.active = true
    p.sprite.visible = true
  }

  function spawnSpark(pos: T.Vector3, vel: T.Vector3, color: number, life: number, gravity: number, scale = 1) {
    const s = sparks[nextSpark++ % sparks.length]!
    s.mesh.position.copy(pos)
    s.velocity.copy(vel)
    s.material.color.setHex(color)
    s.material.opacity = 1
    s.mesh.scale.setScalar(scale)
    s.age = 0
    s.life = life
    s.gravity = gravity
    s.active = true
    s.mesh.visible = true
  }

  return {
    wallImpact(position: T.Vector3, normal: T.Vector3) {
      makeBasis(normal)
      // 2 sunlit concrete/sand dust puffs
      for (let i = 0; i < 2; i++) {
        const spreadA = (Math.random() - .5) * .6, spreadB = (Math.random() - .5) * .6
        tmpDir.copy(normal).multiplyScalar(.8 + Math.random() * .7).addScaledVector(tangent, spreadA).addScaledVector(bitangent, spreadB)
        tmpDir.y += .35
        spawnPuff(position, tmpDir, i === 0 ? 0xd8cab0 : 0xc5b79c, .1 + i * .04, .42 + Math.random() * .16, .34 + Math.random() * .14, .46)
      }
      // 5 bright ricochet sparks & stone chips
      for (let i = 0; i < 5; i++) {
        const a = (Math.random() - .5) * 1.4, b = (Math.random() - .5) * 1.4
        tmpDir.copy(normal).multiplyScalar(1.8 + Math.random() * 2.8).addScaledVector(tangent, a * 2.4).addScaledVector(bitangent, b * 2.4)
        tmpDir.y += .6
        const isSpark = i < 2
        spawnSpark(position, tmpDir, isSpark ? 0xffd57a : 0x9b8c74, isSpark ? .14 + Math.random() * .08 : .26 + Math.random() * .14, isSpark ? 6 : 12, isSpark ? .85 : 1.1)
      }
    },
    hitImpact(position: T.Vector3, normal: T.Vector3, headshot: boolean) {
      makeBasis(normal)
      const puffCount = headshot ? 3 : 2
      for (let i = 0; i < puffCount; i++) {
        tmpDir.copy(normal).multiplyScalar(.6 + Math.random() * .6).addScaledVector(tangent, (Math.random() - .5) * .8).addScaledVector(bitangent, (Math.random() - .5) * .8)
        spawnPuff(position, tmpDir, headshot ? 0xc82424 : 0x9e1f1f, .09, headshot ? .46 : .34, .28 + Math.random() * .1, headshot ? .68 : .52)
      }
      const sparkCount = headshot ? 7 : 4
      for (let i = 0; i < sparkCount; i++) {
        tmpDir.copy(normal).multiplyScalar(1.4 + Math.random() * 2.6).addScaledVector(tangent, (Math.random() - .5) * 2.8).addScaledVector(bitangent, (Math.random() - .5) * 2.8)
        tmpDir.y += .7
        const color = headshot && i < 3 ? 0xffe28a : 0xb82222
        spawnSpark(position, tmpDir, color, .2 + Math.random() * .12, 10, headshot ? 1.15 : .85)
      }
    },
    update(dt: number) {
      for (const p of puffs) {
        if (!p.active) continue
        p.age += dt
        if (p.age >= p.life) { p.active = false; p.sprite.visible = false; continue }
        const t = p.age / p.life
        p.velocity.multiplyScalar(Math.exp(-4.5 * dt))
        p.velocity.y += .25 * dt
        p.sprite.position.addScaledVector(p.velocity, dt)
        p.sprite.scale.setScalar(p.startScale + (p.endScale - p.startScale) * Math.sqrt(t))
        p.material.opacity = p.baseOpacity * (1 - t) * (1 - t)
      }
      for (const s of sparks) {
        if (!s.active) continue
        s.age += dt
        if (s.age >= s.life) { s.active = false; s.mesh.visible = false; continue }
        const t = s.age / s.life
        s.velocity.y -= s.gravity * dt
        s.mesh.position.addScaledVector(s.velocity, dt)
        s.mesh.rotation.x += dt * 16; s.mesh.rotation.y += dt * 12
        s.material.opacity = 1 - t
      }
    },
    reset() {
      for (const p of puffs) { p.active = false; p.sprite.visible = false }
      for (const s of sparks) { s.active = false; s.mesh.visible = false }
      nextPuff = nextSpark = 0
    },
    dispose() {
      for (const p of puffs) { scene.remove(p.sprite); p.material.dispose() }
      for (const s of sparks) { scene.remove(s.mesh); s.material.dispose() }
      puffTex.dispose()
      sparkGeo.dispose()
    },
  }
}
