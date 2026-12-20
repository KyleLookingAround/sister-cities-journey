# Art direction: the look of Window Seat

The target look in words and numbers, so every stream draws towards the same picture. It applies everywhere by rule
(docs/decisions/ADR-2026-11-28-world-by-rules.md); a region changes it through its pack's data, never through code.
Colours named here live in `src/ui/styles/tokens.css`.

## The picture we want

A window seat on a real line on a real day: the light and the land say where you are and when. A Languedoc July is
bleached and warm, vines in rows on pale soil under a hard sun; a Pennine November is low cool light on dull green
fields, brown moor on the tops and wet slate; an Alpine winter is clear blue air, deep shadows and snow on dormant
meadows. Nothing is saturated for its own sake: the colour comes from the place, the season and the hour, and everything
in a frame is lit by the same light.

Reference points: a good phone photograph out of a train window, not a game's showroom. Daylight exposed for the view
outside; the carriage a little darker than the view by day and brighter than it by night; shadows open, never black.

## Principles

1. **One light.** The sun, the sky's fill, the fog and the exposure come from one grade (`setSun` in
   `src/render/scene.ts`); a region nudges it (pack `grade`), the weather greys it. No effect lights one thing its own way.
2. **Colour by place and season, not by object.** The ground's greens are retinted to the region's grass and the
   month's state (fresh, burnt, dormant); fields hold what the farm year says; trees follow `src/sim/foliage.ts`.
3. **Detail by distance.** Close up the eye sees texture (blades, soil, mortar, sills); far off only tone and
   pattern (field drills, vineyard rows, roof colour). Every procedural detail fades out before it is under a pixel.
4. **Cheap and shared.** Shader pieces on the shared materials and uniforms eased by the region look
   (`src/render/regionlook.ts`): no new draws for colour, no textures where a few instructions will do. Low gets it too.
5. **Data first.** Where the map says what a place is (a vineyard, an orchard, heath), that wins; the rule fills the rest.

## Ground

The ground is the lower half of most frames, so it carries the most weight.

