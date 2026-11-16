import { Button } from '@base-ui/react/button'
import { Dialog } from '@base-ui/react/dialog'
import { Switch } from '@base-ui/react/switch'
import { useSelector } from '@legendapp/state/react'
import { lazy, Suspense, type CSSProperties, type PointerEvent } from 'react'

import { LEVELS, MATCH_THRESHOLD, PIPES, phaseFor, sample, similarity, type Side, type Tone } from './game.ts'
import { cancelCharge, game$, reset, undo } from './state.ts'
import { useInstrument } from './useInstrument.ts'

const Instrument = lazy(() => import('./Instrument.tsx'))

type IconName = 'sound' | 'muted' | 'play' | 'arrow' | 'left' | 'undo' | 'reset' | 'close' | 'book' | 'check'
const paths: Record<IconName, string> = {
    sound: 'M11 4 6 8H3v8h3l5 4V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
    muted: 'M11 4 6 8H3v8h3l5 4V4Zm5 5 6 6m0-6-6 6',
    play: 'm8 5 11 7-11 7V5Z',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    left: 'M20 12H4m6-6-6 6 6 6',
    undo: 'M4 10h9a6 6 0 0 1 0 12M9 5l-5 5 5 5',
    reset: 'M4 10a8 8 0 1 1 1 8M4 4v6h6',
    close: 'm6 6 12 12M6 18 18 6',
    book: 'M12 5v15M3 4h5l4 2 4-2h5v15h-5l-4 2-4-2H3V4Z',
    check: 'm5 12 4 4L19 6',
}

