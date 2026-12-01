import { clamp, vec2, type Vec2 } from 'math'
import { spring, spring2, type Spring } from 'math/time'

import { PIPES, emptySpectrum, evaluate, type Spectrum } from './signal.ts'

export type Surface = { kind: 'scope' } | { kind: 'lane'; pipe: number }

export interface Scene {
    target: Spectrum
    mix: Spectrum
    selected: number
    assist: boolean
    solved: boolean
}

const THEME = {
    grid: 'rgb(120 150 170 / 0.07)',
    gridMajor: 'rgb(120 150 170 / 0.16)',
    axis: 'rgb(120 150 170 / 0.32)',
    target: 'oklch(0.74 0.15 295)',
    mix: 'oklch(0.9 0.19 150)',
    locked: 'oklch(0.92 0.2 125)',
    error: 'oklch(0.66 0.22 18 / 0.16)',
}
const hue = (pipe: number, alpha = 1, lightness = 0.8) => `oklch(${lightness} 0.16 ${PIPES[pipe]!.hue} / ${alpha})`

const SMOOTH = 0.11
const TAU = Math.PI * 2

interface Attached {
    surface: Surface
    context: CanvasRenderingContext2D
    width: number
    height: number
    observer: ResizeObserver
}

const settle = (state: Spring<Vec2>, target: Vec2) =>
    vec2.squaredDistance(state.value, target) < 1e-8 && vec2.squaredLength(state.velocity) < 1e-6

/** Demand-driven: draws only after scene changes or resizes, and animates only until springs rest. */
export class Display {
    private surfaces = new Map<HTMLCanvasElement, Attached>()
    private mix = PIPES.map(() => spring2.create())
    private target = PIPES.map(() => spring2.create())
    private extent = spring.create(1)
    private laneExtent = spring.create(1)
    private shownMix = emptySpectrum()
    private shownTarget = emptySpectrum()
    private extentGoal = 1
    private laneGoal = 1
    private frame = 0
    private last = 0
    private scene: Scene = {
        target: emptySpectrum(),
        mix: emptySpectrum(),
        selected: 0,
        assist: false,
        solved: false,
    }