- **Grass by palette** (pack `build.land.grass`): Atlantic `#64714a` (Britain, the Low Countries, Brittany and
  Normandy), continental `#6e7546` (northern France to Bavaria), Mediterranean `#717849` (the Languedoc, Italy),
  Alpine `#617a40` (Switzerland, Austria). Pulled towards fresh `#7a9142` in the spring flush, burnt `#a89870` in a
  hot dry summer and dormant straw `#8c8566` after a cold or frosty spell (`src/sim/land.ts`, from the climate's month),
  and a second, smaller flush after the autumn rains where November stays mild (the Languedoc's green autumn; too cool in
  Britain for it).
- **Every green retinted** in the terrain's shader: a green-dominant colour takes the region's grass hue and saturation
  at its own brightness, so stripes, shade and patches survive and browns, golds and greys don't move.
- **Fields by the farm year** (`src/sim/land.ts`, on the season's calendar `fields` in `src/sim/season.ts`): pasture, leys, hay meadow, green cereal, ripe cereal, stubble,
  ploughland, oilseed rape, maize, vines, orchards, weighted by month (one calendar for temperate Europe, a month
  earlier per eight degrees south) and by the region's shares (pack `build.land`: arable, vines, orchards, meadow).
  Autumn-sown cereal is thin rows over its soil through the winter (a third covered), closing over by April.
  Mapped vineyards, orchards, meadows and heath (OSM `landuse`/`natural`, cover classes V, O, M, H) are drawn as such.
- **Pattern by kind**: furrows 1.2 to 2 m, drills and tramlines on crops, maize rows, vineyard rows 2.4 m on pale soil,
  orchards a grid of crowns 5.5 m apart. Far plots without a map take the season's arable colour and, by the vines'
  share, rows of vines.
- **Close up**: tufts a metre across, lusher and drier, blades along a wandering grain, bare soil where the grass is
  thin (more where it's dry). Moorland and heather by height stay the climate stream's rule (`moorland`): tawny straw grass (`--map-moor-grass`), brown-purple heather and rust bracken in drifts, and dark peat hags in patches (`--map-moor-peat`); where the map is silent, CORINE's classes place them too, not only a height (src/render/landcover.ts: a 19 km texture of classes round the camera, made again every 2.5 km): moor and bog as moor, a bog browner and wetter with dark pools (`--map-bog`, `--map-bog-pool`), bare rock grey, sparse ground thin and stony (`--map-sparse`), rough natural grassland part moor.
- **The track bed**: one tone at every distance. Far off, the bed averages what the near track shows (ballast
  `--map-ballast`, concrete sleepers `--map-sleeper`, thin dark rails): a shade under the near ballast, never darker
  than street asphalt (`--map-street-asphalt`) nor lighter than the ballast, no brown cast. The drawn sleepers and rails
  fade into it where they shrink to a pixel; at night it's lit like the ground, with nothing of its own.
- **Rock and scree by slope**: above about 45 degrees the ground is bare rock in the region's stone, between about 35
  and 45 the grass thins into scree (`--map-scree`) and earth. The rock is projected from all three sides and blended by
  the face's direction (triplanar), so it never stretches; broad blocks, faint nearly straight strata, soft darker
  streaks down the face and a bump that breaks the 30 m model's flat facets close up. Never a coordinate taken from the
  normal times the world position (it swings through many cells as the normal bends and draws the rings of a cut log).
  Snow lies on the scree and on rock that faces the sky by the weather's own slope rule, as on the ground round it.
- **Local stone** (pack `build.stone`, token names): the crags', cuttings' and cliffs' rock and the beaches' sand are
  grey-brown `--map-cover-rock` and pale gold `--map-cover-sand` unless a region's pack names its own: South Devon's red
  sandstone `--map-rock-red-sandstone`, red sand `--map-sand-red` and red ploughland `--map-soil-red` (`gb/south-devon`,
  Exmouth to Torbay; the soil reaches ploughed fields and the bare soil in the grass through `Land.soil`). The rock
  eases with the region look (`GROUND.uRock`); the sand and the cliff lines are painted into each square's cover.

## Light

- **Sun**: warm low (`--map-sun-light-low`) to white-gold high (`--map-sun-light`) by elevation; strength by elevation
  and cloud. Latitude and season come through the sun's real position (`src/sim/sun.ts`).
- **Exposure**: one exposure for the outside, opening under cloud and at dusk. The self-lit carriage is set against it:
  by day its walls sit a stop under the view, at night a little over, so neither blows out.
- **Night**: a moon key (0.36 of full) and a blue sky-glow (`--map-hemi-night-*`, the ground's bounce `#363a48`) keep the
  ground readable without making it a dim day; lamps and windows warm.
  Fewer windows are lit as the night goes on (`LATE`, by the clock: all of them till 22:00, a fifth from 01:00 to 04:30,
  back by 06:30), so a sleeper passes towns going to bed and waking, not lit up all night.
  Far off, too small to draw one by one, lit windows are grouped into blocks a couple of pixels across, each lit or not
  by the same odds (`farLit`, src/render/world/facade.ts): a town at night is dark walls with points and patches of light,
  never the windows' mean spread evenly over a wall as a tan glow.
- **Bridges' materials**: the map's first (`material` or `bridge:material`, which the line's builder now keeps), else the
  region's style pack's for the kind of bridge (`build.bridges`: Scotland's and the North West's road and rail bridges
  stone, Greater Manchester's brick, England's brick), else brick (src/render/line/landmarks.ts `bridgeMat`). A road
  over the line is an arch where the map says arch or masonry, or says nothing and it's a minor road (Britain's mostly
  are), in the region's masonry; a main road's, or a beam the map names, is concrete (`--map-bridge-concrete`). Stone,
  concrete and brick each have their arches' insides in deep shade.
- **Brick**: a deep, dull red-brown (`--map-brick`, sooty mortar), each course a touch lighter or darker than the next
  and a few bricks burnt dark (src/render/line/linekit.ts brickTex); on the viaducts and mills, soot and rain streaks
  running down in narrow bands and broad patches pier to pier, laid in the world's own place so they never repeat with
  the texture, and the soffits and recesses in deep shade, a little warm light thrown back from the valley floor
  (src/render/line/landmarks.ts `bounced`); an arch's insides (its barrel and the piers' inner faces) drawn apart, with
  an eighth of the sun and a third of the sky, so the arches read as deep shade, darkest at the crown. Still to come: a string course and parapet line along the top.
- **Sunbeams**: with the sun low (from just under the horizon to about 12 degrees up), broad shafts of light and shadow
  fan out from it, about 22 with gaps between and a finer flicker, drifting slowly; strongest through broken cloud, faint
  in a clear sky's haze, none under a full deck (`RAYS_GLSL`, src/render/materials.ts, `SURFACE.rays`). Drawn in the sky
  and in the haze over the land alike, so they run on down over far hills.
- **The moon**: where it really is and how much of it is lit (`moonVector`, src/sim/sun.ts, a low-precision orbit good to
  about a degree), a disc the sun's size lit on the side towards the sun (`--map-moon-disc`), pale by day, gone behind
  cloud; up and full, it washes out the faint stars as a town's glow does. The night's key light stays the soft cool
  "moon" from high in the sky opposite the sun whatever the phase, so a new-moon night still reads.
- **Sunrise and sunset without a step**: the key light hands over from the moon to the sun just over the horizon, each
  fading to nothing at the hand-over (src/render/scene.ts setSun), so it never jumps in strength or way.
- **Thick fog closes in**: the fog's ramp ends nearer the thicker it is (src/render/weather.ts), at the visibility in
  rain and half of it in thick fog, from the eye, so a block 150 m off in 380 m fog loses its lit windows as it would.
- **Lights in fog and rain**: the halos round lamps and the pools under street lamps are drawn without the scene's fog,
  so they take the fog's reach themselves (`AIR`, src/render/scene.ts, set by the weather): nothing glows through fog
  from beyond where the fog hides a wall, and in fog or rain a lamp's halo spreads wider, softer and shows nearer.
- **Town glow**: after dark the sky glows low over the horizon towards each town, by how lit the land is that way out to
  60 km (NASA Black Marble, `src/render/townglow.ts`, 32 directions, worked out again every couple of km), its light
  falling off a little faster than its distance: a city's dome plain from 30 km, nothing over an empty moor; higher and
  broader under cloud, lit from beneath (`--map-town-glow`). A warm grey, not orange: tinted over the night sky's blue an orange glow read as mauve, a dusk that never ended (area review, 20 December); kept low on a clear night. The sky's warm brightening towards the sun goes once the sun is 12 degrees down, so no glow lingers low towards it all night.
- **Stars**: the Yale Bright Star Catalogue to magnitude 5.5, one points draw on the sky dome, turned by the sidereal time for
  the place and the moment (`siderealAngle`, src/sim/sun.ts), so the constellations are where they really are. They come out
  from the end of civil twilight, the faintest last, all of them by astronomical dark; gone behind cloud, hidden by hills and
  buildings, tinted by colour index (`--map-star-blue`, `-white`, `-red`). Washed out over towns by the glow overhead (Black Marble within 12 km), a city centre showing only the brightest; not yet dimmed by the moon.
- **Warmth by season**: a region's warm or cool grade (`grade.warmth`) is all there in midsummer and half in midwinter: a
  Languedoc January is clear and pale, not golden, and the low winter sun warms the light on its own.
- **Sun and shadow by region**: the packs' `grade.sun` (the sun's strength: 1.1 in the Languedoc and Italy, 0.95 in
  Scotland) and `grade.shadow` (how deep shadows go: 1.15 to 1.2 in the Alps' clear air, 0.92 to 0.95 in the hazy south
  and the damp north), eased with the warmth and haze as the train moves.
- **Blue distance**: on a clear day the far hills lean towards the haze's blue (`--map-haze-blue`, at the fog's own
  brightness) through the middle distance, meeting the horizon's colour at the far end; none under cloud or at night.
- **Valleys**: the ground darker where little sky reaches, baked into the terrain's vertices from the heights (the
  highest horizon along eight directions out to 200 m, read from the ground without the track bed's carving, `openAt` in
  src/render/terrain.ts beside `skyAt`, since the bed is metres wide): a gorge's floor about a third darker, a flat field untouched.
