import { batch } from '@legendapp/state'
import { useEffect, useState } from 'react'

import { AudioEngine } from './engine/audio.ts'
import { Display, type Scene } from './engine/display.ts'
import { TwoKeyInput, type Side } from './engine/input.ts'
import { spectrum, type Tone } from './engine/signal.ts'
import {
    advance,
    cancelCharge,
    chordIntent,
    commitCharge,
    currentLevel,
    currentMix,
    game$,
    move,
    reset,
    select,
    setMode,
    startCharge,
    undo,
    type Chord,
} from './state.ts'

const REWIND_MS = 400

const keySide: Record<string, Side | undefined> = {
    ShiftLeft: 'left',
    ArrowLeft: 'left',
    ShiftRight: 'right',
    ArrowRight: 'right',
}

const sceneOf = (): Scene => {
    const state = game$.peek()
    return {
        target: spectrum(state.target.tones),
        laneTarget: spectrum(state.target.tones, undefined, state.target.base),
        mix: spectrum(currentMix()),
        tones: state.tones,
        live: state.charging ? { pipe: state.selected, amplitude: state.charge } : null,
        selected: state.selected,
        assist: state.assist,
        solved: state.status === 'solved',
    }
}

class Controller {
    readonly display = new Display()
    /** Recreated per mount so StrictMode remounts never reuse a disposed engine. */
    audio!: AudioEngine
    private chord: Chord = 'breathe'
    private popped = 0
    readonly input = new TwoKeyInput({
        move: (direction) => {
            move(direction)
            this.focusPart()
        },
        start: () => {
            this.chord = chordIntent()
            this.popped = 0
            if (this.chord === 'advance') advance()
            else if (this.chord === 'rewind')
                batch(() => {
                    game$.rewinding.set(true)
                    this.rewind(0)
                })
            else startCharge()
        },
        charge: (amplitude, held) => {
            if (this.chord === 'rewind') this.rewind(held)
            else if (this.chord === 'breathe' && game$.charging.peek()) game$.charge.set(amplitude)
        },
        commit: () => {
            game$.rewinding.set(false)
            commitCharge()
        },
        cancel: () => {
            game$.rewinding.set(false)
            cancelCharge()
        },
    })
    private frame = 0
    private holding = false
    private playback = 0

    focusPart = () => {
        const part = document.querySelector<HTMLButtonElement>(`[data-part="${CSS.escape(String(game$.selected.peek()))}"]`)
        if (part) {
            part.dataset.gameFocus = ''
            part.focus({ preventScroll: true })
        }
        return part
    }

    press(id: string, side: Side) {
        if (this.holding) this.stop()
        this.playback++
        void this.unlock()
        this.input.down(id, side, performance.now())
        this.wake()
    }

    /** Pops one tone on the chord, then another every `REWIND_MS` while held. */
    private rewind(held: number) {
        for (const due = 1 + Math.floor(held / REWIND_MS); this.popped < due; this.popped++) undo()
    }

    release(id: string) {
        this.input.up(id, performance.now())
    }

    /** Aborts any gesture and audio; placed tones are kept. */
    stop = () => {
        this.holding = false
        this.playback++
        this.input.cancel()
        this.audio.silence()
        cancelAnimationFrame(this.frame)
        this.frame = 0
    }

    listen = (tones: Tone[], hold?: number | null) => {
        this.stop()
        this.holding = hold === null
        void this.play(tones, hold)
    }

    private async play(tones: Tone[], hold?: number | null) {
        const playback = this.playback
        await this.unlock()
        if (playback === this.playback && game$.sound.peek()) this.audio.present(spectrum(tones), hold)
    }

    unlock() {
        return game$.sound.peek() ? this.audio.unlock() : Promise.resolve()
    }

