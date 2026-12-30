// CS-inspired unscoped primary rifles tuned for this game's metre-based world.
export const M4 = Object.freeze({ magazine: 30, interval: .09, reload: 2.45, fov: 75, speed: 4.3, walkSpeed: 2.05 })

export type WeaponId = 'ak74m' | 'glock' | 'm4a1' | 'scarl'

export interface WeaponProfile {
  id: WeaponId
  slot: number
  name: string
  caliber: string
  asset: string
  animated: boolean
  magazine: number
  reserve: number
  interval: number
  reload: number
  bodyDamage: number
  headDamage: number
  spreadScale: number
  recoilScale: number
}

export const WEAPONS: readonly WeaponProfile[] = [
  { id: 'ak74m', slot: 1, name: 'AK-74M', caliber: '5.45×39', asset: '/vendor/tactical/ak74m-animated.glb', animated: true, magazine: 30, reserve: 120, interval: .10, reload: 2.55, bodyDamage: 38, headDamage: 100, spreadScale: 1.04, recoilScale: 1.15 },
  { id: 'glock', slot: 2, name: 'GLOCK-19', caliber: '9×19mm', asset: '/vendor/tactical/glock-animated.glb', animated: true, magazine: 18, reserve: 90, interval: .16, reload: 1.88, bodyDamage: 28, headDamage: 90, spreadScale: .85, recoilScale: .72 },
  { id: 'm4a1', slot: 3, name: 'M4A1', caliber: '5.56 NATO', asset: '/vendor/tactical/m4a1.glb', animated: false, magazine: 30, reserve: 120, interval: .09, reload: 2.45, bodyDamage: 34, headDamage: 100, spreadScale: 1.0, recoilScale: 1.0 },
  { id: 'scarl', slot: 4, name: 'SCAR-L', caliber: '5.56 NATO', asset: '/vendor/tactical/scarl.glb', animated: false, magazine: 30, reserve: 120, interval: .096, reload: 2.45, bodyDamage: 35, headDamage: 100, spreadScale: .92, recoilScale: .92 },
] as const

export function getWeaponProfile(id: WeaponId): WeaponProfile {
  return WEAPONS.find(w => w.id === id) ?? WEAPONS[0]!
}
export const reloadCues = [{ at: .42, sound: 'reload' }, { at: 1.48, sound: 'reloadEnd' }, { at: 2.02, sound: 'bolt' }] as const
const smooth = (a: number, b: number, t: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x) }
export function reloadPose(remaining: number) {
  if (remaining <= 0) return { lower: 0, reach: 0, magazine: 0, bolt: 0 }
  const t = M4.reload - remaining
  return {
    lower: smooth(0, .32, t) * (1 - smooth(2.15, M4.reload, t)),
    reach: smooth(.12, .4, t) * (1 - smooth(1.58, 1.9, t)),
    magazine: smooth(.43, .8, t) * (1 - smooth(1.12, 1.48, t)),
    bolt: smooth(1.86, 2.02, t) * (1 - smooth(2.02, 2.16, t)),
  }
}
export function rifleSpread(speed: number, grounded: boolean, heat: number) {
  return .0015 + Math.pow(Math.min(1, speed / M4.speed), 2) * .022 + (grounded ? 0 : .055) + Math.min(1, heat / 12) * .007
}
export function recoilImpulse(shot: number) {
  return { pitch: shot < 7 ? .009 + shot * .0011 : .014, yaw: shot < 4 ? 0 : Math.sin((shot - 4) * .52) * .009 }
}
export function createRifleHandling() {
  let heat = 0, quiet = 1, pitch = 0, yaw = 0, kick = 0
  return {
    get heat() { return heat }, get pitch() { return pitch }, get yaw() { return yaw }, get kick() { return kick },
    fire() { const impulse = recoilImpulse(Math.floor(heat)); heat = Math.min(30, heat + 1); quiet = 0; pitch = Math.min(.17, pitch + impulse.pitch); yaw += impulse.yaw; kick = Math.min(.065, kick + .035) },
    update(dt: number) { quiet += dt; kick *= Math.exp(-22 * dt); if (quiet > .14) { heat = Math.max(0, heat - dt * 13); pitch *= Math.exp(-7 * dt); yaw *= Math.exp(-8 * dt) } },
    reset() { heat = pitch = yaw = kick = 0; quiet = 1 },
  }
}
