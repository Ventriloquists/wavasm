import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Button } from '@base-ui/react/button'
import { Dialog } from '@base-ui/react/dialog'
import { Switch } from '@base-ui/react/switch'
import { useSelector } from '@legendapp/state/react'
import { polar } from 'math'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'

import { useController, type Controller } from './controller.ts'
import type { Surface } from './engine/display.ts'
import type { Side } from './engine/input.ts'
import { CAMPAIGN, LAYERS, SECTORS } from './engine/levels.ts'
import { MATCH_THRESHOLD, PIPES, frequencyOf, similarity, spectrum } from './engine/signal.ts'
import { advance, degrees, game$, persistGame, reset, resetCampaign, sectorOf, select, setMode, undo } from './state.ts'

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

const CampaignReset = ({ controller }: { controller: Controller }) => {
    const open = useSelector(game$.confirmingReset)
    return (
        <AlertDialog.Root
            open={open}
            onOpenChange={(value) => {
                if (value) controller.stop()
                game$.confirmingReset.set(value)
            }}
        >
            <AlertDialog.Trigger className="chip toggle" aria-label="Reset campaign progress">
                reset
            </AlertDialog.Trigger>
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="backdrop" />
                <AlertDialog.Popup className="manual reset-prompt">
                    <header className="panel-head">
                        <span>
                            <b>campaign</b>.reset
                        </span>
                    </header>
                    <AlertDialog.Title>Reset campaign progress?</AlertDialog.Title>
                    <AlertDialog.Description>
                        Return to sector 01 and clear your campaign signal. Settings and random progress will be kept.
                    </AlertDialog.Description>
                    <div className="row reset-actions">
                        <AlertDialog.Close className="action">cancel</AlertDialog.Close>
                        <AlertDialog.Close
                            className="action primary"
                            onClick={() => {
                                controller.stop()
                                resetCampaign()
                            }}
                        >
                            reset campaign
                        </AlertDialog.Close>
                    </div>
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    )
}

const CampaignProgress = ({ controller }: { controller: Controller }) => {
    const stage = useSelector(game$.stage)
    const solved = useSelector(() => game$.status.get() === 'solved')
    const ref = useRef<HTMLOListElement>(null)
    const [capacity, setCapacity] = useState(3)
    useLayoutEffect(() => {
        const list = ref.current!
        const measure = () => {
            const cell = list.querySelector('li')!
            const gap = Number(getComputedStyle(list).columnGap.replace('px', ''))
            setCapacity(Math.max(3, Math.floor((list.clientWidth + gap) / (cell.getBoundingClientRect().width + gap))))
        }
        const observer = new ResizeObserver(measure)
        observer.observe(list)
        measure()
        return () => observer.disconnect()
    }, [])
    const current = sectorOf(stage)
    const cleared = stage + (solved ? 1 : 0)
    let start = 0
    let end: number = SECTORS.length
    while (end - start + Number(start > 0) + Number(end < SECTORS.length) > capacity) {
        if (current - start > end - 1 - current) start++
        else end--
    }
    return (
        <div className="campaign-progress">
            <ol ref={ref} className="sectors campaign-sectors" aria-label="Sectors">
                {start > 0 && (
                    <li className="ellipsis" aria-label={`${start} earlier sectors hidden`}>
                        …
                    </li>
                )}
                {SECTORS.slice(start, end).map((entry, offset) => {
                    const index = start + offset
                    const first = index * LAYERS
                    const state = cleared >= first + LAYERS ? 'done' : current === index ? 'current' : ''
                    return (
                        <li
                            key={entry.name}
                            className={state}
                            aria-current={current === index ? 'step' : undefined}
                            aria-label={`Sector ${index + 1}: ${entry.name}`}
                            value={index + 1}
                            title={`SEC-${pad(index + 1)} ${entry.name} · ${entry.parts} parts`}
                        >
                            {pad(index + 1)}
                            <span className="layers" aria-hidden="true">
                                {Array.from({ length: LAYERS }, (_, layer) => (
                                    <i key={layer} className={first + layer < cleared ? 'on' : ''} />
                                ))}
                            </span>
                        </li>
                    )
                })}
                {end < SECTORS.length && (
                    <li className="ellipsis" aria-label={`${SECTORS.length - end} later sectors hidden`}>
                        …
                    </li>
                )}
            </ol>
            <CampaignReset controller={controller} />
        </div>
    )
}

const Progress = ({ controller }: { controller: Controller }) => {
    const mode = useSelector(game$.mode)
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
    return <CampaignProgress controller={controller} />
}

