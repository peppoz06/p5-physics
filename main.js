// main.js — Mobile-first 3D cube with spheres using Three.js and cannon-es
// Imports via CDN-friendly URLs. This file is written as a module.

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js';
import * as CANNON from 'https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js';

// Small utility for easing device input
function lerp(a, b, t){ return a + (b - a) * t; }

// ---- Global state ----
const params = {
  sphereCount: 10,
  sphereRadius: 0.08,
  cubeSize: 1.2,
};

let scene, renderer, camera, controls;
let world; // cannon world
let spheres = [];
let sphereBodies = [];
let cube;
let animationId;

// device orientation target gravity (smoothed)
let targetGravity = new CANNON.Vec3(0, -9.82, 0);
let smoothedGravity = new CANNON.Vec3(0, -9.82, 0);

init();

async function init(){
  // Renderer + scene
  const container = document.getElementById('canvas-container');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.05, 10);
  camera.position.set(0.0, 1.2, 2.2);

  // Lights
  const amb = new THREE.AmbientLight(0xffffff, 0.45);
  scene.add(amb);
  const dir = new THREE.DirectionalLight(0xffffff, 0.8);
  dir.position.set(1, 2, 1);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  dir.shadow.camera.near = 0.1;
  dir.shadow.camera.far = 10;
  scene.add(dir);

  // Pedestal
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.52, 0.18, 32),
    new THREE.MeshStandardMaterial({ color: 0xf3f4f6, metalness: 0.05, roughness: 0.45 })
  );
  pedestal.position.y = -0.6;
  pedestal.receiveShadow = true;
  scene.add(pedestal);

  // Frosted cube: create as a box with inner faces transparent and thin walls
  const cubeGeo = new THREE.BoxGeometry(params.cubeSize, params.cubeSize, params.cubeSize);
  const cubeMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.0,
    roughness: 0.25,
    transmission: 0.8, // glass
    transparent: true,
    opacity: 0.95,
    clearcoat: 0.05,
    reflectivity: 0.2,
    ior: 1.45,
  });
  cube = new THREE.Mesh(cubeGeo, cubeMat);
  cube.castShadow = false;
  cube.receiveShadow = false;
  cube.position.y = 0.15;
  scene.add(cube);

  // Thin visible edges using LineSegments
  const edges = new THREE.EdgesGeometry(cubeGeo);
  const edgeLines = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x0b1320, linewidth: 1, opacity: 0.15, transparent: true }));
  edgeLines.position.copy(cube.position);
  scene.add(edgeLines);

  // Camera controls fallback for desktop
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.2;
  controls.maxDistance = 4.0;
  controls.target.set(0, 0.15, 0);

  // --- Physics world ---
  world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.broadphase = new CANNON.NaiveBroadphase();
  world.solver.iterations = 10;

  // Build internal cube walls as static thin bodies (inside-out)
  const half = params.cubeSize / 2;
  const wallThickness = 0.02;
  const wallMaterial = new CANNON.Material('wall');
  const sphereMaterial = new CANNON.Material('sphere');

  const walls = [];
  // floor (inside)
  addWall(new CANNON.Vec3(0, -half, 0), new CANNON.Quaternion(), params.cubeSize, wallThickness, params.cubeSize);
  // ceiling
  addWall(new CANNON.Vec3(0, half, 0), new CANNON.Quaternion(), params.cubeSize, wallThickness, params.cubeSize);
  // left
  addWall(new CANNON.Vec3(-half, 0, 0), new CANNON.Quaternion().setFromEuler(0, 0, Math.PI/2), params.cubeSize, wallThickness, params.cubeSize);
  // right
  addWall(new CANNON.Vec3(half, 0, 0), new CANNON.Quaternion().setFromEuler(0, 0, -Math.PI/2), params.cubeSize, wallThickness, params.cubeSize);
  // front
  addWall(new CANNON.Vec3(0, 0, half), new CANNON.Quaternion().setFromEuler(Math.PI/2, 0, 0), params.cubeSize, wallThickness, params.cubeSize);
  // back
  addWall(new CANNON.Vec3(0, 0, -half), new CANNON.Quaternion().setFromEuler(-Math.PI/2, 0, 0), params.cubeSize, wallThickness, params.cubeSize);

  // Contact material between spheres and walls
  world.defaultContactMaterial = new CANNON.ContactMaterial(sphereMaterial, wallMaterial, { friction: 0.02, restitution: 0.6 });

  // Add some spheres
  for (let i = 0; i < params.sphereCount; i++) addSphere(i, sphereMaterial);

  // Resize handling
  window.addEventListener('resize', onResize);

  // Device controls
  setupMotionControls();

  // Start render loop
  lastTime = performance.now() / 1000;
  animate();

  // Helper: expose a button
  const btn = document.getElementById('enableMotion');
  btn.addEventListener('click', requestMotionPermissions);
}

function addWall(pos, quat, width, thickness, depth){
  const shape = new CANNON.Box(new CANNON.Vec3(width/2, thickness/2, depth/2));
  const body = new CANNON.Body({ mass: 0, shape, material: world.defaultContactMaterial ? world.defaultContactMaterial.materialB : undefined });
  body.position.copy(pos);
  body.quaternion.copy(quat);
  world.addBody(body);
}

