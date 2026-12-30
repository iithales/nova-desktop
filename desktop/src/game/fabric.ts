import * as T from 'three'

export function fabricTextures(colors: string[]) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  let seed = 83
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  ctx.fillStyle = colors[0]!; ctx.fillRect(0, 0, 512, 512)
  // Overlapping irregular patches, rather than square pixels painted on the whole body.
  for (let i = 0; i < 100; i++) {
    const x = random() * 512, y = random() * 512, radius = 10 + random() * 42
    ctx.fillStyle = colors[1 + i % 3]!
    ctx.beginPath()
    for (let n = 0; n <= 10; n++) {
      const angle = n * Math.PI / 5, r = radius * (.6 + random() * .6)
      const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r
      if (n === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
    }
    ctx.closePath(); ctx.fill()
  }
  // Fine woven threads add close-up fabric texture without more mesh triangles.
  ctx.fillStyle = '#ffffff0a'
  for (let y = 0; y < 512; y += 4) ctx.fillRect(0, y, 512, 1)
  ctx.fillStyle = '#00000012'
  for (let x = 0; x < 512; x += 4) ctx.fillRect(x, 0, 1, 512)
  const map = new T.CanvasTexture(canvas); map.encoding = T.sRGBEncoding
  map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(2, 2); map.anisotropy = 4
  return map
}
