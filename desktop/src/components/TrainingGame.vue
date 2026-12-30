<template>
  <main class="training">
    <div ref="viewport" class="viewport" />

    <!-- Top-Left CS Tactical Minimap / Radar -->
    <div v-show="state.active" class="radar-wrap" aria-hidden="true">
      <canvas ref="radarCanvas" width="160" height="160" />
      <span class="radar-caption">{{ state.mapTag }}</span>
    </div>

    <!-- Top-Center CS Tactical Scoreboard & Match Timer -->
    <header class="hud-top">
      <div class="hud-score">
        <div class="team-cell friendly">
          <span class="team-tag">CT</span>
          <strong>{{ state.kills }}</strong>
        </div>
        <div class="timer-cell">
          <span class="match-clock">{{ Math.floor(state.seconds / 60) }}:{{ String(state.seconds % 60).padStart(2, '0') }}</span>
          <span class="map-tag">{{ state.mapTag }}</span>
        </div>
        <div class="team-cell hostile">
          <strong>{{ Math.max(0, state.total - state.kills) }}</strong>
          <span class="team-tag">TGT</span>
        </div>
      </div>
      <div class="telemetry-strip">
        <span>{{ state.fps }} FPS</span>
        <span class="sep">|</span>
        <span>{{ state.connection }}</span>
      </div>
    </header>

    <!-- Top-Right CS-Style Killfeed -->
    <aside v-if="state.killfeed.length" class="killfeed" aria-live="polite">
      <div
        v-for="item in state.killfeed"
        :key="item.id"
        class="kill-row"
        :class="{ self: item.self }"
        :style="{ opacity: item.ttl < .8 ? Math.max(0, item.ttl / .8) : 1 }"
      >
        <span class="actor" :class="item.killer === 'YOU' ? 'ct' : 't'">{{ item.killer }}</span>
        <span class="weapon-chip">{{ item.weapon }}</span>
        <svg v-if="item.headshot" class="hs-icon" viewBox="0 0 16 16" width="14" height="14" aria-label="Headshot">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6" />
          <line x1="8" y1="1" x2="8" y2="4.5" stroke="currentColor" stroke-width="1.6" />
          <line x1="8" y1="11.5" x2="8" y2="15" stroke="currentColor" stroke-width="1.6" />
          <line x1="1" y1="8" x2="4.5" y2="8" stroke="currentColor" stroke-width="1.6" />
          <line x1="11.5" y1="8" x2="15" y2="8" stroke="currentColor" stroke-width="1.6" />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" />
        </svg>
        <span class="actor" :class="item.victim === 'YOU' ? 'ct' : 't'">{{ item.victim }}</span>
      </div>
    </aside>

    <!-- Customizable CS Crosshair -->
    <div
      v-if="state.active"
      class="reticle"
      :class="{ reloading: state.reloading, outlined: crosshair.outline }"
      :style="{
        '--gap': crosshair.dynamic ? `max(4px, ${Math.round(state.spread * 65.16 * 10) / 10}vh)` : '4px',
        color: crosshair.color,
      }"
      aria-hidden="true"
    >
      <i class="top" /><i class="right" /><i class="bottom" /><i class="left" />
      <i v-if="crosshair.dot" class="center-dot" />
      <span v-if="state.hit > 0" class="hit-marker">×</span>
    </div>

    <!-- Directional Damage Indicator Arc -->
    <div
      v-if="state.hurt > 0"
      class="damage-arc-wrap"
      :style="{ opacity: Math.min(1, state.hurt / .65), transform: `translate(-50%, -50%) rotate(${state.hurtAngle}deg)` }"
      aria-hidden="true"
    >
      <svg viewBox="0 0 220 220" width="220" height="220">
        <path d="M 66 28 A 94 94 0 0 1 154 28" fill="none" stroke="#ef3b34" stroke-width="8" stroke-linecap="butt" />
      </svg>
    </div>
    <div v-if="state.hurt > .45" class="damage-flash" aria-hidden="true" />

    <!-- Bottom Tactical HUD Bar -->
    <footer class="hud-bottom">
      <div class="hud-plate vitality" :class="{ critical: state.health <= 30 }">
        <span class="vital-icon" aria-hidden="true">+</span>
        <div class="vital-body">
          <div class="vital-row">
            <strong>{{ state.health }}</strong>
            <span class="unit">HP</span>
          </div>
          <div class="bar-track"><i :style="{ width: state.health + '%' }" /></div>
        </div>
      </div>

      <div v-if="state.reloading || state.message" class="hud-callout">
        <span>{{ state.reloading ? `RELOADING ${state.weaponName}...` : state.message }}</span>
        <div v-if="state.reloading" class="reload-track"><i :style="{ width: state.reloadProgress * 100 + '%' }" /></div>
      </div>

      <div class="weapon-stack">
        <div class="weapon-slots">
          <span v-for="w in weapons" :key="w.id" :class="{ active: state.weaponId === w.id }">{{ w.slot }} {{ w.name }}</span>
        </div>
        <div class="hud-plate weapon" :class="{ low: state.ammo <= 8 }">
          <div class="weapon-meta">
            <span class="weapon-name">{{ state.weaponName }}</span>
            <span class="weapon-cal">{{ state.weaponCaliber }}</span>
          </div>
          <div class="ammo-row">
            <strong>{{ state.ammo }}</strong>
            <span class="reserve">/ {{ state.reserve }}</span>
          </div>
        </div>
      </div>
    </footer>

    <!-- Utilitarian CS-Style Deploy / Pause Overlay -->
    <div v-show="!state.active" class="menu-backdrop">
      <div class="menu-shell">
        <aside class="operator-card">
          <div class="card-header">
            <span class="kicker">LOADOUT // OPERATOR</span>
            <span class="badge">CT UNIT</span>
          </div>
          <div ref="skinPreview" class="skin-preview" />
          <div class="operator-footer">
            <div class="operator-title">
              <h2>{{ skins[skin] }}</h2>
              <p>{{ operatorKind === 'swat' ? 'SWAT 护甲特警 · 头盔护目镜' : '蒙面战术干员 · 防弹背心与护膝' }}</p>
            </div>
            <div class="model-options">
              <button :class="{ selected: operatorKind === 'swat' }" :disabled="state.loading" @click="selectOperator('swat')">SWAT 特警</button>
              <button :class="{ selected: operatorKind === 'masked' }" :disabled="state.loading" @click="selectOperator('masked')">蒙面干员</button>
            </div>
            <div class="skin-options">
              <button v-for="(name, index) in skins" :key="name" :class="{ selected: skin === index }" @click="selectSkin(index)">{{ name }}</button>
            </div>
          </div>
        </aside>

        <section class="briefing-card">
          <div class="card-header">
            <span class="kicker">NOVA TACTICAL // {{ state.mapTag }}</span>
            <span class="net-pill">{{ state.connection }}</span>
          </div>

          <div class="briefing-hero">
            <h1>{{ state.result || (state.started ? 'MATCH PAUSED' : 'TACTICAL DEPLOY') }}</h1>
            <p class="briefing-sub">
              {{ state.result ? `击杀 ${state.kills} / ${state.total} · 剩余生命 ${state.health} HP` : '120 秒内清除 5 名敌方目标。利用掩体短停点射，连射注意压枪控制散布。' }}
            </p>
          </div>

          <div class="keybind-grid">
            <div><kbd>W A S D</kbd><span>移动</span></div>
            <div><kbd>MOUSE</kbd><span>瞄准视角</span></div>
            <div><kbd>LMB</kbd><span>射击 / 连射</span></div>
            <div><kbd>R</kbd><span>更换弹匣</span></div>
            <div><kbd>SHIFT</kbd><span>静步慢走</span></div>
            <div><kbd>SPACE</kbd><span>跳跃</span></div>
            <div><kbd>ESC</kbd><span>暂停菜单</span></div>
            <div><kbd>1 2 3</kbd><span>切换主武器</span></div>
          </div>

          <div class="weapon-picker">
            <span class="setting-label">主武器</span>
            <div class="weapon-buttons">
              <button v-for="w in weapons" :key="w.id" :class="{ selected: state.weaponId === w.id }" :disabled="state.loading" @click="game?.weapon(w.id)">
                {{ w.slot }}. {{ w.name }} <small>{{ w.caliber }}</small>
              </button>
            </div>
          </div>

          <p v-if="failure || state.loadError" class="alert-box" role="alert">{{ failure || state.loadError }}</p>

          <button class="deploy-btn" :disabled="!!failure || state.loading || !!state.loadError" @click="game?.start()">
            <span>{{ state.loading ? 'LOADING ARENA & ASSETS...' : state.result ? 'PLAY AGAIN' : state.started ? 'RESUME MATCH' : 'DEPLOY TO ARENA' }}</span>
            <span class="arrow">→</span>
          </button>

          <div class="settings-bar">
            <label class="setting-field">
              <span>地图</span>
              <select v-model="selectedMap" :disabled="state.loading" @change="game?.map(selectedMap)">
                <option v-for="item in maps" :key="item.id" :value="item.id">{{ item.name }}</option>
              </select>
            </label>
            <label class="setting-field">
              <span>画质</span>
              <select v-model="quality" @change="game?.quality(quality)">
                <option value="auto">自动</option>
                <option value="low">流畅</option>
                <option value="balanced">均衡</option>
                <option value="high">清晰</option>
              </select>
            </label>
            <div class="setting-actions">
              <button :class="{ 'toggle-on': postFx && quality !== 'low' }" :disabled="quality === 'low'" @click="togglePostFx">
                后处理：{{ postFx && quality !== 'low' ? '开' : '关' }}
              </button>
              <button @click="game?.reconnect()" :disabled="state.loading">重新连接</button>
              <button @click="toggleMute">{{ muted ? '声音：关闭' : '声音：开启' }}</button>
            </div>
          </div>

          <div class="crosshair-bar">
            <span class="setting-label">准星</span>
            <div class="swatch-group">
              <button
                v-for="preset in crosshairColors"
                :key="preset.value"
                class="swatch"
                :class="{ active: crosshair.color === preset.value }"
                :style="{ background: preset.value }"
                :title="preset.label"
                @click="crosshair.color = preset.value"
              />
            </div>
            <button :class="{ 'toggle-on': crosshair.dynamic }" @click="crosshair.dynamic = !crosshair.dynamic">
              {{ crosshair.dynamic ? '动态散布' : '静态准星' }}
            </button>
            <button :class="{ 'toggle-on': crosshair.dot }" @click="crosshair.dot = !crosshair.dot">
              中心点：{{ crosshair.dot ? '开' : '关' }}
            </button>
            <button :class="{ 'toggle-on': crosshair.outline }" @click="crosshair.outline = !crosshair.outline">
              描边：{{ crosshair.outline ? '开' : '关' }}
            </button>
          </div>

          <div class="briefing-foot">
            <span>渲染比例 {{ state.renderScale }}% · {{ Math.round(state.triangles / 1000) }}K 三角面</span>
            <details class="asset-credits">
              <summary>模型来源与许可</summary>
              <p>战术人物：DanlyVostok；动作源：BAMEN / Quaternius / 100STYLE；M4A1：Firewarden3D；手臂：DJMaesen；骨骼：ccransh。</p>
              <a href="/vendor/tactical/CREDITS.txt" target="_blank" rel="noopener">完整许可说明</a>
            </details>
          </div>
        </section>
      </div>
    </div>
  </main>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { createCombat, type CombatState } from '../game/combat'
