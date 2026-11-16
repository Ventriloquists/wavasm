import { Button } from '@base-ui/react/button'
import { Dialog } from '@base-ui/react/dialog'
import { Switch } from '@base-ui/react/switch'
import { useSelector } from '@legendapp/state/react'
import { polar } from 'math'
import { useEffect, useRef, type CSSProperties, type PointerEvent } from 'react'

import { useController, type Controller } from './controller.ts'
import type { Surface } from './engine/display.ts'
import type { Side } from './engine/input.ts'
import { LEVELS } from './engine/levels.ts'
import { MATCH_THRESHOLD, PIPES, frequencyOf, similarity, spectrum } from './engine/signal.ts'
import { degrees, game$, reset, select, setMode, undo, advance } from './state.ts'

const pad = (value: number, length = 2) => value.toString().padStart(length, '0')
const hueStyle = (pipe: number) => ({ '--hue': PIPES[pipe]!.hue }) as CSSProperties

const Canvas = ({ controller, surface }: { controller: Controller; surface: Surface }) => {
    const ref = useRef<HTMLCanvasElement>(null)
    const pipe = surface.kind === 'lane' ? surface.pipe : -1
    useEffect(() => controller.display.attach(ref.current!, pipe < 0 ? { kind: 'scope' } : { kind: 'lane', pipe }), [controller, pipe])
    return <canvas ref={ref} className="surface" aria-hidden="true" />
}

const ModeSwitch = ({ controller }: { controller: Controller }) => {
    const mode = useSelector(game$.mode)
    return (
        <div className="modes" role="group" aria-label="Mode">
            {(['campaign', 'random'] as const).map((entry) => (
                <Button
                    key={entry}
                    className={`mode ${mode === entry ? 'current' : ''}`}
                    aria-pressed={mode === entry}
                    onClick={() => {
                        controller.stop()
                        setMode(entry)
                    }}
                >
                    {entry}
                </Button>
            ))}
            <kbd>G</kbd>
        </div>
    )
}

const Progress = ({ controller }: { controller: Controller }) => {
    const mode = useSelector(game$.mode)
    const stage = useSelector(game$.stage)
    const solved = useSelector(() => game$.status.get() === 'solved')
    const streak = useSelector(game$.solvedRandom)
    if (mode === 'random') {
        return (
            <div className="sectors">
                <span className="dim">locked {pad(streak)}</span>
                <Button
                    className="chip toggle"
                    onClick={() => {
                        controller.stop()
                        advance()
                    }}
                >
                    reroll <kbd>N</kbd>
                </Button>
            </div>
        )
    }
    return (
        <ol className="sectors" aria-label="Sectors">
            {LEVELS.map((entry, index) => (
                <li
                    key={entry.code}
                    className={index < stage || (index === stage && solved) ? 'done' : index === stage ? 'current' : ''}
                    title={`${entry.code} ${entry.name}`}
                >
                    {pad(index + 1)}
                </li>
            ))}
        </ol>
    )
}

const TopBar = ({ controller }: { controller: Controller }) => {
    const sound = useSelector(game$.sound)
    const audio = useSelector(game$.audio)
    const assist = useSelector(game$.assist)
    return (
        <header className="topbar">
            <div className="brand">
                <span className="logo">panned</span>
                <span className="dim">{'// harmonic.assembler'}</span>
            </div>
            <ModeSwitch controller={controller} />
            <Progress controller={controller} />
            <div className="chips">
                <span className={`chip audio-${sound ? audio : 'off'}`}>
                    <i />
                    dsp:{sound ? (audio === 'locked' ? 'standby' : audio) : 'muted'}
                </span>
                <Button
                    className="chip toggle"
                    aria-pressed={sound}
                    onClick={() => {
                        game$.sound.set(!sound)
                        if (!sound) void controller.audio.unlock()
                    }}
                >
                    snd:{sound ? 'on' : 'off'} <kbd>M</kbd>
                </Button>
                <span className="chip">
                    assist
                    <Switch.Root
                        className="switch"
                        aria-label="Assist"
                        checked={assist}
                        onCheckedChange={(value) => game$.assist.set(value)}
                    >
                        <Switch.Thumb className="switch-thumb" />
                    </Switch.Root>
                    <kbd>A</kbd>
                </span>
                <Manual />
            </div>
        </header>
    )
}

const NEXT = {
    random: { note: 'resonance achieved', label: 'new random target' },
    final: { note: 'all sectors synchronized', label: 'restart from SEC-01' },
    sector: { note: 'resonance achieved', label: 'next sector' },
}

