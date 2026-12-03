/* eslint n/no-unsupported-features/node-builtins: ["error", { "ignores": ["localStorage"] }] -- Browser Web Storage, not Node's experimental implementation. */
import { batch, observable, observe } from '@legendapp/state'
import { mulberry32 } from 'math/random'

import { CAMPAIGN, LAYERS, randomLevel, type Level } from './engine/levels.ts'
import { MATCH_THRESHOLD, MIN_CHARGE, PIPES, phaseFor, similarity, type Tone } from './engine/signal.ts'
import { SAVE_KEY, decodeSave, type SavedGame } from './persistence.ts'

export type LogKind = 'info' | 'ok' | 'warn' | 'err'
export interface LogEntry {
    id: number
    at: number
    kind: LogKind
    text: string
}

export type Mode = 'campaign' | 'random'

interface GameState {
    mode: Mode
    /** Index into `CAMPAIGN` (sector · LAYERS + layer); kept while playing random targets. */
    stage: number
    /** Active target, authored or generated. */
    target: Level
    solvedRandom: number
    selected: number
    tones: Tone[]
    charge: number
    charging: boolean
    /** A held chord is popping tones; transient like `charging`. */
    rewinding: boolean
    status: 'playing' | 'solved'
    sound: boolean
    audio: 'locked' | 'ready' | 'error'
    assist: boolean
    manual: boolean
    confirmingReset: boolean
    log: LogEntry[]
}

const bootedAt = performance.now()
const sequence = { id: 0 }
const entry = (text: string, kind: LogKind = 'info'): LogEntry => ({ id: sequence.id++, at: performance.now() - bootedAt, kind, text })

export const game$ = observable<GameState>({
    mode: 'campaign',
    stage: 0,
    target: CAMPAIGN[0]!,
    solvedRandom: 0,
    selected: 0,
    tones: [],
    charge: 0,
    charging: false,
    rewinding: false,
    status: 'playing',
    sound: true,
    audio: 'locked',
    assist: false,
    manual: true,
    confirmingReset: false,
    log: [entry('harmonic engine online'), entry(`${CAMPAIGN[0]!.code} loaded :: ${CAMPAIGN[0]!.name}`)],
})

export const say = (text: string, kind: LogKind = 'info') => game$.log.set((log) => [...log.slice(-23), entry(text, kind)])

const restore = () => {
    try {
        const source = globalThis.localStorage.getItem(SAVE_KEY)
        if (!source) return
        const { version: _, ...saved } = decodeSave(source)
        game$.assign({
            ...saved,
            manual: false,
            status:
                saved.tones.length === saved.target.tones.length && similarity(saved.tones, saved.target.tones) >= MATCH_THRESHOLD
                    ? 'solved'
                    : 'playing',
        })
        say(`save restored :: ${saved.target.code}`)
    } catch (error) {
        console.warn('Could not restore wavasm save', error)
        say('save unavailable or invalid :: starting fresh', 'warn')
    }
}

restore()

export const persistGame = () => {
    let failed = false
    return observe(
        (): SavedGame => ({
            version: 1,
            mode: game$.mode.get(),
            stage: game$.stage.get(),
            target: game$.target.get(),
            solvedRandom: game$.solvedRandom.get(),
            selected: game$.selected.get(),
            tones: game$.tones.get(),
            sound: game$.sound.get(),
            assist: game$.assist.get(),
        }),
        ({ value }) => {
            try {
                globalThis.localStorage.setItem(SAVE_KEY, JSON.stringify(value))
                if (failed) say('saving resumed', 'ok')
                failed = false
            } catch (error) {
                if (!failed) {
                    console.warn('Could not persist wavasm save', error)
                    say('saving unavailable :: progress will be lost on reload', 'warn')
                }
                failed = true
            }
        }
    )
}

export const currentLevel = () => game$.target.peek()
export const currentMix = (): Tone[] => {
    const state = game$.peek()
    return state.charging ? [...state.tones, { pipe: state.selected, amplitude: state.charge }] : state.tones
}

export const degrees = (index: number) => Math.round((phaseFor(index) * 180) / Math.PI)
const describe = (tone: Tone, index: number) => `${PIPES[tone.pipe]!.name} a=${tone.amplitude.toFixed(2)} φ=${degrees(index)}°`

