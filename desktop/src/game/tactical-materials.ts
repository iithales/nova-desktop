import * as T from 'three'

export type SurfaceKind = 'stone' | 'sand' | 'concrete' | 'wood' | 'metal'

export interface TacticalMaterialLibrary {
  sandstoneWall: T.MeshStandardMaterial
  sandstoneLower: T.MeshStandardMaterial
  sandstoneTrim: T.MeshStandardMaterial
  sandGround: T.MeshStandardMaterial
  concrete: T.MeshStandardMaterial
  concreteDark: T.MeshStandardMaterial
  woodCrate: T.MeshStandardMaterial
  woodPlank: T.MeshStandardMaterial
  metalDoor: T.MeshStandardMaterial
  metalContainerBlue: T.MeshStandardMaterial
  metalContainerRust: T.MeshStandardMaterial
  metalBarrel: T.MeshStandardMaterial
  siteAMarker: T.MeshStandardMaterial
  siteBMarker: T.MeshStandardMaterial
  dispose(): void
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeCanvas(size: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = size; canvas.height = size
  const ctx = canvas.getContext?.('2d')
  if (!ctx || typeof ctx.createImageData !== 'function') return null
  return canvas
}

/** Converts a grayscale height field (0..1) into a tangent-space normal map DataTexture. */
function heightToNormalTexture(height: Float32Array, size: number, strength: number, anisotropy: number): T.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1)
      const l = at(x - 1, y), r = at(x + 1, y)
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1)
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength
      const dz = 1
      const inv = 1 / Math.hypot(dx, dy, dz)
      const i = (y * size + x) * 4
      data[i] = Math.round((-dx * inv * .5 + .5) * 255)
      data[i + 1] = Math.round((-dy * inv * .5 + .5) * 255)
      data[i + 2] = Math.round((dz * inv * .5 + .5) * 255)
      data[i + 3] = 255
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

function heightToRoughnessTexture(values: Float32Array, size: number, anisotropy: number): T.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(values[i]! * 255)))
    const o = i * 4
    data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

/** Tileable multi-octave value noise for realistic surface grain without seams. */
function tileNoiseField(size: number, seed: number, octaves: [number, number][]): Float32Array {
  const out = new Float32Array(size * size)
  const rand = mulberry32(seed)
  let totalAmp = 0
  for (const [freq, amp] of octaves) {
    totalAmp += amp
    const grid = new Float32Array(freq * freq)
    for (let i = 0; i < grid.length; i++) grid[i] = rand()
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * freq, y0 = Math.floor(fy) % freq, y1 = (y0 + 1) % freq, ty = fy - Math.floor(fy)
      const sy = ty * ty * (3 - 2 * ty)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * freq, x0 = Math.floor(fx) % freq, x1 = (x0 + 1) % freq, tx = fx - Math.floor(fx)
        const sx = tx * tx * (3 - 2 * tx)
        const v00 = grid[y0 * freq + x0]!, v10 = grid[y0 * freq + x1]!
        const v01 = grid[y1 * freq + x0]!, v11 = grid[y1 * freq + x1]!
        const top = v00 + (v10 - v00) * sx, bot = v01 + (v11 - v01) * sx
        out[y * size + x]! += (top + (bot - top) * sy) * amp
      }
    }
  }
  if (totalAmp > 0) for (let i = 0; i < out.length; i++) out[i]! /= totalAmp
  return out
}