import { WEAPONS } from '../game/handling'
import { DEFAULT_MAP_ID, MAPS, type MapId } from '../game/maps'
import { operatorSkins } from '../game/skins'

const quality = ref('auto')
const postFx = ref(true)
const maps = MAPS
const weapons = WEAPONS
const selectedMap = ref<MapId>(DEFAULT_MAP_ID)
const viewport = ref<HTMLDivElement>()
const muted = ref(false)
const failure = ref('')
const crosshairColors = [
  { label: '经典绿', value: '#4dff66' },
  { label: '冰青', value: '#3ce8ff' },
  { label: '明黄', value: '#ffe047' },
  { label: '纯白', value: '#ffffff' },
] as const

const CROSSHAIR_KEY = 'nova.crosshair.v1'
function loadCrosshair() {
  try {
    const raw = localStorage.getItem(CROSSHAIR_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        color: typeof parsed.color === 'string' ? parsed.color : '#4dff66',
        dynamic: typeof parsed.dynamic === 'boolean' ? parsed.dynamic : true,
        dot: typeof parsed.dot === 'boolean' ? parsed.dot : false,
        outline: typeof parsed.outline === 'boolean' ? parsed.outline : true,
      }
    }
  } catch { /* ignore storage errors */ }
  return { color: '#4dff66', dynamic: true, dot: false, outline: true }
}
const crosshair = reactive(loadCrosshair())
watch(crosshair, value => { try { localStorage.setItem(CROSSHAIR_KEY, JSON.stringify(value)) } catch { /* ignore */ } })

