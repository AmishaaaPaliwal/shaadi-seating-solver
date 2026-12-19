import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Assignment, Party, Venue } from '../solver/types';
import { warmthBand } from '../solver/warmth';
import { Icon } from './Icon';
import { assignSeats, guestKind, LOBBY_H, lobbyXY, seatXY, shapeOf, tableBox, tableSize, type SeatMap } from './seating';

interface Props {
  venue: Venue; // with warmth
  parties: Party[];
  assignment: Assignment;
  moved: Set<string>;
  away?: Set<string> | null;
  selectedTable: string | null;
  onSelectTable: (id: string | null) => void;
  /** guests matching the search box: they glow and jump, everyone else fades */
  highlightGuests?: Set<string>;
  children?: ReactNode;
}

/** Where a guest is heading, which way they face once there, and who they belong with. */
interface Target {
  x: number;
  z: number;
  /** direction to face when settled (towards the table, or the stage) */
  fx: number;
  fz: number;
  delay: number;
  color: THREE.Color;
  scale: number;
  seated: boolean;
  elder: boolean;
  family: string;
  table: string | null;
  found: boolean;
}

const SKIN = ['#f1d2b6', '#e6bf9c', '#d6a77f', '#c38e65', '#a8744f'].map((c) => new THREE.Color(c));
const HAIR = { dark: new THREE.Color('#2b1d17'), brown: new THREE.Color('#4a3020'), grey: new THREE.Color('#cfc8c2') };
const hash = (str: string) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
};

const KIND_COLOR: Record<string, string> = { elder: '#e07b26', wc: '#3567d6', child: '#2e9b62', adult: '#9a7f8b' };
const BAND_COLOR: Record<string, string> = { warm: '#f0a63a', draughty: '#6aa6e0' };