function createCanvasTexture(canvas: HTMLCanvasElement, anisotropy: number, repeat = true): T.CanvasTexture {
  const tex = new T.CanvasTexture(canvas)
  tex.encoding = T.sRGBEncoding
  tex.anisotropy = anisotropy
  if (repeat) tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

function buildSandstoneSet(size: number, seed: number, baseRgb: [number, number, number], blockGrid: [number, number] | null, anisotropy: number, textures: T.Texture[], surface: SurfaceKind) {
  const canvas = makeCanvas(size)
  if (!canvas) {
    const mat = new T.MeshStandardMaterial({ color: new T.Color(`rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`), roughness: .88, metalness: .02 })
    mat.userData.surface = surface
    return mat
  }
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const noise = tileNoiseField(size, seed, [[4, .45], [10, .3], [24, .18], [64, .12]])
  const fine = tileNoiseField(size, seed + 77, [[32, .5], [96, .5]])
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x
      let h = noise[idx]! * .65 + fine[idx]! * .35
      let tint = (noise[idx]! - .5) * 26 + (fine[idx]! - .5) * 14
      let seam = 0
      if (blockGrid) {
        const [cols, rows] = blockGrid
        const row = Math.floor((y / size) * rows)
        const offset = (row % 2) * .5
        const bx = ((x / size) * cols + offset) % 1
        const by = ((y / size) * rows) % 1
        const edge = Math.min(bx, 1 - bx, by, 1 - by)
        if (edge < .042) {
          seam = 1 - edge / .042
          h -= seam * .45
          tint -= seam * 34
        } else {
          // Subtle block-to-block sandstone variation
          const col = Math.floor(((x / size) * cols + offset) % cols)
          const blockHash = Math.sin(col * 19.3 + row * 47.1 + seed) * 43758.5453
          tint += ((blockHash - Math.floor(blockHash)) - .5) * 16
        }
      }
      height[idx] = Math.max(0, Math.min(1, h))
      rough[idx] = Math.max(.68, Math.min(.96, .84 + (1 - h) * .12 + seam * .08))
      const o = idx * 4
      img.data[o] = Math.max(0, Math.min(255, Math.round(baseRgb[0] + tint)))
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(baseRgb[1] + tint * .93)))
      img.data[o + 2] = Math.max(0, Math.min(255, Math.round(baseRgb[2] + tint * .84)))
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = createCanvasTexture(canvas, anisotropy)
  const normalMap = heightToNormalTexture(height, size, blockGrid ? 2.4 : 1.5, anisotropy)
  const roughnessMap = heightToRoughnessTexture(rough, size, anisotropy)
  textures.push(map, normalMap, roughnessMap)
  const mat = new T.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    normalScale: new T.Vector2(.85, .85),
    roughness: 1, metalness: .02, envMapIntensity: .45,
  })
  mat.userData.surface = surface
  return mat
}

function buildConcreteSet(size: number, seed: number, baseRgb: [number, number, number], slabs: number, anisotropy: number, textures: T.Texture[]) {
  const canvas = makeCanvas(size)
  if (!canvas) {
    const mat = new T.MeshStandardMaterial({ color: new T.Color(`rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`), roughness: .84, metalness: .04 })
    mat.userData.surface = 'concrete'
    return mat
  }
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const noise = tileNoiseField(size, seed, [[4, .4], [12, .3], [32, .2], [96, .15]])
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x
      let h = noise[idx]!
      let tint = (h - .5) * 24
      let joint = 0
      if (slabs > 0) {
        const u = ((x / size) * slabs) % 1
        const v = ((y / size) * slabs) % 1
        const edge = Math.min(u, 1 - u, v, 1 - v)
        if (edge < .024) {
          joint = 1 - edge / .024
          h -= joint * .42
          tint -= joint * 36
        }
      }
      height[idx] = Math.max(0, Math.min(1, h))
      rough[idx] = Math.max(.65, Math.min(.95, .8 + (1 - h) * .12 + joint * .08))
      const o = idx * 4
      img.data[o] = Math.max(0, Math.min(255, Math.round(baseRgb[0] + tint)))
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(baseRgb[1] + tint)))
      img.data[o + 2] = Math.max(0, Math.min(255, Math.round(baseRgb[2] + tint * .98)))
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = createCanvasTexture(canvas, anisotropy)
  const normalMap = heightToNormalTexture(height, size, 1.9, anisotropy)
  const roughnessMap = heightToRoughnessTexture(rough, size, anisotropy)
  textures.push(map, normalMap, roughnessMap)
  const mat = new T.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    normalScale: new T.Vector2(.8, .8),
    roughness: 1, metalness: .04, envMapIntensity: .48,
  })
  mat.userData.surface = 'concrete'
  return mat
}

