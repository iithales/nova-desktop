// Display colors are sRGB; Three r142 stores material colors in linear space.
export const operatorSkins = [
  { name: '森林游骑兵', clothes: 0x607c46, uniformTint: [1.1, 1.1, 1.1], gearTint: [.8, .8, .8] },
  { name: '午夜特勤', clothes: 0x304a68, uniformTint: [.35, .5, .8], gearTint: [.35, .4, .5] },
  { name: '沙漠先锋', clothes: 0xc4a472, uniformTint: [1.7, 1.45, 1.05], gearTint: [1.3, 1.1, .8] },
] as const

export function operatorSkin(index: number) { return operatorSkins[index] ?? operatorSkins[0] }

/** High-contrast dark tactical opposing-force palette for crisp silhouette readability on sunlit maps. */
export const hostileSkin = {
  uniformTint: [.38, .31, .28] as const,
  gearTint: [.24, .21, .20] as const,
}
