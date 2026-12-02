import { CAMPAIGN, type Level } from './engine/levels.ts'
import { MIN_CHARGE, PIPES, type Tone } from './engine/signal.ts'

export const SAVE_KEY = 'wavasm.save'

export interface SavedGame {
    version: 1
    mode: 'campaign' | 'random'
    stage: number
    target: Level
    solvedRandom: number
    selected: number
    tones: Tone[]
    sound: boolean
    assist: boolean
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const integer = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
const tones = (value: unknown, parts: number): value is Tone[] =>
    Array.isArray(value) &&
    value.every(
        (tone: unknown) =>
            record(tone) &&
            integer(tone.pipe, 0, parts - 1) &&
            typeof tone.amplitude === 'number' &&
            Number.isFinite(tone.amplitude) &&
            tone.amplitude >= MIN_CHARGE &&
            tone.amplitude <= 1
    )
const randomTarget = (value: unknown): value is Level =>
    record(value) &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    typeof value.brief === 'string' &&
    value.parts === PIPES.length &&
    value.base === 0 &&
    tones(value.tones, PIPES.length) &&
    value.tones.length >= 3 &&
    value.tones.length <= 5

/** Rebuild campaign targets from authored data, never from the saved copy. */
export const decodeSave = (source: string): SavedGame => {
    const saved: unknown = JSON.parse(source)
    if (
        !record(saved) ||
        saved.version !== 1 ||
        (saved.mode !== 'campaign' && saved.mode !== 'random') ||
        !integer(saved.stage, 0, CAMPAIGN.length - 1) ||
        !integer(saved.solvedRandom, 0, Number.MAX_SAFE_INTEGER) ||
        typeof saved.sound !== 'boolean' ||
        typeof saved.assist !== 'boolean'
    )
        throw new Error('Invalid or unsupported save')
    let target: Level
    if (saved.mode === 'campaign') target = CAMPAIGN[saved.stage]!
    else {
        if (!randomTarget(saved.target)) throw new Error('Invalid saved random target')
        target = saved.target
    }
    if (
        !tones(saved.tones, target.parts) ||
        saved.tones.length < target.base ||
        saved.tones.length > target.tones.length ||
        !integer(saved.selected, 0, target.parts - 1)
    )
        throw new Error('Invalid saved puzzle')
    return {
        version: 1,
        mode: saved.mode,
        stage: saved.stage,
        target,
        solvedRandom: saved.solvedRandom,
        selected: saved.selected,
        tones: saved.tones,
        sound: saved.sound,
        assist: saved.assist,
    }
}
