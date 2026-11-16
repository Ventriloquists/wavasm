# Panned

A two-key harmonic assembly puzzle presented as an abstract signal workstation.
Run `pnpm install`, then `pnpm dev`. `pnpm build` type-checks and bundles;
`pnpm lint` checks source; `pnpm test` runs focused signal/input checks.

## Stack

React 19, Vite 8, Base UI, Legend State 3 beta, `tone@next` for audio, and
pmndrs `math@canary` for vectors, phasors, scalar helpers, and springs.
Rendering is Canvas2D; `three` and `@react-three/fiber` remain installed but
are unused since the 3D instrument was replaced.

## Layout

```
src/engine/   framework-free engine: signal, levels, input, audio, display
src/state.ts  Legend State store and game transitions
src/controller.ts  binds input, audio, and display to the store
src/App.tsx   panels: scope, parts array, objective, phase memory, stdout, input bar
```

## Signal model

[signal.ts](../src/engine/signal.ts) models each flute part as harmonic h of
110 Hz. A placed tone `a·sin(hθ + φ)` is the phasor `a∠φ` (a `math` `Vec2`);
φ is a quarter cycle per sequence slot. Tones on the same part add as vectors,
so repeated parts can rotate or cancel. Levels in
[levels.ts](../src/engine/levels.ts) are authored placements and therefore
attainable at 5% amplitude resolution; SEC-04 requires a 45° phasor reachable
only by two breaths, SEC-06 contains a cancelling pair. Match is normalized
spectral error, equivalent to normalized RMS error over one cycle; all slots
filled and ≥ 95% locks the sector. Progress is session-local.

## Interaction

[input.ts](../src/engine/input.ts) is the gesture state machine: idle →
moving → charging → latched. A 140 ms chord window prevents a two-key press
from moving the selection; releasing a side commits once; both sides must be
released before another gesture. Physical key identifiers prevent aliases on
one side from releasing a chord. Blur, hidden tabs, the manual, and Escape
discard unfinished charges. A two-second charge saturates at unity in 5%
steps. Shortcuts: 1–6 select, Z pop, R clear, T/Y play target/signal,
A assist, M mute, Enter advances a locked sector.

## Presentation

The wave is the primary surface. The scope shows target (dashed), signal,
the error area between them, and each part's component. The flute-parts
panel replaces the instrument: one lane per part with its name, frequency,
current amplitude/phase, and that part's component wave. Assist overlays the
target's per-part waves and reveals the authored sequence. Per-part hue is
data in `PIPES` and drives canvas and CSS alike.

## Resource lifetimes

[display.ts](../src/engine/display.ts) draws only on scene change or resize.
Phasors and autoscale move on `math/time` springs; the rAF loop runs only
until they rest, then stops. The input clock runs only while a control is
held; charge values change at most 20 times per full charge.

[audio.ts](../src/engine/audio.ts) lazy-loads Tone on the first gesture,
because importing Tone creates an AudioContext and a 50 ms worker clock. It
disposes that default and installs a context with zero look-ahead and a 1 s
clock. Each part is a phase-locked quadrature pair (sin/cos oscillators)
whose gains are the phasor's components, so any amplitude or phase change is
a click-free gain glide. Charging adds band-passed pink noise at the selected
part. The context is suspended whenever output is silent and resumed on
demand; nodes are disposed on unmount.

Before claiming a performance improvement, record viewport/DPR, hardware,
and idle/charging/morphing scenarios. Compare frame-time percentiles and
CPU work on the same device, confirm rAF stops when idle and the audio
context suspends when silent, and check repeated mounts for resource growth.
A passing build or isolated microbenchmark is not performance acceptance.