const Scope = ({ controller }: { controller: Controller }) => {
    const solved = useSelector(() => game$.status.get() === 'solved')
    const next =
        NEXT[
            useSelector(() =>
                game$.mode.get() === 'random' ? 'random' : game$.stage.get() === LEVELS.length - 1 ? 'final' : 'sector'
            )
        ]
    return (
        <section className="panel scope" aria-label="Oscilloscope: target versus your signal">
            <header className="panel-head">
                <span>
                    <b>scope</b>.mix <span className="dim">Σ sin(hθ + φ) · one fundamental cycle</span>
                </span>
                <span className="legend">
                    <span className="key-target">target</span>
                    <span className="key-mix">signal</span>
                    <span className="key-error">error</span>
                    <span className="key-parts">parts</span>
                </span>
            </header>
            <div className="plot">
                <Canvas controller={controller} surface={{ kind: 'scope' }} />
                <div className="ticks x" aria-hidden="true">
                    {['0', 'π/2', 'π', '3π/2', '2π'].map((label) => (
                        <span key={label}>{label}</span>
                    ))}
                </div>
                <div className="ticks y" aria-hidden="true">
                    <span>+A</span>
                    <span>0</span>
                    <span>−A</span>
                </div>
                {solved && (
                    <div className="lock" role="status">
                        <span className="dim">{next.note}</span>
                        <strong>SIGNAL LOCKED</strong>
                        <Button
                            className="action primary"
                            onClick={() => {
                                controller.stop()
                                advance()
                            }}
                        >
                            {next.label} <kbd>↵</kbd>
                        </Button>
                    </div>
                )}
            </div>
        </section>
    )
}

const Lane = ({ controller, pipe }: { controller: Controller; pipe: number }) => {
    const selected = useSelector(() => game$.selected.get() === pipe)
    const charge = useSelector(() => (game$.charging.get() && game$.selected.get() === pipe ? game$.charge.get() : null))
    const locked = useSelector(() => game$.charging.get() || game$.status.get() === 'solved')
    const level = useSelector(() => {
        const [r, theta] = polar.fromVec2(polar.create(), spectrum(game$.tones.get())[pipe]!)
        return r > 1e-6 ? `${r.toFixed(2)} @ ${Math.round(((theta * 180) / Math.PI + 360) % 360)}°` : 'silent'
    })
    return (
        <li
            className={`lane ${selected ? 'selected' : ''} ${charge === null ? '' : 'charging'}`}
            style={{ ...hueStyle(pipe), '--length': 1 - pipe * 0.08 } as CSSProperties}
        >
            <Button className="lane-label" disabled={locked} aria-pressed={selected} onClick={() => select(pipe)}>
                <span className="lane-name">{PIPES[pipe]!.name}</span>
                <span className="lane-freq">{frequencyOf(pipe)} Hz</span>
                <span className="lane-level">{charge === null ? level : `breath ${charge.toFixed(2)}`}</span>
            </Button>
            <div className="pipe">
                <span className="lane-charge" style={{ '--charge': charge ?? 0 } as CSSProperties} />
                <Canvas controller={controller} surface={{ kind: 'lane', pipe }} />
            </div>
        </li>
    )
}

const Lanes = ({ controller }: { controller: Controller }) => (
    <section className="panel lanes" aria-label="Flute parts">
        <header className="panel-head">
            <span>
                <b>flute parts</b> <span className="dim">· one wave each</span>
            </span>
        </header>
        <ol>
            {PIPES.map((pipe, index) => (
                <Lane key={pipe.name} controller={controller} pipe={index} />
            ))}
        </ol>
    </section>
)

const Objective = ({ controller }: { controller: Controller }) => {
    const level = useSelector(game$.target)
    const sound = useSelector(game$.sound)
    const score = useSelector(() => {
        const state = game$.get()
        const mix = state.charging ? [...state.tones, { pipe: state.selected, amplitude: state.charge }] : state.tones
        return similarity(mix, state.target.tones)
    })
    const solved = useSelector(() => game$.status.get() === 'solved')
    return (
        <section className="panel objective">
            <header className="panel-head">
                <span>
                    <b>{level.code}</b> <span className="dim">objective</span>
                </span>
                <span className="dim">{level.tones.length} slots</span>
            </header>
            <div className="objective-body">
                <h1>{level.name}</h1>
                <p>{level.brief}</p>
                <div className={`match ${solved ? 'locked' : score >= MATCH_THRESHOLD ? 'near' : ''}`}>
                    <span className="dim">match</span>
                    <strong>
                        {score.toFixed(1)}
                        <small>%</small>
                    </strong>
                    <div className="meter" style={{ '--score': score / 100, '--threshold': MATCH_THRESHOLD / 100 } as CSSProperties}>
                        {Array.from({ length: 40 }, (_, i) => (
                            <i key={i} className={(i + 1) / 40 <= score / 100 ? 'on' : ''} />
                        ))}
                    </div>
                    <span className="dim">lock ≥ {MATCH_THRESHOLD}% · all slots filled</span>
                </div>
                <div className="row">
                    <Button className="action" disabled={!sound} onClick={() => controller.listen(level.tones)}>
                        ▷ target <kbd>T</kbd>
                    </Button>
                    <Button className="action" disabled={!sound} onClick={() => controller.listen(game$.tones.peek())}>
                        ▷ signal <kbd>Y</kbd>
                    </Button>
                </div>
            </div>
        </section>
    )
}