- **Glow towards the sun**: the haze over the land brightens and warms towards the sun exactly as the sky does round it
  (the same glow, `src/render/sky.ts`), so far hills against a low sun melt into its light at golden hour instead of
  standing grey against a glowing sky; on everything `weathered()` draws.
- **Cloud shadows**: under broken cloud (cover about 0.15 to 0.95, strongest round a bright-spells day's 0.45) patches some
  hundreds of metres across drift over the land with the wind (7 m/s and more), taking three quarters of the sun's light
  and leaving the sky's fill, the ground between a touch brighter; on everything `weathered()` draws (the ground, the
  buildings, the trees, the roads). None on a clear or overcast day, in fog or after dark.
- **Haze**: fog from 700 m, its distances divided by the region's `grade.haze` (1 a British day, 0.6 to 0.8 the Alps' clear
  air, 1.15 the hazy south), a third more in a hot dry summer and a little less in a cold spell (`src/render/regionlook.ts`).

## Water

Darker than the land and reflecting the sky: a deep body colour (`--map-cover-water`), the sky's colour by a fresnel
(little looking down, most at a glance), ripples breaking the reflection, a darker bank of reeds and scrub at the edge and inside it a margin of wet mud and
stones (`--map-cover-shore`, painted into the cover round every mapped water and waterway), and just inside the water a faint
shallow band (the water's key two levels greener, a hint, not the sea's pale band). At the sea, shallows a few metres
out from beaches and sea walls (paler and greener, `--map-water-shallow`) and a line of foam where the sea meets them
(`--map-foam`); a slow swell in the reflection, faded out far off, and the horizon's reflection meeting the sky. Never
a mirror: the reflection is capped at 60% even at a glance (waves tilt it towards the higher, bluer sky), and never
brighter than the sky it shows (the exposure taken back out of it).
Water sits at its own level (the junctions stream's tier-0 levelling); never pale or tiled.
The map's water paints over every land cover its outline runs into, a field, a wood or a wetland (the Venetian lagoon is a lake under a wetland as big as it, with fields reaching into it), and a tidal flat is water: the tide isn't kept, and from the line a lagoon's or a bay's flats read as the water over them (`coverOrder`, `src/world/build/rules.ts`).

## Buildings close up

From the region's pack and era: wall material and colour, roof material and tone, window size and rhythm, sills and
lintels, doors (artwork's painted doors, shutters and window boxes), bays and chimneys where the pack says so. A
street repeats its type but not its every detail (`src/render/world/facade.ts`): each house (along a terrace, each
front) takes an era by its own hash, leaning by the house's form (a terrace mostly sashes, a semi or a hipped roof
mostly casements, as the gardens' walls and hedges do), tall sashes with a meeting rail and a stone lintel (half), wide casements with a
mullion, or a modern picture window, each a little larger or smaller than the next; its brick or render a shade off its
neighbour's, and its roof a shade off the next building's. Close up a pitched roof shows its courses (a row of
slates or tiles every 13 cm of rise, joints staggered, each a touch lighter or darker), and a blank wall 12 m long or
more has piers every 4.5 m, a plinth, a coping and, close up, brick courses. A clad shed's long side (a depot, a warehouse)
keeps a stanchion every seventh rib, a brick dado and an eaves band once its ribs are too fine to draw. All in the façade shader: no geometry, no
texture, each detail gone before it's under a pixel.

## Trees

A stand isn't one size: trees placed by rule (tier 0, OSM's woods, the canopy rule) are sized in clumps, about a fifth
taller or shorter in patches some 60 m across (`clump` in `src/render/buildings.ts`); measured trees (the LIDAR's, an
nDOM's or a canopy height map's) keep their height, their spread a little more or less. Each crown leans a little and
is a little taller or squatter than the next, alike near and far, a hedgerow standard's still clear of its hedge. Far
trees never pop in: each dissolves in (a screen-door dither, no blending) over the last fifth of its distance band, its
band by its crown's radius (`fadeCrowns`), so a tree arrives already faded out.

## Coherence

One grade for everything (`setSun`), nudged per region by data; no post pass. Edges are soft: where the cover is read from wanders by a metre or
so (two noise lookups), so a verge into a road, a field into the next and sand into the sea are ragged as the real ones
are, never a ruled polygon line; eased out far off, where a texel is a pixel. Buildings sit in the ground: the cover
paints a soft dark band a metre or two round every footprint (contact shade, free: it's in the cover texture) and the
façades darken towards their feet.

## Per-region colour script

| Region | Grass | Light | Notes |
| --- | --- | --- | --- |
| South Devon | Atlantic | as Britain | red sandstone cliffs and cuttings, red sand, red ploughland (`build.stone`) |
| North West England, Wales, Scotland | Atlantic | cool (`grade.warmth` -0.15 to -0.35) | dull green, moor above 250 to 300 m, slate |
| Hauts-de-France, Paris | continental | neutral | big arable fields, ploughland in winter |
| Occitanie | Mediterranean | warm (0.6), harder sun, hazier | vines on pale soil, burnt grass in summer, terracotta |
| Franconia, Württemberg | continental | slightly warm | arable and orchards, straw in a frosty winter |
| Graubünden | Alpine | slightly cool, clear air, deep shadows | hay meadow, dormant after frosts, spruce; the valleys' climate from an 800 m floor (`climate.json` `floor`), trees bare sooner higher up |

## Budgets

Phone Low first: `node tools/check.mjs perf` must pass. Colour and ground changes add no draw calls and no textures;
each shader piece is a handful of noise lookups, every octave eased to its mean before a pixel covers a fifth of its
cell (a noise sampled more coarsely aliases into a lattice of lines), hashed without sin so it stays exact far from
the route's origin. Patterns painted into the cover are never finer than 4 px at the layer's own size; the far layer
is painted at its own size, not shrunk from the near one.
