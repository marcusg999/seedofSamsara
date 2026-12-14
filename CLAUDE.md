# CLAUDE.md — Seed of Samsara

Read GAME_BRIEF.md before every task. It is the source of truth for story, tone,
mechanics and quality bars. If a task conflicts with it, stop and ask.

## Stack
- three.js / WebGL in the browser. TypeScript in strict mode. No `any` without a
  comment explaining why.
- Choose the rest of the tooling yourself, but keep `npm run dev`, `npm run build`
  and `npm run gate` as the three entry points.

## The error gate (non-negotiable)
`npm run gate` runs, in order: typecheck, lint, production build, then a Playwright
playthrough in headless Chromium that:
- plays every death vignette, both afterlife paths, and every Life Market aisle
  through checkout,
- fails on any console error, uncaught exception, unhandled promise rejection,
  WebGL warning, or shader compile error,
- fails if any scene sits more than 60 seconds without a reachable exit (softlock),
- renders every scene at least once, so every shader actually compiles.
Never commit or push with a failing gate. Never weaken the gate to make it pass.
If a test is wrong, fix the test and say why in the commit message.

## Testability
- Expose a test API on `window.__game` in dev and test builds only: current scene,
  karma, harmony, will, cart contents, and `goTo(sceneId)` to jump anywhere.
- All randomness goes through one seeded RNG so playthroughs are reproducible.
- Game flow is an explicit state machine. Every state declares its exits.

## three.js discipline
- Dispose geometries, materials, textures and render targets when a scene unloads.
- Handle `webglcontextlost` / `webglcontextrestored` gracefully.
- Cap device pixel ratio on mobile; keep a frame-time budget and measure it in the gate.

## Content rules
- Deaths are conveyed through perception, not gore (see GAME_BRIEF.md).
- In the soldier's death, the camera centers the dying person. Those doing the
  killing are never the subject.
- The DMT vignette depicts the experience only. No dosing or preparation detail.
- Content notes appear before play.
- Lore claims trace back to research/lore-bible.md with a source.

## Research
- First task in a fresh clone: download Franchezzo's full text into research/
  and build research/lore-bible.md from the sources listed in GAME_BRIEF.md.

## Working style
- Gauntlet loop: builder and critic are always separate agents. The critic never
  sees the builder's notes.
- Keep progress.html updated with what changed, what the critic said, and the
  current blind-test result per piece.
- Small commits, one piece at a time.

## Gotchas
- Shader errors only show up at runtime. A green build means nothing until every
  scene has rendered in the gate.
- Browsers block audio until a user gesture. Start the audio context on the first
  click or keypress, and make the gate click first.
- Undisposed three.js resources leak silently and crash mobile after several runs.
  The reincarnation loop makes this worse because the player cycles scenes forever.
- Post-processing stacks are where frame rate dies. Profile before adding a pass.
- Headless Chromium may fall back to software WebGL. Run the gate with GPU flags
  if available, and don't treat software-render frame times as real performance.
- The Playwright version determines which Chromium build it requires. A caret
  range silently resolved to a version whose browser was not the one installed,
  and the whole gate failed on a missing executable instead of on the game. Pin
  the Playwright version exactly.
- Headless Chromium composites a WebGL canvas by reading its framebuffer back,
  and the driver reports that as a `GPU stall due to ReadPixels` performance
  warning. It is not ours: a page with nothing but a canvas and `gl.clear`
  emits it too. Before ever filtering a WebGL warning, prove it is the host's
  by reproducing it without any of our code — and scope the filter to that one
  message. Filtering anything we actually caused is weakening the gate.
- Never start a second server on the gate's port while the gate is running. The
  gate's `vite preview` uses `--strictPort` on 4173, so it cannot be hijacked at
  startup — but a mid-run `fuser -k 4173/tcp` from a separate build check killed
  it and replaced it with a *production* preview. Production strips
  `window.__game` by design, so all 28 remaining tests timed out at
  `waitForReady` and the run looked like a total regression in the change under
  test. A gate failure where *everything* fails at `waitForReady` means the page
  has no test API: suspect the wrong bundle before suspecting the code. Verify
  with `pgrep -af vite` that the preview serving 4173 is the gate's own.
- Vite hashes asset filenames by content, so an unchanged hash is proof the
  bundle is unchanged. Comparing the published artifact's asset sha256 against a
  fresh local build answers "is the live link actually running my fix?" without
  guessing — and it caught that a republish was unnecessary.
- Trimming a timeline fixes the script, not the clock. Anything that must take a
  real amount of time (a beat, a grace period, a timeout) reads wall-clock, never
  accumulated frame deltas: the loop clamps deltas for animation, and a clamped
  delta makes story time run slow in exact proportion to how bad the frame rate
  is. Pacing must be a property of the game, not of the machine.
