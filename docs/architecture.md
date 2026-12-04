# Wavasm

A two-key harmonic assembly puzzle presented as an abstract signal workstation.
Run `pnpm install`, then `pnpm dev`. `pnpm build` type-checks and bundles;
`pnpm lint` checks source; `pnpm test` runs focused signal/input checks.

## Publishing

[Publish Web](../.github/workflows/web.yml) tests, builds, and publishes `dist`
to the `web` branch on pushes to `main`, or manually from `main`. After the
first publish creates the branch, set the repository's
**Settings → Pages → Source** to **Deploy from a branch**, using `web` and
`/ (root)`.
[Publish Snapshot](../.github/workflows/snapshot.yml) runs on the same triggers
and replaces the `snapshot` tag and prerelease with the current commit and a
`wavasm-web.zip` asset. Extract the ZIP and serve its contents with a static
HTTP server.

Both use `pnpm build --base=./` so assets resolve under the Pages project path
or another hosting subdirectory. Systemcluster's setup action reads Node and
pnpm versions from `package.json`; installs allow an unfrozen lockfile because
this repository does not track lockfiles.

For itch.io, upload `wavasm-web.zip`, mark it as playable in the browser, and
select **Auto-detect size (Unity HTML only)**. [index.html](../index.html)
uses the Unity-template `gameContainer` ID and inline pixel dimensions to
advertise a 1280 × 720 embed. Keep those dimensions in the static HTML:
itch.io scrapes the entry point rather than running the app.
[styles.css](../src/styles.css) overrides them at runtime so the game still
fills the actual viewport, including mobile and fullscreen.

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
src/App.tsx   panels: scope, locked parts, parts array, objective, stdout, input bar
```

## Signal model

[signal.ts](../src/engine/signal.ts) models each of seven flute parts as
harmonic h of 110 Hz. A placed tone `a·sin(hθ + φ)` is the phasor `a∠φ` (a `math` `Vec2`);
φ is a quarter cycle per sequence slot. Tones on the same part add as vectors,
so repeated parts can rotate or cancel. Match is normalized spectral error,
equivalent to normalized RMS error over one cycle; all slots filled and ≥ 90%
locks the target.

## Campaign

[levels.ts](../src/engine/levels.ts) authors 12 sectors × 3 layers in a
compact `'ROOT:.60 BLOOM:.40'` notation, flattened into 36 `Level`s. A level
carries `parts` (playable pipes: 3,3,4,4,5,5,6,6,7,7,7,7) and a cumulative
target whose first `base` slots are stacked from the previous layer. Tones
stack: advancing a layer carries the player's own locked tones, which pop and
clear cannot remove; phases continue through the stack. Loading a layer
without carried tones (mode switch) stacks the authored prefix instead.
Invariant: cumulative target energy never decreases across layers, so a
prefix that locked one layer can always lock the next. Appending the authored
suffix at the continuing slot phases leaves the absolute spectral error
unchanged. Since match is `100 × (1 − error / √targetEnergy)`, the match cannot
decrease. This holds for any locked prefix, including a 90% match after 90%
matches in every earlier layer; it does not require perfect earlier breaths.
Engine checks enforce the energy invariant and carry barely-passing signals
through all three layers of every sector.

Progress and settings are saved to the versioned `wavasm.save` localStorage
entry. Reload restores the active target, placed tones (including the player's
stacked prefix), selection, campaign stage, random lock count, mode, sound, and
assist. Charging, rewinding, playback, dialogs, and logs remain transient. Saves are
validated before restoring; storage failures are reported in stdout and the
browser console. Only durable state changes write storage, not charging frames.
The “how to play” tutorial opens on load only when no valid save exists; a
restored save starts directly in the saved puzzle. It can be reopened from the
top bar. Advanced instructions below the core steps start collapsed behind a
“show more” rule (`hidden="until-found"`, so in-page search still finds them).
In short windows, its instructions scroll between a fixed header and start button.
Reset beside the campaign list opens a manual-styled in-app confirmation,
pausing game controls until it closes, before clearing campaign progress;
settings and the random lock count are retained. The sector list uses a
ResizeObserver to fit a contiguous window around the current sector, with
ellipsis markers for hidden sectors.

Random mode replaces the campaign target with `randomLevel(seed)`: 3–5 tones
over all seven parts,
seeded by `math/random` mulberry32, rejecting targets with fewer than two
audible parts or a part cancelled to a barely audible residue. The store
holds the active `Level` object, so authored and generated targets share every
code path. Campaign progress is kept while in random mode; switching modes
loads a fresh target.

## Interaction

[input.ts](../src/engine/input.ts) is the gesture state machine: idle →
moving → charging → latched. A 140 ms chord window prevents a two-key press
from moving the selection; releasing a side commits once; both sides must be
released before another gesture. Physical key identifiers prevent aliases on
one side from releasing a chord. Shift keydowns are accepted even when a
platform marks the second Shift as a repeat; the gesture state machine
deduplicates presses by physical key rather than the shared modifier.
Blur, hidden tabs, the manual, and Escape
discard unfinished charges. Charge rises continuously and saturates at unity
after two seconds; breaths under 0.02 are discarded as accidental chords.
The whole game is playable with the two sides alone: `chordIntent` makes a
chord raise amplitude, pop when the parts bar is full (one more pop per 400 ms held,
down to the stacked prefix), or advance a locked target. Keys below are
optional shortcuts.
Shortcuts: 1–7 select, Z pop, R clear, T/Y play target/signal, hold Space to
sustain the assembled signal, A assist,
M mute, G campaign/random, N reroll random. Hold Enter to raise amplitude and
release to lock in a note; it uses the same chord state machine, including
pop/rewind when full and advancing a locked target.
Space playback ends on release, blur, a hidden tab, opening the manual, mute,
Escape, or another playback/assembly action. Releasing before audio unlocks
cancels the pending playback. Focused controls retain their normal Space and
Enter actions, including keyboard activation of the campaign reset prompt.
Closing the tutorial and selecting a flute with the mouse, Shift/arrows, or
number shortcuts returns focus to that flute. Enter on a flute raises its
amplitude (or pops/advances as above); other controls retain normal activation.
Gameplay selection uses the colored rail without an extra focus outline;
Tab navigation still shows a keyboard focus outline.

## Presentation

The wave is the primary surface. The scope shows target (dashed), signal,
the error area between them, and each part's component. Its formula expands
the amplitude-weighted sine sum into the actual notes in slot order, including
a muted live term while raising amplitude. A horizontal locked-parts bar
at the bottom of the scope, separated from its plot by a subtle divider,
previews each note as a wave and full
`a·sin(hθ + φ)` formula, then briefly highlights its slot and flute strip on
release (respecting reduced motion). This headerless strip retains
stacked-prefix markers and assist hints, and scrolls horizontally when slots
do not fit. Layout follows the game's CSS viewport (the frame size when
embedded), not the device type, pixel density or input method:

| Viewport | Locked parts and panels | Scrolling |
| --- | --- | --- |
| Landscape, height < 680px, any width | Vertical column to the right of both the scope and flute selector; objective and stdout below | The workspace scrolls between the top bar and input controls. The instrument keeps at least 320px of height so the plot does not collapse. |
| Width ≤ 900px, unless the rule above applies | Horizontal slots under the scope, stacked flute rows, then objective and stdout | The page scrolls; input controls stick to the bottom. Square viewports count as portrait. |
| Otherwise | Horizontal slots under the scope, flute strips below, objective and stdout alongside | Panels fit the viewport; overflowing slot and log lists scroll independently. |

Pop and clear sit in the flute-parts header. The flute-parts
panel is a bank of selectable channel strips below the scope. Each strip
groups its name, keyboard shortcut, harmonic and sine formula above a gridded
one-cycle component wave. Each placed note remains as a faint background wave,
even when notes cancel; only the currently charging note is drawn brightly.
The bank header displays
the current slot's phase. The live sum Σ (including the charging note)
separates amplitude from phase in the numeric readout. Individual note values
are shown in the locked-parts formulas rather than pills below each flute.
The selected strip's footer previews the next phase or live note.
The entire strip selects the part, with a colored rail and keyboard focus outline.
Container queries compact narrow strips without truncating values; on mobile,
strips become horizontal rows. A ResizeObserver expands only as many rows
as fit between the list and the sticky input bar (at least 3), in a window
that moves minimally to keep the selected part expanded; the rest collapse to
thin, still selectable rows showing name and Σ. The mobile layout reserves
clearance below the bank for the sticky controls. Page loads start at the top;
stdout follows its newest entry without scrolling the page. Parts beyond the level's `parts` are drawn as
narrow sealed slots without canvases. A charging breath fills the curve from
the bottom, while a faint area under each waveform shows its displacement.
Assist overlays only the current layer's authored per-part waves, excluding
the locked prefix while retaining the continuing slot phases, including a flat
line for parts silent or cancelled in this layer. The main scope and scoring
remain cumulative. Assist also reveals the authored sequence. Per-part hue is
data in `PIPES` and drives canvas and CSS alike.

## Resource lifetimes

[display.ts](../src/engine/display.ts) draws only on scene change or resize.
Phasors and autoscale move on `math/time` springs; the rAF loop runs only
until they rest, then stops. The input clock runs only while a control is
held; while charging, charge updates every frame, which drives the store,
the affected React readouts, the display, and audio gain glides.

[audio.ts](../src/engine/audio.ts) lazy-loads Tone on the first gesture,
because importing Tone creates an AudioContext and a 50 ms worker clock. It
disposes that default and installs a context with zero look-ahead and a 1 s
clock. Each part is a phase-locked quadrature pair (sin/cos oscillators)
whose gains are the phasor's components, so any amplitude or phase change is
a click-free gain glide. Charging adds band-passed pink noise at the selected
part. Tones and breath noise share a final soft-knee waveshaper: output is
unchanged up to amplitude 0.5, then smoothly saturates at ±0.75,
reaching the ceiling at an input amplitude of 1.0 after the nominal output
gain. This caps sample peaks without compressor attack overshoot; it does not
guarantee an inter-sample true-peak ceiling. The context is suspended whenever output is silent and resumed on
demand; nodes are disposed on unmount.

Before claiming a performance improvement, record viewport/DPR, hardware,
and idle/charging/morphing scenarios. Compare frame-time percentiles and
CPU work on the same device, confirm rAF stops when idle and the audio
context suspends when silent, and check repeated mounts for resource growth.
A passing build or isolated microbenchmark is not performance acceptance.
