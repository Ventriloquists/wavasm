import { PIPES, frequencyOf, type Spectrum } from './signal.ts'

type ToneModule = typeof import('tone')
type Gain = InstanceType<ToneModule['Gain']>

const OUTPUT = 0.14
const GLIDE = 0.012
const HOLD = 1.25
const RELEASE = 0.12

/**
 * Importing Tone eagerly creates an AudioContext and a 50 ms worker clock. Load it on
 * the first gesture instead, and replace that default with a context that has no
 * scheduling look-ahead and a slow clock; nothing here uses the Transport.
 */
const configure = async () => {
    const Tone = await import('tone')
    const initial = Tone.getContext()
    Tone.setContext(new Tone.Context({ latencyHint: 'interactive', lookAhead: 0, updateInterval: 1 }))
    initial.dispose()
    return Tone
}
const cache: { tone?: Promise<ToneModule> } = {}
const loadTone = () => (cache.tone ??= configure())

interface Graph {
    Tone: ToneModule
    bus: Gain
    out: Gain
    voices: { sin: Gain; cos: Gain }[]
    breath: { noise: InstanceType<ToneModule['Noise']>; filter: InstanceType<ToneModule['Filter']>; gain: Gain }
    dispose: () => void
}

/**
 * Each pipe is a quadrature pair of phase-locked sines whose gains are the phasor's
 * x (sin) and y (cos) components. Any amplitude/phase change is then a click-free
 * gain glide instead of a waveform swap. The context is suspended whenever silent.
 */
export class AudioEngine {
    private graph?: Graph
    private sleepTimer: ReturnType<typeof setTimeout> | undefined
    private disposed = false
    private onState: (state: 'ready' | 'error') => void

    constructor(onState: (state: 'ready' | 'error') => void) {
        this.onState = onState
    }

    async unlock() {
        if (this.disposed) return
        try {
            const Tone = await loadTone()
            if (this.disposed) return
            await Tone.start()
            this.graph ??= this.build(Tone)
            this.onState('ready')
        } catch (error) {
            console.error('Audio engine:', error)
            this.onState('error')
        }
    }

    /** Glides to `bins`; releases after `hold` seconds unless `hold` is null (sustain). */
    present(bins: Spectrum, hold: number | null = HOLD) {
        const graph = this.graph
        if (!graph) return
        const t = this.wake(graph)
        for (const [index, voice] of graph.voices.entries()) {
            glide(voice.sin, bins[index]![0], t, GLIDE)
            glide(voice.cos, bins[index]![1], t, GLIDE)
        }
        glide(graph.bus, 1, t, GLIDE)
        if (hold !== null) {
            graph.bus.gain.setTargetAtTime(0, t + hold, RELEASE)
            this.sleep(hold + RELEASE * 8)
        }
    }

    /** Band-passed noise at the selected pipe while a breath charges. */
    breath(pipe: number, amount: number) {
        const graph = this.graph
        if (!graph) return
        const { noise, filter, gain } = graph.breath
        const t = graph.Tone.immediate()
        if (amount > 0) {
            this.wake(graph)
            filter.frequency.setValueAtTime(frequencyOf(pipe), t)
            if (noise.state !== 'started') noise.start(t)
            glide(gain, amount * 1.6, t, 0.05)
        } else if (noise.state === 'started') {
            glide(gain, 0, t, 0.04)
            noise.stop(t + 0.3)
        }
    }

    silence() {
        const graph = this.graph
        if (!graph) return
        const t = graph.Tone.immediate()
        glide(graph.bus, 0, t, 0.025)
        this.breath(0, 0)
        this.sleep(0.4)
    }

    dispose() {
        this.disposed = true
        clearTimeout(this.sleepTimer)
        this.graph?.dispose()
        this.graph = undefined
    }

    private build(Tone: ToneModule): Graph {
        const limiter = new Tone.WaveShaper((value) => {
            const amplitude = Math.abs(value) * 2
            return Math.sign(value) * (amplitude <= 0.5 ? amplitude : 0.75 - Math.max(0, 1 - amplitude) ** 2)
        }, 8193).toDestination()
        // Fit the soft knee inside WaveShaper's [-1, 1] input domain without changing quiet-signal gain.
        const out = new Tone.Gain(OUTPUT / 2).connect(limiter)
        const bus = new Tone.Gain(0).connect(out)
        const at = Tone.immediate() + 0.02
        const oscillators: InstanceType<ToneModule['Oscillator']>[] = []
        const voices = PIPES.map((_, index) => {
            const [sin, cos] = [new Tone.Gain(0).connect(bus), new Tone.Gain(0).connect(bus)]
            for (const [gain, phase] of [
                [sin, 0],
                [cos, -90],
            ] as const) {
                const oscillator = new Tone.Oscillator({ frequency: frequencyOf(index), type: 'sine', phase }).connect(gain)
                oscillator.start(at)
                oscillators.push(oscillator)
            }
            return { sin, cos }
        })
        const gain = new Tone.Gain(0).connect(out)
        const filter = new Tone.Filter({ type: 'bandpass', frequency: frequencyOf(0), Q: 7 }).connect(gain)
        const noise = new Tone.Noise('pink').connect(filter)
        return {
            Tone,
            bus,
            out,
            voices,
            breath: { noise, filter, gain },
            dispose: () => {
                for (const node of [
                    ...oscillators,
                    noise,
                    filter,
                    gain,
                    bus,
                    out,
                    limiter,
                    ...voices.flatMap((v) => [v.sin, v.cos]),
                ]) {
                    node.dispose()
                }
                void raw(Tone).suspend()
            },
        }
    }

    private wake(graph: Graph) {
        clearTimeout(this.sleepTimer)
        const context = raw(graph.Tone)
        if (context.state === 'suspended') void context.resume()
        return graph.Tone.immediate()
    }

    private sleep(seconds: number) {
        clearTimeout(this.sleepTimer)
        this.sleepTimer = globalThis.setTimeout(() => {
            const graph = this.graph
            if (graph && graph.breath.noise.state !== 'started') void raw(graph.Tone).suspend()
        }, seconds * 1000)
    }
}

const raw = (Tone: ToneModule) => Tone.getContext().rawContext as AudioContext

const glide = (node: Gain, value: number, at: number, constant: number) => {
    node.gain.cancelAndHoldAtTime(at)
    node.gain.setTargetAtTime(value, at, constant)
}
