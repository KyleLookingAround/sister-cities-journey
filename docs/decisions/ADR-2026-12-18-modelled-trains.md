# The trains every player sees are modelled

18 December 2026. Accepted (the owner, on Q41, asked whether the units built in Blender replace the procedural trains: "Yes, switch on and build more").

## Context

On 8 and 13 December the owner allowed Blender as a build tool for the trains, never at runtime (docs/ROADMAP.md, R24): a unit built from the game's own spec by `tools/models/build.mjs`, exported as glTF, compressed with gltfpack, and loaded by three's own GLTFLoader and MeshoptDecoder (`src/render/traffic/unit-model.ts`). Six units were built that way behind `?model=1`, chosen by how many players ride each: Northern's Class 323, Avanti's Class 390 Pendolino, the Rhaetian Railway's Capricorn, Eurostar's e320, Great Western's Class 150 and the Class 158. The procedural trains (`src/render/traffic/train.ts`) stayed the default while the owner judged them.

## Decision

**The models are the default.** A unit whose spec names a model in `DEFAULT_MODELS` (unit-model.ts) is drawn from its model for every player. The procedural train stays as the fallback for any unit without a model, and while a model loads: it is drawn at once and the model takes its place car by car, keeping its materials, doors, insides and seats. So the first train a player sees is the model, not a swap, the start screen waits for the passenger's own train's model for at most four seconds (`MODEL_WAIT`, src/page/trip.ts). On a slower connection the procedural train goes on standing in, and the model swaps in when it comes.

**The switch.** `?model=0` forces the procedural train, for comparison and for checks that measure it. `?model=1` also draws a model still on trial (the Mark 5 sleeper's berth, R26).

**Adding a model.** It is built as before (`node tools/models/build.mjs <unit>`, its spec from `src/sim/units.ts`, its script in `tools/models/`). It joins `DEFAULT_MODELS` once it passes:
- the phone budget: its near and far files about 200 KB together, and the same draw calls as the procedural car;
- the perf, sections, aboard, night-ride and slice groups;
- a look at the golden views it appears in, with area-review told which views to retake.

Until then it can be seen with `?model=1`. The order is the count of what players ride (docs/streams/cities.md).

## Consequences

- Every player loads the passenger's train's model files, about 200 KB per unit, cached after the first visit.
- Golden views with one of these trains in them change once. Area-review retakes them.
- The procedural trains keep every unit without a model. Their specs are still the sim's (seats, doors, lengths), and the models are built from the same specs, so a modelled unit and its procedural stand-in agree.
