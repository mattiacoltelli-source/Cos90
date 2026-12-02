// ─── stanze/stanze.js ────────────────────────────────────────────────────────
// Corridoio continuo, con geometrie e locandine caricate vicino alla camera.
import * as THREE from "three";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import { loadDB } from "../storage.js?v=6bbe45e";
import { posterUrl, titleOf, yearOf, extractDirector } from "../cine-core.js?v=6bbe45e";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);

// ─── dati ────────────────────────────────────────────────────────────────────
// Nomi TMDb (film e serie) → nome della stanza. Un genere può finire in più stanze.
const GENRE_ALIAS = { Dramma: ["Drama"], "Azione & Avventura": ["Azione", "Avventura"], "Action & Adventure": ["Azione", "Avventura"], Kids: ["Famiglia"], "Sci-Fi & Fantasy": ["Fantascienza", "Fantasy"], "War & Politics": ["Guerra"], Bambini: ["Famiglia"] };
const LABEL = { Drama: "Dramma" };
function filmGenres(film) {
  return [...new Set((film.genre_names || []).flatMap((genre) => GENRE_ALIAS[genre] || [genre]))];
}

function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mix(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function libraryFilms(db) {
  const unique = new Map();
  for (const film of [...(db.seen || []), ...(db.watchlist || [])]) {
    const key = `${film.media_type}|${film.id}`;
    if (!unique.has(key)) unique.set(key, film);
  }
  return mix([...unique.values()], randomSequence(86));
}
function demoFilms(n, genre) {
  const t = ["Il Rituale", "Notte Nera", "La Casa in Fondo", "Sotto la Pelle", "Ultimo Piano", "Eco", "Nebbia", "Il Visitatore", "Sette Porte", "Cripta", "Lo Specchio", "Respiro", "Fuori Orario", "Il Custode"];
  return Array.from({ length: n }, (_, i) => ({ id: 9000 + i, media_type: "movie", title: t[i % t.length], year: 1974 + (i * 7) % 52, vote: [9, 8, 7, 8.5, 6, 5, 7.5, 4, 9.5, 6.5, 3, 8, 7, 5.5][i % 14], genre_names: [genre[i % genre.length]], director: "Regista " + (i + 1), cast: ["Attore A", "Attrice B"], poster_path: "" }));
}

// ─── renderer / scena ────────────────────────────────────────────────────────
const canvas = $("gl");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: devicePixelRatio < 2, powerPreference: "high-performance" });
} catch (error) {
  $("intro").classList.remove("loading");
  $("intro-msg").textContent = "Le stanze 3D richiedono WebGL. Puoi tornare alla libreria.";
  console.warn("WebGL", error);
}
renderer?.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
if (renderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
}
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020203);
scene.fog = new THREE.FogExp2(0x020203, 0.09);
const camera = new THREE.PerspectiveCamera(66, 1, 0.05, 80);
camera.rotation.order = "YXZ";
scene.add(camera);
function resize() {
  renderer?.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 68 : 56;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

// Numero di luci costante (niente ricompilazione degli shader passando da una stanza all'altra)
const hemi = new THREE.HemisphereLight(0x1a2230, 0x0a0806, 0.5);
const lamps = Array.from({ length: 5 }, () => new THREE.PointLight(0xffdbb7, 0, 13, 1.65));
scene.add(hemi, ...lamps);

const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin("anonymous");
const surfaceTextures = new Map();
const aniso = Math.min(4, renderer?.capabilities.getMaxAnisotropy() ?? 1);
function tiled(url, srgb, rx, ry) {
  if (!surfaceTextures.has(url)) {
    const variants = new Map();
    const source = texLoader.load(url, () => variants.forEach((texture) => { texture.needsUpdate = true; }));
    surfaceTextures.set(url, { source, variants });
  }
  const { source, variants } = surfaceTextures.get(url);
  const key = `${rx}|${ry}`;
  if (!variants.has(key)) {
    const texture = source.clone();
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(rx, ry);
    texture.anisotropy = aniso;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    variants.set(key, texture);
  }
  return variants.get(key);
}
function surface(name, rx, ry, tint, rough = 0.9, metal = 0) {
  return new THREE.MeshStandardMaterial({ map: tiled(`stanze/tex/${name}_c.jpg`, true, rx, ry), normalMap: tiled(`stanze/tex/${name}_n.jpg`, false, rx, ry), color: tint, roughness: rough, metalness: metal });
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}
function wrapTitle(g, txt, maxW) {
  const words = txt.split(" "), rows = []; let row = "";
  words.forEach((w) => { const t = row ? row + " " + w : w; if (g.measureText(t).width > maxW && row) { rows.push(row); row = w; } else row = t; });
  rows.push(row); return rows.slice(0, 4);
}
function placeholderPoster(film) {
  const random = randomSequence(Number(film.id) || 171);
  const palettes = [["#2c2020", "#a46a52"], ["#233136", "#83a09a"], ["#292823", "#a38a58"], ["#272337", "#8e758e"], ["#44311f", "#bf9b68"]];
  const [ink, accent] = palettes[Math.floor(random() * palettes.length)];
  return canvasTex(128, 192, (g, w, h) => {
    g.fillStyle = "#b5a68d"; g.fillRect(0, 0, w, h);
    g.fillStyle = ink; g.fillRect(3, 3, w - 6, h - 6);
    const x = 25 + random() * 78, y = 53 + random() * 41;
    const glow = g.createRadialGradient(x, y, 4, x, y, 64);
    glow.addColorStop(0, accent); glow.addColorStop(1, ink);
    g.fillStyle = glow; g.fillRect(4, 4, w - 8, 118);
    g.fillStyle = ink;
    for (let i = 0; i < 4; i++) {
      const px = random() * w;
      g.beginPath(); g.moveTo(px - 15, 119); g.lineTo(px + random() * 16, 29 + random() * 53);
      g.lineTo(px + 22, 119); g.fill();
    }
    g.fillStyle = "#dfd3b9"; g.textAlign = "center"; g.font = "bold 15px Georgia, serif";
    wrapTitle(g, titleOf(film), w - 20).forEach((line, i) => g.fillText(line, w / 2, 127 + i * 13, w - 18));
    g.font = "9px Georgia, serif"; g.fillText(yearOf(film) || "", w / 2, h - 9);
  });
}

const gltf = new GLTFLoader();
const modelCache = new Map();
function loadModel(name) {
  if (!modelCache.has(name)) modelCache.set(name, gltf.loadAsync(`stanze/models/${name}.glb`).then((g) => {
    g.scene.traverse((o) => { o.userData.shared = true; });
    const box = new THREE.Box3().setFromObject(g.scene);
    return { scene: g.scene, box, size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()) };
  }).catch((e) => { console.warn("modello", name, e); return null; }));
  return modelCache.get(name);
}
// Ogni tratto ha una pianta libera e due pareti coperte di carta. Il limite è
// sulla memoria, non sul numero di titoli: i tratti lontani vengono ricreati.
const LENGTH = 8.6, HALF_WIDTH = 2.45, HEIGHT = 3.2;
const FILMS_PER_SECTION = 42, SECTION_RADIUS = 3, POSTER_RADIUS = 1;
const sections = new Map();
const fixtureSpacing = LENGTH / 2;
let films = [], sectionCount = 1, totalLength = LENGTH;
const sharedMaterials = new Set();
const shared = (material) => { sharedMaterials.add(material); return material; };
const wood = shared(surface("rawwood", 1.2, 1, 0x5b483b));
const floor = shared(surface("floorA", 2.15, 3.8, 0x9a8b7b));
const plaster = shared(surface("plaster", 4, 1.5, 0xb7aa97));
const brick = shared(surface("brick", 4, 1.5, 0x8e6959));
const ceiling = shared(surface("stucco", 2.4, 4.1, 0x887e72));
const metal = shared(surface("rust", 1, 1, 0x675e55, 0.63, 0.32));
const paper = shared(new THREE.MeshStandardMaterial({ color: 0xa5957a, roughness: 0.96 }));
const tape = shared(new THREE.MeshStandardMaterial({ color: 0xc3ac78, roughness: 0.96 }));
const tack = shared(new THREE.MeshStandardMaterial({ color: 0x3e3027, metalness: 0.42, roughness: 0.58 }));
const bulb = shared(new THREE.MeshStandardMaterial({ color: 0xffe6c1, emissive: 0xffbf80, emissiveIntensity: 1.12 }));
const bulbCold = shared(new THREE.MeshStandardMaterial({ color: 0xdfe9ed, emissive: 0xaccaed, emissiveIntensity: 0.63 }));
const wallLight = new THREE.Color(0x9d8b7e);
for (const material of [plaster, brick, wood, ceiling]) {
  material.emissive.copy(wallLight);
  material.emissiveMap = material.map;
  material.emissiveIntensity = 0.085;
}
hemi.color.setHex(0xece2d2);
hemi.groundColor.setHex(0x5a4b41);
hemi.intensity = 0.59;
scene.fog.color.setHex(0x161310);
scene.fog.density = 0.052;
scene.background.copy(scene.fog.color);

