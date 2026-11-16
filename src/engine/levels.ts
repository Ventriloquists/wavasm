import type { Tone } from './signal.ts'

export interface Level {
    code: string
    name: string
    brief: string
    tones: Tone[]
}

/** Targets are authored placements, so every level is attainable at 5% amplitude resolution. */
export const LEVELS: Level[] = [
    {
        code: 'SEC-01',
        name: 'first.light',
        brief: 'Three components. Establish a baseline signal.',
        tones: [
            { pipe: 0, amplitude: 0.65 },
            { pipe: 2, amplitude: 0.4 },
            { pipe: 1, amplitude: 0.25 },
        ],
    },
    {
        code: 'SEC-02',
        name: 'soft.circuit',
        brief: 'A fourth harmonic enters. Sequence order sets each phase.',
        tones: [
            { pipe: 1, amplitude: 0.5 },
            { pipe: 3, amplitude: 0.7 },
            { pipe: 0, amplitude: 0.3 },
            { pipe: 2, amplitude: 0.45 },
        ],
    },
    {
        code: 'SEC-03',
        name: 'glass.garden',
        brief: 'Bright edges over a heavy root.',
        tones: [
            { pipe: 4, amplitude: 0.45 },
            { pipe: 0, amplitude: 0.75 },
            { pipe: 3, amplitude: 0.35 },
            { pipe: 5, amplitude: 0.55 },
        ],
    },
    {
        code: 'SEC-04',
        name: 'interference',
        brief: 'The root sits at 45°. No single breath can reach it; breaths on one pipe add as vectors.',
        tones: [
            { pipe: 0, amplitude: 0.5 },
            { pipe: 0, amplitude: 0.5 },
            { pipe: 2, amplitude: 0.6 },
            { pipe: 4, amplitude: 0.3 },
        ],
    },
    {
        code: 'SEC-05',
        name: 'new.resonance',
        brief: 'Five components. Full array.',
        tones: [
            { pipe: 2, amplitude: 0.6 },
            { pipe: 5, amplitude: 0.35 },
            { pipe: 1, amplitude: 0.55 },
            { pipe: 4, amplitude: 0.25 },
            { pipe: 0, amplitude: 0.7 },
        ],
    },
    {
        code: 'SEC-06',
        name: 'null.space',
        brief: 'Five slots, three audible components. Some breaths must cancel.',
        tones: [
            { pipe: 3, amplitude: 0.4 },
            { pipe: 0, amplitude: 0.8 },
            { pipe: 3, amplitude: 0.4 },
            { pipe: 1, amplitude: 0.5 },
            { pipe: 5, amplitude: 0.3 },
        ],
    },
]
