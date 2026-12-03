/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Entry for public/vendor/three-hero.js (see build-three-vendor.mjs).
// Exposes only what the marketing hero needs on window, so three.js
// never enters the Metro bundle shared by the app portals.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

window.__GMIS_THREE__ = { THREE, RoundedBoxGeometry, RoomEnvironment };
window.dispatchEvent(new Event("gmis:three-ready"));