function buildWoodCrateSet(size: number, seed: number, framed: boolean, anisotropy: number, textures: T.Texture[]) {
  const canvas = makeCanvas(size)
  if (!canvas) {
    const mat = new T.MeshStandardMaterial({ color: 0xa47d4e, roughness: .78, metalness: .04 })
    mat.userData.surface = 'wood'
    return mat
  }
  const ctx = canvas.getContext('2d')!
  const grain = tileNoiseField(size, seed, [[4, .3], [16, .35], [48, .35]])
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  const img = ctx.createImageData(size, size)
  const planks = 6
  for (let y = 0; y < size; y++) {
    const py = ((y / size) * planks) % 1
    const plankIdx = Math.floor((y / size) * planks)
    const plankTone = ((Math.sin(plankIdx * 17.3 + seed) * 43758.5453) % 1) * 18 - 9
    for (let x = 0; x < size; x++) {
      const idx = y * size + x
      const stretch = grain[y * size + Math.floor(x * .25) % size]!
      const seam = py < .04 || py > .96 ? 1 : 0
      const u = x / size, v = y / size
      const isFrame = framed && (u < .11 || u > .89 || v < .11 || v > .89 || Math.abs(u - v) < .065)
      let h = .55 + stretch * .25 - seam * .45 + (isFrame ? .22 : 0)
      const baseR = isFrame ? 156 : 172
      const baseG = isFrame ? 120 : 134
      const baseB = isFrame ? 78 : 88
      const delta = (stretch - .5) * 30 + plankTone - seam * 48
      height[idx] = Math.max(0, Math.min(1, h))
      rough[idx] = isFrame ? .74 : .82
      const o = idx * 4
      img.data[o] = Math.max(0, Math.min(255, Math.round(baseR + delta)))
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(baseG + delta * .85)))
      img.data[o + 2] = Math.max(0, Math.min(255, Math.round(baseB + delta * .7)))
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  if (framed) {
    // Subtle tactical crate stencil & corner bolts
    ctx.strokeStyle = 'rgba(38, 30, 22, 0.35)'
    ctx.lineWidth = Math.max(2, size / 64)
    ctx.strokeRect(size * .11, size * .11, size * .78, size * .78)
    ctx.fillStyle = 'rgba(34, 28, 22, 0.42)'
    ctx.font = `700 ${Math.round(size * .07)}px monospace`
    ctx.fillText('MIL-SPEC 7.62', size * .22, size * .23)
    for (const [bx, by] of [[.055, .055], [.945, .055], [.055, .945], [.945, .945]]) {
      ctx.beginPath()
      ctx.arc(bx! * size, by! * size, size * .018, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const map = createCanvasTexture(canvas, anisotropy)
  const normalMap = heightToNormalTexture(height, size, 2.3, anisotropy)
  const roughnessMap = heightToRoughnessTexture(rough, size, anisotropy)
  textures.push(map, normalMap, roughnessMap)
  const mat = new T.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    normalScale: new T.Vector2(.9, .9),
    roughness: 1, metalness: .04, envMapIntensity: .42,
  })
  mat.userData.surface = 'wood'
  return mat
}

function buildMetalSet(size: number, seed: number, baseRgb: [number, number, number], corrugated: boolean, anisotropy: number, textures: T.Texture[]) {
  const canvas = makeCanvas(size)
  if (!canvas) {
    const mat = new T.MeshStandardMaterial({ color: new T.Color(`rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`), roughness: .48, metalness: .62 })
    mat.userData.surface = 'metal'
    return mat
  }
  const ctx = canvas.getContext('2d')!
  const grime = tileNoiseField(size, seed, [[4, .4], [12, .35], [40, .25]])
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  const img = ctx.createImageData(size, size)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x
      const g = grime[idx]!
      const rib = corrugated ? Math.sin((x / size) * Math.PI * 24) * .35 + .5 : .5
      const panelEdge = (!corrugated && (x < 6 || x > size - 6 || y < 6 || y > size - 6 || Math.abs(y - size / 2) < 3)) ? 1 : 0
      const rustMask = Math.max(0, g - .66) * 2.4
      const h = Math.max(0, Math.min(1, rib * .75 + g * .25 - panelEdge * .35))
      height[idx] = h
      rough[idx] = Math.max(.34, Math.min(.88, .44 + (1 - rib) * .12 + rustMask * .38))
      const shade = (rib - .5) * 28 + (g - .5) * 18 - panelEdge * 34
      const o = idx * 4
      img.data[o] = Math.max(0, Math.min(255, Math.round(baseRgb[0] + shade + rustMask * 44)))
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(baseRgb[1] + shade + rustMask * 10)))
      img.data[o + 2] = Math.max(0, Math.min(255, Math.round(baseRgb[2] + shade - rustMask * 14)))
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = createCanvasTexture(canvas, anisotropy)
  const normalMap = heightToNormalTexture(height, size, corrugated ? 3.2 : 1.8, anisotropy)
  const roughnessMap = heightToRoughnessTexture(rough, size, anisotropy)
  textures.push(map, normalMap, roughnessMap)
  const mat = new T.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    normalScale: new T.Vector2(1.0, 1.0),
    roughness: 1, metalness: .62, envMapIntensity: .85,
  })
  mat.userData.surface = 'metal'
  return mat
}

