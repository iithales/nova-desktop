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

    <!-- Authentic Counter-Strike Live-3D Overlay Menu -->
    <div v-show="!state.active" class="cs-menu">
      <div class="cs-scrim" aria-hidden="true" />

      <!-- Full-height transparent 3D operator standing over live 3D arena -->
      <div class="cs-agent-stage" aria-hidden="true">
        <div ref="skinPreview" class="cs-agent-canvas" />
      </div>

      <!-- Left-edge translucent Counter-Strike navigation column -->
      <aside class="cs-rail">
        <div class="cs-brand">
          <span class="cs-logo">NOVA</span>
          <span class="cs-map-sub">{{ state.mapTag }}</span>
        </div>

        <nav class="cs-tabs" role="tablist">
          <button :class="{ active: menuTab === 'play' }" @click="menuTab = 'play'">对局</button>
          <button :class="{ active: menuTab === 'loadout' }" @click="menuTab = 'loadout'">装备</button>
          <button :class="{ active: menuTab === 'settings' }" @click="menuTab = 'settings'">设置</button>
        </nav>

        <!-- Tab 1: Play / Pause -->
        <section v-show="menuTab === 'play'" class="cs-pane">
          <div v-if="state.result" class="cs-result-banner">
            <h2>{{ state.result }}</h2>
            <p>击杀 {{ state.kills }} / {{ state.total }} · 剩余生命 {{ state.health }}</p>
          </div>
          <div v-else-if="state.started" class="cs-result-banner">
            <h2>已暂停</h2>
            <p>击杀 {{ state.kills }} / {{ state.total }} · 剩余时间 {{ Math.floor(state.seconds / 60) }}:{{ String(state.seconds % 60).padStart(2, '0') }}</p>
          </div>

          <div class="cs-section">
            <span class="cs-label">地图选择</span>
            <div class="cs-map-list">
              <button
                v-for="item in maps"
                :key="item.id"
                :class="{ active: selectedMap === item.id }"
                :disabled="state.loading"
                @click="selectMap(item.id)"
              >
                <span class="cs-map-name">{{ item.name }}</span>
                <span class="cs-map-code">{{ item.tag }}</span>
              </button>
            </div>
          </div>

          <div class="cs-section">
            <span class="cs-label">当前配备</span>
            <div class="cs-summary-line">
              <span>{{ state.weaponName }} · {{ state.weaponCaliber }}</span>
              <span class="muted">{{ operatorKind === 'swat' ? 'SWAT 特警' : '蒙面干员' }} / {{ skins[skin] }}</span>
            </div>
          </div>

          <p v-if="failure || state.loadError" class="cs-error" role="alert">{{ failure || state.loadError }}</p>

          <div class="cs-actions">
            <button class="cs-play-btn" :disabled="!!failure || state.loading || !!state.loadError" @click="game?.start()">
              {{ state.loading ? '正在加载资源...' : state.result ? '再来一局' : state.started ? '继续游戏' : '开始游戏' }}
            </button>
          </div>
        </section>

        <!-- Tab 2: Loadout (Weapons + Operator + Skins) -->
        <section v-show="menuTab === 'loadout'" class="cs-pane">
          <div class="cs-section">
            <span class="cs-label">武器选择（局内按 1–4 切换）</span>
            <div class="cs-list">
              <button
                v-for="w in weapons"
                :key="w.id"
                :class="{ active: state.weaponId === w.id }"
                :disabled="state.loading"
                @click="game?.weapon(w.id)"
              >
                <span>{{ w.slot }}. {{ w.name }}</span>
                <span class="muted">{{ w.caliber }}</span>
              </button>
            </div>
          </div>

          <div class="cs-section">
            <span class="cs-label">干员模型</span>
            <div class="cs-row-2">
              <button :class="{ active: operatorKind === 'swat' }" :disabled="state.loading" @click="selectOperator('swat')">SWAT 特警</button>
              <button :class="{ active: operatorKind === 'masked' }" :disabled="state.loading" @click="selectOperator('masked')">蒙面干员</button>
            </div>
          </div>

          <div class="cs-section">
            <span class="cs-label">作战涂装</span>
            <div class="cs-row-3">
              <button v-for="(name, index) in skins" :key="name" :class="{ active: skin === index }" @click="selectSkin(index)">{{ name }}</button>
            </div>
          </div>
        </section>

        <!-- Tab 3: Settings (Graphics, Crosshair, Audio, Keybinds, Credits) -->
        <section v-show="menuTab === 'settings'" class="cs-pane cs-pane-scroll">
          <div class="cs-section">
            <span class="cs-label">画面与性能</span>
            <div class="cs-row-4">
              <button v-for="opt in qualityOptions" :key="opt.value" :class="{ active: quality === opt.value }" @click="setQuality(opt.value)">{{ opt.label }}</button>
            </div>
            <div class="cs-row-2" style="margin-top: 6px;">
              <button :class="{ active: postFx && quality !== 'low' }" :disabled="quality === 'low'" @click="togglePostFx">
                画面增强：{{ postFx && quality !== 'low' ? '开' : '关' }}
              </button>
              <button :class="{ active: !muted }" @click="toggleMute">
                声音：{{ muted ? '关闭' : '开启' }}
              </button>
            </div>
          </div>

          <div class="cs-section">
            <span class="cs-label">准星设置</span>
            <div class="cs-swatches">
              <button
                v-for="preset in crosshairColors"
                :key="preset.value"
                class="cs-swatch"
                :class="{ active: crosshair.color === preset.value }"
                :style="{ background: preset.value }"
                :title="preset.label"
                @click="crosshair.color = preset.value"
              />
            </div>
            <div class="cs-row-3" style="margin-top: 8px;">
              <button :class="{ active: crosshair.dynamic }" @click="crosshair.dynamic = !crosshair.dynamic">{{ crosshair.dynamic ? '动态' : '静态' }}</button>
              <button :class="{ active: crosshair.dot }" @click="crosshair.dot = !crosshair.dot">中心点</button>
              <button :class="{ active: crosshair.outline }" @click="crosshair.outline = !crosshair.outline">描边</button>
            </div>
          </div>

          <div class="cs-section">
            <span class="cs-label">按键操作</span>
            <div class="cs-binds">
              <span><b>WASD</b> 移动</span><span><b>Shift</b> 静步</span>
              <span><b>左键</b> 射击</span><span><b>R</b> 换弹</span>
              <span><b>1–4</b> 切枪</span><span><b>Space</b> 跳跃</span>
              <span><b>Esc</b> 菜单</span><span><b>鼠标</b> 瞄准</span>
            </div>
          </div>

          <div class="cs-section">
            <button style="width: 100%; text-align: left;" :disabled="state.loading" @click="game?.reconnect()">重新连接联机服务</button>
            <p class="cs-meta">渲染 {{ state.renderScale }}% · {{ Math.round(state.triangles / 1000) }}K 面 · <a href="/vendor/tactical/CREDITS.txt" target="_blank" rel="noopener">资源许可</a></p>
          </div>
        </section>

        <div class="cs-rail-foot">
          <span class="cs-dot" :class="{ online: state.connection.includes('已连接') }" />
          <span>{{ state.connection }}</span>
        </div>
      </aside>
    </div>
  </main>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { createCombat, type CombatState } from '../game/combat'
