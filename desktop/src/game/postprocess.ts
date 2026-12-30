import * as T from 'three'

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/**
 * Single-pass lightweight tactical post-processing:
 * - Contrast-Adaptive Sharpening (CAS-inspired) for crisp distant target silhouettes
 * - Subtle Counter-Strike neutral/warm color grading and micro-contrast
 * - ACES Filmic tone mapping + sRGB encoding
 * - Very restrained edge vignette (never obscuring HUD or peripheral vision)
 */
const QUAD_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform float uExposure;
  uniform float uSharpness;
  uniform float uVignette;

  varying vec2 vUv;

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSRGB(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;

    // 4-tap contrast-adaptive sharpening in linear space
    if (uSharpness > 0.001) {
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
      vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
      vec3 minRgb = min(c, min(min(n, s), min(e, w)));
      vec3 maxRgb = max(c, max(max(n, s), max(e, w)));
      vec3 localAvg = (n + s + e + w) * 0.25;
      // Attenuate sharpening on extreme contrast edges to prevent ringing halos
      float contrast = length(maxRgb - minRgb);
      float weight = uSharpness * clamp(1.0 - contrast * 0.85, 0.15, 1.0);
      c = max(vec3(0.0), c + (c - localAvg) * weight);
    }

    // Exposure + ACES Filmic tone mapping
    vec3 mapped = acesFilm(c * uExposure);

    // Subtle Counter-Strike tactical color balance: crisp cool shadows, warm sunlit highs
    float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
    vec3 graded = mix(vec3(luma), mapped, 1.06);
    graded += vec3(-0.008, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.45, luma));
    graded += vec3(0.012, 0.006, -0.006) * smoothstep(0.45, 0.95, luma);

    // Subtle S-curve micro-contrast
    graded = clamp(graded, 0.0, 1.0);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.14);

    // Very subtle peripheral vignette
    vec2 centered = vUv - 0.5;
    float vig = 1.0 - dot(centered, centered) * uVignette;
    graded *= clamp(vig, 0.78, 1.0);

    gl_FragColor = vec4(linearToSRGB(graded), 1.0);
  }
`

export function createPostProcess(renderer: T.WebGLRenderer) {
  let width = 1, height = 1
  const createTarget = (w: number, h: number) => {
    const target = new T.WebGLRenderTarget(w, h, {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      format: T.RGBAFormat,
      type: T.HalfFloatType,
      encoding: T.LinearEncoding,
      depthBuffer: true,
    })
    if (renderer.capabilities.isWebGL2) {
      ;(target as T.WebGLRenderTarget & { samples?: number }).samples = 4
    }
    return target
  }

  let target = createTarget(width, height)
  const postScene = new T.Scene()
  const postCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quadGeo = new T.PlaneGeometry(2, 2)
  const uniforms = {
    tDiffuse: { value: target.texture },
    uTexelSize: { value: new T.Vector2(1, 1) },
    uExposure: { value: 1.02 },
    uSharpness: { value: .38 },
    uVignette: { value: .28 },
  }
  const quadMat = new T.ShaderMaterial({
    vertexShader: QUAD_VERTEX,
    fragmentShader: QUAD_FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new T.Mesh(quadGeo, quadMat)
  quad.frustumCulled = false
  postScene.add(quad)

  function setSize(cssWidth: number, cssHeight: number, pixelRatio: number) {
    const nextW = Math.max(1, Math.floor(cssWidth * pixelRatio))
    const nextH = Math.max(1, Math.floor(cssHeight * pixelRatio))
    if (nextW === width && nextH === height) return
    width = nextW; height = nextH
    target.setSize(width, height)
    uniforms.uTexelSize.value.set(1 / width, 1 / height)
  }

  return {
    setSize,
    render(renderPasses: () => void) {
      const prevAutoClear = renderer.autoClear
      renderer.setRenderTarget(target)
      renderer.autoClear = true
      renderer.clear()
      renderPasses()
      renderer.setRenderTarget(null)
      renderer.autoClear = true
      uniforms.tDiffuse.value = target.texture
      uniforms.uExposure.value = renderer.toneMappingExposure
      renderer.render(postScene, postCamera)
      renderer.autoClear = prevAutoClear
    },
    dispose() {
      target.dispose()
      quadGeo.dispose()
      quadMat.dispose()
    },
  }
}
