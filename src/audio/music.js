import { VERSIONS } from './music-pieces.js';
import { MUSIC } from './spec.js';

/**
 * Decides when music is heard. Between two pieces it is quiet for a while, and each time a piece is played the other way.
 * One piece at a time is made, in a worker, and thrown away after it was heard.
 * @param {{ play: Function }} track of the mixer
 * @param {(id: string, version: number) => Promise<AudioBuffer | null>} make
 * @param {() => number} [random] 0 to 1
 */
export function createMusic(track, make, random = Math.random) {
  const { quiet, fade, first } = MUSIC;
  const versions = {};
  let piece = null; // what plays or is held: { id, player }
  let wanted = null; // being made
  let place = null;
  let wait = 0; // seconds of quiet that are left

  const pause = (id) => quiet[id][0] + (quiet[id][1] - quiet[id][0]) * random();
  const begin = (id) => {
    const version = versions[id] ?? 0;
    const mine = (wanted = { id, buffer: null, ready: false });
    make(id, version).then((buffer) => {
      mine.buffer = buffer;
      mine.ready = true;
    });
  };
  const drop = (seconds) => {
    piece?.player.stop(seconds);
    piece = wanted = null;
  };
  return {
    /** The piece that is heard, or null. */
    get playing() {
      return piece && !piece.player.held ? piece.id : null;
    },
    get wait() {
      return wait;
    },
    /**
     * A few times a second.
     * @param {number} dt
     * @param {{ id: string | null, held: boolean, rain: number }} now id: the piece that belongs here, or null; held: the game
     *   stands still, so it goes on later from where it was; rain: 0 to 1
     */
    update(dt, { id, held, rain, slowly = false }) {
      if (held) {
        piece?.player.hold(slowly ? fade.out : fade.pause);
        return;
      }
      if (piece?.player.ended) {
        piece = null;
        wait = pause(place);
      }
      if (id !== place) {
        const before = place;
        const cut = piece !== null;
        drop(fade.out);
        place = id;
        if (id) wait = before === null && wait > 0 ? wait : first[id]; // a race in between does not shorten the quiet
        else if (cut) wait = pause(before);
      }
      if (id === null) {
        wait = Math.max(0, wait - dt);
        return;
      }
      if (piece) {
        piece.player.go(fade.in);
        piece.player.level(1 - MUSIC.rain * rain, fade.level);
        return;
      }
      wait -= dt;
      if (wait > MUSIC.ahead) return;
      if (!wanted) begin(id);
      if (wait > 0 || !wanted.ready) return;
      const { buffer } = wanted;
      wanted = null;
      if (!buffer) { // could not be made: try again much later
        wait = quiet[id][1];
        return;
      }
      versions[id] = ((versions[id] ?? 0) + 1) % VERSIONS;
      piece = { id, player: track.play(buffer, fade.in, 1 - MUSIC.rain * rain) };
    },
    /** Silence at once, for good. */
    stop: () => drop(0),
  };
}

/**
 * Which piece belongs to this moment, for `update` above.
 * @param {object} out filled in @param {{ started: boolean, hidden: boolean }} at started: the player has left the start menu
 */
export function musicFor(out, ctx, { started, hidden }, dt) {
  const { hours: [from, to], calm, hurried, patience } = MUSIC.city;
  out.rain = started ? ctx.weather?.now.rain ?? 0 : 0;
  out.slowly = Boolean(started && ctx.photo?.open);
  out.held = hidden || (started && ctx.loop.paused);
  if (!started) {
    out.id = 'last-ferry';
    return out;
  }
  if (out.held) return out;
  const hour = (ctx.clock?.minutes ?? 720) / 60;
  const { vehicleId } = ctx.player.state;
  const speed = vehicleId === null ? 0 : Math.abs(ctx.entities.get(vehicleId, 'vehicle')?.speed ?? 0);
  const on = out.id === 'grey-water';
  out.fast = speed > (on ? hurried : calm) ? (out.fast ?? 0) + dt : 0;
  const busy = ctx.race?.phase === 'countdown' || ctx.race?.active || ctx.runs?.active || ctx.vitals?.down;
  const calmNow = on ? out.fast < patience : out.fast === 0;
  out.id = (hour >= from || hour < to) && !busy && calmNow ? 'grey-water' : null;
  return out;
}

/** Makes pieces in a worker of its own. Without one there is no music: it never holds up a frame. */
export function createMusicMaker(context, by, open = () => new Worker(new URL('./music-worker.js', import.meta.url), { type: 'module' })) {
  return (id, version) => new Promise((resolve) => {
    let worker = null;
    const end = (buffer) => {
      worker?.terminate();
      resolve(buffer);
    };
    try {
      worker = open();
      worker.onerror = (event) => {
        event.preventDefault?.();
        end(null);
      };
      worker.onmessage = ({ data: { data, rate } }) => {
        const buffer = new AudioBuffer({ length: data.length, sampleRate: rate });
        buffer.copyToChannel(data, 0);
        end(buffer);
      };
      worker.postMessage({ id, version, by });
    } catch {
      end(null);
    }
  });
}
