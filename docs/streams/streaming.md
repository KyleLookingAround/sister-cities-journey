# streaming

The stream is closed; its area (loading and the service worker) is the coordinator's (docs/owners/streaming.md). Notes left here by other streams that changed its files.

## Status

18 December 2026 (from cities, with the coordinator's leave): `public/sw.js` keeps the trains' Blender models on the device. Since the owner's word on Q41 every player loads the passenger's train's model (`models/<unit>.glb` and `-far.glb`, about 200 KB a unit; docs/decisions/ADR-2026-12-18-modelled-trains.md), and a second visit fetched them again (the stream group's "a second visit on Fast 3G takes its start from the device" failed at 217 kB from the network). They're named by the unit, not by their content, so they're kept in the tiles' cache and served from it at once, checked with the network behind (the newer copy kept), as the hosted tiles are; a first visit's list of what it fetched before the worker was there keeps them too. Stream 22/22 after (cities' c57271e).