function mesh(group, geometry, material, x = 0, y = 0, z = 0, ry = 0, rx = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.rotation.set(rx, ry, 0);
  group.add(object);
  return object;
}

function box(group, material, w, h, d, x, y, z) {
  return mesh(group, new THREE.BoxGeometry(w, h, d), material, x, y, z);
}

function disposeGroup(group) {
  group.traverse((object) => {
    if (object.userData.shared) return;
    object.geometry?.dispose();
    const material = object.material;
    if (!material || sharedMaterials.has(material)) return;
    material.map?.dispose();
    material.dispose();
  });
  group.removeFromParent();
}

// Tratti del pennarello su una griglia 5×7. Le coordinate cambiano
// leggermente a ogni lettera per evitare l'effetto insegna stampata.
const markerLetters = {
  A: "06 20 46/14 34", B: "06 00 30 41 42 23 03/23 44 45 36 06",
  C: "40 20 01 04 16 36 45", D: "00 30 42 44 36 06 00", E: "40 00 06 46/03 33",
  F: "40 00 06/03 33", G: "41 30 10 01 05 16 36 45 43 23",
  H: "00 06/40 46/03 43", I: "10 30/20 26/16 36", J: "40 45 36 16 05",
  K: "00 06/40 03 46", L: "00 06 46", M: "06 00 23 40 46",
  N: "06 00 46 40", O: "10 30 41 45 36 16 05 01 10",
  P: "06 00 30 41 42 33 03", Q: "10 30 41 45 36 16 05 01 10/34 46",
  R: "06 00 30 41 42 33 03/23 46", S: "40 10 01 02 13 33 44 45 36 06",
  T: "00 40/20 26", U: "00 05 16 36 45 40", V: "00 26 40",
  W: "00 16 23 36 40", X: "00 46/40 06", Y: "00 23 40/23 26",
  Z: "00 40 06 46", "-": "13 33", "&": "46 11 20 31 22 04 05 16 36 44"
};