const state = reactive<CombatState>({
  triangles: 0,
  renderScale: 100,
  connection: '等待加载',
  mapTag: MAPS[0]!.tag,
  weaponId: 'm4a1',
  weaponName: 'M4A1',
  weaponCaliber: '5.56 NATO',
  loading: true,
  loadError: '',
  health: 100,
  ammo: 30,
  reserve: 120,
  kills: 0,
  total: 5,
  seconds: 120,
  active: false,
  started: false,
  result: '',
  reloading: false,
  spread: .0015,
  reloadProgress: 0,
  hit: 0,
  hurt: 0,
  hurtAngle: 0,
  fps: 0,
  message: '',
  killfeed: [],
})
const skinPreview = ref<HTMLDivElement>()
const radarCanvas = ref<HTMLCanvasElement>()
const skin = ref(0)
const operatorKind = ref<'swat' | 'masked'>('swat')
const skins = operatorSkins.map(item => item.name)
function selectSkin(index: number) { skin.value = index; game?.skin(index) }
function selectOperator(kind: 'swat' | 'masked') { operatorKind.value = kind; game?.operatorModel(kind) }
let game: ReturnType<typeof createCombat> | undefined
function toggleMute() { muted.value = !muted.value; game?.mute(muted.value) }
function togglePostFx() { postFx.value = !postFx.value; game?.postProcess(postFx.value) }
onMounted(() => {
  try {
    game = createCombat(viewport.value!, state)
    game.preview(skinPreview.value!)
    if (radarCanvas.value) game.radar(radarCanvas.value)
  } catch (error) {
    failure.value = `无法初始化 3D 场景：${error instanceof Error ? error.message : String(error)}`
  }
})
onUnmounted(() => game?.dispose())
</script>

