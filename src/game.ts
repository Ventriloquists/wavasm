export interface Tone {
    pipe: number
    amplitude: number
}

export const PIPES = [
    { name: 'Root', frequency: 110, harmonic: 1 },
    { name: 'Bloom', frequency: 220, harmonic: 2 },
    { name: 'Drift', frequency: 330, harmonic: 3 },
    { name: 'Halo', frequency: 440, harmonic: 4 },
    { name: 'Prism', frequency: 550, harmonic: 5 },
    { name: 'Sol', frequency: 660, harmonic: 6 },
] as const

export const LEVELS: { name: string; description: string; tones: Tone[] }[] = [
    {
        name: 'First light',
        description: 'Every complex wave starts with a simple breath. Find the balance between three tones.',
        tones: [
            { pipe: 0, amplitude: 0.65 },
            { pipe: 2, amplitude: 0.4 },
            { pipe: 1, amplitude: 0.25 },
        ],
    },
    {
        name: 'Soft circuit',
        description: 'A higher harmonic enters the conversation. Let the order shape the signal.',
        tones: [
            { pipe: 1, amplitude: 0.5 },
            { pipe: 3, amplitude: 0.7 },
            { pipe: 0, amplitude: 0.3 },
            { pipe: 2, amplitude: 0.45 },
        ],
    },
    {
        name: 'Glass garden',
        description: 'Bright edges, quiet undertones. Assemble a little architecture out of sound.',
        tones: [
            { pipe: 4, amplitude: 0.45 },
            { pipe: 0, amplitude: 0.75 },
            { pipe: 3, amplitude: 0.35 },
            { pipe: 5, amplitude: 0.55 },
        ],
    },
    {
        name: 'New resonance',
        description: 'Five breaths. One living signal. Bring everything you have learned into harmony.',
        tones: [
            { pipe: 2, amplitude: 0.6 },
            { pipe: 5, amplitude: 0.35 },
            { pipe: 1, amplitude: 0.55 },
            { pipe: 4, amplitude: 0.25 },
            { pipe: 0, amplitude: 0.7 },
        ],
    },
]

export const CHARGE_MS = 2000
export const MATCH_THRESHOLD = 95
export const phaseFor = (index: number) => (index % 4) * (Math.PI / 2)
export const chargeAt = (elapsed: number) => Math.round(Math.min(1, Math.max(0, elapsed / CHARGE_MS)) * 20) / 20

export const coefficients = (tones: Tone[]) => {
    const real = new Float32Array(PIPES.length + 1)
    const imaginary = new Float32Array(PIPES.length + 1)
    for (const [index, tone] of tones.entries()) {
        const harmonic = tone.pipe + 1
        real[harmonic] = real[harmonic]! + tone.amplitude * Math.sin(phaseFor(index))
        imaginary[harmonic] = imaginary[harmonic]! + tone.amplitude * Math.cos(phaseFor(index))
    }
    return { real, imaginary }
}

export const sample = (tones: Tone[], time: number) => {
    return tones.reduce(
        (sum, tone, index) => sum + tone.amplitude * Math.sin(2 * Math.PI * (tone.pipe + 1) * time + phaseFor(index)),
        0
    )
}

export const similarity = (tones: Tone[], target: Tone[]) => {
    const actual = coefficients(tones)
    const expected = coefficients(target)
    let error = 0
    let energy = 0
    for (let i = 1; i <= PIPES.length; i++) {
        error += (actual.real[i]! - expected.real[i]!) ** 2 + (actual.imaginary[i]! - expected.imaginary[i]!) ** 2
        energy += expected.real[i]! ** 2 + expected.imaginary[i]! ** 2
    }
    return Math.max(0, 100 * (1 - Math.sqrt(error / energy)))
}

export type Side = 'left' | 'right'
type Gesture = 'idle' | 'moving' | 'charging' | 'latched'

interface InputActions {
    move: (direction: number) => void
    start: () => void
    charge: (amplitude: number) => void
    commit: () => void
    cancel: () => void
}

export class TwoKeyInput {
    private held = new Map<string, Side>()
    private gesture: Gesture = 'idle'
    private startedAt = 0
    private nextMove = 0
    private moved = false
    private actions: InputActions

    constructor(actions: InputActions) {
        this.actions = actions
    }

    get active() {
        return this.held.size > 0
    }

    down(id: string, side: Side, now: number) {
        if (this.held.has(id)) return
        this.held.set(id, side)
        if (this.gesture === 'latched') return
        if (new Set(this.held.values()).size === 2 && this.gesture !== 'charging') {
            this.gesture = 'charging'
            this.startedAt = now
            this.actions.start()
        } else if (this.gesture === 'idle') {
            this.gesture = 'moving'
            this.startedAt = now
            this.nextMove = now + 140
            this.moved = false
        }
    }

    up(id: string, now: number) {
        const side = this.held.get(id)
        if (!side) return
        this.tick(now)
        this.held.delete(id)
        if (this.gesture === 'charging' && new Set(this.held.values()).size < 2) {
            this.actions.commit()
            this.gesture = 'latched'
        } else if (this.gesture === 'moving' && this.held.size === 0 && !this.moved) {
            this.actions.move(side === 'left' ? -1 : 1)
        }
        if (this.held.size === 0) this.gesture = 'idle'
    }

    tick(now: number) {
        if (this.gesture === 'charging') {
            this.actions.charge(chargeAt(now - this.startedAt))
        } else if (this.gesture === 'moving' && now >= this.nextMove) {
            this.actions.move(this.held.values().next().value === 'left' ? -1 : 1)
            this.moved = true
            this.nextMove = now + 180
        }
    }

    cancel() {
        this.held.clear()
        this.gesture = 'idle'
        this.actions.cancel()
    }
}