- A bright event has to last longer than a frame. A blast peaked for 0.4s and
  read as nothing, because this container renders these scenes at ~3fps and the
  peak fell between frames: ten captures found ten dark ditches. Hold the peak
  on a plateau no frame rate you support can step over (0.18s at full worked),
  and sample every rendered frame when measuring rather than polling on a timer,
  or you photograph the wrong moment and conclude the effect is broken.
- A frame that keeps its shading keeps its sense of where its light is from, so
  it reads as "brightly lit", not as a blast. Whiting out needs the sky dome and
  every material's own emission, not one or two terms — and a flat wash added
  equally to every pixel flattens the image rather than blowing it out.
- Bloom runs BEFORE the grade, so at a bright peak its output is washed, exposed
  and tonemapped on top of a frame already at the top of the curve. Dropping its
  threshold there blooms the whole image: measured 43.5% clipped with std 9.8,
  over the gate's bound with the structure gone. Held to a halo on what is
  actually brightest, the same peak measured 12.2% with std 20.
- Never key a per-beat ramp by beat index (`index <= 2`). Inserting a beat at the
  front silently retargets it at the wrong beats and nothing fails. Key it by
  beat id, the way the choice cues are.
- Declaring an exit is not offering one. The gate's softlock rule checks that a
  scene declares a reachable exit, and four scenes passed it while holding the
  player forever: the corridor waiting on an answer nobody gave, an overlay
  whose buttons fell outside a short viewport, and light.life-review and
  light.council declaring exits no code ever took. When a scene is reported as
  stuck, audit every scene for the same shape immediately — `takeExit` missing
  from a scene that declares exits is one grep — rather than fixing the one that
  was reported.
- A fixed test timeout goes stale as the game grows, and when it blows it looks
  exactly like a hang. The per-scene walk's budget was a hardcoded 420s with a
  comment describing "twelve scene builds"; at thirty-one scenes it ran out
  part-way down the list and Playwright blamed whichever scene was on screen.
  Raising the number to get past it would have been weakening the gate if that
  scene really was pathological. Timing all thirty-one proved there was no
  outlier — every scene costs 7.2-8.9s for a load plus twenty frames and the
  accused one was mid-pack. Before touching a timeout, measure the whole
  population and show the suspect is not an outlier; then derive the budget
  from the scene count instead of writing a new number that will go stale too.
- The pin follows the BROWSER, not the other way round. The container image
  was rebuilt between sessions and shipped Chromium 1243 while the pin was
  still 1.56.1, which wants 1194 — the gate would have failed on a missing
  executable before testing a line of game code, and looked like a total
  regression. Before any gate run in a fresh container, launch Playwright once
  to prove it finds its browser. To find the release that matches what is
  installed, read `browsers.json` from `npm pack playwright-core@<version>`
  for each candidate: exactly one release ships a given Chromium revision
  (1243 is 1.63.0). Pin that one, exactly, with no caret.
- Anything that reacts to being looked at must be checked against the RESTING
  camera before it is checked against anything else. The DMT room's serpent
  and elf were built to go back into geometry under a direct look, and both
  sat inside their gaze cones in the default framing, so the probe read
  `elfResolve 0.15` and nobody would ever have seen either. The same pass sent
  hyperspace's elves "away from the gaze" by more than fifty degrees, which on
  a 16:9 frame is off the screen. Measure the angle from the resting view, and
  keep "elsewhere" inside the frustum.
- An angle that is "inside the frame" on desktop is outside it on a phone. The
  fix for the elves above used a fixed 22-41 degree band; a phone held upright
  shows about fifteen degrees either side, and the blind critic found no elf
  in any phone frame of hyperspace. Derive placement from the live camera —
  `atan(tan(fov/2) * aspect)` — and capture phone frames before calling
  anything framed.
- A dark opening in a set may be a painted plane, not a hole. The DMT flat's
  doorway is a black `MeshBasicMaterial` rectangle; an elf stood behind it in
  "the hall" was occluded by it on every frame. Read how the set is built
  before placing something in it, and give every scene feature a probe the
  gate can read — a feature that renders nothing looks exactly like one that
  works.
- `pkill -f "vite preview"` matches the gate's preview too. Cleaning up a
  screenshot server that way while a gate was running killed the gate's own
  server on 4173, and every remaining test failed with
  `ERR_CONNECTION_REFUSED` — which reads like a total regression in whatever
  was just changed. Kill only by port (`pkill -f "vite preview --port 4231"`),
  never rebuild `dist` while the gate is serving it, and build screenshot
  bundles with `--outDir` somewhere else.