import { WEAPONS } from '../game/handling'
import { DEFAULT_MAP_ID, MAPS, type MapId } from '../game/maps'
import { operatorSkins } from '../game/skins'

const menuTab = ref<'play' | 'loadout' | 'settings'>('play')
const quality = ref('auto')
const qualityOptions = [
  { value: 'auto', label: '自动' },
  { value: 'low', label: '流畅' },
  { value: 'balanced', label: '均衡' },
  { value: 'high', label: '清晰' },
] as const
const postFx = ref(true)
const maps = MAPS
const weapons = WEAPONS
const selectedMap = ref<MapId>(DEFAULT_MAP_ID)
function selectMap(id: MapId) { selectedMap.value = id; game?.map(id) }
function setQuality(value: string) { quality.value = value; game?.quality(value) }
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
  weaponId: 'ak74m',
  weaponName: 'AK-74M',
  weaponCaliber: '5.45×39',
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

/* Authentic Live-3D Counter-Strike Sidebar Menu */
.cs-menu {
  position: absolute; inset: 0;
  display: flex; align-items: stretch;
  pointer-events: auto;
}
.cs-scrim {
  position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(90deg, rgba(10, 12, 16, 0.88) 0%, rgba(10, 12, 16, 0.68) 34%, rgba(10, 12, 16, 0.16) 64%, rgba(10, 12, 16, 0.04) 100%);
}
.cs-agent-stage {
  position: absolute; right: 6%; bottom: 0; top: 8%;
  width: min(520px, 48vw);
  pointer-events: none;
}
.cs-agent-canvas { width: 100%; height: 100%; }

.cs-rail {
  position: relative; z-index: 2;
  width: min(410px, 92vw);
  padding: 36px 34px 24px;
  display: flex; flex-direction: column;
}
.cs-brand { display: flex; align-items: baseline; gap: 12px; margin-bottom: 24px; }
.cs-logo {
  font-size: 34px; font-weight: 900; letter-spacing: .16em; line-height: 1;
  color: #f3f6f9; text-shadow: 0 2px 16px rgba(0, 0, 0, 0.6);
}
.cs-map-sub { font-size: 11px; font-weight: 600; letter-spacing: .18em; color: rgba(220, 228, 236, 0.6); }

