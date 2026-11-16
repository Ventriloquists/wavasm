import { batch, observable } from '@legendapp/state'

import { LEVELS } from './engine/levels.ts'
import { MATCH_THRESHOLD, PIPES, phaseFor, similarity, type Tone } from './engine/signal.ts'

export type LogKind = 'info' | 'ok' | 'warn' | 'err'
export interface LogEntry {
    id: number
    at: number
    kind: LogKind
    text: string
}

interface GameState {
    level: number
    selected: number
    tones: Tone[]
    charge: number
    charging: boolean
    status: 'playing' | 'solved'
    sound: boolean
    audio: 'locked' | 'ready' | 'error'
    assist: boolean
    manual: boolean
    log: LogEntry[]
}

const bootedAt = performance.now()
const sequence = { id: 0 }
const entry = (text: string, kind: LogKind = 'info'): LogEntry => ({ id: sequence.id++, at: performance.now() - bootedAt, kind, text })

export const game$ = observable<GameState>({
    level: 0,
    selected: 0,
    tones: [],
    charge: 0,
    charging: false,
    status: 'playing',
    sound: true,
    audio: 'locked',
    assist: false,
    manual: false,
    log: [entry('harmonic engine online'), entry(`${LEVELS[0]!.code} loaded :: ${LEVELS[0]!.name}`)],
})

export const say = (text: string, kind: LogKind = 'info') => game$.log.set((log) => [...log.slice(-23), entry(text, kind)])

export const currentLevel = () => LEVELS[game$.level.peek()]!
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
        if (wasCharging) say('breath aborted', 'warn')
    })
}

export const select = (pipe: number) => {
    if (game$.charging.peek() || game$.status.peek() === 'solved') return
    game$.selected.set(Math.max(0, Math.min(PIPES.length - 1, pipe)))
}

export const move = (direction: number) => select(game$.selected.peek() + direction)

export const startCharge = () => {
    if (game$.status.peek() === 'solved') return
    if (game$.tones.peek().length >= currentLevel().tones.length) {
        say('phase memory full :: undo [Z] or clear [R]', 'warn')
        return
    }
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
        if (charge === 0) {
            say('breath too short :: hold both keys longer', 'warn')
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
            say(`SIGNAL LOCKED :: match ${score.toFixed(1)}%`, 'ok')
        } else {
            say(`mismatch :: ${score.toFixed(1)}% < ${MATCH_THRESHOLD}% :: undo to refine`, 'err')
        }
    })
}

export const undo = () => {
    if (game$.tones.peek().length === 0) return
    batch(() => {
        cancelCharge()
        game$.tones.set((tones) => tones.slice(0, -1))
        game$.status.set('playing')
        say(`pop [${game$.tones.peek().length}]`)
    })
}

export const reset = (level = game$.level.peek()) => {
    const changed = level !== game$.level.peek()
    batch(() => {
        cancelCharge()
        game$.level.set(level)
        game$.selected.set(0)
        game$.tones.set([])
        game$.status.set('playing')
        say(changed ? `${LEVELS[level]!.code} loaded :: ${LEVELS[level]!.name}` : 'phase memory cleared')
    })
}

export const advance = () => reset((game$.level.peek() + 1) % LEVELS.length)
