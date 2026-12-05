// ============================================================
// GMIS — Hero 3D scene (three.js, web only)
// A glass "platform core" with institution tiles orbiting on
// tilted rings, each linked to the core by a pulse of data.
// Story: one platform, many isolated institutions.
// Lazy-loads three, pauses off-screen, honours reduced motion,
// and falls back to a CSS orb if WebGL is unavailable.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useRef, useState } from "react";
import { marketing as m } from "@/theme/tokens";
import { prefersReducedMotion } from "./motion";
import { whenSiteReady } from "./Preloader";

// three.js is NOT imported here: Metro would put it in the shared web
// chunk loaded by every portal. It is prebuilt into
// public/vendor/three-hero.js (scripts/build-three-vendor.mjs) and
// injected only when the hero mounts. Type-only imports are erased.
type ThreeKit = {
  THREE: typeof import("three");
  RoundedBoxGeometry: typeof import("three/examples/jsm/geometries/RoundedBoxGeometry.js").RoundedBoxGeometry;
  RoomEnvironment: typeof import("three/examples/jsm/environments/RoomEnvironment.js").RoomEnvironment;
};
const VENDOR_SRC = "/vendor/three-hero.js";

function loadThree(): Promise<ThreeKit> {
  const w = window as unknown as { __GMIS_THREE__?: ThreeKit };
  if (w.__GMIS_THREE__) return Promise.resolve(w.__GMIS_THREE__);
  return new Promise((resolve, reject) => {
    const done = () => (w.__GMIS_THREE__ ? resolve(w.__GMIS_THREE__) : reject(new Error("three missing")));
    window.addEventListener("gmis:three-ready", done, { once: true });
    if (!document.querySelector(`script[src="${VENDOR_SRC}"]`)) {
      const s = document.createElement("script");
      s.type = "module";
      s.src = VENDOR_SRC;
      s.onerror = () => reject(new Error("three failed to load"));
      document.head.appendChild(s);
    }
  });
}

