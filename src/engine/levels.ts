import { vec2 } from 'math'
import { mulberry32, random } from 'math/random'

import { PIPES, spectrum, type Tone } from './signal.ts'

export interface Level {
    code: string
    name: string
    brief: string
    /** Playable parts: the first `parts` pipes. */
    parts: number
    /** Cumulative target, including stacked slots. */
    tones: Tone[]
    /** Leading slots stacked from the previous layer; fixed while this level is active. */
    base: number
}

export const LAYERS = 3

/** `'ROOT:.60 BLOOM:.40'` → tones in slot order. */
const parse = (source: string): Tone[] =>
    source.split(/\s+/u).map((token) => {
        const [name, amplitude] = token.split(':', 2)
        const pipe = PIPES.findIndex((entry) => entry.name === name)
        if (!amplitude || pipe === -1) throw new Error(`bad tone ${token}`)
        return { pipe, amplitude: Number(amplitude) }
    })

/**
 * Sectors unlock parts 3 → 7; each has three layers whose tones stack, and phases
 * continue through the stack. Cumulative target energy never decreases across
 * layers, so a prefix that locked one layer can always lock the next.
 */
export const SECTORS = [
    {
        name: 'first.light',
        parts: 3,
        layers: [
            ['ROOT:.60 BLOOM:.40', 'Two parts. Raise the root amplitude, then add a softer octave.'],
            ['DRIFT:.35', 'Your signal stays. Layers stack; add the third part.'],
            ['ROOT:.30', 'Slot 3 sits at 270°. A second root note rotates the first.'],
        ],
    },
    {
        name: 'soft.circuit',
        parts: 3,
        layers: [
            ['DRIFT:.50 ROOT:.70 BLOOM:.45', 'Sequence order sets each phase.'],
            ['DRIFT:.40', 'Turn the third harmonic.'],
            ['BLOOM:.25 ROOT:.25', 'A note can take away. Thin the octave, swell the root.'],
        ],
    },
    {
        name: 'interference',
        parts: 4,
        layers: [
            ['HALO:.50 ROOT:.60 DRIFT:.40', 'A fourth part comes online.'],
            ['BLOOM:.45 BLOOM:.45', 'The octave sits at 315°. No single note reaches it.'],
            ['HALO:.30 DRIFT:.40', 'Same phase, same part: notes reinforce.'],
        ],
    },
    {
        name: 'null.space',
        parts: 4,
        layers: [
            ['HALO:.40 ROOT:.70', 'Halo and root, a quarter turn apart.'],
            ['HALO:.40 DRIFT:.60 BLOOM:.50', 'Silence the halo. Opposite phases cancel.'],
            ['ROOT:.35 HALO:.55', 'Swell the root. Bring the halo back, inverted.'],
        ],
    },
    {
        name: 'new.resonance',
        parts: 5,
        layers: [
            ['PRISM:.45 ROOT:.75 DRIFT:.35', 'Fifth harmonic online.'],
            ['HALO:.50 BLOOM:.40', 'Fill the middle of the array.'],
            ['PRISM:.45 ROOT:.30', 'Lean the prism to 45°; pull the root back.'],
        ],
    },
    {
        name: 'undertow',
        parts: 5,
        layers: [
            ['BLOOM:.60 PRISM:.35 ROOT:.50 HALO:.30', 'One note per quadrant.'],
            ['DRIFT:.65 PRISM:.35', 'Double the prism.'],
            ['BLOOM:.60 ROOT:.80', 'Erase the octave from layer one. The root turns.'],
        ],
    },
    {
        name: 'glass.garden',
        parts: 6,
        layers: [
            ['SOL:.55 ROOT:.80 PRISM:.40', 'Sixth harmonic online. Bright edges over a heavy root.'],
            ['HALO:.35 SOL:.30 BLOOM:.45', 'Thicken the top.'],
            ['DRIFT:.50 PRISM:.40', 'Swing the prism to 225°.'],
        ],
    },
    {
        name: 'phase.lattice',
        parts: 6,
        layers: [
            ['ROOT:.50 ROOT:.50 HALO:.60', 'The root opens at 45°.'],
            ['SOL:.40 BLOOM:.55 DRIFT:.45', 'Three parts, three quadrants.'],
            ['SOL:.40 PRISM:.50', 'Fold the sixth to 225°.'],
        ],
    },
    {
        name: 'full.array',
        parts: 7,
        layers: [
            ['APEX:.40 ROOT:.70 BLOOM:.35 DRIFT:.50', 'Seventh harmonic online. Full array.'],
            ['HALO:.45 PRISM:.30 SOL:.40', 'Every part speaks.'],
            ['APEX:.40', 'Tilt the apex to 315°.'],
        ],
    },
    {
        name: 'dark.matter',
        parts: 7,
        layers: [
            ['SOL:.50 BLOOM:.60 SOL:.50 ROOT:.75', 'Four slots, two audible parts.'],
            ['APEX:.45 HALO:.50 PRISM:.35', 'Light the upper array.'],
            ['BLOOM:.60 DRIFT:.70', 'Cancel the octave; the third carries it.'],
        ],
    },
    {
        name: 'chorus',
        parts: 7,
        layers: [
            ['ROOT:.60 BLOOM:.50 DRIFT:.45 HALO:.40', 'A full rotation, rising.'],
            ['ROOT:.60 BLOOM:.50', 'Echo the first two. They return in phase.'],
            ['PRISM:.35 SOL:.30 APEX:.30', 'Crown it.'],
        ],
    },
    {
        name: 'wavasm',
        parts: 7,
        layers: [
            ['APEX:.50 SOL:.50 ROOT:.80', 'Top, bottom, and between.'],
            ['PRISM:.45 HALO:.45 APEX:.50', 'The apex leans to 45°.'],
            ['DRIFT:.55 BLOOM:.60 SOL:.50', 'Last notes. Lean the sixth to match.'],
        ],
    },
] as const satisfies readonly { name: string; parts: number; layers: readonly (readonly [string, string])[] }[]

const pad = (value: number) => value.toString().padStart(2, '0')

/** Targets are authored placements, so every level is attainable at 5% amplitude resolution. */
export const CAMPAIGN: Level[] = SECTORS.flatMap((sector, index) => {
    const tones: Tone[] = []
    return sector.layers.map(([source, brief], layer) => {
        const base = tones.length
        tones.push(...parse(source))
        return { code: `SEC-${pad(index + 1)}.${layer + 1}`, name: sector.name, brief, parts: sector.parts, tones: [...tones], base }
    })
})

/**
 * Seeded random target. Rejects targets with a near-cancelled part (audible but
 * too faint to read) or fewer than two audible parts.
 */
export const randomLevel = (seed: number): Level => {
    const state = mulberry32.create(seed)
    const next = () => mulberry32.sample(state)
    for (;;) {
        const tones = Array.from({ length: random.int(next, 3, 5) }, () => ({
            pipe: random.int(next, 0, PIPES.length - 1),
            amplitude: random.int(next, 4, 16) / 20,
        }))
        const magnitudes = spectrum(tones).map((bin) => vec2.length(bin))
        if (magnitudes.some((m) => m > 1e-6 && m < 0.15) || magnitudes.filter((m) => m > 1e-6).length < 2) continue
        const code = (seed >>> 0).toString(16).padStart(8, '0').slice(-4).toUpperCase()
        return {
            code: `RND-${code}`,
            name: `random.${code.toLowerCase()}`,
            brief: `${tones.length} slots. Generated target.`,
            parts: PIPES.length,
            tones,
            base: 0,
        }
    }
}
