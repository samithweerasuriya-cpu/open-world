import { AUDIO, CABIN, LIMITER, LOOPING, MUSIC, STRENGTH } from './spec.js';

const SILENT = 1e-5; // a level that is only fading towards nothing

/** interface: clicks and signals. They follow the effects volume, but no cabin dulls them and no pause stops them. */
export const BUSES = ['effects', 'ambience', 'interface'];

/** Change a level smoothly on the audio clock, so it also happens while nothing is drawn. Ends exactly on `value`. */
function glide(param, value, now, seconds) {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, seconds / 6);
  param.setValueAtTime(value, now + seconds);
}

/** Straight up to 70% of the ceiling, then bending: a peak the limiter was too slow for cannot pass. */
function ceilingCurve() {
  const curve = new Float32Array(1025);
  const knee = LIMITER.ceiling * 0.7;
  const room = LIMITER.ceiling - knee;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * 2; // covers twice full level; anything above stays at the end
    const size = Math.abs(x);
    curve[i] = Math.sign(x) * (size < knee ? size : knee + room * Math.tanh((size - knee) / room));
  }
  return curve;
}

/**
 * Plays sounds: effects and ambience, the cabin of a car around the listener, a gate that is closed while the
 * game is paused, a limiter, and the player's volume. Music comes in at the limiter. Clicks and signals go straight to the volume. Knows nothing about the game, so tests and the listening page use it too.
 * @param {BaseAudioContext} context
 * @param {Record<string, { bus?: string, level: number, gap?: number, near?: number, far?: number, exact?: boolean }>} sounds
 *   near, far: as in AUDIO, for what carries further or less. exact: always the same pitch and level
 * @param {Record<string, AudioBuffer[]>} buffers variants of each sound
 * @param {() => number} [random] 0 to 1
 */