export const cancelCharge = () => {
    const wasCharging = game$.charging.peek()
    batch(() => {
        game$.charging.set(false)
        game$.charge.set(0)
        if (wasCharging) say('amplitude raise cancelled', 'warn')
    })
}

export const select = (pipe: number) => {
    if (game$.charging.peek() || game$.status.peek() === 'solved') return
    game$.selected.set(Math.max(0, Math.min(currentLevel().parts - 1, pipe)))
}

export const move = (direction: number) => select(game$.selected.peek() + direction)

export type Chord = 'breathe' | 'rewind' | 'advance'

/** A chord raises amplitude, pops a full parts bar, or advances a locked target. */
export const chordIntent = (): Chord => {
    if (game$.status.peek() === 'solved') return 'advance'
    return game$.tones.peek().length >= currentLevel().tones.length ? 'rewind' : 'breathe'
}

export const startCharge = () => {
    if (game$.status.peek() === 'solved') return
    if (game$.tones.peek().length >= currentLevel().tones.length) return
    batch(() => {
        game$.charge.set(0)
        game$.charging.set(true)
    })
}

export const commitCharge = () => {
    if (!game$.charging.peek()) return
    const { charge, tones, selected } = game$.peek()
    batch(() => {
        game$.charging.set(false)
        game$.charge.set(0)
        if (charge < MIN_CHARGE) {
            say('note too short :: hold Enter, both shifts, or the bar longer', 'warn')
            return
        }
        const tone = { pipe: selected, amplitude: charge }
        const next = [...tones, tone]
        game$.tones.set(next)
        say(`push [${tones.length}] ${describe(tone, tones.length)}`)
        const target = currentLevel().tones
        if (next.length < target.length) return
        const score = similarity(next, target)
        if (score >= MATCH_THRESHOLD) {
            game$.status.set('solved')
            if (game$.mode.peek() === 'random') game$.solvedRandom.set((n) => n + 1)
            say(`SIGNAL LOCKED :: match ${score.toFixed(1)}% :: chord or [Enter] to advance`, 'ok')
        } else {
            say(`mismatch :: ${score.toFixed(1)}% < ${MATCH_THRESHOLD}% :: chord to pop, hold to rewind`, 'err')
        }
    })
}

export const undo = () => {
    if (game$.tones.peek().length <= currentLevel().base) return
    batch(() => {
        cancelCharge()
        game$.tones.set((tones) => tones.slice(0, -1))
        game$.status.set('playing')
        say(`pop [${game$.tones.peek().length}]`)
    })
}

/** `carry` stacks the player's previous layer; otherwise stacked slots come from the target. */
const load = (target: Level, carry?: Tone[]) => {
    batch(() => {
        cancelCharge()
        game$.target.set(target)
        if (!carry) game$.selected.set(0)
        game$.tones.set(carry ?? target.tones.slice(0, target.base))
        game$.status.set('playing')
        say(`${target.code} loaded :: ${target.name}${target.base ? ` :: ${target.base} stacked` : ''}`)
    })
}

export const reset = () => {
    batch(() => {
        cancelCharge()
        game$.tones.set((tones) => tones.slice(0, currentLevel().base))
        game$.status.set('playing')
        say('unstacked parts cleared')
    })
}

const generate = () => randomLevel(mulberry32.seed())

export const sectorOf = (stage: number) => Math.floor(stage / LAYERS)

/** Next layer (stacking the locked signal), next sector, or a fresh random target. */
export const advance = () => {
    if (game$.mode.peek() === 'random') return load(generate())
    const stage = (game$.stage.peek() + 1) % CAMPAIGN.length
    const target = CAMPAIGN[stage]!
    batch(() => {
        game$.stage.set(stage)
        load(target, target.base ? game$.tones.peek() : undefined)
    })
}

export const resetCampaign = () => {
    batch(() => {
        game$.stage.set(0)
        if (game$.mode.peek() === 'campaign') load(CAMPAIGN[0]!)
        say('campaign progress reset', 'warn')
    })
}

export const setMode = (mode: Mode) => {
    if (mode === game$.mode.peek()) return
    batch(() => {
        game$.mode.set(mode)
        say(`mode :: ${mode}`)
        load(mode === 'random' ? generate() : CAMPAIGN[game$.stage.peek()]!)
    })
}
