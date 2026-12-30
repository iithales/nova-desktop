import assert from 'node:assert/strict'
import { moduleURL } from './load-game-module.mjs'
const { M4, reloadPose, reloadCues, rifleSpread, createRifleHandling } = await import(moduleURL('handling'))
const standing = rifleSpread(0, true, 0), walking = rifleSpread(M4.walkSpeed, true, 0), running = rifleSpread(M4.speed, true, 0)
assert.ok(standing < walking && walking < running && running < rifleSpread(0, false, 0), 'movement/airborne accuracy penalties')
assert.ok(rifleSpread(0, true, 10) > standing, 'burst spread increases')
for (const fps of [30, 60, 144]) {
  const gun = createRifleHandling()
  for (let shot = 0; shot < 12; shot++) { gun.fire(); for (let i = 0; i < Math.round(M4.interval * fps); i++) gun.update(1 / fps) }
  assert.ok(gun.pitch > .1 && gun.heat >= 10, `sustained recoil at ${fps} FPS`)
  for (let i = 0; i < fps * 2; i++) gun.update(1 / fps)
  assert.ok(gun.pitch < .00001 && gun.heat === 0 && gun.kick < .00001, 'stop firing restores precision')
  gun.fire(); gun.reset(); assert.equal(gun.pitch + gun.yaw + gun.kick + gun.heat, 0, 'restart clears recoil')
  let remaining = M4.reload, cue = 0; const events = []
  while (remaining > 0) {
    remaining = Math.max(0, remaining - 1 / fps)
    while (cue < reloadCues.length && M4.reload - remaining >= reloadCues[cue].at) events.push(reloadCues[cue++].sound)
  }
  assert.deepEqual(events, ['reload', 'reloadEnd', 'bolt'], 'each reload cue occurs once even across frames')
}
assert.equal(reloadPose(0).magazine, 0)
assert.equal(reloadPose(M4.reload).reach, 0)
assert.equal(reloadPose(M4.reload - 1).magazine, 1, 'magazine fully removed during middle stage')
assert.equal(reloadPose(M4.reload - 1.5).magazine, 0, 'magazine seated before bolt')
assert.equal(reloadPose(M4.reload - 2.02).bolt, 1)
console.log('PASS: M4 movement accuracy, sustained recoil/recovery at 30/60/144 FPS, reload phases and sound cues.')