function markerTexture(text, seed) {
  const random = randomSequence(seed + 588);
  const letters = text.normalize("NFD").replace(/\p{Mark}/gu, "");
  return canvasTex(320, 88, (g, w) => {
    const advance = Math.min(37, (w - 24) / Math.max(letters.length, 1));
    let x = 10;
    g.lineCap = g.lineJoin = "round";
    for (const letter of letters) {
      const paths = markerLetters[letter];
      if (paths) {
        g.save();
        g.translate(x, 12 + random() * 9);
        g.rotate((random() - 0.5) * 0.17);
        g.lineWidth = Math.min(4.7, advance * (0.13 + random() * 0.035));
        g.strokeStyle = random() < 0.83 ? "#28211ee4" : "#49322adb";
        for (const stroke of paths.split("/")) {
          g.beginPath();
          stroke.split(" ").forEach((point, i) => {
            const px = (Number(point[0]) + (random() - 0.46) * 0.45) * advance * 0.17;
            const py = (Number(point[1]) + (random() - 0.4) * 0.33) * 7.3;
            if (i) g.lineTo(px, py);
            else g.moveTo(px, py);
          });
          g.stroke();
        }
        g.restore();
      }
      x += advance * (0.91 + random() * 0.08);
    }
    g.strokeStyle = "#363029a0";
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(12, 72); g.quadraticCurveTo(x * 0.64, 69, x + 3, 74); g.stroke();
  });
}

function paintLabel(group, text, side, y, z, seed) {
  const ink = new THREE.MeshStandardMaterial({
    map: markerTexture(text, seed), transparent: true, depthWrite: false, roughness: 0.98,
    emissive: 0x655b4e, emissiveIntensity: 0.08
  });
  const sign = mesh(group, new THREE.PlaneGeometry(1.63, 0.45), ink, side * (HALF_WIDTH - 0.017), y, z, -side * Math.PI / 2);
  sign.rotateZ(side * 0.055);
}

