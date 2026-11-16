import { coefficients, type Tone } from './game.ts'
import { game$ } from './state.ts'

class InstrumentAudio {
    private context?: AudioContext
    private oscillator?: OscillatorNode
    private gain?: GainNode
    private disposed = false

    async unlock() {
        if (this.disposed || !game$.sound.peek()) return
        try {
            if (!this.context) {
                this.context = new AudioContext()
                this.oscillator = this.context.createOscillator()
                this.gain = this.context.createGain()
                this.gain.gain.value = 0
                this.oscillator.frequency.value = 110
                this.oscillator.connect(this.gain)
                this.gain.connect(this.context.destination)
                this.oscillator.start()
            }
            if (this.context.state === 'suspended') await this.context.resume()
        } catch (error) {
            this.report(error)
        }
    }

    play(tones: Tone[], sustained = false) {
        if (!this.context || !this.oscillator || !this.gain || !game$.sound.peek() || this.disposed) return
        const { real, imaginary } = coefficients(tones)
        this.oscillator.setPeriodicWave(this.context.createPeriodicWave(real, imaginary, { disableNormalization: true }))
        const now = this.context.currentTime
        this.gain.gain.cancelScheduledValues(now)
        this.gain.gain.setTargetAtTime(tones.length > 0 ? 0.12 : 0, now, 0.025)
        if (!sustained) this.gain.gain.setTargetAtTime(0, now + 1.25, 0.12)
    }

    silence() {
        if (!this.context || !this.gain) return
        this.gain.gain.cancelScheduledValues(this.context.currentTime)
        this.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.025)
    }

    async listen(tones: Tone[]) {
        await this.unlock()
        this.play(tones)
    }

    dispose() {
        this.disposed = true
        this.oscillator?.stop()
        this.oscillator?.disconnect()
        this.gain?.disconnect()
        void this.context?.close().catch((error: unknown) => this.report(error))
    }

    private report(error: unknown) {
        console.error('Audio engine:', error)
        game$.audioError.set('Audio could not start. Check your browser audio permissions. The puzzle still works without sound.')
    }
}

export { InstrumentAudio }