const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => {
    return (
        <svg
            className={`icon ${className}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d={paths[name]} />
        </svg>
    )
}

const Logo = () => {
    return (
        <span className="logo-mark" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
                <i key={i} />
            ))}
        </span>
    )
}

const Waveform = () => {
    const level = useSelector(() => LEVELS[game$.level.get()]!)
    const tones = useSelector(game$.tones)
    const charging = useSelector(game$.charging)
    const charge = useSelector(game$.charge)
    const selected = useSelector(game$.selected)
    const mix = charging ? [...tones, { pipe: selected, amplitude: charge }] : tones
    const samples = Array.from({ length: 241 }, (_, i) => i / 240)
    const targetSamples = samples.map((t) => sample(level.tones, t))
    const mixSamples = samples.map((t) => sample(mix, t))
    const extent = Math.max(1, ...targetSamples.map(Math.abs), ...mixSamples.map(Math.abs)) * 1.2
    const path = (values: number[]) =>
        values
            .map((value, i) => `${i ? 'L' : 'M'}${((i / 240) * 800).toFixed(2)},${(82 - (value / extent) * 72).toFixed(2)}`)
            .join(' ')
    return (
        <section className="scope" aria-label="Waveform comparison">
            <div className="scope-header">
                <span className="eyebrow">
                    <span className="live-dot" /> TARGET SIGNAL
                </span>
                <div className="wave-legend">
                    <span>
                        <i className="target-dot" />
                        Target
                    </span>
                    <span>
                        <i className="mix-dot" />
                        Your wave
                    </span>
                </div>
            </div>
            <div className="scope-plot">
                <span className="axis-label">+A</span>
                <svg
                    viewBox="0 0 800 164"
                    preserveAspectRatio="none"
                    role="img"
                    aria-label="Purple is the target waveform; green is your combined signal."
                >
                    <defs>
                        <pattern id="grid" width="40" height="32.8" patternUnits="userSpaceOnUse">
                            <path d="M40 0H0V32.8" fill="none" stroke="#dce1d8" strokeWidth="0.8" />
                        </pattern>
                        <linearGradient id="wave-fill" x1="0" y1="0" x2="0" y2="1">
                            <stop stopColor="#8d82b6" stopOpacity=".1" />
                            <stop offset="1" stopColor="#8d82b6" stopOpacity="0" />
                        </linearGradient>
                    </defs>
                    <rect width="800" height="164" fill="url(#grid)" />
                    <path d="M0 82H800" stroke="#b8c3b5" strokeDasharray="3 5" />
                    <path d={`${path(targetSamples)} L800,164 L0,164Z`} fill="url(#wave-fill)" />
                    <path d={path(targetSamples)} fill="none" stroke="#9486b3" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
                    <path d={path(mixSamples)} fill="none" stroke="#536e48" strokeWidth="2.6" vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="axis-label bottom">−A</span>
            </div>
            <div className="scope-footer">
                <span>0</span>
                <span>ONE FUNDAMENTAL CYCLE · AUTO GAIN</span>
                <span>2π</span>
            </div>
        </section>
    )
}

const Sequence = ({ stop }: { stop: () => void }) => {
    const tones = useSelector(game$.tones)
    const level = useSelector(() => LEVELS[game$.level.get()]!)
    return (
        <section className="sequence">
            <div className="section-label">
                <span>
                    PHASE MEMORY{' '}
                    <b>
                        {tones.length.toString().padStart(2, '0')} / {level.tones.length.toString().padStart(2, '0')}
                    </b>
                </span>
                <span>ORDER SHAPES PHASE</span>
            </div>
            <ol className="tone-slots">
                {level.tones.map((target, index) => {
                    const tone = tones[index]
                    return (
                        <li key={target.pipe} className={`tone-slot ${tone ? 'filled' : ''} ${index === tones.length ? 'next' : ''}`}>
                            <span className="slot-number">{(index + 1).toString().padStart(2, '0')}</span>
                            {tone ? (
                                <>
                                    <strong>
                                        {PIPES[tone.pipe]!.frequency}
                                        <small>Hz</small>
                                    </strong>
                                    <span className="slot-detail">
                                        {Math.round(tone.amplitude * 100)}% <i /> {Math.round((phaseFor(index) * 180) / Math.PI)}°
                                    </span>
                                </>
                            ) : (
                                <>
                                    <strong className="slot-empty">—</strong>
                                    <span className="slot-detail">
                                        {index === tones.length
                                            ? 'NEXT BREATH'
                                            : `${Math.round((phaseFor(index) * 180) / Math.PI)}° PHASE`}
                                    </span>
                                </>
                            )}
                        </li>
                    )
                })}
            </ol>
            <div className="sequence-actions">
                <Button
                    className="text-button"
                    disabled={tones.length === 0}
                    onClick={() => {
                        stop()
                        undo()
                    }}
                >
                    <Icon name="undo" />
                    Undo tone<kbd>Z</kbd>
                </Button>
                <Button
                    className="text-button"
                    disabled={tones.length === 0}
                    onClick={() => {
                        stop()
                        reset()
                    }}
                >
                    <Icon name="reset" />
                    Clear sequence<kbd>R</kbd>
                </Button>
            </div>
        </section>
    )
}

const TargetPanel = ({ listen, next }: { listen: (tones: Tone[]) => void; next: () => void }) => {
    const levelIndex = useSelector(game$.level)
    const level = LEVELS[levelIndex]!
    const tones = useSelector(game$.tones)
    const charging = useSelector(game$.charging)
    const charge = useSelector(game$.charge)
    const selected = useSelector(game$.selected)
    const hints = useSelector(game$.hints)
    const status = useSelector(game$.status)
    const sound = useSelector(game$.sound)
    const score = similarity(charging ? [...tones, { pipe: selected, amplitude: charge }] : tones, level.tones)
    const solved = status === 'solved'
    return (
        <aside className="target-panel">
            <div className="target-heading">
                <span className="eyebrow">SECTOR</span>
                <span className="level-number">
                    {(levelIndex + 1).toString().padStart(2, '0')}
                    <span> / 04</span>
                </span>
            </div>
            <div className="level-progress">
                {LEVELS.map((entry, index) => (
                    <span key={entry.name} className={index <= levelIndex ? 'active' : ''} />
                ))}
            </div>
            <h2>
                {level.name}
                <span>↗</span>
            </h2>
            <p className="level-description">Assemble {level.tones.length} tones. Synchronize the signal.</p>
            <Button className="listen-button" disabled={!sound} onClick={() => listen(level.tones)}>
                <Icon name="play" />
                Listen to target<span>1.5s</span>
            </Button>
            <div className={`match-card ${solved ? 'solved' : ''}`}>
                <div className="match-top">
                    <span className="eyebrow">{solved ? 'RESONANCE FOUND' : 'SIGNAL MATCH'}</span>
                    <span className="tiny-dot" />
                </div>
                <div className="score-value">
                    {Math.floor(score)}
                    <span>%</span>
                    {solved && <Icon name="check" />}
                </div>
                <div className="match-track">
                    <div style={{ width: `${score}%` }} />
                    <i style={{ left: `${MATCH_THRESHOLD}%` }} />
                </div>
                <p>{solved ? 'Signal synchronized. Sector unlocked.' : `${MATCH_THRESHOLD}% REQUIRED TO SYNCHRONIZE`}</p>
            </div>
            {solved ? (
                <Button className="next-button" onClick={next}>
                    {levelIndex === LEVELS.length - 1 ? 'Play again' : 'Next frequency'}
                    <Icon name="arrow" />
                </Button>
            ) : (
                <div className="recipe">
                    <div className="guide-heading">
                        <label htmlFor="guide">Signal assist</label>
                        <Switch.Root id="guide" className="switch" checked={hints} onCheckedChange={(value) => game$.hints.set(value)}>
                            <Switch.Thumb className="switch-thumb" />
                        </Switch.Root>
                    </div>
                    {hints ? (
                        <ol className="recipe-list">
                            {level.tones.map((tone, index) => (
                                <li key={tone.pipe} className={index === tones.length ? 'current' : ''}>
                                    <span>{index + 1}</span>
                                    <strong>{PIPES[tone.pipe]!.name}</strong>
                                    <span>{PIPES[tone.pipe]!.frequency} Hz</span>
                                    <b>{Math.round(tone.amplitude * 100)}%</b>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p>Reveal the target sequence</p>
                    )}
                </div>
            )}
        </aside>
    )
}

const Controls = ({ controller }: { controller: ReturnType<typeof useInstrument> }) => {
    const selected = useSelector(game$.selected)
    const charge = useSelector(game$.charge)
    const charging = useSelector(game$.charging)
    const solved = useSelector(() => game$.status.get() === 'solved')
    const full = useSelector(() => game$.tones.get().length >= LEVELS[game$.level.get()]!.tones.length)
    const { input, press } = controller
    const down = (event: PointerEvent<HTMLButtonElement>, side?: Side) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        if (side) press(`pointer-${event.pointerId}`, side)
        else {
            press(`charge-left-${event.pointerId}`, 'left')
            press(`charge-right-${event.pointerId}`, 'right')
        }
    }
    const up = (event: PointerEvent<HTMLButtonElement>) => {
        for (const prefix of ['pointer', 'charge-left', 'charge-right']) input.up(`${prefix}-${event.pointerId}`, performance.now())
    }
    const cancel = () => {
        input.cancel()
        controller.audio.current?.silence()
    }
    return (
        <div className="controls">
            <div className="pipe-selector" role="group" aria-label="Select a flute">
                {PIPES.map((pipe, index) => (
                    <Button
                        key={pipe.name}
                        className={`pipe-label ${index === selected ? 'selected' : ''}`}
                        aria-pressed={index === selected}
                        disabled={charging || solved}
                        onClick={() => game$.selected.set(index)}
                    >
                        <span>{(index + 1).toString().padStart(2, '0')}</span>
                        <strong>
                            {pipe.frequency}
                            <small>Hz</small>
                        </strong>
                        <i />
                    </Button>
                ))}
            </div>
            <div className="control-bar">
                <Button
                    className="key-control"
                    aria-label="Move left"
                    disabled={solved}
                    onPointerDown={(event) => down(event, 'left')}
                    onPointerUp={up}
                    onPointerCancel={cancel}
                    onLostPointerCapture={up}
                    onClick={(event) => {
                        if (event.detail !== 0) {
                            return
                        }

                        press('click-left', 'left')
                        input.up('click-left', performance.now())
                    }}
                >
                    <Icon name="left" />
                    <span>
                        LEFT SHIFT<small>or ←</small>
                    </span>
                </Button>
                <Button
                    className={`charge-control ${charging ? 'charging' : ''}`}
                    disabled={solved || full}
                    onPointerDown={(event) => down(event)}
                    onPointerUp={up}
                    onPointerCancel={cancel}
                    onLostPointerCapture={up}
                    onKeyDown={(event) => {
                        if (!(event.code === 'Space' || event.code === 'Enter') || event.repeat) {
                            return
                        }

                        event.preventDefault()
                        press('button-left', 'left')
                        press('button-right', 'right')
                    }}
                    onKeyUp={(event) => {
                        if (!(event.code === 'Space' || event.code === 'Enter')) {
                            return
                        }

                        event.preventDefault()
                        input.up('button-left', performance.now())
                        input.up('button-right', performance.now())
                    }}
                    onBlur={cancel}
                    style={{ '--charge': `${charge * 100}%` } as CSSProperties}
                >
                    <span className="charge-symbol" aria-hidden="true">
                        ⌁
                    </span>
                    <span>
                        {charging
                            ? `CHARGING · ${Math.round(charge * 100)}%`
                            : solved
                              ? 'IN HARMONY'
                              : full
                                ? 'SEQUENCE FULL'
                                : 'HOLD BOTH TO CHARGE'}
                        <small>{charging ? 'release to place your tone' : 'or hold this button'}</small>
                    </span>
                    <span className="charge-bars" aria-hidden="true">
                        {Array.from({ length: 5 }, (_, i) => (
                            <i key={i} className={charge >= (i + 1) / 5 ? 'lit' : ''} />
                        ))}
                    </span>
                </Button>
                <Button
                    className="key-control right"
                    aria-label="Move right"
                    disabled={solved}
                    onPointerDown={(event) => down(event, 'right')}
                    onPointerUp={up}
                    onPointerCancel={cancel}
                    onLostPointerCapture={up}
                    onClick={(event) => {
                        if (event.detail !== 0) {
                            return
                        }

                        press('click-right', 'right')
                        input.up('click-right', performance.now())
                    }}
                >
                    <span>
                        RIGHT SHIFT<small>or →</small>
                    </span>
                    <Icon name="arrow" />
                </Button>
            </div>
        </div>
    )
}

const Status = () => {
    const notice = useSelector(game$.notice)
    const audioError = useSelector(game$.audioError)
    return (
        <div className="status-line" role="status">
            <span className="tiny-dot" />
            <span>{audioError || notice}</span>
        </div>
    )
}

const Readout = () => {
    const selected = useSelector(game$.selected)
    const count = useSelector(() => game$.tones.get().length)
    const charge = useSelector(game$.charge)
    const charging = useSelector(game$.charging)
    const pipe = PIPES[selected]!
    return (
        <div className={`instrument-readout ${charging ? 'active' : ''}`}>
            <span className="eyebrow">CHANNEL {(selected + 1).toString().padStart(2, '0')}</span>
            <div className="frequency-readout">
                {pipe.frequency}
                <span>Hz</span>
            </div>
            <span className="channel-name">{pipe.name}</span>
            <div className="readout-rule" />
            <dl>
                <div>
                    <dt>PHASE</dt>
                    <dd>{Math.round((phaseFor(count) * 180) / Math.PI)}°</dd>
                </div>
                <div>
                    <dt>AMPLITUDE</dt>
                    <dd>{Math.round(charge * 100)}%</dd>
                </div>
            </dl>
            <span className="readout-state">
                <span className="tiny-dot" />
                {charging ? 'CHARGING' : 'AWAITING INPUT'}
            </span>
        </div>
    )
}

const Victory = () => {
    const solved = useSelector(() => game$.status.get() === 'solved')
    return solved ? (
        <div className="victory-banner">
            <Icon name="check" />
            <div>
                <span className="eyebrow">RESONANCE ACHIEVED</span>
                <strong>SIGNAL LOCKED</strong>
            </div>
        </div>
    ) : null
}

const Manual = () => {
    const open = useSelector(game$.manual)
    return (
        <Dialog.Root open={open} onOpenChange={(value) => game$.manual.set(value)}>
            <Dialog.Trigger className="manual-button">
                <Icon name="book" />
                Controls
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="dialog-backdrop" />
                <Dialog.Popup className="dialog">
                    <div className="dialog-heading">
                        <span className="eyebrow">PANNED / OPERATOR MANUAL</span>
                        <Dialog.Close className="icon-button" aria-label="Close field guide">
                            <Icon name="close" />
                        </Dialog.Close>
                    </div>
                    <Dialog.Title>Synchronize the signal.</Dialog.Title>
                    <Dialog.Description>
                        Recreate the purple target with your green waveform. There is no rush, and no wrong way to experiment.
                    </Dialog.Description>
                    <ol className="instructions">
                        <li>
                            <b>01</b>
                            <div>
                                <strong>Find your frequency</strong>
                                <p>
                                    Tap left or right Shift (or the arrow keys) to move the mouth. Hold one side to travel. You can
                                    also select a numbered flute.
                                </p>
                            </div>
                        </li>
                        <li>
                            <b>02</b>
                            <div>
                                <strong>Give it a little breath</strong>
                                <p>
                                    Press both sides together, within a short beat, to charge the selected flute. Two seconds reaches
                                    100%. Release either side to place it. On touch, hold the center charge button.
                                </p>
                            </div>
                        </li>
                        <li>
                            <b>03</b>
                            <div>
                                <strong>Let the order do its thing</strong>
                                <p>
                                    Tones add together. The first starts at 0°, the next at 90°, then 180°, then 270°, repeating.
                                    Changing the order changes the waveform, even at the same frequencies.
                                </p>
                            </div>
                        </li>
                        <li>
                            <b>04</b>
                            <div>
                                <strong>Listen. Refine. Resonate.</strong>
                                <p>
                                    Fill every slot and reach 95% similarity to unlock the next signal. Use Z to undo, R to clear, or
                                    Escape to cancel a breath. Turn on guidance whenever you need a nudge.
                                </p>
                            </div>
                        </li>
                    </ol>
                    <Dialog.Close className="next-button">
                        Let’s make waves
                        <Icon name="arrow" />
                    </Dialog.Close>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    )
}

export default function App() {
    const controller = useInstrument()
    const sound = useSelector(game$.sound)
    const stop = () => {
        controller.input.cancel()
        controller.audio.current?.silence()
        cancelCharge()
    }
    const listen = (tones: Tone[]) => {
        stop()
        void controller.audio.current?.listen(tones)
    }
    return (
        <div className="game-screen">
            <header className="game-header">
                <div className="brand" aria-label="Panned">
                    <Logo />
                    <h1>
                        PANNED<span className="brand-period">.</span>
                    </h1>
                </div>
                <span className="system-label">
                    <span className="tiny-dot" /> HARMONIC ENGINE / ONLINE
                </span>
                <div className="header-actions">
                    <Button
                        className="sound-button"
                        aria-label={sound ? 'Mute sound' : 'Enable sound'}
                        aria-pressed={sound}
                        onClick={() => {
                            game$.sound.set(!sound)
                            if (!sound) void controller.audio.current?.unlock()
                        }}
                    >
                        <Icon name={sound ? 'sound' : 'muted'} />
                        <span>SOUND {sound ? 'ON' : 'OFF'}</span>
                    </Button>
                    <span className="header-divider" />
                    <Manual />
                </div>
            </header>
            <main className="playfield" aria-label="Harmonic assembly game">
                <div className="world-grid" aria-hidden="true" />
                <div className="world-orbit" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                </div>
                <div className="instrument-stage">
                    <Suspense
                        fallback={
                            <div className="scene-loading">
                                <Logo />
                                <span>INITIALIZING RESONATOR</span>
                            </div>
                        }
                    >
                        <Instrument />
                    </Suspense>
                </div>
                <Waveform />
                <Readout />
                <TargetPanel
                    listen={listen}
                    next={() => {
                        stop()
                        reset((game$.level.peek() + 1) % LEVELS.length)
                    }}
                />
                <Victory />
                <Sequence stop={stop} />
                <div className="control-dock">
                    <Controls controller={controller} />
                </div>
                <div className="playback-dock">
                    <Button className="text-button" disabled={!sound} onClick={() => listen(game$.tones.peek())}>
                        <Icon name="play" />
                        Listen to your wave
                    </Button>
                    <span className="eyebrow">PAN–06 / RESONANCE ARRAY</span>
                </div>
                <Status />
                <div className="screen-corners" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                </div>
            </main>
        </div>
    )
}