<style scoped>
.training, .viewport { position: absolute; inset: 0; }
.training { color: #edf1f5; background: #0d1014; }

/* Top-Left Tactical Radar */
.radar-wrap {
  position: absolute; top: 14px; left: 18px;
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  pointer-events: none;
}
.radar-wrap canvas { display: block; width: 156px; height: 156px; }
.radar-caption {
  padding: 2px 8px;
  font-size: 9px; font-weight: 700; letter-spacing: .18em; color: #b7c4d0;
  background: rgba(11, 14, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.12);
}

/* Top-Center CS Scoreboard */
.hud-top {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  pointer-events: none;
}
.hud-score {
  display: flex; align-items: stretch;
  background: rgba(11, 14, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.team-cell {
  display: flex; align-items: center; gap: 8px; padding: 6px 14px;
  font-variant-numeric: tabular-nums;
}
.team-cell.friendly { border-bottom: 2px solid #5fa2d6; }
.team-cell.hostile { border-bottom: 2px solid #d99b38; }
.team-cell strong { font-size: 20px; font-weight: 700; letter-spacing: .02em; }
.team-tag { font-size: 10px; font-weight: 700; letter-spacing: .16em; color: #9aa7b4; }
.timer-cell {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 4px 18px; border-left: 1px solid rgba(255, 255, 255, 0.1); border-right: 1px solid rgba(255, 255, 255, 0.1);
}
.match-clock { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: .04em; line-height: 1.1; }
.map-tag { font-size: 9px; letter-spacing: .2em; color: #99a6b2; margin-top: 2px; }
.telemetry-strip {
  display: flex; gap: 8px; padding: 2px 10px;
  font-size: 11px; color: rgba(226, 232, 238, 0.75); font-variant-numeric: tabular-nums;
  background: rgba(11, 14, 18, 0.56);
}
.telemetry-strip .sep { opacity: .4; }

/* Top-Right CS Killfeed */
.killfeed {
  position: absolute; top: 16px; right: 20px;
  display: flex; flex-direction: column; align-items: flex-end; gap: 5px;
  pointer-events: none;
}
.kill-row {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 5px 10px;
  background: rgba(11, 14, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.14);
  font-size: 12px; font-weight: 700; letter-spacing: .04em;
}
.kill-row.self {
  border-color: rgba(226, 76, 69, 0.75);
  box-shadow: inset 2px 0 0 #e24c45;
}
.kill-row .actor.ct { color: #74b8ec; }
.kill-row .actor.t { color: #e6ab4c; }
.weapon-chip {
  padding: 1px 5px; font-size: 10px; font-weight: 700; letter-spacing: .08em;
  color: #dce3ea; background: rgba(255, 255, 255, 0.1);
}
.hs-icon { color: #ff5b54; flex-shrink: 0; }

/* Customizable Crosshair */
.reticle { position: absolute; top: 50%; left: 50%; width: 0; height: 0; pointer-events: none; color: #4dff66; }
.reticle i { position: absolute; display: block; background: currentColor; }
.reticle.outlined i { box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.88); }
.reticle .top, .reticle .bottom { width: 2px; height: 7px; left: -1px; }
.reticle .left, .reticle .right { width: 7px; height: 2px; top: -1px; }
.reticle .top { bottom: var(--gap); }
.reticle .bottom { top: var(--gap); }
.reticle .left { right: var(--gap); }
.reticle .right { left: var(--gap); }
.reticle .center-dot { width: 2px; height: 2px; left: -1px; top: -1px; }
.reticle.reloading i { opacity: .28; }
.hit-marker { position: absolute; transform: translate(-50%, -50%); color: #ffcf56; font: 700 26px monospace; text-shadow: 0 0 3px #000; }

/* Directional Damage Arc */
.damage-arc-wrap {
  position: absolute; top: 50%; left: 50%;
  width: 220px; height: 220px; pointer-events: none;
  filter: drop-shadow(0 0 8px rgba(239, 59, 52, 0.7));
}
.damage-flash {
  position: absolute; inset: 0; pointer-events: none;
  box-shadow: inset 0 0 70px rgba(210, 32, 32, 0.35);
}

/* Bottom HUD Bar */
.hud-bottom {
  position: absolute; left: 24px; right: 24px; bottom: 22px;
  display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;
  pointer-events: none;
}
.hud-plate {
  background: rgba(11, 14, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 10px 16px;
  font-variant-numeric: tabular-nums;
}
.vitality { display: flex; align-items: center; gap: 12px; min-width: 176px; border-left: 3px solid #63b572; }
.vitality.critical { border-left-color: #e24c45; }
.vitality.critical strong { color: #ff6961; }
.vital-icon { font-size: 24px; font-weight: 800; color: #c7d1db; line-height: 1; }
.vital-body { flex: 1; }
.vital-row { display: flex; align-items: baseline; gap: 6px; }
.vital-row strong { font-size: 34px; font-weight: 700; line-height: 1; }
.unit { font-size: 11px; font-weight: 700; letter-spacing: .12em; color: #8f9ba7; }
.bar-track { height: 4px; margin-top: 7px; background: rgba(255, 255, 255, 0.14); }
.bar-track i { display: block; height: 100%; background: #d8e4ee; transition: width .12s linear; }
.vitality.critical .bar-track i { background: #e24c45; }

.hud-callout {
  background: rgba(11, 14, 18, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.12);
  padding: 7px 14px; font-size: 12px; letter-spacing: .06em; color: #dce3ea;
  min-width: 180px; text-align: center;
}
.reload-track { height: 3px; margin-top: 6px; background: rgba(255, 255, 255, 0.16); }
.reload-track i { display: block; height: 100%; background: #e0b04f; }

.weapon-stack { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
.weapon-slots { display: flex; gap: 6px; font-size: 10px; font-weight: 700; letter-spacing: .1em; color: rgba(200, 212, 224, 0.52); }
.weapon-slots span { padding: 2px 6px; background: rgba(11, 14, 18, 0.62); border: 1px solid rgba(255, 255, 255, 0.08); }
.weapon-slots span.active { color: #f4cc77; border-color: rgba(217, 164, 65, 0.65); background: rgba(28, 24, 16, 0.82); }
.weapon { display: flex; flex-direction: column; align-items: flex-end; min-width: 176px; border-right: 3px solid #d9a441; }
.weapon.low strong { color: #ff8b6b; }
.weapon-meta { display: flex; gap: 8px; font-size: 10px; font-weight: 700; letter-spacing: .14em; color: #95a2ae; margin-bottom: 4px; }
.ammo-row { display: flex; align-items: baseline; gap: 6px; }
.ammo-row strong { font-size: 34px; font-weight: 700; line-height: 1; }
.reserve { font-size: 15px; color: #8e9ba8; }

/* Utilitarian CS-Style Overlay Menu */
.menu-backdrop {
  position: absolute; inset: 0;
  display: flex; justify-content: center; align-items: center;
  padding: 20px; overflow: auto;
  background: rgba(8, 11, 15, 0.74);
}
.menu-shell {
  display: grid; grid-template-columns: 310px minmax(0, 520px); gap: 16px;
  max-width: 100%;
}
.operator-card, .briefing-card {
  background: #12161c;
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: flex; flex-direction: column;
}
.card-header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 16px;
  background: #0d1116;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}
.kicker { font-size: 10px; font-weight: 700; letter-spacing: .2em; color: #9aa7b5; }
.badge { font-size: 10px; font-weight: 700; letter-spacing: .14em; color: #5fa2d6; }
.net-pill { font-size: 11px; color: #aab7c4; }

.skin-preview { height: 360px; background: radial-gradient(circle at 50% 35%, #222a33, #11151b 75%); }
.operator-footer { padding: 14px 16px; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.operator-title h2 { margin: 0 0 4px; font-size: 19px; font-weight: 700; }
.operator-title p { margin: 0 0 12px; font-size: 12px; color: #8c98a5; }
.model-options { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 6px; }
.model-options button { font-size: 11px; padding: 6px 4px; background: #141920; }
.model-options .selected { border-color: #5fa2d6; color: #9fd0f5; background: #16222e; }
.skin-options { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.skin-options button { font-size: 11px; padding: 7px 4px; background: #181e26; }
.skin-options .selected { border-color: #d9a441; color: #f4cc77; background: #222019; }

.briefing-hero { padding: 22px 24px 14px; }
.briefing-hero h1 { margin: 0 0 8px; font-size: 30px; font-weight: 800; letter-spacing: .04em; }
.briefing-sub { margin: 0; font-size: 13px; line-height: 1.65; color: #aeb9c4; }

.keybind-grid {
  display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 16px;
  margin: 4px 24px 18px; padding: 14px;
  background: #0e1217; border: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 12px; color: #b7c2cd;
}
.keybind-grid > div { display: flex; align-items: center; gap: 8px; }
kbd {
  display: inline-block; min-width: 56px; text-align: center;
  padding: 2px 6px; font-size: 10px; font-weight: 700; letter-spacing: .06em;
  color: #edf1f5; background: #1a2028; border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 2px;
}

.weapon-picker {
  margin: 0 24px 14px;
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
}
.weapon-buttons { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; flex: 1; }
.weapon-buttons button { font-size: 11px; padding: 7px 6px; background: #141920; text-align: center; }
.weapon-buttons button small { display: block; font-size: 9px; color: #7f8d9a; margin-top: 2px; }
.weapon-buttons button.selected { border-color: #d9a441; color: #f4cc77; background: #222019; }
.weapon-buttons button.selected small { color: #d6b672; }

.alert-box {
  margin: 0 24px 14px; padding: 10px 12px;
  background: rgba(190, 48, 42, 0.18); border: 1px solid rgba(226, 76, 69, 0.5);
  color: #ffb8b3; font-size: 12px;
}

.deploy-btn {
  margin: 0 24px; padding: 14px 18px;
  display: flex; justify-content: space-between; align-items: center;
  background: #d9a441; color: #0e1216; border: 0;
  font-size: 14px; font-weight: 800; letter-spacing: .12em;
}
.deploy-btn:hover:not(:disabled) { background: #e6b454; }
.deploy-btn .arrow { font-size: 18px; line-height: 1; }

.settings-bar {
  margin: 16px 24px 0; padding: 12px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
  font-size: 12px;
}
.setting-field { display: flex; align-items: center; gap: 8px; color: #a7b4c0; }
.setting-actions { display: flex; gap: 8px; }
.setting-actions button.toggle-on { border-color: #d9a441; color: #f4cc77; background: #222019; }
.crosshair-bar {
  margin: 0 24px; padding: 10px 0 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  font-size: 11px;
}
.setting-label { color: #a7b4c0; font-size: 12px; margin-right: 2px; }
.swatch-group { display: flex; gap: 6px; margin-right: 4px; }
.swatch {
  width: 18px; height: 18px; padding: 0; border-radius: 2px;
  border: 2px solid rgba(0, 0, 0, 0.55);
}
.swatch.active { border-color: #ffffff; box-shadow: 0 0 0 1px #d9a441; }
.crosshair-bar button.toggle-on { border-color: #d9a441; color: #f4cc77; background: #222019; }

.briefing-foot {
  margin-top: auto; padding: 12px 24px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 11px; color: #7e8b98; display: flex; flex-direction: column; gap: 8px;
}
.asset-credits summary { cursor: pointer; color: #95a4b2; }
.asset-credits p { margin: 6px 0; line-height: 1.5; }
.asset-credits a { color: #d9a441; }

@media (max-width: 860px) {
  .menu-shell { grid-template-columns: 1fr; width: min(520px, 100%); }
  .skin-preview { height: 210px; }
}
@media (max-width: 600px) {
  .hud-bottom { left: 12px; right: 12px; bottom: 12px; }
  .hud-callout { display: none; }
  .vitality, .weapon { min-width: 130px; padding: 8px 12px; }
  .vital-row strong, .ammo-row strong { font-size: 26px; }
}
</style>