function buildSection(index) {
  const shell = new THREE.Group();
  shell.position.z = -index * LENGTH;
  scene.add(shell);
  const section = { index, shell, posters: null };
  sections.set(index, section);
  mesh(shell, new THREE.PlaneGeometry(HALF_WIDTH * 2, LENGTH), floor, 0, 0, -LENGTH / 2, 0, -Math.PI / 2);
  mesh(shell, new THREE.PlaneGeometry(HALF_WIDTH * 2, LENGTH), ceiling, 0, HEIGHT, -LENGTH / 2, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    const x = side * HALF_WIDTH, ry = -side * Math.PI / 2;
    mesh(shell, new THREE.PlaneGeometry(LENGTH, HEIGHT), index % 4 === 2 ? brick : plaster, x, HEIGHT / 2, -LENGTH / 2, ry);
    box(shell, wood, 0.095, 0.23, LENGTH, x - side * 0.041, 0.115, -LENGTH / 2);
    box(shell, wood, 0.073, 0.16, LENGTH, x - side * 0.028, HEIGHT - 0.078, -LENGTH / 2);
    box(shell, brick, 0.15, HEIGHT - 0.11, 0.16, x - side * 0.06, HEIGHT / 2, -0.07);
    const conduitX = x - side * 0.19;
    const conduit = mesh(shell, new THREE.CylinderGeometry(0.024, 0.024, LENGTH, 8), metal,
      conduitX, HEIGHT - 0.24, -LENGTH / 2, 0, Math.PI / 2);
    for (const z of [-2.7, -6.25]) {
      box(shell, metal, 0.077, 0.072, 0.083, conduitX, conduit.position.y, z);
    }
    if ((index + (side === 1 ? 1 : 0)) % 3 === 0) {
      mesh(shell, new THREE.CylinderGeometry(0.019, 0.019, 2.48, 8), metal,
        x - side * 0.07, 1.65, -0.23);
      box(shell, metal, 0.085, 0.20, 0.15, x - side * 0.079, 1.17, -0.23);
    }
  }
  if (index % 2 === 0) {
    box(shell, wood, HALF_WIDTH * 2, 0.28, 0.25, 0, HEIGHT - 0.14, -0.125);
  }
  for (let j = 0; j < 2; j++) {
    const z = -(j + 0.5) * fixtureSpacing, x = j === 0 ? -0.22 : 0.32;
    box(shell, metal, 0.07, 0.3, 0.07, x, HEIGHT - 0.15, z);
    mesh(shell, new THREE.CylinderGeometry(0.13, 0.32, 0.14, 14), metal, x, HEIGHT - 0.34, z);
    mesh(shell, new THREE.SphereGeometry(0.095, 10, 7), index % 4 === 2 ? bulbCold : bulb, x, HEIGHT - 0.42, z);
  }
  const ends = [];
  if (index === 0) ends.push([0, Math.PI]);
  if (index === sectionCount - 1) ends.push([-LENGTH, 0]);
  for (const [z, ry] of ends) {
    mesh(shell, new THREE.PlaneGeometry(HALF_WIDTH * 2, HEIGHT), brick, 0, HEIGHT / 2, z, ry);
    const inset = z + Math.cos(ry) * 0.045;
    box(shell, wood, 1.48, 2.29, 0.1, 0, 1.15, inset);
    box(shell, metal, 1.28, 2.14, 0.08, 0, 1.08, inset + Math.cos(ry) * 0.04);
    box(shell, wood, 0.09, 0.095, 0.09, 0.47, 1.02, inset + Math.cos(ry) * 0.09);
  }
  if (index % 2 === 0) void addProp(section);
  return section;
}

async function addProp(section) {
  const names = ["chair", "cart", "bin", "stool"];
  const model = await loadModel(names[Math.floor(section.index / 2) % names.length]);
  if (!model || sections.get(section.index) !== section) return;
  const item = model.scene.clone(true);
  item.position.set(-model.center.x, -model.box.min.y, -model.center.z);
  const stand = new THREE.Group();
  const scale = Math.min(0.96 / model.size.y, 0.58 / Math.max(model.size.x, model.size.z));
  const side = section.index % 4 === 0 ? -1 : 1;
  stand.position.set(side * (HALF_WIDTH - 0.37), 0, -5.8);
  stand.scale.setScalar(scale);
  stand.rotation.y = side * 0.25;
  stand.add(item);
  section.shell.add(stand);
  section.prop = { x: stand.position.x, z: section.shell.position.z + stand.position.z };
}