- A test that reads state "during" a short beat is measuring the renderer,
  not the game. The soldier's cloud test read the surge "in the silence",
  and at the gate's ~3fps the frames it waited for carried the cloud's
  wall-clock age past the four-second arrival, so it failed on correct code.
  Assert the property instead (speed x arrival = distance), which holds at
  any frame rate. The same limit stops screenshots: one capture here takes
  longer than a four-second event, so such an event cannot be judged from
  this container's frames at all.
- A PlaneGeometry's front is +Z. Under a mesh turned a quarter about X to
  lie flat, that front can point at the floor, and the plane is back-face
  culled from every view above it. The soldier's empty groundsheet, the one
  thing the post-blast captions are about, was invisible for exactly this
  reason and nothing failed. When a flat thing "isn't there", check which way
  it faces before checking anything else.
- A capture script that walks beats by advancing can run past the end of the
  scene into the next one and keep shooting. A blind critic was handed frames
  of the following scene under the soldier's name and judged them as broken
  soldier frames. Stop a capture on the scene id, not on a beat count.
- Content that grows across runs breaks layouts that a fresh run never
  exercises. The rebirth panel listed every line of accumulated wisdom
  inside a fixed 46vh, and by the second life a phone showed a sentence cut
  in half and no button to leave by. The gate starts from a forgotten soul
  every time, so it never saw it. Bound what a panel lists in code, keep its
  way out sticky, and capture a second and third life, at a large text size,
  before calling it done.
- People built from primitives read as toys to every blind critic, however
  carefully posed: dolls in a bed, a ball on a sofa, pawns on a ramp, round
  after round. Where a scene's subject is a person, use a sculpted mesh
  (`systems/models.ts`, generated from a reference image) and keep the
  primitives only as the fallback if it fails to load. A fallback renders
  without an error, so give the scene a probe that says which one is showing,
  and assert it in the gate.
- A path between two guessed points is not the surface. The Giza crew stood on
  a line drawn from the ramp's foot to its top, which ran up to half a metre
  under the ramp: the men were sunk to the knees and the block to its top, and
  every frame looked like a view from above. Take the endpoints from the mesh
  itself (`applyMatrix4(ramp.matrixWorld)`).
- Contour bands on a soft surface are not always quantisation. The bed's duvet
  showed hard iso-height bands through a half-float pipeline; rendering the same
  frame with the moon's shadow switched off made it smooth. Settle a rendering
  artifact with a one-variable experiment before changing anything, and don't
  "fix" the post stack for what the shadow map did.
- A pattern drawn from noise alone reads as mould or stains, not as pictures.
  Imagery that must be recognised (hypnagogic images behind closed eyes) needs
  real pictures, dissolved in and out; noise is for texture, not for subjects.
- `traverse` walks hidden subtrees. Listing "visible" meshes with
  `scene.traverse(o => o.visible)` reported a head that was not drawn, because
  its parent group was hidden, and sent the hunt for a stray strip the wrong
  way. Use `traverseVisible`, and settle which mesh draws a pixel by hiding
  candidates one at a time against a frame that is not changing.
- A ray search for a body part needs a band that excludes its neighbours. The
  highest point "below the heads" was the man's chin, and the cord came out of
  his face. Verify a searched-for anchor in a frame before calling it found.
- The gap between an answer and the next offer is a softlock window too. The
  OBE protocol's roll answered the question and then animated a four-second
  rise before offering anything, so for those seconds nothing was in front of
  the player. One gate run passed it by luck of frame rate and the next failed.
  Register a timed release the moment the answer is taken, not when the
  animation ends. Fixing that one scene and re-running the gate then found the
  same gap in the brother's journey, and an audit found it in all five
  journeys: the rule above about auditing every scene at once applies to this
  shape as much as to a missing `takeExit`.
- A mesh that replaces a stand-in inherits none of the stand-in's hard-won
  flags. The procedural duvet took no shadow because the moon's shadow map
  banded it; the generated bed that replaced it took the window wall's shadow
  over all but a patch and rendered as a black hole in the bed. When swapping
  a mesh in, copy the old one's `castShadow`/`receiveShadow` and read why.
- A camera pressed against a surface sees nothing. Facing the ceiling from a
  hand's breadth away, a 60-degree frame holds about 25cm of plaster: a flat
  dark field, whatever the lighting. To say "close to X", show X receding in
  perspective with something recognisable beyond it.
- Glossy glass in front of the camera mirrors any light placed near the eye
  (a fill light by the pillow) as a disc in the middle of the window, and a
  blind critic took it for the moon at dawn. Glass that does not need
  reflections should not be able to make them.
- "Faceted" in a critique is not always a normals problem. The generated
  duvet was called faceted terrain; averaging its normals across index
  neighbours made it look MORE like low-poly planes, and a one-variable A/B
  (passes 0 vs 3) showed the untouched normals read as cloth. Run the A/B
  before keeping any shading "fix".
- Add to this section every time a mistake is made or narrowly avoided.
