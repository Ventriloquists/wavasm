import { useEffect, useRef, useState } from 'react'

import { InstrumentAudio } from './audio.ts'
import { TwoKeyInput, type Side } from './game.ts'
import { cancelCharge, commitCharge, currentMix, game$, move, reset, startCharge, undo } from './state.ts'

const keySide: Record<string, Side | undefined> = {
    ShiftLeft: 'left',
    ArrowLeft: 'left',
    ShiftRight: 'right',
    ArrowRight: 'right',
}

export const useInstrument = () => {
    const audioRef = useRef<InstrumentAudio | null>(null)
    const wakeRef = useRef<(() => void) | null>(null)
    const [input] = useState(
        () =>
            new TwoKeyInput({
                move,
                start: startCharge,
                charge: (amplitude) => {
                    if (game$.charging.peek()) game$.charge.set(amplitude)
                },
                commit: commitCharge,
                cancel: cancelCharge,
            })
    )

    useEffect(() => {
        const engine = new InstrumentAudio()
        audioRef.current = engine
        let frame = 0
        const tick = (now: number) => {
            input.tick(now)
            frame = input.active ? requestAnimationFrame(tick) : 0
        }
        const wake = () => {
            if (!frame) frame = requestAnimationFrame(tick)
        }
        wakeRef.current = wake
        const cancel = () => {
            input.cancel()
            engine.silence()
            cancelAnimationFrame(frame)
            frame = 0
        }
        const keydown = (event: KeyboardEvent) => {
            if (game$.manual.peek() || event.metaKey || event.ctrlKey || event.altKey) return
            const element = event.target
            if (element instanceof HTMLElement && element.matches('input, textarea, select, [contenteditable="true"]')) return
            const side = keySide[event.code]
            if (side) {
                event.preventDefault()
                if (event.repeat) return
                void engine.unlock()
                input.down(event.code, side, performance.now())
                wake()
            } else if (!event.repeat && ['KeyZ', 'KeyR', 'Escape'].includes(event.code)) {
                event.preventDefault()
                cancel()
                if (event.code === 'KeyZ') undo()
                if (event.code === 'KeyR') reset()
            }
        }
        const keyup = (event: KeyboardEvent) => {
            if (Object.hasOwn(keySide, event.code)) input.up(event.code, performance.now())
        }
        const visibility = () => {
            if (document.hidden) cancel()
        }
        const unsubscribeMix = game$.onChange(() => {
            if (game$.charging.peek()) engine.play(currentMix(), true)
        })
        const unsubscribeTones = game$.tones.onChange(() => engine.play(currentMix()))
        const unsubscribeCharging = game$.charging.onChange(({ value }) => {
            if (!value) engine.silence()
        })
        const unsubscribeSound = game$.sound.onChange(({ value }) => {
            if (!value) engine.silence()
        })
        const unsubscribeManual = game$.manual.onChange(({ value }) => {
            if (value) cancel()
        })
        globalThis.addEventListener('keydown', keydown)
        globalThis.addEventListener('keyup', keyup)
        window.addEventListener('blur', cancel)
        document.addEventListener('visibilitychange', visibility)
        return () => {
            unsubscribeMix()
            unsubscribeTones()
            unsubscribeCharging()
            unsubscribeSound()
            unsubscribeManual()
            wakeRef.current = null
            audioRef.current = null
            globalThis.removeEventListener('keydown', keydown)
            globalThis.removeEventListener('keyup', keyup)
            window.removeEventListener('blur', cancel)
            document.removeEventListener('visibilitychange', visibility)
            cancel()
            engine.dispose()
        }
    }, [input])

    const press = (id: string, side: Side) => {
        void audioRef.current?.unlock()
        input.down(id, side, performance.now())
        wakeRef.current?.()
    }
    return { input, audio: audioRef, press }
}