function hangPosters(section) {
  const group = new THREE.Group(), items = [];
  const start = section.index * FILMS_PER_SECTION;
  const selection = films.slice(start, start + FILMS_PER_SECTION);
  section.shell.add(group);
  const display = { group, items, disposed: false };
  section.posters = display;
  const random = randomSequence(1679 + section.index * 16411);
  const slots = [];
  for (const side of [-1, 1]) {
    for (let column = 0; column < 7; column++) {
      for (let row = 0; row < 3; row++) slots.push({ side, column, row });
    }
  }
  mix(slots, random);
  selection.forEach((film, i) => {
    const { side, column, row } = slots[i];
    const z = -0.75 - column * 1.18 + (random() - 0.5) * 0.51;
    const y = 0.77 + row * 0.79 + (random() - 0.5) * 0.32;
    const h = 0.65 + random() * 0.56 + (row === 1 ? 0.13 : 0), w = h * (0.62 + random() * 0.12);
    const sheet = new THREE.Group();
    sheet.position.set(side * (HALF_WIDTH - 0.025 - i * 0.0009), Math.min(y, HEIGHT - 0.16 - h / 2), z);
    sheet.rotation.y = -side * Math.PI / 2;
    sheet.rotateZ((random() - 0.5) * 0.42);
    group.add(sheet);
    mesh(sheet, new THREE.PlaneGeometry(w + 0.025, h + 0.022), paper);
    const map = placeholderPoster(film);
    const material = new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0xcabbaa, emissiveIntensity: 0.20,
      color: random() < 0.28 ? 0xc4b49f : 0xe7ded0, roughness: 0.93
    });
    const artwork = mesh(sheet, new THREE.PlaneGeometry(w, h), material, 0, 0, 0.0025);
    artwork.userData.film = film;
    items.push({ artwork, film, size: 0, requested: 0, z: section.shell.position.z + z });
    if (random() < 0.57) {
      const strip = mesh(sheet, new THREE.PlaneGeometry(0.13, 0.049), tape, w * (random() < 0.5 ? -0.30 : 0.33), h / 2 - 0.009, 0.0045);
      strip.rotateZ((random() - 0.5) * 0.9);
    } else {
      mesh(sheet, new THREE.CircleGeometry(0.012, 7), tack, 0, h / 2 - 0.031, 0.0045);
    }
  });
  const genres = mix([...new Set(selection.flatMap(filmGenres))], random);
  genres.slice(0, 4).forEach((genre, i) => {
    paintLabel(group, (LABEL[genre] || genre).toUpperCase(), i % 2 ? 1 : -1,
      2.73 + random() * 0.16, -1.05 - i * 1.82 + random() * 0.34, section.index * 15 + i);
  });
  return display;
}

let loadingPosters = 0;
function loadPoster(display, item, size) {
  const url = posterUrl(item.film.poster_path, `w${size}`);
  item.requested = size;
  if (!url) return;
  loadingPosters++;
  texLoader.load(url, (texture) => {
    loadingPosters--;
    if (display.disposed || item.size >= size) { texture.dispose(); return; }
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = aniso;
    const material = item.artwork.material;
    material.map.dispose();
    material.map = material.emissiveMap = texture;
    material.needsUpdate = true;
    item.size = size;
  }, undefined, () => { loadingPosters--; });
}

function updateNearby() {
  const center = Math.min(sectionCount - 1, Math.max(0, Math.floor(-camera.position.z / LENGTH)));
  for (let i = Math.max(0, center - SECTION_RADIUS); i <= Math.min(sectionCount - 1, center + SECTION_RADIUS); i++) {
    if (!sections.has(i)) buildSection(i);
    const section = sections.get(i);
    if (Math.abs(i - center) <= POSTER_RADIUS && !section.posters) hangPosters(section);
  }
  const queue = [];
  for (const [index, section] of sections) {
    const distance = Math.abs(index - center);
    if (distance > POSTER_RADIUS + 1 && section.posters) {
      section.posters.disposed = true;
      disposeGroup(section.posters.group);
      section.posters = null;
    }
    if (distance > SECTION_RADIUS) {
      disposeGroup(section.shell);
      sections.delete(index);
    } else if (section.posters && distance <= POSTER_RADIUS) {
      for (const item of section.posters.items) {
        const d = Math.abs(item.z - camera.position.z);
        const size = d < 2.5 && item.size === 185 ? 342 : 185;
        if (d < 13 && item.requested < size) queue.push({ display: section.posters, item, size, d });
      }
    }
  }
  queue.sort((a, b) => a.d - b.d);
  for (const { display, item, size } of queue.slice(0, Math.max(0, 8 - loadingPosters))) loadPoster(display, item, size);
}

