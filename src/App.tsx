import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Button } from '@base-ui/react/button'
import { Collapsible } from '@base-ui/react/collapsible'
import { Dialog } from '@base-ui/react/dialog'
import { Switch } from '@base-ui/react/switch'
import { useSelector } from '@legendapp/state/react'
import { polar } from 'math'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'

import { useController, type Controller } from './controller.ts'
import type { Surface } from './engine/display.ts'
import type { Side } from './engine/input.ts'
import { CAMPAIGN, LAYERS, SECTORS } from './engine/levels.ts'
import { MATCH_THRESHOLD, PIPES, similarity, spectrum, type Tone } from './engine/signal.ts'
import { advance, degrees, game$, persistGame, reset, resetCampaign, sectorOf, select, setMode, undo } from './state.ts'

const pad = (value: number, length = 2) => value.toString().padStart(length, '0')
const hueStyle = (pipe: number) => ({ '--hue': PIPES[pipe]!.hue }) as CSSProperties
const waveFormula = (pipe: number, phase: string) => `sin(${PIPES[pipe]!.harmonic === 1 ? '' : PIPES[pipe]!.harmonic}θ + ${phase})`
const toneFormula = (tone: Tone, slot: number) => `${tone.amplitude.toFixed(2)}·${waveFormula(tone.pipe, `${degrees(slot)}°`)}`

