# Walk the train

18 December 2026. Accepted (the owner chose it from the coordinator's proposals the same day, with the three choices below).

## Context

The passenger sits in one seat for the whole ride, though most of a journey is spent inside the train. The pieces to change that exist: the units know their cars, doors, seats, windows and the gap their gangways bridge (`src/sim/units.ts`), the crowd knows who sits where, and the passenger already walks to a seat on boarding.

## Decision

**The player.** Stand up, walk the aisle of the moving train, through the vestibule and the gangways where the unit has them, and sit in any free seat; the side of the train, and the view, change with it. Movement is by tap (the owner): tap a spot in the aisle, or a car on the formation strip shown at the top while standing, and the passenger walks there; other passengers lean in to let them by. Any free seat may be taken, first class included (the owner). Things to find, from each unit family's data: the vestibule's door windows, the café, bistro or bar car, first class, the quiet coach, the trolley, the front cab door's window and the rear window at the back of the last car, and on a sleeper its corridor, the passenger's berth (lying down, the blind up or down) and the lounge or club car.

**Trains as data.** What a train has inside (its cars' classes, the café, gangways between cars and none between coupled units where there are none, berths) lives with the unit family in the units registry, never in code, with a `note` where it is from memory. A modelled train keeps the inside its model ships (lining, racks, partitions, poles, with seats placed from the sim's seat list); what the data adds (the café, first class, berths) is drawn by rule over it, and a procedural train draws all of it by rule. Coupled units are a formation in the family's data (`units`, cabs at the inner ends), and a seat's class comes from the family's data by car or car end.

**The sim stays pure.** The passenger's place in the train (car, distance along it, seated or standing) is part of the journey's state, and a walk in the train is a timeline in the train's frame like the walks in stations; the crowd makes room the same way for the same seed. The sway comes from the track's curves and the train's speed, in the view only. The journey's save carries the place, so `SAVE_VERSION` rises. Riding with others keeps it solo at first.

## Slices

1. **Your own car.** Stand, walk the aisle and the vestibule, sit in any free seat. Done when, on Stockport to Piccadilly, the passenger moves from an aisle seat on the left to a window on the right and sees the viaduct from there, in a seeded check, on a phone.
2. **Through the train.** Gangways, the formation strip, the cab door's window and the rear window. Done when, on a Pendolino, the passenger walks from coach F to the rear window, and on two coupled 195s can't cross between units.
3. **Places on board.** The café, first class, the quiet coach, the trolley, from the families' data. Done when the Pendolino's shop, an ICE's Bordbistro and a TGV's bar stand in the right cars in golden views.
4. **The night train.** The sleeper's corridor, the berth and the lounge or club car. Done when, on the Caledonian, the passenger walks from the berth to the club car and back and wakes to the Highlands from the corridor; it counts towards the sleepers' iconic checks.
5. **Every train, by rule.** Layouts for every unit family, double-deckers' stairs, metros' open gangways and trams' low floors. Done when a check walks the length of one train of each family.

## Budgets

The passenger's car and the one either side drawn in detail, every interior part instanced (one draw per kind of part per car), the rest as lit windows. Nothing allocated in the loop while walking; no extra map data. The phone's frame budget holds on the slice with a full 11-car Pendolino.

## Owners

Cities, who build the trains, owns it end to end, starting once its current trains (the 385 and the 350) are done, beside Go to what you saw: the interiors, the families' data, the place in the train as state, the save and the controls (the coordinator, 19 December, so that four streams run at once; architecture reviews the state and the save when it's next running); area-review gives golden views inside and the sleepers' checks.

## Consequences

Interiors are largely from memory, each noted, for players' reports to correct. Old journey saves are dropped when `SAVE_VERSION` rises (allowed before the first release).