.cs-tabs {
  display: flex; gap: 22px; margin-bottom: 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
}
.cs-tabs button {
  background: transparent; padding: 8px 0 11px;
  font-size: 14px; font-weight: 600; letter-spacing: .08em;
  color: rgba(224, 230, 238, 0.56);
  border-bottom: 2px solid transparent; margin-bottom: -1px;
}
.cs-tabs button:hover { background: transparent; color: #ffffff; }
.cs-tabs button.active { color: #ffffff; border-bottom-color: #4caf50; }

.cs-pane { display: flex; flex-direction: column; gap: 20px; flex: 1; min-height: 0; }
.cs-pane-scroll { overflow-y: auto; padding-right: 4px; }

.cs-result-banner h2 { margin: 0 0 4px; font-size: 24px; font-weight: 800; letter-spacing: .04em; }
.cs-result-banner p { margin: 0; font-size: 13px; color: rgba(224, 232, 240, 0.72); }

.cs-section { display: flex; flex-direction: column; gap: 8px; }
.cs-label { font-size: 11px; font-weight: 600; letter-spacing: .12em; color: rgba(210, 220, 230, 0.56); }

.cs-map-list, .cs-list { display: flex; flex-direction: column; gap: 4px; }
.cs-map-list button, .cs-list button {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 12px; text-align: left; font-size: 13px; font-weight: 600;
  background: rgba(255, 255, 255, 0.05);
  border-left: 2px solid transparent;
}
.cs-map-list button.active, .cs-list button.active {
  background: rgba(255, 255, 255, 0.14);
  border-left-color: #4caf50; color: #ffffff;
}
.cs-map-code, .muted { font-size: 11px; font-weight: 500; color: rgba(210, 220, 230, 0.55); }

.cs-summary-line {
  display: flex; flex-direction: column; gap: 3px;
  font-size: 13px; font-weight: 600; color: #e8eef4;
}

.cs-row-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.cs-row-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.cs-row-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.cs-row-2 button, .cs-row-3 button, .cs-row-4 button {
  padding: 8px 6px; font-size: 12px; font-weight: 600;
  background: rgba(255, 255, 255, 0.06);
}
.cs-row-2 button.active, .cs-row-3 button.active, .cs-row-4 button.active {
  background: rgba(76, 175, 80, 0.24);
  box-shadow: inset 0 -2px 0 #4caf50;
  color: #ffffff;
}

.cs-error {
  margin: 0; padding: 10px 12px; font-size: 12px;
  background: rgba(210, 48, 42, 0.24); color: #ffc0bc;
}

.cs-actions { margin-top: auto; padding-top: 8px; }
.cs-play-btn {
  width: 100%; padding: 14px 18px;
  background: #3d8b40; color: #ffffff;
  font-size: 16px; font-weight: 800; letter-spacing: .12em;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}
.cs-play-btn:hover:not(:disabled) { background: #49a14d; }

.cs-swatches { display: flex; gap: 8px; }
.cs-swatch { width: 22px; height: 22px; padding: 0; border: 2px solid rgba(0, 0, 0, 0.5); }
.cs-swatch.active { outline: 2px solid #ffffff; outline-offset: 1px; }

.cs-binds {
  display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 12px;
  font-size: 12px; color: rgba(215, 224, 232, 0.72);
}
.cs-binds b { color: #ffffff; font-weight: 700; margin-right: 4px; }

.cs-meta { margin: 8px 0 0; font-size: 11px; color: rgba(195, 206, 218, 0.55); }
.cs-meta a { color: rgba(220, 230, 240, 0.8); text-decoration: underline; }

.cs-rail-foot {
  margin-top: 18px; padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  display: flex; align-items: center; gap: 8px;
  font-size: 11px; color: rgba(205, 216, 226, 0.65);
}
.cs-dot { width: 7px; height: 7px; border-radius: 50%; background: #d69d3a; }
.cs-dot.online { background: #4caf50; }

@media (max-width: 820px) {
  .cs-agent-stage { opacity: .3; right: -8%; width: 70vw; }
  .cs-rail { width: 100%; padding: 22px 20px; }
}
@media (max-width: 600px) {
  .hud-bottom { left: 12px; right: 12px; bottom: 12px; }
  .hud-callout { display: none; }
  .vitality, .weapon { min-width: 130px; padding: 8px 12px; }
  .vital-row strong, .ammo-row strong { font-size: 26px; }
}
</style>