const Canvas = ({ controller, surface }: { controller: Controller; surface: Surface }) => {
    const ref = useRef<HTMLCanvasElement>(null)
    const { kind } = surface
    const index = surface.kind === 'lane' ? surface.pipe : surface.kind === 'tone' ? surface.slot : -1
    useEffect(
        () =>
            controller.display.attach(
                ref.current!,
                kind === 'lane' ? { kind, pipe: index } : kind === 'tone' ? { kind, slot: index } : { kind }
            ),
        [controller, kind, index]
    )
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
                <Manual controller={controller} />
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

const MixFormula = () => {
    const tones = useSelector(game$.tones)
    const live = useSelector(() => (game$.charging.get() ? { pipe: game$.selected.get(), amplitude: game$.charge.get() } : null))
    const mix = live ? [...tones, live] : tones
    return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allow keyboard scrolling through the full formula.
        <div className="mix-formula" aria-label="Signal formula" tabIndex={0} role="region">
            <span>Σ a·sin(hθ + φ) = </span>
            {mix.length > 0 ? (
                mix.map((tone, slot) => (
                    <span key={`slot-${slot}`} className={slot === tones.length ? 'live-term' : ''}>
                        {slot > 0 && ' + '}
                        <span style={hueStyle(tone.pipe)} className="formula-term">
                            {toneFormula(tone, slot)}
                        </span>
                    </span>
                ))
            ) : (
                <span className="dim">0</span>
            )}
        </div>
    )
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
                    <b>scope</b>.mix <span className="dim">· one fundamental cycle</span>
                </span>
                <span className="legend">
                    <span className="key-target">target</span>
                    <span className="key-mix">signal</span>
                    <span className="key-error">error</span>
                    <span className="key-parts">parts</span>
                </span>
            </header>
            <MixFormula />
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

const Lane = ({ controller, pipe, collapsed }: { controller: Controller; pipe: number; collapsed: boolean }) => {
    const selected = useSelector(() => game$.selected.get() === pipe)
    const charge = useSelector(() => (game$.charging.get() && game$.selected.get() === pipe ? game$.charge.get() : null))
    const locked = useSelector(() => game$.charging.get() || game$.status.get() === 'solved')
    const tones = useSelector(game$.tones)
    const count = tones.filter((tone) => tone.pipe === pipe).length
    const ref = useRef<HTMLButtonElement>(null)
    const previousCountRef = useRef(tones.length)
    useEffect(() => {
        const added = tones.length > previousCountRef.current && tones.at(-1)?.pipe === pipe
        previousCountRef.current = tones.length
        if (!added || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const animation = ref.current?.animate(
            [{ backgroundColor: `oklch(0.8 0.16 ${PIPES[pipe]!.hue} / 0.24)` }, { backgroundColor: 'transparent' }],
            { duration: 260, easing: 'ease-out' }
        )
        return () => animation?.cancel()
    }, [tones, pipe])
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
            className={`lane ${selected ? 'selected' : ''} ${charge === null ? '' : 'charging'} ${level ? 'sounding' : ''} ${collapsed ? 'collapsed' : ''}`}
            style={hueStyle(pipe)}
        >
            <Button
                ref={ref}
                className="lane-control"
                data-part={pipe}
                disabled={locked && !selected}
                aria-label={`Select ${PIPES[pipe]!.name}, harmonic ${PIPES[pipe]!.harmonic}`}
                aria-describedby={`part-${pipe}-level part-${pipe}-shift`}
                aria-keyshortcuts={(pipe + 1).toString()}
                aria-pressed={selected}
                onClick={() => {
                    select(pipe)
                    controller.focusPart()
                }}
                onBlur={(event) => {
                    delete event.currentTarget.dataset.gameFocus
                }}
            >
                <span className="lane-head">
                    <span className="lane-name">{PIPES[pipe]!.name}</span>
                    <kbd aria-hidden="true">{pipe + 1}</kbd>
                    <span className="lane-meta">
                        <span>H{PIPES[pipe]!.harmonic}</span>
                        <span>{waveFormula(pipe, 'φ')}</span>
                    </span>
                </span>
                <span className="pipe">
                    <span className="lane-charge" style={{ '--charge': charge ?? 0 } as CSSProperties} />
                    <Canvas controller={controller} surface={{ kind: 'lane', pipe }} />
                </span>
                <span className="lane-level" id={`part-${pipe}-level`} title="Live sum of all notes on this part">
                    <span className="lane-amplitude">
                        <span className="lane-sigma">Σ</span>
                        {level?.amplitude ?? '0.00'}
                    </span>
                    <span className="lane-phase">{level ? `∠${level.phase}°` : 'silent'}</span>
                </span>
                <span className="lane-shift" id={`part-${pipe}-shift`}>
                    {shift !== null ? (
                        <>
                            <span>{charge === null ? 'next' : 'amplitude'}</span>
                            <span>{charge === null ? `φ ${shift}°` : phasor(charge, shift)}</span>
                        </>
                    ) : (
                        <span>{selected ? 'selected' : `${count} ${count === 1 ? 'note' : 'notes'}`}</span>
                    )}
                </span>
            </Button>
        </li>
    )
}

type LaneFit = { room: number; full: number; collapsed: number; sealed: number; gap: number }

// In the stacked mobile layout, expand only the strips that fit above the sticky input bar.
const useLaneCapacity = (ref: RefObject<HTMLOListElement | null>, parts: number, selected: number) => {
    const [fit, setFit] = useState<LaneFit | null>(null)
    useLayoutEffect(() => {
        const list = ref.current!
        // #gameContainer is pinned to 100dvh, so it tracks the visible viewport.
        const viewport = document.querySelector<HTMLElement>('#gameContainer')!
        const inputbar = document.querySelector<HTMLElement>('.inputbar')!
        const px = (value: string) => Number(value.replace('px', '')) || 0
        const measure = () => {
            const style = getComputedStyle(list)
            if (style.flexDirection !== 'column') return setFit(null)
            const bottom = viewport.clientHeight - inputbar.offsetHeight - px(getComputedStyle(inputbar.parentElement!).rowGap)
            const top = list.getBoundingClientRect().top - viewport.getBoundingClientRect().top + px(style.paddingTop)
            const next: LaneFit = {
                room: bottom - top - px(style.paddingBottom),
                full: list.querySelector<HTMLElement>('.lane:not(.sealed, .collapsed)')?.offsetHeight ?? 0,
                collapsed: px(style.getPropertyValue('--lane-collapsed')),
                sealed: px(style.getPropertyValue('--lane-sealed')),
                gap: px(style.rowGap),
            }
            setFit((previous) =>
                previous && (Object.keys(next) as (keyof LaneFit)[]).every((key) => previous[key] === next[key]) ? previous : next
            )
        }
        const observer = new ResizeObserver(measure)
        for (const element of [list, viewport, inputbar]) observer.observe(element)
        return () => observer.disconnect()
    }, [ref])
    const [anchor, setAnchor] = useState(0)
    if (!fit || fit.full === 0) return { start: 0, end: parts }
    const fixed = (PIPES.length - parts) * fit.sealed + (PIPES.length - 1) * fit.gap
    let capacity = parts
    while (capacity > 3 && fixed + capacity * fit.full + (parts - capacity) * fit.collapsed > fit.room) capacity--
    const start = Math.min(Math.max(0, selected - capacity + 1, Math.min(anchor, selected)), parts - capacity)
    if (start !== anchor) setAnchor(start)
    return { start, end: start + capacity }
}

const Lanes = ({ controller }: { controller: Controller }) => {
    const parts = useSelector(() => game$.target.parts.get())
    const selected = useSelector(game$.selected)
    const phase = useSelector(() => degrees(game$.tones.get().length))
    const canUndo = useSelector(() => game$.tones.get().length > game$.target.base.get())
    const ref = useRef<HTMLOListElement>(null)
    const { start, end } = useLaneCapacity(ref, parts, selected)
    return (
        <section className="panel lanes" aria-label="Flute parts">
            <header className="panel-head">
                <span>
                    <b>flute parts</b> <span className="dim">· order matters</span>
                    <span className="current-phase"> · current phase: {phase}°</span>
                </span>
                <div className="lane-actions">
                    <span className="dim">
                        {parts}/{PIPES.length} online
                    </span>
                    <Button
                        className="chip toggle"
                        disabled={!canUndo}
                        onClick={() => {
                            controller.stop()
                            undo()
                        }}
                    >
                        pop <kbd>Z</kbd>
                    </Button>
                    <Button
                        className="chip toggle"
                        disabled={!canUndo}
                        onClick={() => {
                            controller.stop()
                            reset()
                        }}
                    >
                        clear <kbd>R</kbd>
                    </Button>
                </div>
            </header>
            <ol ref={ref}>
                {PIPES.map((pipe, index) =>
                    index < parts ? (
                        <Lane key={pipe.name} controller={controller} pipe={index} collapsed={index < start || index >= end} />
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

const LockedParts = ({ controller }: { controller: Controller }) => {
    const tones = useSelector(game$.tones)
    const level = useSelector(game$.target)
    const assist = useSelector(game$.assist)
    const charging = useSelector(game$.charging)
    const selected = useSelector(game$.selected)
    const charge = useSelector(game$.charge)
    const ref = useRef<HTMLOListElement>(null)
    useEffect(() => {
        const list = ref.current!
        const reveal = () => {
            const slot = list.children[Math.min(tones.length, level.tones.length - 1)]
            if (slot instanceof HTMLElement) list.scrollTo(slot.offsetLeft - list.clientLeft, slot.offsetTop - list.clientTop)
        }
        const resize = new ResizeObserver(reveal)
        resize.observe(list)
        reveal()
        return () => resize.disconnect()
    }, [tones.length, level.code, level.tones.length])
    return (
        <section className="panel locked-parts" aria-label="Locked in parts">
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allow keyboard scrolling through ordered slots. */}
            <ol ref={ref} tabIndex={0} aria-label="Ordered signal slots">
                {level.tones.map((hint, index) => {
                    const tone = tones[index]
                    const next = index === tones.length
                    const preview = next && charging ? { pipe: selected, amplitude: charge } : null
                    const shown = tone ?? preview
                    return (
                        <li
                            key={`${level.code}:${index}`}
                            className={`${tone ? 'filled' : ''} ${index < level.base ? 'stacked' : ''} ${next ? 'next' : ''} ${next && charging ? 'charging' : ''}`}
                            style={shown ? hueStyle(shown.pipe) : undefined}
                        >
                            <span className="dim">{index < level.base ? 'stacked' : `slot ${index + 1}`}</span>
                            <span className={shown ? 'op' : 'dim'}>{shown ? PIPES[shown.pipe]!.name : next ? 'next' : 'empty'}</span>
                            <span className="locked-wave">
                                {shown && <Canvas controller={controller} surface={{ kind: 'tone', slot: index }} />}
                            </span>
                            {shown ? (
                                <span className="locked-formula">{toneFormula(shown, index)}</span>
                            ) : (
                                <span className="locked-formula dim">a·sin(hθ + {degrees(index)}°)</span>
                            )}
                            {assist && (
                                <span className="hint" style={hueStyle(hint.pipe)}>
                                    target: {toneFormula(hint, index)}
                                </span>
                            )}
                        </li>
                    )
                })}
            </ol>
        </section>
    )
}

const Console = () => {
    const log = useSelector(game$.log)
    const ref = useRef<HTMLOListElement>(null)
    useEffect(() => {
        const list = ref.current
        if (list) list.scrollTop = list.scrollHeight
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
    const rewinding = useSelector(game$.rewinding)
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
                className={`charge ${charging ? 'active' : rewinding ? 'rewinding' : ''}`}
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
                        ? `amplitude ${Math.round(charge * 100)}% · release to lock`
                        : solved
                          ? 'locked · both shifts or ↵ to continue'
                          : full || rewinding
                            ? 'slots filled · L+R-SHIFT or ↵ to rewind'
                            : 'L+R-SHIFT or ↵ to raise amplitude'}
                </span>
            </Button>
            <Button className="key" aria-label="Next part" {...side('right')}>
                <small>or →</small>
                <span>R-SHIFT</span> ▶
            </Button>
        </footer>
    )
}

const Manual = ({ controller }: { controller: Controller }) => {
    const open = useSelector(game$.manual)
    return (
        <Dialog.Root open={open} onOpenChange={(value) => game$.manual.set(value)}>
            <Dialog.Trigger className="chip toggle">how to play</Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="backdrop" />
                <Dialog.Popup className="manual tutorial" finalFocus={controller.focusPart}>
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
                                Hold the wide bar at the bottom, <kbd>Enter</kbd>, or both <kbd>Shift</kbd> keys together to raise
                                amplitude. Hold longer for a stronger note, up to 2 seconds. Release to lock it into the next
                                slot. Let go of all held keys before adding another.
                            </dd>
                            <dt>3. match</dt>
                            <dd>
                                Each note fills one slot in “locked in parts.” Fill all the slots and reach at least {MATCH_THRESHOLD}%
                                match to solve the puzzle (“locked”). Then tap the bottom bar or press both <kbd>Shift</kbd> keys to
                                continue.
                            </dd>
                        </dl>
                        <Collapsible.Root className="more">
                            <Collapsible.Trigger className="more-trigger">
                                <span>
                                    <i aria-hidden="true">▾</i> show <span className="more-closed">more</span>
                                    <span className="more-open">less</span>
                                </span>
                            </Collapsible.Trigger>
                            <Collapsible.Panel className="more-panel" hiddenUntilFound>
                                <dl>
                                    <dt>try again</dt>
                                    <dd>
                                        Not a match yet? Press <kbd>Z</kbd> to undo your last note, or <kbd>R</kbd> to clear the notes
                                        you can change. When all slots are full, the bottom bar, <kbd>Enter</kbd>, or both{' '}
                                        <kbd>Shift</kbd> keys undo instead of adding; keep holding to undo more. Try a different part
                                        or a shorter or longer hold.
                                    </dd>
                                    <dt>get a hint</dt>
                                    <dd>
                                        Turn on assist (or press <kbd>A</kbd>) to see the target for each part and the sequence of
                                        notes to aim for. Press <kbd>T</kbd> to hear the target and <kbd>Y</kbd> to hear your version.
                                    </dd>
                                    <dt>why order matters</dt>
                                    <dd>
                                        Each slot shifts its note along the wave. This is called phase. Adding the same part again can
                                        make it stronger or cancel some of it out, so the order of your notes matters too.
                                    </dd>
                                    <dt>campaign</dt>
                                    <dd>
                                        Play through {SECTORS.length} groups of puzzles (“sectors”), each with {LAYERS} layers. Each
                                        new layer keeps your solved notes fixed while you add more. Later sectors unlock more sounds,
                                        up to {PIPES.length} parts. Progress and settings save in this browser. Reset beside the sector
                                        list clears campaign progress, not your settings.
                                    </dd>
                                    <dt>more keys</dt>
                                    <dd>
                                        <kbd>1</kbd>–<kbd>7</kbd> choose a part · <kbd>Esc</kbd> cancel a note · hold <kbd>Space</kbd>{' '}
                                        to keep hearing your sound · <kbd>M</kbd> mute/unmute · hold <kbd>Enter</kbd> to raise
                                        amplitude; tap to continue after solving · <kbd>G</kbd> switch campaign/random puzzles ·{' '}
                                        <kbd>N</kbd> new random puzzle
                                    </dd>
                                </dl>
                            </Collapsible.Panel>
                        </Collapsible.Root>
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
                <div className="instrument">
                    <Scope controller={controller} />
                    <LockedParts controller={controller} />
                    <Lanes controller={controller} />
                </div>
                <aside className="side">
                    <Objective controller={controller} />
                    <Console />
                </aside>
            </main>
            <InputBar controller={controller} />
        </div>
    )
}
