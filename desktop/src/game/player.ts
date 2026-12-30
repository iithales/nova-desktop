import * as T from 'three'
import type { GameWorld } from './world'

const STEP = 1 / 90, RADIUS = .32, EYE_HEIGHT = 1.65, MAX_STEP = .5
export function createPlayerController(world: GameWorld) {
  const position = world.spawn.clone(), previous = position.clone(), eye = position.clone()
  const collider = world.capsule(position), trial = collider.clone()
  const displacement = new T.Vector3(), velocity = new T.Vector3(), interpolated = new T.Vector3()
  let accumulator = 0, vertical = 0, grounded = false, jumpQueued = false, stepFloor: number | undefined
  function place(target: typeof collider, feet: T.Vector3) {
    target.start.copy(feet); target.start.y += RADIUS
    target.end.copy(feet); target.end.y += 1.42
  }
  function reset(point = world.spawn) {
    position.copy(point); previous.copy(point); eye.copy(point); eye.y += EYE_HEIGHT
    velocity.set(0, 0, 0); accumulator = vertical = 0; grounded = false; jumpQueued = false; stepFloor = undefined
    place(collider, position)
  }
  function step(targetVelocity: T.Vector3) {
    previous.copy(position)
    velocity.lerp(targetVelocity, 1 - Math.exp(-(grounded ? 24 : 8) * STEP))
    if (jumpQueued && grounded) { vertical = 6; grounded = false; stepFloor = undefined }
    jumpQueued = false
    // Probe beyond the capsule's leading edge: the old centre-only probe hit
    // the vertical riser before it could ever see the top of a stair.
    let supportedStep = false
    if ((grounded || stepFloor !== undefined) && vertical <= 0 && velocity.lengthSq() > .01) {
      const speed = velocity.length(), reach = RADIUS + speed * STEP + .025
      const x = position.x + velocity.x / speed * reach, z = position.z + velocity.z / speed * reach
      const floor = world.floor(x, z, position.y + MAX_STEP + .02, MAX_STEP + .07)
      if (floor !== undefined && floor - position.y <= MAX_STEP &&
          (floor - position.y > .025 || (stepFloor !== undefined && Math.abs(floor - stepFloor) < .03))) {
        // Check the whole capsule at the elevated pose to reject low ceilings.
        interpolated.set(position.x, floor + .002, position.z); place(trial, interpolated)
        const hit = world.tree.capsuleIntersect(trial)
        if (!hit || (hit.normal.y > .55 && hit.depth < .025)) {
          position.y = floor + .002; vertical = 0; stepFloor = floor; supportedStep = true
        }
      }
    }
    if (!supportedStep) stepFloor = undefined
    place(collider, position)
    vertical -= 18 * STEP
    displacement.set(velocity.x * STEP, vertical * STEP, velocity.z * STEP)
    collider.translate(displacement)
    grounded = supportedStep
    for (let pass = 0; pass < 3; pass++) {
      const hit = world.tree.capsuleIntersect(collider)
      if (!hit) break
      collider.translate(displacement.copy(hit.normal).multiplyScalar(hit.depth + .0001))
      if (hit.normal.y > .55) { grounded = true; vertical = Math.max(0, vertical) }
      else if (hit.normal.y < -.55) vertical = Math.min(0, vertical)
    }
    position.copy(collider.start); position.y -= RADIUS
    // Retain ground contact across triangle seams and shallow descending ramps.
    if (vertical <= 0) {
      const floor = world.floor(position.x, position.z, position.y + .08, .18)
      if (floor !== undefined && position.y - floor >= -.02 && position.y - floor < .1) {
        position.y = floor + .001; vertical = 0; grounded = true; stepFloor = undefined
      }
    }
  }
  reset()
  return {
    position, eye,
    get grounded() { return grounded },
    reset,
    jump() { if (grounded) jumpQueued = true },
    update(dt: number, targetVelocity: T.Vector3) {
      accumulator += Math.min(dt, .1)
      while (accumulator >= STEP) { step(targetVelocity); accumulator -= STEP }
      interpolated.lerpVectors(previous, position, accumulator / STEP)
      eye.x = interpolated.x; eye.z = interpolated.z
      // Physics remains on the true surface; eye height eases only over stairs/seams.
      const targetY = interpolated.y + EYE_HEIGHT
      eye.y += (targetY - eye.y) * (1 - Math.exp(-(grounded ? 18 : 35) * dt))
      return eye
    },
  }
}