function addSphere(i, material){
  const r = params.sphereRadius;
  const mass = 0.25;
  const body = new CANNON.Body({ mass, shape: new CANNON.Sphere(r), material });
  // place randomly inside cube, avoiding walls
  const margin = 0.15;
  body.position.set((Math.random()-0.5)*(params.cubeSize - margin), (Math.random()-0.5)*(params.cubeSize - margin), (Math.random()-0.5)*(params.cubeSize - margin));
  body.linearDamping = 0.02;
  body.angularDamping = 0.4;
  // restitution set via contact material
  world.addBody(body);

  // Three mesh
  const colorPalette = [0xffcbd5, 0xfff1c9, 0xd4f0ff, 0xe8d9ff, 0xe6ffe7, 0xffefe8];
  const mat = new THREE.MeshStandardMaterial({ color: colorPalette[i % colorPalette.length], roughness: 0.35, metalness: 0.02 });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), mat);
  mesh.castShadow = true;
  scene.add(mesh);

  spheres.push(mesh);
  sphereBodies.push(body);
}

function onResize(){
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

let lastTime = 0;
function animate(){
  animationId = requestAnimationFrame(animate);

  const now = performance.now() / 1000;
  let dt = Math.min(1/30, now - lastTime);
  lastTime = now;

  // Smooth gravity towards target
  smoothedGravity.x = lerp(smoothedGravity.x, targetGravity.x, 0.08);
  smoothedGravity.y = lerp(smoothedGravity.y, targetGravity.y, 0.08);
  smoothedGravity.z = lerp(smoothedGravity.z, targetGravity.z, 0.08);
  world.gravity.copy(smoothedGravity);

  world.step(1/60, dt, 4);

  // Sync visuals
  for (let i = 0; i < sphereBodies.length; i++){
    const b = sphereBodies[i];
    const m = spheres[i];
    m.position.copy(b.position);
    m.quaternion.copy(b.quaternion);
  }

  // subtle cube rotation to follow camera controls / device tilt
  // We don't move the physics cube geometry; only rotate the visual container
  // to match device tilt — physics gravity is driven separately.

  controls.update();
  renderer.render(scene, camera);
}

// Motion handling: device orientation -> gravity vector
function setupMotionControls(){
  let lastAlpha = 0, lastBeta = 0, lastGamma = 0;
  let available = false;

  function handleOrientation(e){
    available = true;
    // Use gamma (left-right) and beta (front-back)
    const beta = e.beta || 0;   // -180 .. 180  (x)
    const gamma = e.gamma || 0; // -90 .. 90   (y)
    // Convert degrees to a gravity vector in world coords
    const deg2rad = Math.PI/180;
    const x = Math.sin(gamma * deg2rad);
    const y = -Math.sin(beta * deg2rad);
    // Build target gravity scaled to Earth g
    targetGravity.set(x * 9.82, y * 9.82, 0);
  }

  function handleMotion(e){
    // optionally use accelerationIncludingGravity on shakes
    if (!e) return;
    const ag = e.accelerationIncludingGravity;
    if (!ag) return;
    // small impulse when shaking
    const mag = Math.sqrt((ag.x||0)**2 + (ag.y||0)**2 + (ag.z||0)**2);
    if (mag > 20){
      // add a small jitter to gravity target to simulate strong shake
      targetGravity.x += (Math.random()-0.5) * 6;
      targetGravity.y += (Math.random()-0.5) * 6;
    }
  }

  window.addEventListener('deviceorientation', handleOrientation, true);
  window.addEventListener('devicemotion', handleMotion, true);

  // Desktop fallback: pointer tilt
  let isPointerDown = false;
  let px = 0, py = 0;
  window.addEventListener('pointerdown', (e) => { isPointerDown = true; px = e.clientX; py = e.clientY; });
  window.addEventListener('pointerup', () => { isPointerDown = false; });
  window.addEventListener('pointermove', (e) => {
    if (!isPointerDown) return;
    const dx = (e.clientX - px) / window.innerWidth;
    const dy = (e.clientY - py) / window.innerHeight;
    targetGravity.set(dx * 20, -dy * 20 - 9.82, 0);
  });

  // Keyboard tuning
  window.addEventListener('keydown', (e) =>{
    if (e.key === 'ArrowLeft') targetGravity.x -= 2;
    if (e.key === 'ArrowRight') targetGravity.x += 2;
    if (e.key === 'ArrowUp') targetGravity.y += 2;
    if (e.key === 'ArrowDown') targetGravity.y -= 2;
  });
}

// Request permissions for iOS 13+
function requestMotionPermissions(){
  const btn = document.getElementById('enableMotion');
  if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'){
    DeviceMotionEvent.requestPermission().then(state => {
      if (state === 'granted') btn.style.display = 'none';
    }).catch(console.error);
  }
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function'){
    DeviceOrientationEvent.requestPermission().then(state => {
      if (state === 'granted') btn.style.display = 'none';
    }).catch(console.error);
  }
}

// Clean up when leaving page
window.addEventListener('beforeunload', ()=>{ cancelAnimationFrame(animationId); });
