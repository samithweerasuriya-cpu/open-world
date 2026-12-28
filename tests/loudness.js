/**
 * How loud a sound is to the ear, in dB: A-weighted, the loudest 50 ms. Full level is 0 dB for a square wave.
 * Laptop speakers play almost nothing below about 200 Hz; `above` leaves out everything below that many Hz,
 * `below` everything above.
 */
const WINDOW = 0.05;
export const LAPTOP = 250; // Hz

/** In place, both lists as long as a power of two. */
function fourier(re, im, back) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const angle = ((back ? 2 : -2) * Math.PI * k) / size;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** The A curve of IEC 61672, as a factor; 1 at 1000 Hz. */
export function weightA(hz) {
  const f = hz * hz;
  return (1.2589 * 12194 ** 2 * f * f) / ((f + 20.6 ** 2) * Math.sqrt((f + 107.7 ** 2) * (f + 737.9 ** 2)) * (f + 12194 ** 2));
}

/**
 * @param {Float32Array} data
 * @param {number} rate samples a second
 * @param {number} [above] Hz
 * @param {number} [below] Hz
 * @returns {number} dB
 */
export function loudness(data, rate, above = 0, below = Infinity) {
  const n = 2 ** Math.ceil(Math.log2(data.length + WINDOW * rate));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(data);
  fourier(re, im, false);
  for (let i = 0; i < n; i++) {
    const hz = (Math.min(i, n - i) * rate) / n;
    const k = hz < above || hz > below ? 0 : weightA(hz) / n;
    re[i] *= k;
    im[i] *= k;
  }
  fourier(re, im, true);
  const width = Math.round(WINDOW * rate);
  let sum = 0;
  let most = 0;
  for (let i = 0; i < n; i++) {
    sum += re[i] ** 2 - (i >= width ? re[i - width] ** 2 : 0);
    if (sum > most) most = sum;
  }
  return 10 * Math.log10(most / width + 1e-12);
}
