import type * as T from 'three'

export interface RadarContact {
  x: number
  z: number
  kind: 'ally' | 'enemy'
  alpha: number
  firing?: boolean
}

interface NavCellLike {
  point: T.Vector3
}

/**
 * Counter-Strike style player-centered rotating tactical radar.
 * Pre-renders walkable navigation cells to an offscreen canvas once per map
 * so live rendering stays under ~0.05ms per frame.
 */
export function createTacticalRadar(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  const size = canvas.width
  const half = size * .5
  const radius = half - 4
  const pixelsPerMeter = 3.2

  let mapCanvas: HTMLCanvasElement | null = null
  let mapMinX = -30, mapMinZ = -30, mapScale = 4

  function setWorld(cells: NavCellLike[]) {
    if (typeof document === 'undefined' || !cells.length) { mapCanvas = null; return }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity
    for (const c of cells) {
      if (c.point.x < minX) minX = c.point.x
      if (c.point.x > maxX) maxX = c.point.x
      if (c.point.z < minZ) minZ = c.point.z
      if (c.point.z > maxZ) maxZ = c.point.z
      if (c.point.y < minY) minY = c.point.y
    }
    const pad = 4
    mapMinX = minX - pad; mapMinZ = minZ - pad
    const wMeters = Math.max(8, (maxX - minX) + pad * 2)
    const hMeters = Math.max(8, (maxZ - minZ) + pad * 2)
    mapScale = 4
    const off = document.createElement('canvas')
    off.width = Math.ceil(wMeters * mapScale)
    off.height = Math.ceil(hMeters * mapScale)
    const octx = off.getContext('2d')
    if (!octx) return
    octx.clearRect(0, 0, off.width, off.height)
    const cellPx = Math.max(3, Math.ceil(.92 * mapScale))
    for (const c of cells) {
      const px = (c.point.x - mapMinX) * mapScale
      const pz = (c.point.z - mapMinZ) * mapScale
      const elevated = c.point.y - minY > .85
      octx.fillStyle = elevated ? 'rgba(165, 179, 194, 0.72)' : 'rgba(104, 118, 132, 0.56)'
      octx.fillRect(px - cellPx * .5, pz - cellPx * .5, cellPx, cellPx)
    }
    mapCanvas = off
  }

  function render(playerX: number, playerZ: number, yaw: number, contacts: RadarContact[]) {
    if (!ctx) return
    ctx.clearRect(0, 0, size, size)

    ctx.save()
    // Circular radar mask
    ctx.beginPath()
    ctx.arc(half, half, radius, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(11, 15, 20, 0.84)'
    ctx.fill()
    ctx.clip()

    // Draw pre-baked arena rotated so camera forward (-Z in local yaw=0) points straight UP
    ctx.save()
    ctx.translate(half, half)
    ctx.rotate(yaw)
    if (mapCanvas) {
      const ratio = pixelsPerMeter / mapScale
      const dx = (mapMinX - playerX) * pixelsPerMeter
      const dz = (mapMinZ - playerZ) * pixelsPerMeter
      ctx.drawImage(mapCanvas, dx, dz, mapCanvas.width * ratio, mapCanvas.height * ratio)
    }

    // Contacts (allies & spotted enemies)
    const maxDist = (radius - 6) / pixelsPerMeter
    for (const c of contacts) {
      if (c.alpha <= .02) continue
      let rx = c.x - playerX, rz = c.z - playerZ
      const dist = Math.hypot(rx, rz)
      if (dist > maxDist) { rx = (rx / dist) * maxDist; rz = (rz / dist) * maxDist }
      const cx = rx * pixelsPerMeter, cz = rz * pixelsPerMeter
      ctx.globalAlpha = Math.max(0, Math.min(1, c.alpha))
      if (c.kind === 'enemy') {
        if (c.firing) {
          ctx.beginPath()
          ctx.arc(cx, cz, 7.5, 0, Math.PI * 2)
          ctx.strokeStyle = 'rgba(255, 110, 90, 0.7)'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(cx, cz, 3.6, 0, Math.PI * 2)
        ctx.fillStyle = '#ef4942'
        ctx.fill()
        ctx.strokeStyle = '#120808'
        ctx.lineWidth = 1
        ctx.stroke()
      } else {
        ctx.beginPath()
        ctx.arc(cx, cz, 3.5, 0, Math.PI * 2)
        ctx.fillStyle = '#5eb2f5'
        ctx.fill()
        ctx.strokeStyle = '#091522'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
    ctx.restore()

    // Range rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1
    for (const rMeters of [12, 24]) {
      ctx.beginPath()
      ctx.arc(half, half, rMeters * pixelsPerMeter, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Player view cone (75 deg FOV pointing straight up)
    ctx.beginPath()
    ctx.moveTo(half, half)
    ctx.arc(half, half, 34, -Math.PI / 2 - .64, -Math.PI / 2 + .64)
    ctx.closePath()
    const coneGrad = ctx.createRadialGradient(half, half, 2, half, half, 34)
    coneGrad.addColorStop(0, 'rgba(218, 232, 245, 0.28)')
    coneGrad.addColorStop(1, 'rgba(218, 232, 245, 0.02)')
    ctx.fillStyle = coneGrad
    ctx.fill()

    // Player arrow at center
    ctx.beginPath()
    ctx.moveTo(half, half - 6)
    ctx.lineTo(half + 4.5, half + 4.5)
    ctx.lineTo(half, half + 2)
    ctx.lineTo(half - 4.5, half + 4.5)
    ctx.closePath()
    ctx.fillStyle = '#f2f6fa'
    ctx.fill()
    ctx.strokeStyle = '#0a0e13'
    ctx.lineWidth = 1
    ctx.stroke()

    // North indicator on rim
    const northX = half + Math.sin(yaw) * (radius - 9)
    const northY = half - Math.cos(yaw) * (radius - 9)
    ctx.fillStyle = 'rgba(220, 230, 240, 0.78)'
    ctx.font = '700 9px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('N', northX, northY)

    ctx.restore()

    // Crisp outer tactical ring
    ctx.beginPath()
    ctx.arc(half, half, radius, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  return {
    setWorld,
    render,
    dispose() { mapCanvas = null },
  }
}