function buildSiteMarker(label: 'A' | 'B', anisotropy: number, textures: T.Texture[]) {
  const canvas = makeCanvas(256)
  if (!canvas) {
    const mat = new T.MeshStandardMaterial({ color: 0xb03a2e, transparent: true, opacity: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    mat.userData.surface = 'stone'
    return mat
  }
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 256, 256)
  ctx.strokeStyle = 'rgba(176, 48, 36, 0.86)'
  ctx.fillStyle = 'rgba(176, 48, 36, 0.86)'
  ctx.lineWidth = 10
  ctx.strokeRect(24, 24, 208, 208)
  ctx.font = '900 148px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 128, 134)
  ctx.font = '700 22px monospace'
  ctx.fillText('BOMBSITE', 128, 212)
  const map = createCanvasTexture(canvas, anisotropy, false)
  textures.push(map)
  const mat = new T.MeshStandardMaterial({
    map, transparent: true, roughness: .88, metalness: 0,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  })
  mat.userData.surface = 'stone'
  return mat
}

/** Scales BoxGeometry UVs to consistent world-space texel density so textures never stretch. */
export function applyWorldBoxUV(geometry: T.BoxGeometry, width: number, height: number, depth: number, tileMeters = 3.2) {
  const uv = geometry.attributes.uv as T.BufferAttribute
  const norm = geometry.attributes.normal as T.BufferAttribute
  const pos = geometry.attributes.position as T.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i))
    const px = pos.getX(i) + width * .5, py = pos.getY(i) + height * .5, pz = pos.getZ(i) + depth * .5
    if (ny > .5) uv.setXY(i, px / tileMeters, pz / tileMeters)
    else if (nx > .5) uv.setXY(i, pz / tileMeters, py / tileMeters)
    else uv.setXY(i, px / tileMeters, py / tileMeters)
  }
  uv.needsUpdate = true
  return geometry
}

export function createTacticalMaterials(anisotropy = 4): TacticalMaterialLibrary {
  const textures: T.Texture[] = []
  const sandstoneWall = buildSandstoneSet(256, 101, [212, 192, 158], null, anisotropy, textures, 'stone')
  const sandstoneLower = buildSandstoneSet(256, 202, [196, 173, 138], [3, 6], anisotropy, textures, 'stone')
  const sandstoneTrim = buildSandstoneSet(256, 303, [182, 159, 126], [4, 4], anisotropy, textures, 'stone')
  const sandGround = buildSandstoneSet(256, 404, [202, 178, 138], null, anisotropy, textures, 'sand')
  const concrete = buildConcreteSet(256, 505, [158, 156, 148], 2, anisotropy, textures)
  const concreteDark = buildConcreteSet(256, 606, [112, 113, 110], 2, anisotropy, textures)
  const woodCrate = buildWoodCrateSet(256, 707, true, anisotropy, textures)
  const woodPlank = buildWoodCrateSet(256, 808, false, anisotropy, textures)
  const metalDoor = buildMetalSet(256, 909, [86, 101, 82], false, anisotropy, textures)
  const metalContainerBlue = buildMetalSet(256, 1010, [62, 88, 116], true, anisotropy, textures)
  const metalContainerRust = buildMetalSet(256, 1111, [136, 76, 58], true, anisotropy, textures)
  const metalBarrel = buildMetalSet(256, 1212, [74, 84, 72], false, anisotropy, textures)
  const siteAMarker = buildSiteMarker('A', anisotropy, textures)
  const siteBMarker = buildSiteMarker('B', anisotropy, textures)

  const allMaterials = [
    sandstoneWall, sandstoneLower, sandstoneTrim, sandGround, concrete, concreteDark,
    woodCrate, woodPlank, metalDoor, metalContainerBlue, metalContainerRust, metalBarrel,
    siteAMarker, siteBMarker,
  ]

  return {
    sandstoneWall, sandstoneLower, sandstoneTrim, sandGround, concrete, concreteDark,
    woodCrate, woodPlank, metalDoor, metalContainerBlue, metalContainerRust, metalBarrel,
    siteAMarker, siteBMarker,
    dispose() {
      textures.forEach(t => t.dispose())
      allMaterials.forEach(m => m.dispose())
    },
  }
}