function updateLighting() {
  const nearest = Math.round(-camera.position.z / fixtureSpacing - 0.5);
  for (let i = 0; i < lamps.length; i++) {
    const index = nearest + i - 2, light = lamps[i];
    if (index < 0 || index >= sectionCount * 2) { light.intensity = 0; continue; }
    const cold = Math.floor(index / 2) % 4 === 2;
    light.position.set(index % 2 ? 0.32 : -0.22, HEIGHT - 0.53, -(index + 0.5) * fixtureSpacing);
    light.color.setHex(cold ? 0xc4d8e9 : 0xffd5aa);
    light.intensity = cold ? 13 : index % 3 ? 17 : 23;
  }
}

function moveCamera(x, z) {
  camera.position.set(x, 1.63, z);
}

function walkable(x, z, oldX, oldZ) {
  if (Math.abs(x) > HALF_WIDTH - 0.23 || z > -0.29 || z < -totalLength + 0.29) return false;
  const prop = sections.get(Math.floor(-z / LENGTH))?.prop;
  if (!prop) return true;
  const d = Math.hypot(x - prop.x, z - prop.z);
  return d >= 0.61 || d >= Math.hypot(oldX - prop.x, oldZ - prop.z);
}

// ─── controlli ───────────────────────────────────────────────────────────────
const stick = $("stick"), knob = stick.firstElementChild;
const ctl = { mx: 0, my: 0, enabled: false, keys: new Set() };
let yaw = 0, pitch = 0, mp = null, lp = null, mo = null, lo = null, tapStart = null, moveTap = null;
const R = 46;
canvas.addEventListener("pointerdown", (e) => {
  if (!ctl.enabled) return;
  if (e.clientX < innerWidth * 0.4 && mp === null && e.pointerType === "touch") {
    mp = e.pointerId; mo = { x: e.clientX, y: e.clientY }; moveTap = { dragged: false };
    stick.style.left = e.clientX + "px"; stick.style.top = e.clientY + "px"; stick.style.opacity = 1; knob.style.transform = "";
  } else if (lp === null) { lp = e.pointerId; lo = { x: e.clientX, y: e.clientY }; tapStart = { moved: 0 }; }
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  e.preventDefault();
}, { passive: false });
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId === mp) {
    let dx = e.clientX - mo.x, dy = e.clientY - mo.y; const d = Math.hypot(dx, dy);
    if (d > 10) moveTap.dragged = true;
    if (d > R) { dx = dx / d * R; dy = dy / d * R; }
    ctl.mx = dx / R; ctl.my = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerId === lp) {
    const dx = e.clientX - lo.x, dy = e.clientY - lo.y; lo = { x: e.clientX, y: e.clientY };
    yaw -= dx * 0.0048; pitch = Math.max(-0.7, Math.min(0.7, pitch - dy * 0.0048));
    tapStart.moved += Math.abs(dx) + Math.abs(dy);
  }
});
function endPtr(e) {
  if (e.pointerId === mp) {
    mp = null; ctl.mx = ctl.my = 0; stick.style.opacity = 0;
    if (!moveTap.dragged && e.type === "pointerup") onTap(e.clientX, e.clientY);
    moveTap = null;
  }
  if (e.pointerId === lp) {
    lp = null;
    if (tapStart && tapStart.moved < 10 && e.type === "pointerup") onTap(e.clientX, e.clientY);
  }
}
canvas.addEventListener("pointerup", endPtr); canvas.addEventListener("pointercancel", endPtr);
addEventListener("keydown", (e) => ctl.keys.add(e.code)); addEventListener("keyup", (e) => ctl.keys.delete(e.code));
addEventListener("blur", () => {
  ctl.keys.clear();
  mp = lp = null;
  ctl.mx = ctl.my = 0;
  stick.style.opacity = 0;
});