const TopBar = ({ controller }: { controller: Controller }) => {
    const sound = useSelector(game$.sound)
    const audio = useSelector(game$.audio)
    const assist = useSelector(game$.assist)
    return (
        <header className="topbar">
            <div className="brand">
                <span className="logo">wavasm</span>
                <span className="dim">{'// wave assembler'}</span>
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
    sector: { note: 'sector synchronized', label: 'next sector' },
    layer: { note: 'layer locked · your signal stacks', label: 'next layer' },
}

const Scope = ({ controller }: { controller: Controller }) => {
    const solved = useSelector(() => game$.status.get() === 'solved')
    const next =
        NEXT[
            useSelector(() =>
                game$.mode.get() === 'random'
                    ? 'random'
                    : game$.stage.get() === CAMPAIGN.length - 1
                      ? 'final'
                      : (game$.stage.get() + 1) % LAYERS
                        ? 'layer'
                        : 'sector'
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
                            {next.label} <kbd>⇧⇧</kbd> <kbd>↵</kbd>
                        </Button>
                    </div>
                )}
            </div>
        </section>
    )
}

const phasor = (amplitude: number, degrees: number) => `${amplitude.toFixed(2)}∠${degrees}°`

const Lane = ({ controller, pipe }: { controller: Controller; pipe: number }) => {
    const selected = useSelector(() => game$.selected.get() === pipe)
    const charge = useSelector(() => (game$.charging.get() && game$.selected.get() === pipe ? game$.charge.get() : null))
    const locked = useSelector(() => game$.charging.get() || game$.status.get() === 'solved')
    const tones = useSelector(game$.tones)
    const stack = tones.flatMap((tone, slot) => (tone.pipe === pipe ? [{ slot, amplitude: tone.amplitude }] : []))
    const level = useSelector(() => {
        const tones = game$.tones.get()
        const live = game$.charging.get() && game$.selected.get() === pipe
        const mix = live ? [...tones, { pipe, amplitude: game$.charge.get() }] : tones
        const [r, theta] = polar.fromVec2(polar.create(), spectrum(mix)[pipe]!)
        return r > 1e-6 ? { amplitude: r.toFixed(2), phase: Math.round(((theta * 180) / Math.PI + 360) % 360) } : null
    })
    const shift = useSelector(() => {
        const slot = game$.tones.get().length
        return game$.selected.get() === pipe && game$.status.get() !== 'solved' && slot < game$.target.tones.get().length
            ? degrees(slot)
            : null
    })
    return (
        <li
            className={`lane ${selected ? 'selected' : ''} ${charge === null ? '' : 'charging'} ${level ? 'sounding' : ''}`}
            style={hueStyle(pipe)}
        >
            <Button
                className="lane-control"
                disabled={locked}
                aria-label={`Select ${PIPES[pipe]!.name}, harmonic ${PIPES[pipe]!.harmonic}, ${frequencyOf(pipe)} Hz`}
                aria-describedby={`part-${pipe}-level part-${pipe}-stack part-${pipe}-shift`}
                aria-keyshortcuts={(pipe + 1).toString()}
                aria-pressed={selected}
                onClick={() => select(pipe)}
            >
                <span className="lane-head">
                    <span className="lane-name">{PIPES[pipe]!.name}</span>
                    <kbd aria-hidden="true">{pipe + 1}</kbd>
                    <span className="lane-meta">
                        <span>H{PIPES[pipe]!.harmonic}</span>
                        <span>{frequencyOf(pipe)} Hz</span>
                    </span>
                </span>
                <span className="pipe">
                    <span className="lane-charge" style={{ '--charge': charge ?? 0 } as CSSProperties} />
                    <Canvas controller={controller} surface={{ kind: 'lane', pipe }} />
                </span>
                <span className="lane-level" id={`part-${pipe}-level`} title="Live sum of all breaths on this part">
                    <span className="lane-amplitude">
                        <span className="lane-sigma">Σ</span>
                        {level?.amplitude ?? '0.00'}
                    </span>
                    <span className="lane-phase">{level ? `∠${level.phase}°` : 'silent'}</span>
                </span>
                <span className="lane-stack" id={`part-${pipe}-stack`}>
                    {stack.map(({ slot, amplitude }) => (
                        <span className="lane-tone" key={slot} title={`Slot ${slot + 1}`}>
                            {phasor(amplitude, degrees(slot))}
                        </span>
                    ))}
                </span>
                <span className="lane-shift" id={`part-${pipe}-shift`}>
                    {shift !== null ? (
                        <>
                            <span>{charge === null ? 'next' : 'breath'}</span>
                            <span>{charge === null ? `φ ${shift}°` : phasor(charge, shift)}</span>
                        </>
                    ) : (
                        <span>{selected ? 'selected' : `${stack.length} ${stack.length === 1 ? 'breath' : 'breaths'}`}</span>
                    )}
                </span>
            </Button>
        </li>
    )
}