    attach(canvas: HTMLCanvasElement, surface: Surface) {
        const context = canvas.getContext('2d', { alpha: true })
        if (!context) return () => undefined
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry!.contentRect
            const dpr = Math.min(devicePixelRatio, 2)
            canvas.width = Math.round(width * dpr)
            canvas.height = Math.round(height * dpr)
            attached.width = width
            attached.height = height
            this.request()
        })
        const attached: Attached = { surface, context, width: 0, height: 0, observer }
        this.surfaces.set(canvas, attached)
        observer.observe(canvas)
        return () => {
            observer.disconnect()
            this.surfaces.delete(canvas)
        }
    }

    update(scene: Scene) {
        this.scene = scene
        let peak = 1
        let lanePeak = 1
        for (let i = 0; i <= 256; i++) {
            const theta = (i / 256) * TAU
            peak = Math.max(peak, Math.abs(evaluate(scene.mix, theta)), Math.abs(evaluate(scene.target, theta)))
        }
        for (let i = 0; i < PIPES.length; i++) lanePeak = Math.max(lanePeak, vec2.length(scene.mix[i]!), vec2.length(scene.target[i]!))
        this.extentGoal = peak * 1.18
        this.laneGoal = lanePeak * 1.12
        this.request()
    }

    dispose() {
        cancelAnimationFrame(this.frame)
        this.frame = 0
        this.last = 0
        for (const attached of this.surfaces.values()) attached.observer.disconnect()
        this.surfaces.clear()
    }

    private request() {
        if (!this.frame) this.frame = requestAnimationFrame(this.tick)
    }

    private tick = (now: number) => {
        this.frame = 0
        const delta = this.last ? clamp((now - this.last) / 1000, 0, 0.05) : 1 / 60
        const moving = this.step(delta)
        for (const attached of this.surfaces.values()) this.draw(attached)
        this.last = moving ? now : 0
        if (moving) this.request()
    }

    private step(delta: number) {
        let moving = false
        const { mix, target } = this.scene
        for (let i = 0; i < PIPES.length; i++) {
            for (const [state, goal, shown] of [
                [this.mix[i]!, mix[i]!, this.shownMix[i]!],
                [this.target[i]!, target[i]!, this.shownTarget[i]!],
            ] as const) {
                spring2.damp(state, goal, SMOOTH, delta)
                if (settle(state, goal)) {
                    vec2.copy(state.value, goal)
                    vec2.zero(state.velocity)
                } else moving = true
                vec2.copy(shown, state.value)
            }
        }
        for (const [state, goal] of [
            [this.extent, this.extentGoal],
            [this.laneExtent, this.laneGoal],
        ] as const) {
            spring.damp(state, goal, SMOOTH * 2, delta)
            if (Math.abs(state.value - goal) < 1e-4 && Math.abs(state.velocity) < 1e-3) {
                state.value = goal
                state.velocity = 0
            } else moving = true
        }
        return moving
    }

    private draw({ surface, context: ctx, width, height }: Attached) {
        if (!width || !height) return
        ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0)
        ctx.clearRect(0, 0, width, height)
        if (surface.kind === 'scope') this.drawScope(ctx, width, height)
        else this.drawLane(ctx, width, height, surface.pipe)
    }

    private drawScope(ctx: CanvasRenderingContext2D, w: number, h: number) {
        const { solved } = this.scene
        const extent = this.extent.value
        const n = clamp(Math.round(w / 2), 64, 900)
        const y = (v: number) => h / 2 - (v / extent) * (h / 2)
        grid(ctx, w, h, 16, 8)

        const target = new Float32Array(n + 1)
        const mix = new Float32Array(n + 1)
        for (let i = 0; i <= n; i++) {
            const theta = (i / n) * TAU
            target[i] = y(evaluate(this.shownTarget, theta))
            mix[i] = y(evaluate(this.shownMix, theta))
        }
        const x = (i: number) => (i / n) * w

        if (!solved) {
            ctx.beginPath()
            for (let i = 0; i <= n; i++) ctx.lineTo(x(i), mix[i]!)
            for (let i = n; i >= 0; i--) ctx.lineTo(x(i), target[i]!)
            ctx.closePath()
            ctx.fillStyle = THEME.error
            ctx.fill()
        }

        for (let pipe = 0; pipe < PIPES.length; pipe++) {
            if (vec2.squaredLength(this.shownMix[pipe]!) < 1e-6) continue
            trace(ctx, n, x, (i) => y(evaluate(this.shownMix, (i / n) * TAU, pipe)), hue(pipe, 0.3), 1)
        }

        ctx.setLineDash([7, 5])
        trace(ctx, n, x, (i) => target[i]!, THEME.target, 1.6)
        ctx.setLineDash([])
        const color = solved ? THEME.locked : THEME.mix
        ctx.globalAlpha = 0.18
        trace(ctx, n, x, (i) => mix[i]!, color, 7)
        ctx.globalAlpha = 1
        trace(ctx, n, x, (i) => mix[i]!, color, 2)
    }

    /** One fundamental cycle runs left to right; displacement is vertical. */
    private drawLane(ctx: CanvasRenderingContext2D, w: number, h: number, pipe: number) {
        const { selected, assist } = this.scene
        const extent = this.laneExtent.value
        const mix = this.shownMix[pipe]!
        const target = this.shownTarget[pipe]!
        const cy = h / 2
        const r = h / 2 - 4
        const n = clamp(Math.round(w / 2), 48, 700)
        const x = (i: number) => (i / n) * w
        const h0 = PIPES[pipe]!.harmonic
        const wave = (bin: Vec2) => (i: number) =>
            cy - ((bin[0] * Math.sin(h0 * (i / n) * TAU) + bin[1] * Math.cos(h0 * (i / n) * TAU)) / extent) * r

        grid(ctx, w, h, 4, 4)

        if (assist && vec2.squaredLength(target) > 1e-6) {
            ctx.setLineDash([5, 4])
            trace(ctx, n, x, wave(target), hue(pipe, 0.5), 1.2)
            ctx.setLineDash([])
        }
        if (vec2.squaredLength(mix) > 1e-6) {
            const y = wave(mix)
            ctx.beginPath()
            ctx.moveTo(0, cy)
            for (let i = 0; i <= n; i++) ctx.lineTo(x(i), y(i))
            ctx.lineTo(w, cy)
            ctx.closePath()
            ctx.fillStyle = hue(pipe, selected === pipe ? 0.12 : 0.06)
            ctx.fill()
            ctx.globalAlpha = selected === pipe ? 0.2 : 0.1
            trace(ctx, n, x, wave(mix), hue(pipe), 5)
            ctx.globalAlpha = 1
            trace(ctx, n, x, wave(mix), hue(pipe, 1, 0.86), 1.6)
        }
    }
}

const grid = (ctx: CanvasRenderingContext2D, w: number, h: number, columns: number, rows: number) => {
    const minor = new Path2D()
    const major = new Path2D()
    const axis = new Path2D()
    for (let i = 1; i < columns; i++) {
        const path = i % 4 === 0 ? major : minor
        path.moveTo(Math.round((i / columns) * w) + 0.5, 0)
        path.lineTo(Math.round((i / columns) * w) + 0.5, h)
    }
    for (let i = 1; i < rows; i++) {
        const path = i * 2 === rows ? axis : minor
        path.moveTo(0, Math.round((i / rows) * h) + 0.5)
        path.lineTo(w, Math.round((i / rows) * h) + 0.5)
    }
    ctx.lineWidth = 1
    for (const [path, color] of [
        [minor, THEME.grid],
        [major, THEME.gridMajor],
        [axis, THEME.axis],
    ] as const) {
        ctx.strokeStyle = color
        ctx.stroke(path)
    }
}

const trace = (
    ctx: CanvasRenderingContext2D,
    n: number,
    x: (i: number) => number,
    y: (i: number) => number,
    color: string,
    width: number
) => {
    const path = new Path2D()
    for (let i = 0; i <= n; i++) path.lineTo(x(i), y(i))
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineJoin = 'round'
    ctx.stroke(path)
}
