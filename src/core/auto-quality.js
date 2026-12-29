import { AUTO_QUALITY, CROWD_GUARD, TOO_SLOW } from '../config.js';

const LEVELS = ['phone', 'low', 'medium', 'high'];
const IGNORE = 0.25; // seconds; a hidden window, not a slow frame
const FRAME_MS = 1000 / 60;

/**
 * Watches frames and asks for a lower level when they stay slow, or are about to. It never steps up
 * again, so the picture does not flicker between levels.
 *
 * It judges whole slots of a second, and acts when each of the last `slots` shows one of these, and the late
 * frames are not getting fewer: many late frames, or a few late ones while the graphics chip has hardly any
 * time left. GPU time alone proves nothing: on battery the chip slows down until it just keeps up. So one hitch, however long, is never enough. Frames right after a piece of city was built say nothing about the level
 * and are left out. Frames that stay slow on average count even then.
 *
 * `lowest` is as far as it goes: only phones have a level below low.
 * On ultra it changes nothing, but suggests an even 30 fps when `advise.wanted()` says so.
 * @param {{ level: () => string, lower: (name: string) => void, target?: () => number,
 *   advise?: { wanted: () => boolean, give: () => void } }} hooks
 *   target: milliseconds the frame limit gives a frame, 0 without a limit
 */
export function createAutoQuality({ level, lower, lowest = 'low', target = () => 0, advise = null }) {
  const { slots, slotSeconds, late, lateBusy, busy, afterBuild } = AUTO_QUALITY;
  const shares = new Float64Array(slots); // late frames in each slot, oldest first
  const gpu = new Float64Array(240);
  let settling = AUTO_QUALITY.settle;
  let slowFor = 0;
  let average = 0;
  let heavySlots = 0; // in a row
  let sinceBuild = Infinity;
  const slot = { seconds: 0, frames: 0, late: 0, gpu: 0 };

  const clearSlot = () => {
    slot.seconds = slot.frames = slot.late = slot.gpu = 0;
  };
  const forget = () => {
    clearSlot();
    heavySlots = 0;
  };
  /** Does this second say that the level is too heavy? */
  const isHeavy = (share) => {
    if (share >= late) return true;
    if (share < lateBusy || !slot.gpu) return false;
    return gpu.subarray(0, slot.gpu).sort()[slot.gpu >> 1] >= busy * Math.max(FRAME_MS, target());
  };
  /** Fewer late frames in the newer half: whatever it was, it is passing. */
  const isFalling = () => {
    let change = 0;
    let all = 0;
    for (let i = 0; i < slots; i++) {
      change += i < slots / 2 ? -shares[i] : shares[i];
      all += shares[i];
    }
    return change < -AUTO_QUALITY.falling * all;
  };
  /** Adds a frame. True when the last `slots` seconds were all too heavy. */
  const watch = (dt, slow, gpuMs) => {
    slot.seconds += dt;
    slot.frames += 1;
    if (dt * 1000 > slow) slot.late += 1;
    if (gpuMs !== null && slot.gpu < gpu.length) gpu[slot.gpu++] = gpuMs;
    if (slot.seconds < slotSeconds) return false;
    const share = slot.late / slot.frames;
    heavySlots = isHeavy(share) ? heavySlots + 1 : 0;
    shares.copyWithin(0, 1);
    shares[slots - 1] = share;
    clearSlot();
    return heavySlots >= slots && !isFalling();
  };

  const auto = {
    enabled: false,
    /** Start again after a change of level or limit: new shaders make the first frames slow. */
    reset() {
      settling = AUTO_QUALITY.settle;
      slowFor = 0;
      average = 0;
      forget();
    },
    /**
     * @param {number} dt seconds since the last frame while playing
     * @param {number | null} gpuMs a new reading of the graphics chip's time, null if there is none
     * @param {number} buildMs time this frame spent on building or removing pieces of the city
     */
    update(dt, gpuMs = null, buildMs = 0) {
      // Work of one frame makes the next ones late.
      const building = sinceBuild < afterBuild;
      sinceBuild = buildMs >= AUTO_QUALITY.buildMs ? 0 : sinceBuild + 1;
      if (!(auto.enabled || advise?.wanted())) return;
      if (dt > IGNORE) {
        forget();
        return;
      }
      if (settling > 0) {
        settling -= dt;
        return;
      }
      const slow = Math.max(AUTO_QUALITY.slowFrameMs, target() * AUTO_QUALITY.slack);
      average = average ? average + (dt - average) * Math.min(1, dt * 4) : dt;
      slowFor = average * 1000 > slow ? slowFor + dt : 0;
      const heavy = !building && watch(dt, slow, gpuMs);
      if (slowFor < AUTO_QUALITY.seconds && !heavy) return;
      if (!auto.enabled) {
        auto.reset();
        advise.give();
        return;
      }
      if (level() === lowest) return;
      const next = LEVELS[LEVELS.indexOf(level()) - 1];
      if (!next) return;
      auto.reset();
      lower(next);
    },
  };
  return auto;
}

/**
 * For phones: sends the traffic and the people away while the game still runs well enough, so before it stutters. Two signs, each for some seconds
 * in a row: the work of a frame leaves hardly any time, or the first frames come late.
 * @param {{ wanted: () => boolean, target: () => number, stop: () => void }} hooks
 *   wanted: there is a crowd that the player did not pick; target: milliseconds the frame limit gives a frame, 0 without a limit
 */
export function createCrowdGuard({ wanted, target, stop }) {
  let settling = AUTO_QUALITY.settle;
  let [seconds, frames, late, work, heavy, sinceBuild] = [0, 0, 0, 0, 0, Infinity];
  const clear = () => {
    seconds = frames = late = work = 0;
  };
  return {
    reset() {
      settling = AUTO_QUALITY.settle;
      heavy = 0;
      clear();
    },
    /** @param {number} dt seconds since the last frame @param {number} workMs of this frame @param {number} buildMs of it spent on pieces of the city */
    update(dt, workMs, buildMs = 0) {
      if (!wanted()) return;
      if (dt > IGNORE) {
        heavy = 0;
        clear();
        return;
      }
      if (settling > 0) {
        settling -= dt;
        return;
      }
      sinceBuild = buildMs >= AUTO_QUALITY.buildMs ? 0 : sinceBuild + 1;
      if (sinceBuild < AUTO_QUALITY.afterBuild) return;
      const time = Math.max(FRAME_MS, target());
      seconds += dt;
      frames += 1;
      work += workMs;
      if (dt * 1000 > time * AUTO_QUALITY.slack) late += 1;
      if (seconds < 1) return;
      heavy = work / frames > time * CROWD_GUARD.work || late / frames > CROWD_GUARD.late ? heavy + 1 : 0;
      clear();
      if (heavy < CROWD_GUARD.seconds) return;
      heavy = 0;
      stop();
    },
  };
}

/** Tells once when a device cannot hold `TOO_SLOW.fps` on its lowest level. @param {() => void} tell */
export function createSlowNotice(tell) {
  let average = 0;
  let seconds = 0;
  let told = false;
  return (dt) => {
    if (told || dt > IGNORE * 4) return;
    average = average ? average + (dt - average) * Math.min(1, dt) : dt;
    seconds = average > 1 / TOO_SLOW.fps ? seconds + dt : 0;
    if (seconds < TOO_SLOW.seconds) return;
    told = true;
    tell();
  };
}
