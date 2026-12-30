<template>
  <main class="training">
    <div ref="viewport" class="viewport" />
    <div class="combat-top"><div><b>NOVA <em> / 废弃基地</em></b><small>{{ state.connection }}</small></div><div class="timer">{{ Math.floor(state.seconds / 60) }}:{{ String(state.seconds % 60).padStart(2, '0') }}</div><div>{{ state.kills }} / {{ state.total }} 已清除 <small>{{ state.fps }} FPS</small></div></div>
    <div v-if="state.active" class="reticle" :class="{ reloading: state.reloading }" :style="{ '--gap': `max(4px, ${state.spread * 65.16}vh)` }" aria-hidden="true"><i class="top" /><i class="right" /><i class="bottom" /><i class="left" /><span v-if="state.hit > 0" class="hit-marker">×</span></div>
    <div v-if="state.hurt > 0" class="damage" />
    <div class="combat-bottom"><div><small>生命值</small><strong :class="{ critical: state.health <= 30 }">{{ state.health }} <em>HP</em></strong><div class="health-track"><i :style="{ width: state.health + '%' }" /></div></div><div class="combat-message">{{ state.reloading ? '正在更换弹匣…' : state.message }}<div v-if="state.reloading" class="reload-track"><i :style="{ width: state.reloadProgress * 100 + '%' }" /></div></div><div><small>M4A1 / 无镜肩射</small><strong>{{ state.ammo }} <em>/ {{ state.reserve }}</em></strong></div></div>
    <div v-show="!state.active" class="training-overlay">
      <section class="skin-panel"><div ref="skinPreview" class="skin-preview" /><div class="skin-info"><span class="eyebrow">OPERATOR / 干员装束</span><h2>{{ skins[skin] }}</h2><p>蒙面战术干员 · 防弹背心与护膝</p><div class="skin-options"><button v-for="(name, index) in skins" :key="name" :class="{ selected: skin === index }" @click="selectSkin(index)">{{ name }}</button></div></div></section>
      <section class="training-menu">
        <span class="eyebrow">NOVA / COMBAT OPERATION</span>
        <h1>{{ state.result || (state.started ? '行动已暂停' : '进入交战区') }}</h1>
        <p>{{ state.result ? `击杀 ${state.kills} / ${state.total} · 剩余生命 ${state.health}` : '在 120 秒内清除 5 名敌人。利用掩体，停步短点射，向下压枪控制连射。' }}</p>
        <div class="controls"><span><kbd>W A S D</kbd> 移动</span><span><kbd>鼠标</kbd> 转动视角</span><span><kbd>左键</kbd> 按住连射</span><span><kbd>右键</kbd> M4 无开镜功能</span><span><kbd>R</kbd> 换弹</span><span><kbd>Shift</kbd> 按住慢走</span><span><kbd>Space</kbd> 跳跃</span><span><kbd>Esc</kbd> 暂停</span></div>
        <p v-if="failure || state.loadError" role="alert">{{ failure || state.loadError }}</p>
        <button class="deploy" :disabled="!!failure || state.loading || !!state.loadError" @click="game?.start()">{{ state.loading ? '正在加载地图与人物…' : state.result ? '再来一局' : state.started ? '继续行动' : '开始行动' }} <span>→</span></button>
        <div class="menu-options"><label>画质 <select v-model="quality" @change="game?.quality(quality)"><option value="auto">自动</option><option value="low">流畅</option><option value="balanced">均衡</option><option value="high">清晰</option></select></label><button @click="game?.reconnect()" :disabled="state.loading">重新连接</button><button @click="toggleMute">{{ muted ? '声音：关闭' : '声音：开启' }}</button></div>
        <small>渲染比例 {{ state.renderScale }}% · 场景 {{ Math.round(state.triangles / 1000) }} 千三角面</small><small>点击开始后锁定鼠标并启用声音，Esc 暂停。联机同步玩家位置，AI 战斗独立结算。</small>
      <details class="asset-credits"><summary>模型作者与许可</summary><p>战术人物：DanlyVostok；动作源骨骼：BAMEN；M4A1：Firewarden3D；手臂：DJMaesen；持枪骨骼：ccransh。CC BY 4.0，动画另含 Quaternius CC0 / 100STYLE CC BY 4.0。</p><a href="/vendor/tactical/CREDITS.txt" target="_blank" rel="noopener">完整来源、许可与修改说明</a></details></section>
    </div>
  </main>
</template>
<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import { createCombat, type CombatState } from '../game/combat'
import { operatorSkins } from '../game/skins'