function textTexture(text: string, opts: { w?: number; h?: number; font?: string; color?: string; bg?: string } = {}) {
  const w = opts.w ?? 128;
  const h = opts.h ?? 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (opts.bg) {
    g.fillStyle = opts.bg;
    g.beginPath();
    g.roundRect(0, 0, w, h, h / 2);
    g.fill();
  }
  g.fillStyle = opts.color ?? '#2a1d22';
  g.font = opts.font ?? '600 64px Fraunces, Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowTexture(rgb: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, `rgba(${rgb},0.55)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A 3D view of the same hall: the mandap, heaters, draughty doors, tables and every guest.
 * Guests walk from the entrance to their chairs whenever the plan changes.
 */
export default function Hall3D(p: Props) {
  const { venue } = p;
  const W = venue.width;
  const D = venue.height + LOBBY_H;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hoverName, setHoverName] = useState<{ text: string; x: number; y: number } | null>(null);

  const guests = useMemo(() => p.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))), [p.parties]);
  const partyOf = useMemo(() => {
    const m = new Map<string, Party>();
    for (const party of p.parties) for (const g of party.guests) m.set(g.id, party);
    return m;
  }, [p.parties]);

  // Everything three.js lives in refs: the scene is built once, then updated.
  const api = useRef<{
    setGuests: (targets: Target[], names: string[], ids: string[]) => void;
    setSelected: (id: string | null) => void;
    resetCamera: () => void;
  } | null>(null);
  const seatsRef = useRef<{ assignment: Assignment; seats: SeatMap }>({ assignment: {}, seats: new Map() });
  const onSelectRef = useRef(p.onSelectTable);
  useEffect(() => {
    onSelectRef.current = p.onSelectTable;
  });

  // ---- build the scene once per venue ---------------------------------------
  useEffect(() => {
    const el = wrapRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.prepend(renderer.domElement);
    renderer.domElement.className = 'three-canvas';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3ece4');
    scene.fog = new THREE.Fog('#f3ece4', 1800, 3200);
    const camera = new THREE.PerspectiveCamera(38, el.clientWidth / el.clientHeight, 5, 6000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = 1.38;
    controls.minDistance = 180;
    controls.maxDistance = 2400;
    const home = () => {
      // pull back on narrow screens so the whole hall fits
      const f = Math.max(1, 1.25 / Math.max(0.5, (el.clientWidth || 1) / (el.clientHeight || 1)));
      camera.position.set(0, 760 * f, 1000 * f);
      controls.target.set(0, 0, 60);
      controls.update();
    };
    home();

    const X = (x: number) => x - W / 2;
    const Z = (y: number) => y - D / 2;
    const disposables: { dispose: () => void }[] = [];
    const mat = (o: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial(o);
      disposables.push(m);
      return m;
    };
    const geo = <T extends THREE.BufferGeometry>(g: T) => {
      disposables.push(g);
      return g;
    };
    const add = (o: THREE.Object3D) => {
      scene.add(o);
      return o;
    };

    // light
    add(new THREE.HemisphereLight('#fff8ee', '#d9c7b4', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(-350, 900, 400);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -650, right: 650, top: 600, bottom: -600, near: 100, far: 2200 });
    sun.shadow.bias = -0.0005;
    add(sun);

    // floors
    const floor = new THREE.Mesh(geo(new THREE.PlaneGeometry(W, venue.height)), mat({ color: '#fbf4ea', roughness: 0.85 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, Z(venue.height / 2));
    floor.receiveShadow = true;
    add(floor);
    const lobby = new THREE.Mesh(geo(new THREE.PlaneGeometry(W, LOBBY_H - 20)), mat({ color: '#ece1d4', roughness: 0.9 }));
    lobby.rotation.x = -Math.PI / 2;
    lobby.position.set(0, 0.2, Z(venue.height + 10 + (LOBBY_H - 20) / 2));
    lobby.receiveShadow = true;
    add(lobby);
    const ground = new THREE.Mesh(geo(new THREE.PlaneGeometry(6000, 6000)), mat({ color: '#efe7de', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.5;
    add(ground);

    const label = (text: string, w: number, h: number, x: number, z: number, opts: Parameters<typeof textTexture>[1]) => {
      const tex = textTexture(text, opts);
      disposables.push(tex);
      const m = new THREE.Mesh(geo(new THREE.PlaneGeometry(w, h)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.6, z);
      return add(m);
    };
    label('ENTRANCE', 200, 40, X(110), Z(venue.height + 46), { w: 512, h: 96, font: '700 56px Inter, sans-serif', color: '#800020' });

    // warm and cold patches on the floor
    const heatTex = glowTexture('245,167,66');
    const coldTex = glowTexture('106,166,224');
    disposables.push(heatTex, coldTex);
    const patch = (tex: THREE.Texture, x: number, z: number, r: number) => {
      const m = new THREE.Mesh(geo(new THREE.PlaneGeometry(r * 2, r * 2)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.4, z);
      add(m);
    };

    // walls
    const wallMat = mat({ color: '#e7d6c4', roughness: 0.8 });
    const wall = (x1: number, z1: number, x2: number, z2: number) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const m = new THREE.Mesh(geo(new THREE.BoxGeometry(len, 34, 8)), wallMat);
      m.position.set((x1 + x2) / 2, 17, (z1 + z2) / 2);
      m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
      m.castShadow = m.receiveShadow = true;
      add(m);
    };
    const top = Z(0);
    const bottom = Z(venue.height);
    wall(X(0), top, X(W), top);
    wall(X(0), top, X(0), bottom);
    wall(X(W), top, X(W), bottom);
    wall(X(0), bottom, X(W / 2 - 70), bottom);
    wall(X(W / 2 + 70), bottom, X(W), bottom);

    // draughty doors and windows: cold glass panels
    const glass = mat({ color: '#9cc8f0', transparent: true, opacity: 0.6, roughness: 0.1, metalness: 0.1 });
    for (const d of venue.draughts) {
      const onLeft = d.x <= 1;
      const onRight = d.x >= W - 1;
      const panel = new THREE.Mesh(geo(new THREE.BoxGeometry(onLeft || onRight ? 12 : 120, 44, onLeft || onRight ? 90 : 12)), glass);
      panel.position.set(X(Math.min(Math.max(d.x, 0), W)), 22, Z(Math.min(d.y, venue.height)));
      add(panel);
      patch(coldTex, X(d.x), Z(Math.min(d.y, venue.height)), 190);
      label(`❄ ${d.label}`, 110, 22, X(Math.min(Math.max(d.x, 70), W - 70)), Z(venue.height) - 16, {
        w: 320,
        h: 64,
        font: '600 30px Inter, sans-serif',
        color: '#2f6aa3',
        bg: 'rgba(234,243,252,0.95)',
      });
    }

    // heaters: a stand with a glowing top and a warm light
    const standMat = mat({ color: '#4a3a33', roughness: 0.6, metalness: 0.4 });
    const flameMat = mat({ color: '#ff9b3d', emissive: '#ff7a1a', emissiveIntensity: 1.6 });
    for (const h of venue.heaters) {
      const stand = new THREE.Mesh(geo(new THREE.CylinderGeometry(3, 6, 50, 12)), standMat);
      stand.position.set(X(h.x), 25, Z(h.y));
      stand.castShadow = true;
      add(stand);
      const flame = new THREE.Mesh(geo(new THREE.SphereGeometry(9, 16, 12)), flameMat);
      flame.position.set(X(h.x), 56, Z(h.y));
      add(flame);
      const light = new THREE.PointLight('#ffa04a', 2600, 320, 1.6);
      light.position.set(X(h.x), 60, Z(h.y));
      add(light);
      patch(heatTex, X(h.x), Z(h.y), 170);
    }

    // mandap: platform, four pillars and a canopy
    let couple: THREE.Group | null = null;
    let petals: THREE.Points | null = null;
    if (venue.stage) {
      const s = venue.stage;
      const cx = X(s.x + s.w / 2);
      const cz = Z(s.y + s.h / 2);
      const base = new THREE.Mesh(geo(new THREE.BoxGeometry(s.w, 14, s.h)), mat({ color: '#800020', roughness: 0.6 }));
      base.position.set(cx, 7, cz);
      base.castShadow = base.receiveShadow = true;
      add(base);
      const gold = mat({ color: '#e2ad4b', roughness: 0.35, metalness: 0.6 });
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        const pillar = new THREE.Mesh(geo(new THREE.CylinderGeometry(4, 5, 90, 12)), gold);
        pillar.position.set(cx + dx * (s.w / 2 - 14), 59, cz + dz * (s.h / 2 - 10));
        pillar.castShadow = true;
        add(pillar);
      }
      const canopy = new THREE.Mesh(geo(new THREE.BoxGeometry(s.w - 10, 6, s.h - 4)), mat({ color: '#f6c35b', roughness: 0.5, emissive: '#5a2a00', emissiveIntensity: 0.15, transparent: true, opacity: 0.38, depthWrite: false }));
      canopy.position.set(cx, 106, cz);
      canopy.castShadow = false;
      add(canopy);
      // the sign floats above the canopy so it never hides the couple
      const tex = textTexture(`✦ ${venue.stage.label ?? 'Mandap'} ✦`, { w: 512, h: 128, font: '500 64px Fraunces, Georgia, serif', color: '#800020', bg: 'rgba(255,248,236,0.92)' });
      disposables.push(tex);
      const signMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      disposables.push(signMat);
      const sign = new THREE.Sprite(signMat);
      sign.scale.set(150, 37, 1);
      sign.position.set(cx, 136, cz);
      add(sign);

      // the bride and groom on two gold thrones, facing the guests
      couple = new THREE.Group();
      couple.position.set(cx, 14, cz - s.h * 0.08);
      const throneMat = mat({ color: '#d9a441', roughness: 0.35, metalness: 0.55 });
      const cushion = mat({ color: '#a0122e', roughness: 0.6 });
      const skin = mat({ color: '#e6bf9c', roughness: 0.7 });
      const person = (side: number, bride: boolean) => {
        const g = new THREE.Group();
        g.position.x = side * 17;
        const seat = new THREE.Mesh(geo(new THREE.BoxGeometry(24, 8, 20)), cushion);
        seat.position.y = 4;
        const back = new THREE.Mesh(geo(new THREE.BoxGeometry(26, 34, 4)), throneMat);
        back.position.set(0, 21, -11);
        const crest = new THREE.Mesh(geo(new THREE.SphereGeometry(7, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2)), throneMat);
        crest.position.set(0, 38, -11);
        crest.scale.set(1.4, 1, 0.5);
        g.add(seat, back, crest);
        const body = new THREE.Mesh(
          geo(bride ? new THREE.CylinderGeometry(4.5, 11, 24, 18) : new THREE.CylinderGeometry(5.2, 7.2, 24, 16)),
          mat(bride ? { color: '#c8102e', roughness: 0.45, emissive: '#3a0008', emissiveIntensity: 0.25 } : { color: '#f3e2bd', roughness: 0.5, metalness: 0.1 }),
        );
        body.position.y = 18;
        const head = new THREE.Mesh(geo(new THREE.SphereGeometry(5.4, 16, 12)), skin);
        head.position.y = 35.5;
        g.add(body, head);
        if (bride) {
          // dupatta over the head, with a gold border
          const dupatta = new THREE.Mesh(geo(new THREE.SphereGeometry(6.4, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.62)), mat({ color: '#d4183a', roughness: 0.5, side: THREE.DoubleSide }));
          dupatta.position.y = 35.8;
          dupatta.rotation.x = -0.45;
          const border = new THREE.Mesh(geo(new THREE.TorusGeometry(5.6, 0.55, 6, 28)), mat({ color: '#f2c14e', metalness: 0.6, roughness: 0.3 }));
          border.position.set(0, 33.2, 2.4);
          border.rotation.x = -0.45 - Math.PI / 2 + 0.25;
          g.add(dupatta, border);
        } else {
          // safa (turban) with a little kalgi plume
          const safa = new THREE.Mesh(geo(new THREE.SphereGeometry(6.2, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)), mat({ color: '#e8731a', roughness: 0.55 }));
          safa.position.y = 36.4;
          safa.scale.set(1, 0.95, 1);
          const kalgi = new THREE.Mesh(geo(new THREE.ConeGeometry(1.3, 7, 8)), mat({ color: '#f6e7b0', emissive: '#6a4a00', emissiveIntensity: 0.3 }));
          kalgi.position.set(0, 43, 1.5);
          kalgi.rotation.x = 0.25;
          const sash = new THREE.Mesh(geo(new THREE.TorusGeometry(6.6, 0.8, 6, 24)), mat({ color: '#c8102e', roughness: 0.5 }));
          sash.position.y = 25;
          sash.rotation.x = Math.PI / 2;
          g.add(safa, kalgi, sash);
        }
        g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
        g.userData.body = body;
        return g;
      };
      const groom = person(-1, false);
      const bride = person(1, true);
      couple.add(groom, bride);
      couple.scale.setScalar(1.6);
      couple.userData.people = [groom, bride];
      add(couple);
      const ctex = textTexture('Bride & Groom', { w: 512, h: 112, font: 'italic 500 54px Fraunces, Georgia, serif', color: '#fff', bg: 'rgba(128,0,32,0.88)' });
      disposables.push(ctex);
      const cMat = new THREE.SpriteMaterial({ map: ctex, transparent: true });
      disposables.push(cMat);
      const cLabel = new THREE.Sprite(cMat);
      cLabel.scale.set(96, 21, 1);
      cLabel.position.set(cx, 94, cz - s.h * 0.08 + 10);
      add(cLabel);

      // marigold petals drifting down over the mandap
      const N = 70;
      const pg = geo(new THREE.BufferGeometry());
      const pts = new Float32Array(N * 3);
      const seeds: number[] = [];
      for (let i = 0; i < N; i++) {
        pts[i * 3] = cx + (Math.random() - 0.5) * s.w;
        pts[i * 3 + 1] = 14 + Math.random() * 90;
        pts[i * 3 + 2] = cz + (Math.random() - 0.5) * s.h;
        seeds.push(Math.random() * 10);
      }
      pg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const pm = new THREE.PointsMaterial({ color: '#f29a1d', size: 4.2, sizeAttenuation: true });
      disposables.push(pm);
      petals = new THREE.Points(pg, pm);
      petals.userData = { seeds, cx, cz, w: s.w, h: s.h };
      add(petals);
    }

    // tables, warmth rings, numbers and chairs
    const topMat = mat({ color: '#ffffff', roughness: 0.5 });
    const legMat = mat({ color: '#d8c8b8', roughness: 0.7 });
    const tableTops = new Map<string, THREE.Mesh>();
    const chairGeo = geo(new THREE.CylinderGeometry(6.5, 6.5, 14, 14));
    const chairMat = mat({ color: '#ead9c6', roughness: 0.8 });
    const totalSeats = venue.tables.reduce((s, t) => s + t.seats, 0);
    const chairs = new THREE.InstancedMesh(chairGeo, chairMat, totalSeats);
    chairs.castShadow = chairs.receiveShadow = true;
    const m4 = new THREE.Matrix4();
    let ci = 0;
    for (const t of venue.tables) {
      const tx = X(t.x);
      const tz = Z(t.y);
      const shape = shapeOf(t);
      const size = tableSize(t);
      const box = tableBox(t);
      // a chair row has no table: an invisible slab still lets you click it
      const top2 = new THREE.Mesh(
        geo(
          shape === 'round'
            ? new THREE.CylinderGeometry(27, 27, 3, 40)
            : shape === 'rect'
              ? new THREE.BoxGeometry(size.w, 3, size.h)
              : new THREE.BoxGeometry(box.hw * 2, 2, box.hh * 2),
        ),
        topMat.clone(),
      );
      disposables.push(top2.material as THREE.Material);
      if (shape === 'row') {
        (top2.material as THREE.MeshStandardMaterial).transparent = true;
        (top2.material as THREE.MeshStandardMaterial).opacity = 0;
      }
      top2.position.set(tx, shape === 'row' ? 15 : 28, tz);
      top2.castShadow = top2.receiveShadow = true;
      top2.userData.tableId = t.id;
      tableTops.set(t.id, top2);
      add(top2);
      if (shape !== 'row') {
        const legGeo = geo(new THREE.CylinderGeometry(3, 6, 27, 10));
        const legXs = shape === 'rect' ? [-size.w / 2 + 8, size.w / 2 - 8] : [0];
        for (const lx of legXs) {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(tx + lx, 13.5, tz);
          add(leg);
        }
      }
      const band = warmthBand(t.warmth ?? 0.5);
      if (BAND_COLOR[band] && shape !== 'round') {
        const edge = new THREE.Mesh(
          geo(shape === 'rect' ? new THREE.BoxGeometry(size.w + 4, 2, size.h + 4) : new THREE.BoxGeometry(box.hw * 2, 1.5, 4)),
          mat({ color: BAND_COLOR[band], roughness: 0.4 }),
        );
        edge.position.set(tx, shape === 'rect' ? 27.5 : 1, shape === 'rect' ? tz : tz + Z(8 + 6) - Z(0));
        add(edge);
      }
      if (BAND_COLOR[band] && shape === 'round') {
        const ring = new THREE.Mesh(geo(new THREE.TorusGeometry(27.5, 1.6, 8, 48)), mat({ color: BAND_COLOR[band], roughness: 0.4 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(tx, 29.6, tz);
        add(ring);
      }
      const tex = textTexture(t.id.slice(1), { font: '600 70px Fraunces, Georgia, serif' });
      disposables.push(tex);
      const num = new THREE.Mesh(geo(new THREE.PlaneGeometry(26, 26)), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      num.rotation.x = -Math.PI / 2;
      if (shape === 'row') num.position.set(X(t.x - box.hw - 14), 1.5, tz);
      else num.position.set(tx, 29.7, tz);
      add(num);
      if (t.wheelchairSpaces > 0) {
        const wtex = textTexture('♿', { font: '64px sans-serif', color: '#fff', bg: '#3567d6', w: 128, h: 128 });
        disposables.push(wtex);
        const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: wtex }));
        badge.scale.set(14, 14, 1);
        badge.position.set(shape === 'round' ? tx + 20 : X(t.x + box.hw), 48, shape === 'round' ? tz - 20 : tz - 12);
        add(badge);
      }
      for (let i = 0; i < t.seats; i++) {
        const s = seatXY(t, i);
        m4.makeTranslation(X(s.x), 7, Z(s.y));
        chairs.setMatrixAt(ci++, m4);
      }
    }
    add(chairs);

    // guests: one body + one head per guest, instanced so 400+ people stay smooth
    const MAX = 900;
    const bodyGeo = geo(new THREE.CylinderGeometry(4.6, 6.6, 20, 12));
    const headGeo = geo(new THREE.SphereGeometry(5.2, 14, 10));
    const bodies = new THREE.InstancedMesh(bodyGeo, mat({ roughness: 0.65 }), MAX);
    const heads = new THREE.InstancedMesh(headGeo, mat({ color: '#ffffff', roughness: 0.7 }), MAX);
    // hair: a cap tilted towards the back of the head, so you can see which way each guest faces
    const hairGeo = geo(new THREE.SphereGeometry(5.7, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5));
    const hair = new THREE.InstancedMesh(hairGeo, mat({ color: '#ffffff', roughness: 0.8 }), MAX);
    bodies.castShadow = heads.castShadow = hair.castShadow = true;
    bodies.count = heads.count = hair.count = 0;
    for (const m of [bodies, heads, hair]) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    add(bodies);
    add(heads);
    add(hair);

    interface Walker {
      x: number;
      z: number;
      yaw: number;
      arrivedAt: number;
      moving: boolean;
    }
    let pos: Walker[] = [];
    let posById = new Map<string, Walker>();
    let targets: Target[] = [];
    let names: string[] = [];
    let changedAt = performance.now();
    let hoverFamily: string | null = null;
    let selTable: string | null = null;
    let selAt = 0;
    const scaleV = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const qHair = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const v = new THREE.Vector3();

    const place = (i: number, x: number, z: number, s: number, lift: number, yaw: number, lean: number, sy: number) => {
      euler.set(lean, yaw, 0);
      q.setFromEuler(euler);
      v.set(x, (24 * sy - 2) * s + lift, z);
      scaleV.set(s * (2 - sy), s * sy, s * (2 - sy));
      m4.compose(v, q, scaleV);
      bodies.setMatrixAt(i, m4);
      // the head follows the lean of the body
      const hx = x + Math.sin(yaw) * Math.sin(lean) * 17 * s;
      const hz = z + Math.cos(yaw) * Math.sin(lean) * 17 * s;
      const hy = (41 * sy - 4) * s + lift;
      scaleV.set(s, s, s);
      v.set(hx, hy, hz);
      m4.compose(v, q, scaleV);
      heads.setMatrixAt(i, m4);
      euler.set(lean - 0.7, yaw, 0);
      qHair.setFromEuler(euler);
      v.set(hx, hy + 0.6 * s, hz);
      m4.compose(v, qHair, scaleV);
      hair.setMatrixAt(i, m4);
    };

    api.current = {
      setGuests(next, nextNames, ids) {
        pos = next.map((t, i) => posById.get(ids[i]) ?? { x: t.x, z: t.z, yaw: Math.atan2(t.fx, t.fz), arrivedAt: -1e9, moving: false });
        posById = new Map(ids.map((id, i) => [id, pos[i]]));
        targets = next;
        names = nextNames;
        changedAt = performance.now();
        bodies.count = heads.count = hair.count = Math.min(next.length, MAX);
        next.forEach((t, i) => {
          if (i >= MAX) return;
          const h = hash(ids[i]);
          bodies.setColorAt(i, t.color);
          heads.setColorAt(i, SKIN[h % SKIN.length]);
          hair.setColorAt(i, t.elder ? HAIR.grey : h % 3 === 0 ? HAIR.brown : HAIR.dark);
        });
        for (const m of [bodies, heads, hair]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
      },
      setSelected(id) {
        selTable = id;
        selAt = performance.now();
        for (const [tid, m] of tableTops) {
          const mm = m.material as THREE.MeshStandardMaterial;
          mm.emissive.set(tid === id ? '#800020' : '#000000');
          mm.emissiveIntensity = tid === id ? 0.35 : 0;
        }
      },
      resetCamera: home,
    };

    // click a table to select it; hover a guest to see their name
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const toNdc = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return r;
    };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      toNdc(e);
      const hit = ray.intersectObjects([...tableTops.values()])[0];
      onSelectRef.current(hit ? (hit.object.userData.tableId as string) : null);
    };
    let lastHover = 0;
    const onMove = (e: PointerEvent) => {
      const t = performance.now();
      if (t - lastHover < 50) return;
      lastHover = t;
      const r = toNdc(e);
      const hit = ray.intersectObjects([bodies, heads, hair])[0];
      if (hit && hit.instanceId !== undefined && names[hit.instanceId]) {
        hoverFamily = targets[hit.instanceId]?.family ?? null;
        renderer.domElement.style.cursor = 'pointer';
        setHoverName({ text: names[hit.instanceId], x: e.clientX - r.left, y: e.clientY - r.top });
      } else {
        hoverFamily = null;
        renderer.domElement.style.cursor = '';
        setHoverName(null);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', () => {
      hoverFamily = null;
      setHoverName(null);
    });

    // render loop: guests walk towards their targets, with a little hop while walking
    let raf = 0;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const since = now - changedAt;
      const selFresh = now - selAt < 1400;
      for (let i = 0; i < targets.length && i < MAX; i++) {
        const tg = targets[i];
        const ps = pos[i];
        let dx = tg.x - ps.x;
        let dz = tg.z - ps.z;
        let dist = Math.hypot(dx, dz);
        // walk at a steady pace, slowing for the last few steps
        if (since >= tg.delay && dist > 0.4) {
          const step = Math.min(dist, Math.max(150 * dt * Math.min(1, dist / 30 + 0.25), dist * (1 - Math.exp(-dt * 2))));
          ps.x += (dx / dist) * step;
          ps.z += (dz / dist) * step;
          dx = tg.x - ps.x;
          dz = tg.z - ps.z;
          dist = Math.hypot(dx, dz);
        }
        const walking = since >= tg.delay && dist > 1.5;
        if (ps.moving && !walking) ps.arrivedAt = now;
        ps.moving = walking;
        // turn to face where you are going, then towards your table
        const want = walking ? Math.atan2(dx, dz) : Math.atan2(tg.fx, tg.fz);
        let turn = want - ps.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        ps.yaw += turn * (1 - Math.exp(-dt * 9));

        let lift = 0;
        let lean = 0;
        let sy = 1;
        const phase = i * 1.7;
        if (walking) {
          lift = Math.abs(Math.sin(now / 85 + phase)) * 3.2;
          lean = 0.16;
        } else {
          // settle into the chair with a little squash, then breathe and chat
          const t = now - ps.arrivedAt;
          if (t < 380) sy = 1 - 0.16 * Math.sin((t / 380) * Math.PI);
          if (tg.seated) lift = -3.5;
          sy *= 1 + 0.018 * Math.sin(now / 650 + phase);
          lean = tg.seated ? 0.06 + 0.05 * Math.max(0, Math.sin(now / 1900 + phase * 3)) : 0;
        }
        // hover a guest: their whole family waves; pick a table: everyone there bobs once
        if (tg.found) lift += Math.abs(Math.sin(now / 160 + phase)) * 9 + 4;
        else if (hoverFamily && tg.family === hoverFamily) lift += Math.abs(Math.sin(now / 130 + phase)) * 7 + 2;
        else if (selFresh && tg.table && tg.table === selTable) lift += Math.abs(Math.sin((now - selAt) / 110 + i * 0.4)) * 5 * (1 - (now - selAt) / 1400);
        place(i, ps.x, ps.z, tg.scale, lift, ps.yaw, lean, sy);
      }
      bodies.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      hair.instanceMatrix.needsUpdate = true;

      // the couple sway gently; petals drift down and loop
      if (couple) {
        const ppl = couple.userData.people as THREE.Group[];
        ppl.forEach((g, k) => {
          g.rotation.z = Math.sin(now / 900 + k * 1.3) * 0.03;
          g.position.y = Math.abs(Math.sin(now / 1400 + k)) * 0.8;
        });
      }
      if (petals) {
        const arr = (petals.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
        const { seeds, cx, cz, w, h } = petals.userData as { seeds: number[]; cx: number; cz: number; w: number; h: number };
        for (let k = 0; k < seeds.length; k++) {
          arr[k * 3 + 1] -= dt * (14 + (seeds[k] % 3) * 5);
          arr[k * 3] += Math.sin(now / 600 + seeds[k]) * dt * 8;
          if (arr[k * 3 + 1] < 15) {
            arr[k * 3] = cx + (Math.random() - 0.5) * w * 0.9;
            arr[k * 3 + 1] = 100 + Math.random() * 10;
            arr[k * 3 + 2] = cz + (Math.random() - 0.5) * h * 0.9;
          }
        }
        petals.geometry.getAttribute('position').needsUpdate = true;
      }
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    // Re-frame the hall when the canvas size settles, until the user moves the camera themselves.
    let userMoved = false;
    controls.addEventListener('start', () => (userMoved = true));
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      if (!userMoved) home();
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      for (const d of disposables) d.dispose();
      bodies.dispose();
      heads.dispose();
      hair.dispose();
      chairs.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, [venue, W, D]);

  // ---- push guest targets whenever the plan changes -------------------------
  useEffect(() => {
    const prev = seatsRef.current;
    const seats = assignSeats(prev.seats, prev.assignment, p.assignment, venue.tables, partyOf);
    const firstFill = Object.keys(prev.assignment).length === 0;
    seatsRef.current = { assignment: p.assignment, seats };
    const tableById = new Map(venue.tables.map((t, i) => [t.id, { t, i }]));
    const unseated = guests.filter((x) => !p.assignment[x.g.id]);
    const lobbyIdx = new Map(unseated.map((x, i) => [x.g.id, i]));
    const white = new THREE.Color('#ffffff');
    const targets = guests.map(({ g }) => {
      const tt = tableById.get(p.assignment[g.id] ?? '');
      const s = seats.get(g.id);
      const xy = tt && s !== undefined ? seatXY(tt.t, s) : lobbyXY(venue, lobbyIdx.get(g.id) ?? 0, Math.max(unseated.length, 1));
      const seated = !!tt;
      const was = !!prev.assignment[g.id];
      const delay = !seated ? 0 : p.moved.has(g.id) ? 150 : was ? 0 : firstFill ? 80 + tt!.i * 22 + (s ?? 0) * 6 : 1100;
      const color = new THREE.Color(KIND_COLOR[guestKind(g)]);
      const searching = !!p.highlightGuests?.size;
      const found = searching && p.highlightGuests!.has(g.id);
      if (found) color.set('#ffb000');
      else if (searching) color.lerp(white, 0.75);
      if (p.away?.has(g.id)) color.lerp(white, 0.7);
      // face the middle of the table; chair rows and the lobby face the stage
      let fx = 0;
      let fz = -1;
      if (tt && shapeOf(tt.t) !== 'row') {
        fx = tt.t.x - xy.x;
        fz = tt.t.y - xy.y;
      }
      return {
        x: xy.x - venue.width / 2,
        z: xy.y - (venue.height + LOBBY_H) / 2,
        fx,
        fz,
        delay,
        color,
        scale: g.child ? 0.78 : 1,
        seated,
        elder: !!g.elder,
        family: partyOf.get(g.id)?.id ?? g.id,
        table: tt ? tt.t.id : null,
        found,
      };
    });
    api.current?.setGuests(
      targets,
      guests.map(({ g, party }) => `${g.name} · ${party.name}${p.assignment[g.id] ? ` · Table ${p.assignment[g.id].slice(1)}` : ''}`),
      guests.map(({ g }) => g.id),
    );
  }, [p.assignment, p.moved, p.away, p.highlightGuests, guests, partyOf, venue]);

  useEffect(() => {
    api.current?.setSelected(p.selectedTable);
  }, [p.selectedTable]);

  return (
    <div ref={wrapRef} className="canvas canvas-3d">
      {hoverName && (
        <div className="float name-tip" style={{ left: hoverName.x + 14, top: hoverName.y + 14 }}>
          {hoverName.text}
        </div>
      )}
      <div className="float zoom" role="group" aria-label="3D camera">
        <span className="pct hint3d">Drag to orbit · scroll to zoom</span>
        <span className="sep" />
        <button className="icon-btn fit" onClick={() => api.current?.resetCamera()} aria-label="Reset the camera">
          <Icon name="fit" /> Reset view
        </button>
      </div>
      {p.children}
    </div>
  );
}
