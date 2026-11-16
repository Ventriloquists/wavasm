import { batch, observable } from '@legendapp/state'

import { LEVELS, MATCH_THRESHOLD, PIPES, similarity, type Tone } from './game.ts'

interface GameState {
    level: number
    selected: number
    tones: Tone[]
    charge: number
    charging: boolean
    status: 'playing' | 'solved'
    sound: boolean
    hints: boolean
    manual: boolean
    notice: string
    audioError: string
}

export const game$ = observable<GameState>({
    level: 0,
    selected: 0,
    tones: [],
    charge: 0,
    charging: false,
    status: 'playing',
    sound: true,
    hints: false,
    manual: false,
    notice: 'A blank signal. A world of possibilities.',
    audioError: '',
})

export const currentLevel = () => LEVELS[game$.level.peek()]!
export const currentMix = () => {
    const state = game$.peek()
    return state.charging ? [...state.tones, { pipe: state.selected, amplitude: state.charge }] : state.tones
}

export const cancelCharge = () => {
    const wasCharging = game$.charging.peek()
    batch(() => {
        game$.charging.set(false)
        game$.charge.set(0)
        if (wasCharging) game$.notice.set('Breath cancelled. Your placed tones are unchanged.')
    })
}

export const move = (direction: number) => {
    if (game$.charging.peek() || game$.status.peek() === 'solved') return
    game$.selected.set((selected) => Math.max(0, Math.min(PIPES.length - 1, selected + direction)))
}

export const startCharge = () => {
    if (game$.status.peek() === 'solved') return
    if (game$.tones.peek().length >= currentLevel().tones.length) {
        game$.notice.set('All tone slots are filled. Undo a tone or clear the sequence to refine it.')
        return
    }
    batch(() => {
        game$.charge.set(0)
        game$.charging.set(true)
        game$.notice.set('Breathe in. Release either key to place your tone.')
    })
}

export const commitCharge = () => {
    if (!game$.charging.peek()) return
    const { charge, tones, selected } = game$.peek()
    batch(() => {
        cancelCharge()
        if (charge === 0) {
            game$.notice.set('Hold both keys a little longer to charge a tone.')
            return
        }
        const next = [...tones, { pipe: selected, amplitude: charge }]
        game$.tones.set(next)
        const target = currentLevel().tones
        if (next.length === target.length && similarity(next, target) >= MATCH_THRESHOLD) {
            game$.status.set('solved')
            game$.notice.set('Resonance found. A little chaos, perfectly in tune.')
        } else {
            game$.notice.set(
                next.length === target.length
                    ? 'Listen, compare, refine. Undo the last tone to try a different breath.'
                    : `${PIPES[selected]!.name} placed at ${Math.round(charge * 100)}%. Choose your next frequency.`
            )
        }
    })
}

export const undo = () => {
    batch(() => {
        cancelCharge()
        game$.tones.set((tones) => tones.slice(0, -1))
        game$.status.set('playing')
        game$.notice.set('One breath back. Take your time.')
    })
}

export const reset = (level = game$.level.peek()) => {
    batch(() => {
        cancelCharge()
        game$.level.set(level)
        game$.selected.set(0)
        game$.tones.set([])
        game$.status.set('playing')
        game$.notice.set('A blank signal. A world of possibilities.')
    })
}