const quality = ref('auto')
const viewport = ref<HTMLDivElement>(), muted = ref(false), failure = ref('')
const state = reactive<CombatState>({ triangles: 0, renderScale: 100, connection: '等待地图加载', loading: true, loadError: '', health: 100, ammo: 30, reserve: 120, kills: 0, total: 5, seconds: 120, active: false, started: false, result: '', reloading: false, spread: .0015, reloadProgress: 0, hit: 0, hurt: 0, fps: 0, message: '' })
const skinPreview = ref<HTMLDivElement>(), skin = ref(0)
const skins = operatorSkins.map(skin => skin.name)
function selectSkin(index: number) { skin.value = index; game?.skin(index) }
let game: ReturnType<typeof createCombat> | undefined
function toggleMute() { muted.value = !muted.value; game?.mute(muted.value) }
onMounted(() => { try { game = createCombat(viewport.value!, state); game.preview(skinPreview.value!) } catch (error) { failure.value = `无法初始化 3D 场景：${error instanceof Error ? error.message : String(error)}` } })
onUnmounted(() => game?.dispose())
</script>
<style scoped>
.training,.viewport { position: absolute; inset: 0; } .training { color: #f3f4e9; font-family: system-ui,sans-serif; background: #182327; }
.combat-top,.combat-bottom { position: absolute; left: 32px; right: 32px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; text-shadow: 0 2px 8px #000; }
.combat-top { top: 24px; } .combat-top b { letter-spacing: .18em; } em { font-style: normal; font-size: 14px; color: #c7cbbd; } small { display: block; color: #bfc8c6; font-size: 12px; margin-top: 7px; } .timer { font-size: 30px; font-variant-numeric: tabular-nums; background: #182327bd; padding: 8px 24px; border-top: 2px solid #d8b96d; }
.combat-bottom { bottom: 30px; align-items: end; } strong { font-size: 42px; font-weight: 600; font-variant-numeric: tabular-nums; } .critical { color: #ff776b; } .health-track { width: 150px; height: 4px; background: #ffffff30; } .health-track i { display: block; height: 100%; background: #c8dc98; } .combat-message { padding: 10px; font-size: 14px; }
.reticle { position: absolute; top: 50%; left: 50%; width: 0; height: 0; pointer-events: none; color: #b8ed8b; }
.reticle i { position: absolute; display: block; background: currentColor; box-shadow: 0 0 0 1px #0009; }
.reticle .top,.reticle .bottom { width: 2px; height: 7px; left: -1px; }
.reticle .left,.reticle .right { width: 7px; height: 2px; top: -1px; }
.reticle .top { bottom: var(--gap); } .reticle .bottom { top: var(--gap); } .reticle .left { right: var(--gap); } .reticle .right { left: var(--gap); }
.reticle.reloading i { opacity: .3; } .hit-marker { position: absolute; transform: translate(-50%,-50%); color: #ffcf68; font: 30px monospace; text-shadow: 0 0 3px black; }
.reload-track { height: 2px; margin-top: 8px; background: #ffffff25; }.reload-track i { display: block; height: 100%; background: #d5bc7b; }
 .damage { position: absolute; inset: 0; box-shadow: inset 0 0 120px #d22626a0; pointer-events: none; }
.training-overlay { position: absolute; inset: 0; display: flex; justify-content: center; align-items: center; gap: 20px; background: #0a141caa; backdrop-filter: blur(5px); padding: 20px; overflow: auto; }.training-menu { width: min(520px,100%); padding: 32px; background: #142128f2; border: 1px solid #73838855; border-top: 3px solid #cfb16c; box-shadow: 0 24px 90px #0006; }.eyebrow { font-size: 11px; letter-spacing: .24em; color: #d5ba79; } h1 { font-size: 38px; margin: 18px 0; letter-spacing: .04em; } p { color: #bfcbc8; line-height: 1.8; font-size: 14px; }.controls { display: grid; grid-template-columns: 1fr 1fr; gap: 15px 12px; margin: 26px 0; font-size: 12px; color: #b9c5c5; } kbd { color: #f1f0df; border: 1px solid #72808070; padding: 3px 6px; border-radius: 3px; margin-right: 5px; }.deploy { width: 100%; padding: 15px 18px; color: #1c2728; background: #d5bc7b; border: 0; font-weight: 700; text-align: left; }.deploy span { float: right; }.menu-options { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; font-size: 12px; justify-content: space-between; margin: 18px 0; }.menu-options button { background: transparent; border-color: #60737866; font-size: 12px; }.training-menu>small { line-height: 1.7; font-size: 11px; }
.asset-credits { margin-top: 12px; font-size: 11px; color: #a5b9bf; } .asset-credits p { font-size: 11px; } .asset-credits a { color: #d5ba79; }
.skin-panel { width: 320px; background: #1c2d35; border: 1px solid #73838855; } .skin-preview { height: 400px; } .skin-info { padding: 20px; } .skin-info h2 { margin: 10px 0; font-size: 24px; } .skin-info p { font-size: 11px; } .skin-options { display: flex; gap: 5px; } .skin-options button { font-size: 11px; padding: 7px; background: #243c46; } .skin-options .selected { border-color: #d5ba79; color: #e6cc8b; }
@media(max-width:850px) { .training-overlay { align-items: flex-start; flex-wrap: wrap; } .skin-panel { width: min(520px,100%); display: flex; } .skin-preview { height: 180px; width: 140px; flex-shrink: 0; } .skin-info { padding: 15px; } }
@media(max-width:600px) { .combat-top,.combat-bottom { left: 15px; right: 15px; }.combat-message { display: none; }.training-menu { padding: 20px; } h1 { font-size: 28px; } }
</style>
