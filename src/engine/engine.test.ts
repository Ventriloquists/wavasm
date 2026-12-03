import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { decodeSave, type SavedGame } from '../persistence.ts'

import { TwoKeyInput } from './input.ts'
import { CAMPAIGN, randomLevel } from './levels.ts'
import { CHARGE_MS, MATCH_THRESHOLD, MIN_CHARGE, sample, similarity, spectrum, type Tone } from './signal.ts'

const energy = (level: (typeof CAMPAIGN)[number]) => spectrum(level.tones).reduce((sum, [x, y]) => sum + x * x + y * y, 0)

void test('saves preserve player stacks and random targets, but campaign targets remain authored', () => {
    const saved: SavedGame = {
        version: 1,
        mode: 'campaign',
        stage: 1,
        target: CAMPAIGN[1]!,
        solvedRandom: 4,
        selected: 1,
        tones: CAMPAIGN[0]!.tones.map((tone) => ({ ...tone, amplitude: tone.amplitude * 0.95 })),
        sound: false,
        assist: true,
    }
    const restored = decodeSave(JSON.stringify({ ...saved, target: null }))
    assert.deepEqual(restored, saved)
    assert.equal(restored.target, CAMPAIGN[1])
    const random = { ...saved, mode: 'random', target: randomLevel(1234), tones: [] }
    assert.deepEqual(decodeSave(JSON.stringify(random)), random)

    for (const change of [
        { version: 2 },
        { stage: CAMPAIGN.length },
        { selected: 7 },
        { tones: [] },
        { tones: [{ pipe: -1, amplitude: 0.5 }] },
        { tones: saved.tones.map((tone) => ({ ...tone, amplitude: 2 })) },
        { mode: 'random', target: null },
    ]) {
        assert.throws(() => decodeSave(JSON.stringify({ ...saved, ...change })))
    }
    assert.throws(() => decodeSave('{'))
})

void test('targets are reconstructable with unlocked parts; order matters; stacked layers never lose energy', () => {
    for (const [index, level] of CAMPAIGN.entries()) {
        assert.equal(similarity(level.tones, level.tones), 100)
        assert.equal(similarity([], level.tones), 0)
        assert.ok(similarity(level.tones.toReversed(), level.tones) < MATCH_THRESHOLD, level.code)
        assert.ok(
            level.tones.every((tone) => tone.pipe < level.parts && tone.amplitude >= MIN_CHARGE && tone.amplitude <= 1),
            level.code
        )
        if (level.base) assert.ok(energy(level) >= energy(CAMPAIGN[index - 1]!) - 1e-9, level.code)
    }
    assert.equal(similarity([{ pipe: 0, amplitude: 0.75 }], [{ pipe: 0, amplitude: 1 }]), 75)
    assert.ok(
        Math.abs(
            sample(
                [
                    { pipe: 0, amplitude: 0.5 },
                    { pipe: 1, amplitude: 0.3 },
                ],
                0
            ) - 0.3
        ) < 1e-6
    )
})

void test('every campaign layer remains solvable after minimum matches in all previous layers', () => {
    let carried: Tone[] = []
    for (const level of CAMPAIGN) {
        if (!level.base) carried = []
        assert.equal(carried.length, level.base, level.code)
        const tones = [...carried, ...level.tones.slice(level.base).map((tone) => ({ ...tone }))]
        assert.ok(similarity(tones, level.tones) >= MATCH_THRESHOLD, `${level.code}: authored continuation must lock`)

        // Find a barely passing final breath without changing any inherited tones.
        const last = tones.at(-1)!
        let low = last.amplitude
        let high = 1
        last.amplitude = high
        assert.ok(similarity(tones, level.tones) < MATCH_THRESHOLD, `${level.code}: bracket the lock boundary`)
        for (let step = 0; step < 48; step++) {
            last.amplitude = (low + high) / 2
            if (similarity(tones, level.tones) >= MATCH_THRESHOLD) low = last.amplitude
            else high = last.amplitude
        }
        last.amplitude = low
        const score = similarity(tones, level.tones)
        assert.ok(score >= MATCH_THRESHOLD && score < MATCH_THRESHOLD + 1e-9, `${level.code}: minimum match ${score}`)
        carried = tones
    }
})

void test('layer assist excludes locked tones while preserving continuing phases and cancellation', () => {
    const tones: Tone[] = [
        { pipe: 0, amplitude: 0.6 },
        { pipe: 1, amplitude: 0.4 },
        { pipe: 2, amplitude: 0.35 },
        { pipe: 0, amplitude: 0.3 },
        { pipe: 2, amplitude: 0.35 },
    ]
    const layer = spectrum(tones, undefined, 2)
    assert.ok(Math.abs(layer[0]![0]) < 1e-6)
    assert.ok(Math.abs(layer[0]![1] + 0.3) < 1e-6)
    assert.deepEqual([...layer[1]!], [0, 0])
    assert.ok(Math.hypot(...layer[2]!) < 1e-6)
    assert.ok(Math.abs(spectrum(tones, undefined, 3)[2]![0] - 0.35) < 1e-6)
})

void test('a chord preserves selection, saturates, and commits once without residual movement', () => {
    const moves: number[] = []
    let charge = 0
    let commits = 0
    const input = new TwoKeyInput({
        move: (direction) => {
            moves.push(direction)
        },
        start: mock.fn(),
        charge: (value) => {
            charge = value
        },
        commit: () => {
            commits++
        },
        cancel: mock.fn(),
    })
    input.down('ShiftLeft', 'left', 0)
    input.down('ShiftRight', 'right', 50)
    input.tick(CHARGE_MS * 2)
    assert.equal(charge, 1)
    input.up('ShiftRight', CHARGE_MS * 2 + 1)
    input.tick(CHARGE_MS * 3)
    input.up('ShiftLeft', CHARGE_MS * 3 + 1)
    assert.equal(commits, 1)
    assert.deepEqual(moves, [])
})

void test('taps move once; duplicate-side bindings and cancelled charges never commit early', () => {
    const moves: number[] = []
    let commits = 0
    const input = new TwoKeyInput({
        move: (direction) => {
            moves.push(direction)
        },
        start: mock.fn(),
        charge: mock.fn(),
        commit: () => {
            commits++
        },
        cancel: mock.fn(),
    })
    input.down('ArrowRight', 'right', 0)
    input.up('ArrowRight', 40)
    assert.deepEqual(moves, [1])
    input.down('ShiftLeft', 'left', 80)
    input.down('ArrowLeft', 'left', 90)
    input.down('ShiftRight', 'right', 120)
    input.up('ShiftLeft', 500)
    assert.equal(commits, 0)
    input.cancel()
    input.up('ShiftRight', 700)
    assert.equal(commits, 0)
    assert.equal(input.active, false)
})
