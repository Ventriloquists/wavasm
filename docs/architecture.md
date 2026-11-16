# Panned

A two-key harmonic assembly puzzle. Run `pnpm install`, then `pnpm dev`.
`pnpm build` type-checks and bundles; `pnpm lint` checks source; `pnpm test`
runs three focused signal/input checks.

## Stack

React 19, Vite 8, Base UI, Legend State 3 beta, and React Three Fiber 10 alpha.
Fiber v10's default entry uses Three's WebGPURenderer; the deprecated
`/webgpu` entry is deliberately not used. Three can select its WebGL2 backend
when WebGPU is unavailable, and the UI labels the actual backend. A failed 3D
renderer displays an error without disabling the DOM-based puzzle.

## Signal and interaction

[game.ts](../src/game.ts) owns level data, Fourier math, and the input state
machine. Six pipes represent harmonics 1–6 of 110 Hz. Each placed tone gets a
quarter-cycle phase advance according to its sequence index. A two-second
charge saturates at unity, quantized to 5% increments.

Input transitions through idle, moving, charging, and latched. A 140 ms chord
window prevents a near-simultaneous two-key press from moving the mouth.
Releasing a side commits once; both sides must be released before another
gesture. Physical key identifiers prevent aliases on one side from
prematurely releasing a chord. Blur, hidden tabs, dialogs, and cancellation
discard unfinished charges.

[state.ts](../src/state.ts) is the Legend State source of truth. UI and scene
subscribe to individual fields. Targets are authored, attainable sequences.
All slots must be filled and normalized Fourier error must be at most 5% to
advance. This is equivalent to normalized RMS error over a complete cycle.
The waveform display shares one autoscale for both signals. Web Audio uses the
same Fourier coefficients, including phase, with normalization disabled.
Progress is intentionally session-local; reloading starts a fresh puzzle.

The presentation is a viewport-sized game, not a scrolling product page.
The instrument and its ceramic platform occupy the playfield; signal,
channel, objective, phase-memory, and input HUDs float around it. Mobile
rearranges those HUDs without removing controls. A locked signal produces
an in-world success banner.

## Resource lifetimes

The scene is lazy-loaded and uses demand rendering. Mouth movement invalidates
until it settles; no decorative idle animation runs. The input clock runs only
while a control is held. Charge values change at most 20 times per full charge.
The procedural lighting environment and GPU targets are disposed on unmount.
Audio is unlocked by a user gesture; one oscillator is reused, faded between
signals, and closed on unmount. Focus loss silences playback.

Before claiming a future performance improvement, record the actual rendering
backend, viewport/DPR, hardware, and idle/charging/moving scenarios. Compare
frame-time percentiles and CPU/GPU work on the same device, inspect actual
invalidation and uploads, and check repeated resets/mounts for resource growth.
A passing build or isolated microbenchmark is not performance acceptance.
