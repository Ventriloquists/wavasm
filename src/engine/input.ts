import { chargeAt } from './signal.ts'

export type Side = 'left' | 'right'
type Gesture = 'idle' | 'moving' | 'charging' | 'latched'

interface InputActions {
    move: (direction: number) => void
    start: () => void
    /** `held` is the chord's duration in ms. */
    charge: (amplitude: number, held: number) => void
    commit: () => void
    cancel: () => void
}

/**
 * idle → moving (one side) → charging (both sides within the chord window) →
 * latched (committed, waiting for full release) → idle.
 */
export class TwoKeyInput {
    private held = new Map<string, Side>()
    private gesture: Gesture = 'idle'
    private startedAt = 0
    private nextMove = 0
    private moved = false
    private actions: InputActions

    constructor(actions: InputActions) {
        this.actions = actions
    }

    get active() {
        return this.held.size > 0
    }

    down(id: string, side: Side, now: number) {
        if (this.held.has(id)) return
        this.held.set(id, side)
        if (this.gesture === 'latched') return
        if (new Set(this.held.values()).size === 2 && this.gesture !== 'charging') {
            this.gesture = 'charging'
            this.startedAt = now
            this.actions.start()
        } else if (this.gesture === 'idle') {
            this.gesture = 'moving'
            this.startedAt = now
            this.nextMove = now + 140
            this.moved = false
        }
    }

    up(id: string, now: number) {
        const side = this.held.get(id)
        if (!side) return
        this.tick(now)
        this.held.delete(id)
        if (this.gesture === 'charging' && new Set(this.held.values()).size < 2) {
            this.actions.commit()
            this.gesture = 'latched'
        } else if (this.gesture === 'moving' && this.held.size === 0 && !this.moved) {
            this.actions.move(side === 'left' ? -1 : 1)
        }
        if (this.held.size === 0) this.gesture = 'idle'
    }

    tick(now: number) {
        if (this.gesture === 'charging') {
            this.actions.charge(chargeAt(now - this.startedAt), now - this.startedAt)
        } else if (this.gesture === 'moving' && now >= this.nextMove) {
            this.actions.move(this.held.values().next().value === 'left' ? -1 : 1)
            this.moved = true
            this.nextMove = now + 180
        }
    }

    cancel() {
        this.held.clear()
        this.gesture = 'idle'
        this.actions.cancel()
    }
}