const Lanes = ({ controller }: { controller: Controller }) => {
    const parts = useSelector(() => game$.target.parts.get())
    return (
        <section className="panel lanes" aria-label="Flute parts">
            <header className="panel-head">
                <span>
                    <b>flute parts</b> <span className="dim">· harmonic bank. order matters</span>
                </span>
                <span className="dim">
                    {parts}/{PIPES.length} online
                </span>
            </header>
            <ol>
                {PIPES.map((pipe, index) =>
                    index < parts ? (
                        <Lane key={pipe.name} controller={controller} pipe={index} />
                    ) : (
                        <li key={pipe.name} className="lane sealed" style={hueStyle(index)} title={`${pipe.name} · sealed`}>
                            <span>H{pipe.harmonic}</span>
                            <span className="sealed-label">sealed</span>
                        </li>
                    )
                )}
            </ol>
        </section>
    )
}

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
                <span className="dim">
                    {level.base > 0 && `${level.base} stacked · `}
                    {level.tones.length} slots
                </span>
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
                            className={`${tone ? 'filled' : ''} ${index < level.base ? 'stacked' : ''} ${next ? 'next' : ''} ${next && charging ? 'charging' : ''}`}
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
                    disabled={tones.length <= level.base}
                    onClick={() => {
                        controller.stop()
                        undo()
                    }}
                >
                    pop <kbd>Z</kbd>
                </Button>
                <Button
                    className="action"
                    disabled={tones.length <= level.base}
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
                          ? 'locked · both shifts or ↵ to continue'
                          : full
                            ? 'memory full · both shifts to pop · hold to rewind'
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
            <Dialog.Trigger className="chip toggle">how to play</Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="backdrop" />
                <Dialog.Popup className="manual tutorial">
                    <header className="panel-head">
                        <span>
                            <b>WAVASM(6)</b> <span className="dim">how to play</span>
                        </span>
                        <Dialog.Close className="chip toggle" aria-label="Close tutorial">
                            close
                        </Dialog.Close>
                    </header>
                    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allow keyboard scrolling of the instructions. */}
                    <div className="manual-content" tabIndex={0} role="region" aria-label="How to play instructions">
                        <Dialog.Title>Build a sound to match the target.</Dialog.Title>
                        <Dialog.Description>
                            This is a sound puzzle. Add notes until your green wave follows the dashed violet wave. No music knowledge
                            needed: start with a short note and watch what changes.
                        </Dialog.Description>
                        <dl>
                            <dt>1. choose</dt>
                            <dd>
                                Click or tap a part below the wave to choose its sound. On a keyboard, tap the left or right{' '}
                                <kbd>Shift</kbd> key (or <kbd>←</kbd> / <kbd>→</kbd>) to move between parts.
                            </dd>
                            <dt>2. add</dt>
                            <dd>
                                Hold the wide bar at the bottom, or press and hold both <kbd>Shift</kbd> keys together. This builds a
                                note, called a breath. Hold longer for a stronger note, up to 2 seconds. Release the bar or either key
                                to add it. Let go of both keys before adding another.
                            </dd>
                            <dt>3. match</dt>
                            <dd>
                                Each breath fills one slot in “phase memory.” Fill all the slots and reach at least {MATCH_THRESHOLD}%
                                match to solve the puzzle (“locked”). Then tap the bottom bar or press both <kbd>Shift</kbd> keys to
                                continue.
                            </dd>
                            <dt>try again</dt>
                            <dd>
                                Not a match yet? Press <kbd>Z</kbd> to undo your last breath, or <kbd>R</kbd> to clear the breaths you
                                can change. When all slots are full, the bottom bar or both <kbd>Shift</kbd> keys undo instead of
                                adding; keep holding to undo more. Try a different part or a shorter or longer hold.
                            </dd>
                            <dt>get a hint</dt>
                            <dd>
                                Turn on assist (or press <kbd>A</kbd>) to see the target for each part and the sequence of breaths to
                                aim for. Press <kbd>T</kbd> to hear the target and <kbd>Y</kbd> to hear your version.
                            </dd>
                            <dt>why order matters</dt>
                            <dd>
                                Each slot shifts its note along the wave. This is called phase. Adding the same part again can make it
                                stronger or cancel some of it out, so the order of your breaths matters too.
                            </dd>
                            <dt>campaign</dt>
                            <dd>
                                Play through {SECTORS.length} groups of puzzles (“sectors”), each with {LAYERS} layers. Each new layer
                                keeps your solved notes fixed while you add more. Later sectors unlock more sounds, up to{' '}
                                {PIPES.length} parts. Progress and settings save in this browser. Reset beside the sector list clears
                                campaign progress, not your settings.
                            </dd>
                            <dt>more keys</dt>
                            <dd>
                                <kbd>1</kbd>–<kbd>7</kbd> choose a part · <kbd>Esc</kbd> cancel a breath · hold <kbd>Space</kbd> to
                                keep hearing your sound · <kbd>M</kbd> mute/unmute · <kbd>Enter</kbd> continue after solving ·{' '}
                                <kbd>G</kbd> switch campaign/random puzzles · <kbd>N</kbd> new random puzzle
                            </dd>
                        </dl>
                    </div>
                    <Dialog.Close className="action primary">Let's play</Dialog.Close>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    )
}

export default function App() {
    const controller = useController()
    useEffect(persistGame, [])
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