export function Hero3D() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    // Every device gets the 3D scene. Phones and small-memory devices run a "lite"
    // build of it: no glass refraction pass (the costly, memory-heavy part that made
    // iOS Safari stutter), no antialiasing, 30 fps. Only data-saver mode or a
    // missing WebGL falls back to the CSS orb.
    const nav = navigator as any;
    if (nav.connection?.saveData) { setFailed(true); return; }
    const lite = window.matchMedia("(max-width: 820px), (pointer: coarse)").matches || (nav.deviceMemory ?? 8) <= 2;
    const three = loadThree(); // starts downloading while the preloader is up

    (async () => {
      try {
        const { THREE, RoundedBoxGeometry, RoomEnvironment } = await three;
        await whenSiteReady(); // first paint and text animations get the main thread first
        if (disposed) return;

        const renderer = new THREE.WebGLRenderer({ antialias: !lite, alpha: true, powerPreference: lite ? "default" : "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, lite ? 1.5 : 1.75));
        renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); setFailed(true); });
        renderer.domElement.style.opacity = "0";
        renderer.domElement.style.transition = "opacity 1.2s cubic-bezier(.16,1,.3,1)";
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        el.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

        const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
        camera.position.set(0, 0.6, 9.5);

        const world = new THREE.Group();
        scene.add(world);

        // Core: glass shell + glowing inner nucleus
        const glass = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.45, 1),
          lite
            ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.32, clearcoat: 1, flatShading: true, iridescence: 0.35 })
            : new THREE.MeshPhysicalMaterial({
              color: 0xffffff, metalness: 0, roughness: 0.06, transmission: 1, thickness: 1.4,
              ior: 1.45, clearcoat: 1, clearcoatRoughness: 0.08, flatShading: true, iridescence: 0.35,
            }),
        );
        world.add(glass);
        const nucleus = new THREE.Mesh(
          new THREE.SphereGeometry(0.72, 48, 48),
          new THREE.MeshStandardMaterial({ color: new THREE.Color(m.blue), emissive: new THREE.Color(m.indigo), emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.2 }),
        );
        world.add(nucleus);
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.47, 1)),
          new THREE.LineBasicMaterial({ color: new THREE.Color(m.blue), transparent: true, opacity: 0.25 }),
        );
        world.add(wire);

        // Orbiting institution tiles
        const palette = [m.blue, m.indigo, m.gold, m.emerald, m.coral, m.blue, m.indigo, m.gold, m.emerald];
        const rings = [
          { r: 3.0, tilt: 0.42, speed: 0.16, count: 5 },
          { r: 3.9, tilt: -0.3, speed: -0.11, count: 4 },
        ];
        type Tile = { mesh: any; ring: number; phase: number; line: any; pulse: any };
        const tiles: Tile[] = [];
        const tileGeo = new RoundedBoxGeometry(0.62, 0.62, 0.16, 4, 0.12);
        let k = 0;
        rings.forEach((ring, ri) => {
          const orbit = new THREE.Mesh(
            new THREE.TorusGeometry(ring.r, 0.006, 8, 160),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(m.blue), transparent: true, opacity: 0.18 }),
          );
          orbit.rotation.x = Math.PI / 2 + ring.tilt;
          world.add(orbit);
          for (let i = 0; i < ring.count; i++) {
            const color = new THREE.Color(palette[k++ % palette.length]);
            const mesh = new THREE.Mesh(tileGeo, new THREE.MeshPhysicalMaterial({
              color, roughness: 0.18, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.1, transmission: lite ? 0 : 0.25, thickness: 0.5,
            }));
            world.add(mesh);
            const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
            const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.22 }));
            world.add(line);
            const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 12), new THREE.MeshBasicMaterial({ color }));
            world.add(pulse);
            tiles.push({ mesh, ring: ri, phase: (i / ring.count) * Math.PI * 2, line, pulse });
          }
        });

        // Floating dust
        const dustGeo = new THREE.BufferGeometry();
        const N = lite ? 90 : 160, pos = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) {
          const r = 2 + Math.random() * 4, a = Math.random() * Math.PI * 2, b = (Math.random() - 0.5) * 2.4;
          pos.set([Math.cos(a) * r, b, Math.sin(a) * r], i * 3);
        }
        dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: new THREE.Color(m.indigo), size: 0.035, transparent: true, opacity: 0.5 }));
        world.add(dust);

        const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(4, 6, 6); scene.add(key);
        const fill = new THREE.PointLight(new THREE.Color(m.gold), 6, 20); fill.position.set(-4, -2, 3); scene.add(fill);
        scene.add(new THREE.AmbientLight(0xffffff, 0.5));

        // Compile shaders without blocking the page (parallel compile where supported),
        // so the first frame never freezes scrolling or taps.
        try { await (renderer as any).compileAsync?.(scene, camera); } catch { /* falls back to compile on first render */ }
        if (disposed) { pmrem.dispose(); renderer.dispose(); renderer.domElement.remove(); return; }

        // Sizing
        const resize = () => {
          const w = el.clientWidth, h = el.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.position.z = w < 600 ? 11.5 : 9.5;
          camera.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize); ro.observe(el); resize();

        // Interaction
        const target = { x: 0, y: 0 }, cur = { x: 0, y: 0 };
        const onPointer = (e: PointerEvent) => {
          target.x = (e.clientX / window.innerWidth - 0.5) * 0.6;
          target.y = (e.clientY / window.innerHeight - 0.5) * 0.4;
        };
        window.addEventListener("pointermove", onPointer);
        const scroller = window;
        let scrollT = 0;
        const onScroll = () => { scrollT = Math.min(1, (window.scrollY || 0) / 700); };
        scroller?.addEventListener("scroll", onScroll, { passive: true });

        let visible = true;
        const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
        io.observe(el);

        const reduced = prefersReducedMotion();
        const clock = new THREE.Clock();
        const tmp = new THREE.Vector3();
        let raf = 0, last = 0, shown = false;
        const minGap = lite ? 1000 / 31 : 0;
        const frame = (now = 0) => {
          raf = requestAnimationFrame(frame);
          if (!visible || document.hidden) return;
          if (now - last < minGap) return;
          last = now;
          const t = reduced ? 2 : clock.getElapsedTime();
          cur.x += (target.x - cur.x) * 0.05; cur.y += (target.y - cur.y) * 0.05;
          world.rotation.y = cur.x + t * 0.05 + scrollT * 0.8;
          world.rotation.x = cur.y * 0.6 + scrollT * 0.25;
          world.position.y = -scrollT * 0.8;
          glass.rotation.y = t * 0.15; glass.rotation.x = t * 0.08;
          wire.rotation.copy(glass.rotation);
          nucleus.scale.setScalar(1 + Math.sin(t * 1.6) * 0.04);
          dust.rotation.y = -t * 0.02;
          tiles.forEach((tile) => {
            const ring = rings[tile.ring];
            const a = tile.phase + t * ring.speed;
            tmp.set(Math.cos(a) * ring.r, 0, Math.sin(a) * ring.r);
            tmp.applyAxisAngle(new THREE.Vector3(1, 0, 0), ring.tilt);
            tile.mesh.position.copy(tmp);
            tile.mesh.lookAt(camera.position);
            tile.mesh.rotation.z += Math.sin(t + tile.phase) * 0.002;
            const p = tile.line.geometry.attributes.position as any;
            p.setXYZ(1, tmp.x, tmp.y, tmp.z); p.needsUpdate = true;
            const f = (t * 0.45 + tile.phase / 6) % 1;
            tile.pulse.position.copy(tmp).multiplyScalar(1 - f);
            (tile.pulse.material as any).opacity = 1;
          });
          renderer.render(scene, camera);
          if (!shown) { shown = true; requestAnimationFrame(() => { renderer.domElement.style.opacity = "1"; }); }
          if (reduced) cancelAnimationFrame(raf);
        };
        frame();

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect(); io.disconnect();
          window.removeEventListener("pointermove", onPointer);
          scroller?.removeEventListener("scroll", onScroll);
          scene.traverse((o: any) => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((mm: any) => mm.dispose()); });
          pmrem.dispose(); renderer.dispose();
          renderer.domElement.remove();
        };
      } catch {
        if (!disposed) setFailed(true);
      }
    })();

    return () => { disposed = true; cleanup(); };
  }, []);

  return (
    <div className="gm-hero-canvas" ref={host} aria-hidden>
      {failed && <div className="gm-fallback-orb" />}
    </div>
  );
}
