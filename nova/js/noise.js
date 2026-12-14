// --- NOISE (random variation) for ball parameters ---
// Each ball / variant can carry a noise object at index NOISE_IDX:
//   { speed, spin, height, drop, bpm }  (amplitude, in the field's own units)
// When the ball is thrown, every value is drawn uniformly in [value - noise, value + noise],
// limited to the field's valid range. Noise works on every variant independently,
// so variants and noise can be combined freely.

import { SPIN_LIMITS, RPM_MIN, RPM_MAX } from './constants.js';
import { clamp } from './utils.js';

export const NOISE_IDX = 11;
export const LEGACY_SCATTER_IDX = 10;

// Field definitions: valid range and the step the value is rounded to
export const NOISE_FIELDS = {
    speed:  { min: 0,   max: 10,  step: 0.5 },
    spin:   { min: 0,   max: 10,  step: 0.5 },
    height: { min: -50, max: 100, step: 1 },
    drop:   { min: -10, max: 10,  step: 0.5 },
    bpm:    { min: 30,  max: 90,  step: 1 }
};

export function calculateRPMs(speed, spin, type) {
    const baseSpeed = 970 + (630.5 * speed);
    const spinFactor = 342 * spin;
    let top, bot;
    if (type === 'top') { top = baseSpeed + spinFactor; bot = baseSpeed - spinFactor; }
    else { top = baseSpeed - spinFactor; bot = baseSpeed + spinFactor; }
    return { top: Math.round(clamp(top, RPM_MIN, RPM_MAX)), bot: Math.round(clamp(bot, RPM_MIN, RPM_MAX)) };
}

export function maxSpinFor(speed) {
    const key = (Math.round(speed * 2) / 2).toString();
    return SPIN_LIMITS[key] ?? 10;
}

// Read the noise object of a ball, migrating the old "scatter" (index 10, drop only)
export function getNoise(ball) {
    let n = ball[NOISE_IDX];
    if (!n || typeof n !== 'object') n = {};
    const legacy = Number(ball[LEGACY_SCATTER_IDX]) || 0;
    if (legacy > 0 && !(n.drop > 0)) n.drop = legacy;
    return n;
}

// Make sure the ball has a clean noise object (and no more legacy scatter)
export function ensureNoise(ball) {
    const n = getNoise(ball);
    ball[NOISE_IDX] = n;
    if (ball.length > LEGACY_SCATTER_IDX) ball[LEGACY_SCATTER_IDX] = 0;
    return n;
}

export function sanitizeNoiseValue(field, val) {
    const def = NOISE_FIELDS[field];
    val = parseFloat(val);
    if (!def || isNaN(val) || val < 0) return 0;
    const maxAmp = def.max - def.min;
    val = Math.round(val / def.step) * def.step;
    return clamp(val, 0, maxAmp);
}

export function hasNoise(ball) {
    const n = getNoise(ball);
    return Object.keys(NOISE_FIELDS).some(k => Number(n[k]) > 0);
}

// Uniform random value in [base - amp, base + amp] ∩ [min, max], rounded to the field's step
function randomAround(base, amp, min, max, step) {
    if (!(amp > 0)) return base;
    const lo = Math.max(min, base - amp);
    const hi = Math.min(max, base + amp);
    if (hi <= lo) return clamp(base, min, max);
    const steps = Math.floor((hi - lo) / step + 1e-9);
    const value = lo + Math.floor(Math.random() * (steps + 1)) * step;
    return Math.round(value / step) * step;
}

// Returns a NEW ball array with noise applied (the stored ball is not modified).
// Ball layout: [top, bot, height, drop, freq%, reps, active, speed, spin, type, scatter, noise]
export function applyNoise(ball) {
    const out = [...ball];
    const n = getNoise(ball);
    if (!hasNoise(ball)) return out;

    // Speed + spin -> motor RPMs
    if ((n.speed > 0 || n.spin > 0) && out[7] !== undefined) {
        const F = NOISE_FIELDS;
        const speed = randomAround(Number(out[7]), Number(n.speed) || 0, F.speed.min, F.speed.max, F.speed.step);
        const maxSpin = maxSpinFor(speed);
        const baseSpin = Math.min(Number(out[8]), maxSpin);
        const spin = randomAround(baseSpin, Number(n.spin) || 0, F.spin.min, maxSpin, F.spin.step);
        const rpm = calculateRPMs(speed, spin, out[9]);
        out[0] = rpm.top; out[1] = rpm.bot;
        out[7] = speed; out[8] = spin;
    }

    if (n.height > 0) {
        const F = NOISE_FIELDS.height;
        out[2] = randomAround(Number(out[2]), n.height, F.min, F.max, F.step);
    }
    if (n.drop > 0) {
        const F = NOISE_FIELDS.drop;
        out[3] = randomAround(Number(out[3]), n.drop, F.min, F.max, F.step);
    }
    if (n.bpm > 0) {
        // Frequency is stored as a percentage: BPM = 30 + percent * 0.6
        const F = NOISE_FIELDS.bpm;
        const baseBpm = 30 + Number(out[4]) * 0.6;
        const bpm = randomAround(Math.round(baseBpm), n.bpm, F.min, F.max, F.step);
        out[4] = clamp((bpm - 30) / 0.6, 0, 100);
    }
    return out;
}