const ray = new THREE.Raycaster();
function onTap(x, y) {
  if (!ctl.enabled) return;
  ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  const visible = [...sections.values()].flatMap((section) => section.posters?.items.map(({ artwork }) => artwork) || []);
  const hit = ray.intersectObjects(visible, false)[0];
  if (hit && hit.distance < 9) openCard(hit.object.userData.film, hit.object.material.map);
}
// ─── scheda film ─────────────────────────────────────────────────────────────
function openCard(f, tex) {
  $("c-img").src = posterUrl(f.poster_path, "w342") || tex?.image?.toDataURL?.() || "";
  $("c-title").textContent = titleOf(f);
  const vote = f.vote ? `Il tuo voto ${f.vote}/10` : (f.vote_average ? `TMDb ${Number(f.vote_average).toFixed(1)}` : "");
  $("c-meta").textContent = [yearOf(f), extractDirector(f), vote].filter(Boolean).join(" · ");
  $("c-cast").textContent = Array.isArray(f.cast) && f.cast.length ? "Con " + f.cast.slice(0, 4).join(", ") : "";
  $("c-note").textContent = f.comment || "";
  $("card").hidden = false; ctl.enabled = false;
}
$("c-close").onclick = () => { $("card").hidden = true; ctl.enabled = true; };

// ─── loop ────────────────────────────────────────────────────────────────────
let last = performance.now(), postT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (ctl.enabled) {
    let x = ctl.mx, y = ctl.my; const k = ctl.keys;
    if (k.has("KeyW") || k.has("ArrowUp")) y -= 1; if (k.has("KeyS") || k.has("ArrowDown")) y += 1;
    if (k.has("KeyA")) x -= 1; if (k.has("KeyD")) x += 1;
    if (k.has("ArrowLeft")) yaw += 1.6 * dt; if (k.has("ArrowRight")) yaw -= 1.6 * dt;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    const run = k.has("ShiftLeft") || m > 0.92 ? 1.9 : 1;     // joystick a fondo (o Shift) = corsa
    const sp = 1.7 * run * dt, sy = Math.sin(yaw), cy = Math.cos(yaw);
    const { x: ox, z: oz } = camera.position;
    const dx = (x * cy + y * sy) * sp, dz = (-x * sy + y * cy) * sp;
    if ((dx || dz) && walkable(ox + dx, oz + dz, ox, oz)) moveCamera(ox + dx, oz + dz);
    else if (dx || dz) {
      if (dx && walkable(ox + dx, oz, ox, oz)) moveCamera(ox + dx, oz);
      if (dz && walkable(camera.position.x, oz + dz, camera.position.x, oz)) moveCamera(camera.position.x, oz + dz);
    }
    postT -= dt;
    if (postT < 0) { postT = 0.32; updateNearby(); }
  }
  camera.rotation.set(pitch, yaw, 0);
  updateLighting();
  renderer.render(scene, camera);
}

// ─── avvio ───────────────────────────────────────────────────────────────────
(async function boot() {
  if (!renderer) return;
  let db = { seen: [], watchlist: [] };
  try { db = (await Promise.race([loadDB(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))])) || db; } catch (e) { console.warn("loadDB", e); }
  films = q.has("demo")
    ? mix(demoFilms(280, ["Horror", "Mistero", "Crime", "Commedia", "Dramma", "Fantascienza", "Western", "Thriller"]), randomSequence(86))
    : libraryFilms(db);
  sectionCount = Math.max(1, Math.ceil(films.length / FILMS_PER_SECTION));
  totalLength = sectionCount * LENGTH;
  const genre = q.get("room");
  const requested = genre ? films.findIndex((film) => filmGenres(film).some((g) => g === genre || LABEL[g] === genre)) : -1;
  const initialSection = requested >= 0 ? Math.floor(requested / FILMS_PER_SECTION) : Math.min(1, Math.floor(sectionCount / 2));
  moveCamera(0, -(initialSection * LENGTH + (sectionCount > 1 ? 2.55 : 1.05)));
  yaw = 0.19;
  pitch = -0.015;
  updateNearby();
  if (q.has("debug")) window.__s = { films, sections, camera, scene, moveCamera, walkable, updateNearby, totalLength, setView: (y, p) => { yaw = y; pitch = p; } };
  $("intro-msg").textContent = films.length ? `${films.length} locandine` : "Aggiungi titoli a CineTracker per vedere le tue locandine.";
  $("intro").classList.remove("loading");
  $("go").hidden = false;
  $("go").onclick = () => {
    $("intro").remove();
    $("fade").style.opacity = 0;
    ctl.enabled = true;
  };
  requestAnimationFrame(frame);
})();