const Memory = ({ controller }: { controller: Controller }) => {
    const tones = useSelector(game$.tones)
    const level = useSelector(game$.target)
    const assist = useSelector(game$.assist)
    const charging = useSelector(game$.charging)
    return (
        <section className="panel memory">
            <header className="panel-head">
                <span>
                    <b>phase</b>.memory{' '}
                    <span className="dim">
                        {pad(tones.length)}/{pad(level.tones.length)}
                    </span>
                </span>
                <span className="dim">φ = slot · 90°</span>
            </header>
            <ol>
                {level.tones.map((hint, index) => {
                    const tone = tones[index]
                    const next = index === tones.length
                    return (
                        <li
                            key={`${level.code}:${index}`}
                            className={`${tone ? 'filled' : ''} ${next ? 'next' : ''} ${next && charging ? 'charging' : ''}`}
                            style={tone ? hueStyle(tone.pipe) : undefined}
                        >
                            <span className="dim">[{index}]</span>
                            <span className="phase">{pad(degrees(index), 3)}°</span>
                            {tone ? (
                                <>
                                    <span className="op">{PIPES[tone.pipe]!.name}</span>
                                    <span>a={tone.amplitude.toFixed(2)}</span>
                                </>
                            ) : (
                                <span className="dim op">{next ? (charging ? '▮ charging' : '▮ awaiting') : '·'}</span>
                            )}
                            {assist && (
                                <span className="hint" style={hueStyle(hint.pipe)}>
                                    {PIPES[hint.pipe]!.name} {hint.amplitude.toFixed(2)}
                                </span>
                            )}
                        </li>
                    )
                })}
            </ol>
            <div className="row">
                <Button
                    className="action"
                    disabled={tones.length === 0}
                    onClick={() => {
                        controller.stop()
                        undo()
                    }}
                >
                    pop <kbd>Z</kbd>
                </Button>
                <Button
                    className="action"
                    disabled={tones.length === 0}
                    onClick={() => {
                        controller.stop()
                        reset()
                    }}
                >
                    clear <kbd>R</kbd>
                </Button>
            </div>
        </section>
    )
}

const Console = () => {
    const log = useSelector(game$.log)
    const ref = useRef<HTMLOListElement>(null)
    useEffect(() => {
        ref.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
    }, [log])
    return (
        <section className="panel console">
            <header className="panel-head">
                <span>
                    <b>stdout</b>
                </span>
            </header>
            <ol ref={ref} role="log" aria-live="polite">
                {log.map((line) => (
                    <li key={line.id} className={line.kind}>
                        <span className="dim">{(line.at / 1000).toFixed(1).padStart(6, '0')}</span> {line.text}
                    </li>
                ))}
            </ol>
        </section>
    )
}