    mount() {
        this.audio = new AudioEngine((state) => game$.audio.set(state))
        const keydown = (event: KeyboardEvent) => {
            if (
                event.defaultPrevented ||
                game$.manual.peek() ||
                game$.confirmingReset.peek() ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey
            )
                return
            const element = event.target
            if (element instanceof HTMLElement && element.matches('input, textarea, select, [contenteditable="true"]')) return
            const part = element instanceof HTMLElement ? element.closest<HTMLElement>('[data-part]') : null
            if (
                (event.code === 'Space' || event.code === 'Enter') &&
                element instanceof HTMLElement &&
                (element.isContentEditable ||
                    (element.closest('button, a[href], [role="button"], [role="switch"]') && !(part && event.code === 'Enter')))
            )
                return
            if (event.code === 'Space') {
                event.preventDefault()
                if (!event.repeat && !this.holding && game$.sound.peek()) this.listen(game$.tones.peek(), null)
                return
            }
            if (event.code === 'Enter') {
                event.preventDefault()
                if (!event.repeat) {
                    if (part) select(Number(part.dataset.part))
                    this.press('enter-left', 'left')
                    this.press('enter-right', 'right')
                }
                return
            }
            const side = keySide[event.code]
            if (side) {
                event.preventDefault()
                // Some platforms flag the second Shift as a repeat; input deduplicates by physical key.
                if (!event.repeat || event.code.startsWith('Shift')) this.press(event.code, side)
                return
            }
            if (event.repeat) return
            const digit = /^Digit([1-7])$/u.exec(event.code)?.[1]
            const keymap: Record<string, (() => void) | undefined> = {
                KeyZ: () => {
                    this.stop()
                    undo()
                },
                KeyR: () => {
                    this.stop()
                    reset()
                },
                Escape: this.stop,
                KeyA: () => game$.assist.set((v) => !v),
                KeyM: () => game$.sound.set((v) => !v),
                KeyT: () => this.listen(currentLevel().tones),
                KeyY: () => this.listen(game$.tones.peek()),
                KeyG: () => {
                    this.stop()
                    setMode(game$.mode.peek() === 'random' ? 'campaign' : 'random')
                },
                KeyN:
                    game$.mode.peek() === 'random'
                        ? () => {
                              this.stop()
                              advance()
                          }
                        : undefined,
            }
            const action = digit
                ? () => {
                      select(Number(digit) - 1)
                      this.focusPart()
                  }
                : keymap[event.code]
            if (!action) return
            event.preventDefault()
            action()
        }
        const keyup = (event: KeyboardEvent) => {
            if (event.code === 'Enter') {
                this.release('enter-left')
                this.release('enter-right')
            }
            if (event.code === 'Space' && this.holding) {
                event.preventDefault()
                this.stop()
            }
            if (Object.hasOwn(keySide, event.code)) this.release(event.code)
        }
        const visibility = () => {
            if (document.hidden) this.stop()
        }

        let wasCharging = false
        let lastTones = game$.tones.peek()
        const sync = () => {
            const state = game$.peek()
            this.display.update(sceneOf())
            if (!state.sound) {
                this.holding = false
                this.playback++
                this.audio.silence()
            } else if (state.charging) {
                this.audio.present(spectrum(currentMix()), null)
                this.audio.breath(state.selected, state.charge)
            } else if (state.tones !== lastTones) {
                this.audio.breath(0, 0)
                this.audio.present(spectrum(state.tones))
            } else if (wasCharging) {
                this.audio.silence()
            }
            wasCharging = state.charging
            lastTones = state.tones
        }
        const unsubscribe = [
            game$.onChange(sync),
            game$.manual.onChange(({ value }) => {
                if (value) this.stop()
            }),
        ]
        sync()

        globalThis.addEventListener('keydown', keydown)
        globalThis.addEventListener('keyup', keyup)
        window.addEventListener('blur', this.stop)
        document.addEventListener('visibilitychange', visibility)
        return () => {
            for (const off of unsubscribe) off()
            globalThis.removeEventListener('keydown', keydown)
            globalThis.removeEventListener('keyup', keyup)
            window.removeEventListener('blur', this.stop)
            document.removeEventListener('visibilitychange', visibility)
            this.stop()
            this.audio.dispose()
            this.display.dispose()
        }
    }

    /** The input clock runs only while a control is held. */
    private wake() {
        if (this.frame) return
        const tick = (now: number) => {
            this.input.tick(now)
            this.frame = this.input.active ? requestAnimationFrame(tick) : 0
        }
        this.frame = requestAnimationFrame(tick)
    }
}

export type { Controller }

export const useController = () => {
    const [controller] = useState(() => new Controller())
    useEffect(() => controller.mount(), [controller])
    return controller
}