export function createMixer(context, sounds, buffers, random = Math.random) {
  const gain = (value, to) => {
    const node = new GainNode(context, { gain: value });
    node.connect(to);
    return node;
  };
  const volume = gain(1, context.destination);
  const ceiling = new WaveShaperNode(context, { curve: ceilingCurve() });
  ceiling.connect(volume);
  const trim = gain(LIMITER.trim / 2, ceiling);
  const { threshold, knee, ratio, attack, release } = LIMITER;
  const limiter = new DynamicsCompressorNode(context, { threshold, knee, ratio, attack, release });
  limiter.connect(trim);
  // Moved by its detune, in steps of pitch, so the change sounds even all the way.
  const opened = 1200 * Math.log2(CABIN.outside / CABIN.inside);
  const cabin = new BiquadFilterNode(context, { type: 'lowpass', frequency: CABIN.inside, detune: opened, Q: 0 });
  const gate = gain(0, limiter);
  cabin.connect(gate);
  const tune = gain(1, limiter); // music: no cabin dulls it, and the start menu has it too
  const buses = Object.fromEntries(BUSES.map((name) => [name, gain(1, name === 'interface' ? volume : cabin)]));

  const voices = Array.from({ length: AUDIO.voices }, () => {
    const pan = new StereoPannerNode(context);
    const level = gain(0, pan);
    const filter = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.5 });
    filter.connect(level);
    return { filter, level, pan, bus: null, source: null, until: 0, length: 1, placed: false, x: 0, y: 0, z: 0, near: 0, far: 0, own: 0, cutoff: 0, heard: 0 };
  });
  const last = Object.fromEntries(Object.keys(sounds).map((id) => [id, { at: -Infinity, strength: 0, variant: -1 }]));
  const ear = { x: 0, y: 0, z: 0, rightX: 1, rightY: 0, rightZ: 0 };
  let open = false;
  let inside = false;

  const distanceTo = ({ x, y, z }) => Math.hypot(x - ear.x, y - ear.y, z - ear.z);
  const carry = (distance, near, far) => (distance >= far ? 0 : Math.min(1, near / distance) * (1 - distance / far));
  const side = ({ x, y, z }, distance) => {
    const right = (x - ear.x) * ear.rightX + (y - ear.y) * ear.rightY + (z - ear.z) * ear.rightZ;
    return (AUDIO.width * right) / (distance + 1.5); // 1.5: something at your feet is not at one ear
  };
  /** The one that will be missed least: nothing playing, else quiet, far away or nearly over. */
  const leastHeard = (now) => {
    let best = voices[0];
    let least = Infinity;
    for (const voice of voices) {
      if (voice.until <= now) return voice;
      const heard = (voice.heard * (voice.until - now)) / voice.length;
      if (heard < least) {
        least = heard;
        best = voice;
      }
    }
    return best;
  };

  const groups = [];

  /** One lasting sound of a group: its own low-pass, level and speed. Remembers what it was told while silent. */
  const createPart = (id, out) => {
    const level = gain(0, out);
    const filter = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.5 });
    filter.connect(level);
    return { id, level, filter, source: null, wanted: { level: 0, rate: 1, cutoff: STRENGTH.bright }, sent: { level: 0, rate: 1, cutoff: STRENGTH.bright } };
  };
  const follow = (param, part, key, now) => {
    const value = part.wanted[key];
    const before = part.sent[key];
    if (value === before || (value !== 0 && Math.abs(value - before) < before * LOOPING.least)) return;
    part.sent[key] = value;
    param.setTargetAtTime(value, now, LOOPING.smooth);
  };

  return {
    /**
     * Music: one long recording, outside the voices. It can be held and goes on later from where it was.
     * @param {AudioBuffer} buffer @param {number} fadeIn seconds @param {number} share of its full level
     */
    playMusic(buffer, fadeIn, share = 1) {
      const fade = gain(0, tune);
      const level = gain(MUSIC.level * share, fade);
      let source = null;
      let from = 0; // where in the piece the source began, and when
      let since = 0;
      let last = share;
      const player = {
        held: true,
        ended: false,
        go(seconds) {
          if (!player.held || player.ended) return;
          player.held = false;
          const now = context.currentTime;
          const mine = (source = new AudioBufferSourceNode(context, { buffer }));
          mine.connect(level);
          mine.onended = () => {
            mine.disconnect();
            if (source === mine && !player.held) player.ended = true;
          };
          since = now;
          mine.start(now, from);
          glide(fade.gain, 1, now, seconds);
        },
        /** Fades out and remembers the place, unless it is about to end. */
        hold(seconds) {
          if (player.held || player.ended) return;
          player.held = true;
          const now = context.currentTime;
          from += now - since;
          player.ended = from >= buffer.duration - 1;
          glide(fade.gain, 0, now, seconds);
          source.stop(now + seconds);
        },
        level(value, seconds) {
          if (Math.abs(value - last) < 0.02) return;
          last = value;
          level.gain.setTargetAtTime(MUSIC.level * value, context.currentTime, seconds / 3);
        },
        stop(seconds) {
          player.hold(seconds);
          player.ended = true;
        },
      };
      player.go(fadeIn);
      return player;
    },
    /**
     * Sounds without an end that belong together, such as the parts of one engine. They stay outside the
     * voices for single sounds, start at the same moment and keep step as long as their speeds stay in proportion.
     * @param {string[]} ids of buffers made to be repeated
     * @param {string} [bus]
     * @param {boolean} [placed] can be moved from side to side with `place`
     */
    createLoops(ids, bus = 'effects', placed = false) {
      const pan = placed ? new StereoPannerNode(context) : null;
      pan?.connect(buses[bus]);
      const out = gain(0, pan ?? buses[bus]);
      const parts = ids.map((id) => createPart(id, out));
      let on = false;
      let silentAt = 0;
      const group = {
        /** Whether it is meant to sound. */
        get on() {
          return on;
        },
        /** Whether anything still runs, a fade included. */
        get running() {
          return parts[0].source !== null;
        },
        start(fade = LOOPING.fadeIn) {
          if (on || !parts.every(({ id }) => buffers[id]?.length)) return;
          on = true;
          const now = context.currentTime;
          if (!group.running) {
            for (const part of parts) {
              const { level, rate, cutoff } = Object.assign(part.sent, part.wanted);
              part.source = new AudioBufferSourceNode(context, { buffer: buffers[part.id][0], loop: true, playbackRate: rate });
              part.source.connect(part.filter);
              for (const [param, value] of [[part.level.gain, level], [part.filter.frequency, cutoff]]) {
                param.cancelScheduledValues(0);
                param.setValueAtTime(value, now);
              }
              part.source.start(now);
            }
          }
          glide(out.gain, 1, now, fade);
        },
        /** Fades out; `update` ends the sources once nothing is heard. */
        stop(fade = LOOPING.fadeOut) {
          if (!on) return;
          on = false;
          const now = context.currentTime;
          silentAt = now + fade;
          glide(out.gain, 0, now, fade);
        },
        /**
         * Every frame. Takes effect smoothly, so any value may follow any other.
         * @param {number} index place in `ids`
         * @param {number} level
         * @param {number} rate 1 is as made
         * @param {number} cutoff Hz of the low-pass
         */
        set(index, level, rate, cutoff) {
          const { wanted } = parts[index];
          wanted.level = level < SILENT ? 0 : level;
          wanted.rate = rate;
          wanted.cutoff = cutoff;
        },
        /** @param {number} side -1 left to 1 right */
        place(side) {
          if (group.running) pan.pan.setTargetAtTime(side, context.currentTime, LOOPING.smooth);
          else pan.pan.value = side;
        },
        /** After the last `set` of a frame. */
        update() {
          if (!group.running) return;
          const now = context.currentTime;
          if (!on && now > silentAt) {
            for (const part of parts) {
              part.source.stop();
              part.source.disconnect();
              part.source = null;
            }
            return;
          }
          for (const part of parts) {
            follow(part.level.gain, part, 'level', now);
            follow(part.source.playbackRate, part, 'rate', now);
            follow(part.filter.frequency, part, 'cutoff', now);
          }
        },
      };
      groups.push(group);
      return group;
    },
    /** Groups of loops that run now. */
    get looping() {
      let n = 0;
      for (const group of groups) if (group.running) n += 1;
      return n;
    },
    get open() {
      return open;
    },
    /** Sounds playing now. */
    get playing() {
      let n = 0;
      for (const voice of voices) if (voice.until > context.currentTime) n += 1;
      return n;
    },
    /** Let sound through, or fade to silence. */
    setOpen(on) {
      if (on === open) return;
      open = on;
      glide(gate.gain, on ? 1 : 0, context.currentTime, AUDIO.fade);
    },
    /** @param {{ master: number, effects: number, ambience: number, music?: number, muted: boolean }} levels 0 to 1, as on a slider */
    setVolumes({ master, effects, ambience, music = 1, muted }) {
      const now = context.currentTime;
      // Squared: the ear hears the middle of the slider as about half as loud.
      glide(volume.gain, muted ? 0 : master ** 2, now, 0.05);
      glide(buses.effects.gain, effects ** 2, now, 0.05);
      glide(buses.interface.gain, effects ** 2, now, 0.05);
      glide(buses.ambience.gain, ambience ** 2, now, 0.05);
      glide(tune.gain, music ** 2, now, 0.05);
    },
    get inside() {
      return inside;
    },
    /** Duller, as from inside a closed car. */
    setInside(on) {
      if (on === inside) return;
      inside = on;
      glide(cabin.detune, on ? 0 : opened, context.currentTime, CABIN.seconds);
    },
    /** Where the listener is, and which way is right. Call `update` afterwards. */
    listen(x, y, z, rightX, rightY, rightZ) {
      ear.x = x;
      ear.y = y;
      ear.z = z;
      ear.rightX = rightX;
      ear.rightY = rightY;
      ear.rightZ = rightZ;
    },
    /** Move everything that plays relative to the listener. */
    update() {
      const now = context.currentTime;
      for (const voice of voices) {
        if (!voice.placed || voice.until <= now) continue;
        const distance = distanceTo(voice);
        voice.heard = voice.own * carry(distance, voice.near, voice.far);
        voice.level.gain.setTargetAtTime(voice.heard, now, AUDIO.update);
        voice.pan.pan.setTargetAtTime(side(voice, distance), now, AUDIO.update);
        voice.filter.frequency.setTargetAtTime(voice.cutoff / (1 + distance / STRENGTH.air), now, AUDIO.update);
      }
    },
    /**
     * Play a sound once.
     * @param {string} id
     * @param {number} strength 0 to 1: louder and brighter
     * @param {{ x: number, y: number, z: number } | null} [at] where; null is right at the listener
     * @param {number} [variant] which one; by default a different one from last time
     * @returns {boolean} whether it plays: not when too far away, too soon after the same sound, or crowded out
     */
    play(id, strength, at = null, variant = -1, pitch = 1) {
      const list = buffers[id];
      const { level, gap = 0, bus = 'effects', near = AUDIO.near, far = AUDIO.far, exact = false } = sounds[id];
      const vary = (amount) => (exact ? 1 : 1 + (random() * 2 - 1) * amount);
      if (!list?.length) return false;
      const now = context.currentTime;
      const before = last[id];
      if (now - before.at < gap && strength < before.strength + AUDIO.louder) return false;

      const distance = at ? distanceTo(at) : 0;
      const own = level * STRENGTH.quiet ** (1 - strength) * vary(STRENGTH.level);
      const heard = own * (at ? carry(distance, near, far) : 1);
      if (heard < AUDIO.quietest) return false;
      const voice = leastHeard(now);
      const taken = voice.until > now;
      if (taken && (voice.heard * (voice.until - now)) / voice.length >= heard) return false;

      let pick = variant;
      if (pick < 0) {
        pick = Math.floor(random() * list.length);
        if (pick === before.variant) pick = (pick + 1) % list.length;
      }
      before.at = now;
      before.strength = strength;
      before.variant = pick;

      let start = now;
      if (taken) {
        start += AUDIO.steal;
        voice.level.gain.cancelScheduledValues(now);
        voice.level.gain.setTargetAtTime(0, now, AUDIO.steal / 5);
        voice.source.stop(start);
      }
      const rate = vary(STRENGTH.pitch) * pitch;
      const source = new AudioBufferSourceNode(context, { buffer: list[pick], playbackRate: rate });
      source.connect(voice.filter);
      if (voice.bus !== bus) {
        if (voice.bus) voice.pan.disconnect();
        voice.pan.connect(buses[bus]);
        voice.bus = bus;
      }
      voice.source = source;
      voice.length = list[pick].duration / rate;
      voice.until = start + voice.length;
      voice.placed = at !== null;
      if (at) {
        voice.x = at.x;
        voice.y = at.y;
        voice.z = at.z;
        voice.near = near;
        voice.far = far;
      }
      voice.own = own;
      voice.heard = heard;
      voice.cutoff = STRENGTH.dull * (STRENGTH.bright / STRENGTH.dull) ** strength;
      for (const [param, value] of [
        [voice.level.gain, heard],
        [voice.pan.pan, at ? side(at, distance) : 0],
        [voice.filter.frequency, voice.cutoff / (1 + distance / STRENGTH.air)],
      ]) {
        if (!taken) param.cancelScheduledValues(now);
        param.setValueAtTime(value, start);
      }
      source.start(start);
      return true;
    },
  };
}