const InputBar = ({ controller }: { controller: Controller }) => {
    const charge = useSelector(game$.charge)
    const charging = useSelector(game$.charging)
    const solved = useSelector(() => game$.status.get() === 'solved')
    const full = useSelector(() => game$.tones.get().length >= game$.target.tones.get().length)
    const down = (event: PointerEvent<HTMLButtonElement>, side?: Side) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        if (side) controller.press(`pointer-${event.pointerId}`, side)
        else {
            controller.press(`charge-left-${event.pointerId}`, 'left')
            controller.press(`charge-right-${event.pointerId}`, 'right')
        }
    }
    const up = (event: PointerEvent<HTMLButtonElement>) => {
        for (const prefix of ['pointer', 'charge-left', 'charge-right']) controller.release(`${prefix}-${event.pointerId}`)
    }
    const side = (direction: Side) => ({
        disabled: solved,
        onPointerDown: (event: PointerEvent<HTMLButtonElement>) => down(event, direction),
        onPointerUp: up,
        onPointerCancel: controller.stop,
        onLostPointerCapture: up,
        onClick: (event: { detail: number }) => {
            if (event.detail !== 0) return
            controller.press(`click-${direction}`, direction)
            controller.release(`click-${direction}`)
        },
    })
    return (
        <footer className="inputbar">
            <Button className="key" aria-label="Previous part" {...side('left')}>
                ◀ <span>L-SHIFT</span>
                <small>or ←</small>
            </Button>
            <Button
                className={`charge ${charging ? 'active' : ''}`}
                disabled={solved || full}
                onPointerDown={(event) => down(event)}
                onPointerUp={up}
                onPointerCancel={controller.stop}
                onLostPointerCapture={up}
                onKeyDown={(event) => {
                    if (!(event.code === 'Space' || event.code === 'Enter') || event.repeat) return
                    event.preventDefault()
                    controller.press('button-left', 'left')
                    controller.press('button-right', 'right')
                }}
                onKeyUp={(event) => {
                    if (!(event.code === 'Space' || event.code === 'Enter')) return
                    event.preventDefault()
                    controller.release('button-left')
                    controller.release('button-right')
                }}
                onBlur={controller.stop}
                style={{ '--charge': charge } as CSSProperties}
            >
                <span className="charge-fill" aria-hidden="true" />
                <span className="charge-text">
                    {charging
                        ? `breath ${Math.round(charge * 100)}% · release to place`
                        : solved
                          ? 'locked · press ↵ for next sector'
                          : full
                            ? 'memory full · pop [Z] to refine'
                            : 'hold both shifts — or this bar — to breathe'}
                </span>
            </Button>
            <Button className="key" aria-label="Next part" {...side('right')}>
                <small>or →</small>
                <span>R-SHIFT</span> ▶
            </Button>
        </footer>
    )
}

const Manual = () => {
    const open = useSelector(game$.manual)
    return (
        <Dialog.Root open={open} onOpenChange={(value) => game$.manual.set(value)}>
            <Dialog.Trigger className="chip toggle">man panned</Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="backdrop" />
                <Dialog.Popup className="manual">
                    <header className="panel-head">
                        <span>
                            <b>PANNED(6)</b> <span className="dim">operator manual</span>
                        </span>
                        <Dialog.Close className="chip toggle" aria-label="Close manual">
                            q
                        </Dialog.Close>
                    </header>
                    <Dialog.Title>Rebuild the target waveform.</Dialog.Title>
                    <Dialog.Description>
                        Six flute parts play harmonics 1–6 of 110 Hz. Layer breaths until your signal (green) matches the target
                        (dashed violet).
                    </Dialog.Description>
                    <dl>
                        <dt>select</dt>
                        <dd>
                            Tap <kbd>L-SHIFT</kbd> / <kbd>R-SHIFT</kbd> (or arrows) to move between parts; hold to sweep. <kbd>1</kbd>–
                            <kbd>6</kbd> jump directly.
                        </dd>
                        <dt>breathe</dt>
                        <dd>Press both sides together. Amplitude rises smoothly to 1.00 over 2 s. Release either side to place.</dd>
                        <dt>phase</dt>
                        <dd>
                            Slot n plays at n·90° (0°, 90°, 180°, 270°, repeating). Each part shows its phasor: breaths on the same
                            part add as vectors, so they can reinforce, rotate, or cancel.
                        </dd>
                        <dt>lock</dt>
                        <dd>Fill every slot at ≥ {MATCH_THRESHOLD}% spectral match.</dd>
                        <dt>keys</dt>
                        <dd>
                            <kbd>Z</kbd> pop · <kbd>R</kbd> clear · <kbd>Esc</kbd> abort breath · <kbd>T</kbd> play target ·{' '}
                            <kbd>Y</kbd> play signal · <kbd>A</kbd> assist · <kbd>M</kbd> mute · <kbd>↵</kbd> next target ·{' '}
                            <kbd>G</kbd> campaign/random · <kbd>N</kbd> reroll random
                        </dd>
                    </dl>
                    <Dialog.Close className="action primary">$ start</Dialog.Close>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    )
}

export default function App() {
    const controller = useController()
    return (
        <div className="screen">
            <TopBar controller={controller} />
            <main className="workspace">
                <Scope controller={controller} />
                <Lanes controller={controller} />
                <aside className="side">
                    <Objective controller={controller} />
                    <Memory controller={controller} />
                    <Console />
                </aside>
            </main>
            <InputBar controller={controller} />
        </div>
    )
}
