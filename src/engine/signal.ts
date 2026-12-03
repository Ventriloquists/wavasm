import { clamp, polar, vec2, type Vec2 } from 'math'

export interface Tone {
    pipe: number
    amplitude: number
}

/** Harmonic h of the fundamental. `hue` drives every per-channel visual. */
export const PIPES = [
    { name: 'ROOT', harmonic: 1, hue: 150 },
    { name: 'BLOOM', harmonic: 2, hue: 201 },
    { name: 'DRIFT', harmonic: 3, hue: 253 },
    { name: 'HALO', harmonic: 4, hue: 304 },
    { name: 'PRISM', harmonic: 5, hue: 355 },
    { name: 'SOL', harmonic: 6, hue: 46 },
    { name: 'APEX', harmonic: 7, hue: 98 },
] as const

export const FUNDAMENTAL = 85
export const frequencyOf = (pipe: number) => FUNDAMENTAL * PIPES[pipe]!.harmonic

export const CHARGE_MS = 2000
export const MATCH_THRESHOLD = 90
/** Shorter breaths are treated as accidental chords and not placed. */
export const MIN_CHARGE = 0.02
export const phaseFor = (index: number) => (index % 4) * (Math.PI / 2)
export const chargeAt = (elapsed: number) => clamp(elapsed / CHARGE_MS, 0, 1)

/**
 * One phasor per pipe. A tone `a·sin(hθ + φ)` is the phasor `a∠φ`; tones on the
 * same pipe add as vectors, so order and repetition can reinforce or cancel.
 * `x` multiplies `sin(hθ)` and `y` multiplies `cos(hθ)`.
 */
export type Spectrum = Vec2[]

export const emptySpectrum = (): Spectrum => PIPES.map(() => vec2.create())

const scratch = vec2.create()
const phasor = polar.create()

/** `start` excludes locked slots without restarting the remaining tones' phases. */
export const spectrum = (tones: readonly Tone[], out = emptySpectrum(), start = 0): Spectrum => {
    for (const bin of out) vec2.zero(bin)
    for (let index = start; index < tones.length; index++) {
        const tone = tones[index]!
        polar.toVec2(scratch, polar.set(phasor, tone.amplitude, phaseFor(index)))
        vec2.add(out[tone.pipe]!, out[tone.pipe]!, scratch)
    }
    return out
}

/** Value at θ of one pipe's component, or of the whole mix when `pipe` is omitted. */
export const evaluate = (bins: Spectrum, theta: number, pipe?: number) => {
    if (pipe !== undefined) {
        const h = PIPES[pipe]!.harmonic
        return bins[pipe]![0] * Math.sin(h * theta) + bins[pipe]![1] * Math.cos(h * theta)
    }
    let sum = 0
    for (const [index, bin] of bins.entries()) {
        const h = PIPES[index]!.harmonic
        sum += bin[0] * Math.sin(h * theta) + bin[1] * Math.cos(h * theta)
    }
    return sum
}

export const sample = (tones: readonly Tone[], time: number) => evaluate(spectrum(tones), 2 * Math.PI * time)

/** 100 − normalized spectral error in percent; equivalent to normalized RMS error over one cycle. */
export const similarity = (tones: readonly Tone[], target: readonly Tone[]) => {
    const actual = spectrum(tones)
    const expected = spectrum(target)
    let error = 0
    let energy = 0
    for (const [index, bin] of expected.entries()) {
        error += vec2.squaredDistance(actual[index]!, bin)
        energy += vec2.squaredLength(bin)
    }
    return Math.max(0, 100 * (1 - Math.sqrt(error / energy)))
}
