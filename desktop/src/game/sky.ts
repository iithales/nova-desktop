import * as T from 'three'

export interface SkyPreset {
  zenith: string
  horizon: string
  ground: string
  sunColor: string
  fogColor: string
  fogNear: number
  fogFar: number
  hazeStrength: number
}

export const SKY_PRESETS: Record<'desert' | 'industrial', SkyPreset> = {
  desert: {
    zenith: '#2560a3',
    horizon: '#d8cfb8',
    ground: '#9d8a70',
    sunColor: '#fff4d6',
    fogColor: '#d4cbb6',
    fogNear: 58,
    fogFar: 210,
    hazeStrength: .34,
  },
  industrial: {
    zenith: '#3a5d82',
    horizon: '#bcc8d0',
    ground: '#5d656a',
    sunColor: '#ffecd0',
    fogColor: '#b5c1c9',
    fogNear: 52,
    fogFar: 195,
    hazeStrength: .4,
  },
}

const VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uHazeStrength;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    // Sky vertical gradient: bright dusty horizon to crisp zenith
    float upper = clamp(y, 0.0, 1.0);
    float skyCurve = pow(upper, 0.55);
    vec3 sky = mix(uHorizonColor, uZenithColor, skyCurve);

    // Subtle ground hemisphere blend below horizon
    float lower = clamp(-y * 3.5, 0.0, 1.0);
    sky = mix(sky, uGroundColor, lower);

    // Soft atmospheric horizon band
    float horizonBand = exp(-abs(y) * 9.5) * uHazeStrength;
    sky = mix(sky, uHorizonColor * 1.06, horizonBand);

    // Subtle high-altitude wispy clouds
    if (y > 0.04) {
      vec2 cloudUv = dir.xz / (y + 0.22) * 1.65;
      float c = noise(cloudUv) * 0.65 + noise(cloudUv * 2.3 + vec2(4.1, 1.7)) * 0.35;
      float cloudMask = smoothstep(0.56, 0.86, c) * smoothstep(0.04, 0.24, y) * 0.22;
      sky = mix(sky, mix(uHorizonColor, vec3(1.0), 0.72), cloudMask);
    }

    // Mie scattering glow + crisp solar disc aligned to directional sun
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float mieGlow = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 64.0) * 0.35;
    float sunDisc = smoothstep(0.9982, 0.9994, sunDot) * 1.45;
    sky += uSunColor * (mieGlow + sunDisc) * smoothstep(-0.08, 0.12, y);

    gl_FragColor = vec4(sky, 1.0);
  }
`

export function createAtmosphericSky(sunDirection: T.Vector3, preset: SkyPreset = SKY_PRESETS.desert) {
  const geometry = new T.SphereGeometry(240, 32, 20)
  const uniforms = {
    uZenithColor: { value: new T.Color(preset.zenith) },
    uHorizonColor: { value: new T.Color(preset.horizon) },
    uGroundColor: { value: new T.Color(preset.ground) },
    uSunColor: { value: new T.Color(preset.sunColor) },
    uSunDir: { value: sunDirection.clone().normalize() },
    uHazeStrength: { value: preset.hazeStrength },
  }
  const material = new T.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    side: T.BackSide,
    depthWrite: false,
    toneMapped: true,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'AtmosphericSkyDome'
  mesh.frustumCulled = false
  mesh.renderOrder = -1000

  function setSunDirection(dir: T.Vector3) {
    uniforms.uSunDir.value.copy(dir).normalize()
  }

  function applyPreset(next: SkyPreset, scene?: T.Scene) {
    uniforms.uZenithColor.value.set(next.zenith)
    uniforms.uHorizonColor.value.set(next.horizon)
    uniforms.uGroundColor.value.set(next.ground)
    uniforms.uSunColor.value.set(next.sunColor)
    uniforms.uHazeStrength.value = next.hazeStrength
    if (scene) {
      scene.background = new T.Color(next.horizon)
      scene.fog = new T.Fog(next.fogColor, next.fogNear, next.fogFar)
    }
  }

  return {
    mesh,
    setSunDirection,
    applyPreset,
    update(cameraPosition: T.Vector3) {
      mesh.position.copy(cameraPosition)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
