/**
 * Maths for everything that decides a city. Browsers may differ in the last digit of Math.sin, atan2, exp, hypot and
 * pow, and one digit can decide between two houses. These use only + - * / and Math.sqrt, which are exact everywhere,
 * and carry about 30 digits before they round. Slower than Math: not for code that runs every frame.
 *
 * Numbers with 30 digits are pairs [high, low]; the pair is their sum.
 */

const SPLIT = 134217729; // 2^27 + 1
const PI = [3.141592653589793, 1.2246467991473532e-16];
const HALF_PI = [1.5707963267948966, 6.123233995736766e-17, -1.4973849048591833e-33];
const LN2 = 0.6931471805599453;

const join = (a, b) => {
  const high = a + b;
  return [high, b - (high - a)];
};
const sum = (a, b) => {
  const high = a + b;
  const c = high - a;
  return [high, (a - (high - c)) + (b - c)];
};
const product = (a, b) => {
  const high = a * b;
  const [p, q] = [SPLIT * a, SPLIT * b];
  const [a1, b1] = [p - (p - a), q - (q - b)];
  const [a2, b2] = [a - a1, b - b1];
  return [high, ((a1 * b1 - high) + a1 * b2 + a2 * b1) + a2 * b2];
};
const add = (x, y) => {
  const [s, e] = sum(x[0], y[0]);
  const [t, f] = sum(x[1], y[1]);
  const [u, v] = join(s, e + t);
  return join(u, v + f);
};
const minus = (x) => [-x[0], -x[1]];
const times = (x, y) => {
  const [p, e] = product(x[0], y[0]);
  return join(p, e + (x[0] * y[1] + x[1] * y[0]));
};
const over = (x, y) => {
  const q = x[0] / y[0];
  const r = add(x, minus(times(y, [q, 0])));
  const p = r[0] / y[0];
  const s = add(r, minus(times(y, [p, 0])));
  return add(join(q, p), [s[0] / y[0], 0]);
};

/** 1/n! as pairs, for the series of sine and cosine. */
const PART = [[1, 0]];
for (let n = 1; n < 28; n++) PART.push(over(PART[n - 1], [n, 0]));

/** Sine and cosine as pairs. */
function turnOf(x) {
  const k = Math.round(x / HALF_PI[0]);
  let r = [x, 0];
  if (k !== 0) {
    r = add(r, minus(product(k, HALF_PI[0])));
    r = add(r, minus(product(k, HALF_PI[1])));
    r = add(r, [-k * HALF_PI[2], 0]);
  }
  const back = minus(times(r, r));
  const series = (last) => {
    let total = PART[last];
    for (let n = last - 2; n >= 0; n -= 2) total = add(times(total, back), PART[n]);
    return total;
  };
  const [s, c] = [times(series(27), r), series(26)];
  const quarter = ((k % 4) + 4) % 4;
  return quarter === 0 ? [s, c] : quarter === 1 ? [c, minus(s)] : quarter === 2 ? [minus(s), minus(c)] : [minus(c), s];
}

/** Sine and cosine to about 15 digits, for angles from 0 to a quarter turn. */
function roughTurn(x) {
  let [s, c] = [0, 0];
  for (let n = 21; n > 0; n -= 2) s = PART[n][0] - s * x * x;
  for (let n = 20; n >= 0; n -= 2) c = PART[n][0] - c * x * x;
  return [s * x, c];
}

export const sin = (x) => (x === 0 ? x : turnOf(x)[0][0]);
export const cos = (x) => turnOf(x)[1][0];
export function tan(x) {
  if (x === 0) return x;
  const [s, c] = turnOf(x);
  return over(s, c)[0];
}

export function atan2(y, x) {
  if (y === 0) return x > 0 || Object.is(x, 0) ? y : Object.is(y, -0) ? -PI[0] : PI[0];
  if (x === 0) return y > 0 ? HALF_PI[0] : -HALF_PI[0];
  const [p, q] = [Math.abs(y), Math.abs(x)];
  const small = p < q ? p / q : q / p;
  // A rough angle, made better twice in plain numbers and once with 30 digits.
  let rough = small * (0.9724 - 0.1919 * small * small);
  if (p >= q) rough = HALF_PI[0] - rough;
  for (let i = 0; i < 2; i++) {
    const [s, c] = roughTurn(rough);
    const off = (p * c - q * s) / (q * c + p * s);
    rough += off - (off * off * off) / 3;
  }
  const [s, c] = turnOf(rough);
  let angle = add([rough, 0], over(add(times([p, 0], c), minus(times([q, 0], s))), add(times([q, 0], c), times([p, 0], s))));
  if (x < 0) angle = add(PI, minus(angle));
  return y < 0 ? -angle[0] : angle[0];
}

export const asin = (x) => atan2(x, Math.sqrt((1 - x) * (1 + x)));
export const acos = (x) => atan2(Math.sqrt((1 - x) * (1 + x)), x);

/** Length of a flat vector. Quick, and without garbage. */
export function hypot(x, z) {
  const [a, b] = [Math.abs(x), Math.abs(z)];
  const most = a > b ? a : b;
  if (most === 0) return 0;
  const [m, n] = [a / most, b / most];
  return Math.sqrt(m * m + n * n) * most;
}

export const square = (x) => x * x;
export const cube = (x) => times(product(x, x), [x, 0])[0];

/** x to any power, for x from 0. To about 15 digits: it shapes the sea bed and is called for every point of it. */
export function pow(x, power) {
  if (x === 0) return power === 0 ? 1 : 0;
  let [m, doublings] = [x, 0];
  while (m > 1.5) [m, doublings] = [m / 2, doublings + 1];
  while (m < 0.75) [m, doublings] = [m * 2, doublings - 1];
  const t = (m - 1) / (m + 1);
  let log = 0;
  for (let n = 27; n > 0; n -= 2) log = 1 / n + log * t * t;
  const wanted = (2 * t * log + doublings * LN2) * power;
  const k = Math.round(wanted / LN2);
  const r = wanted - k * LN2;
  let out = 1;
  for (let n = 16; n > 0; n--) out = 1 + (out * r) / n;
  for (let i = 0; i < Math.abs(k); i++) out = k > 0 ? out * 2 : out / 2;
  return out;
}

/**
 * True when a is less than b by more than a rounding error. For choosing the best of several: sides and shapes that
 * match in the plan give values that differ in the last digits only, and then the first one is to win.
 */
export const clearlyLess = (a, b) => a < b - 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
