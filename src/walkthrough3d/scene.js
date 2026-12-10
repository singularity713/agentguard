import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const STOP_T = [0.0, 0.25, 0.50, 0.75, 1.0];
const STOP_FOV_DESKTOP = [36, 38, 32, 36, 42];

/**
 * Create the Volumetric X-Ray Stratigraphy 3D scene controller.
 * Strictly isolated presentation layer with full WebGL resource disposal.
 */
export function createWalkthroughScene({ canvas, fallbackEl, tickZ, tickBloom }) {
  const sceneState = {
    scrollProgress: 0,
    targetProgress: 0,
    activeStop: 0,
    bladeX: 0,
    verdict: 'block', // 'safe' | 'caution' | 'block'
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    bloomEnabled: true,
    pointerX: 0,
    pointerY: 0,
    isMobile: window.innerWidth < 768,
  };

  let renderer = null;
  let scene = null;
  let camera = null;
  let composer = null;
  let bloomPass = null;
  let envRenderTarget = null;
  let webglReady = false;
  let rafId = null;
  let disposed = false;
  let paused = document.hidden;
  let slowFrameStreak = 0;

  const animRefs = {
    gateGroup: null,
    heroPageGroup: null,
    scanSheet: null,
    scanSheetUniforms: null,
    ghostLayers: [],
    orbitNodes: null,
    orbitMeta: [],
    cageGroup: null,
    tendrils: [],
    bladeGroup: null,
    thermalUniforms: [],
    strataGroups: [],
    depthBeams: [],
    leaderAnchors: [],
    contourRings: [],
    reticleCrosshairs: [],
    coreMesh: null,
    coreLight: null,
    specks: null,
  };

  function createScanSheetShader() {
    const uniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#E11D2E').multiplyScalar(1.9) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uColor;
        void main() {
          float edgeX = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
          float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
          float border = (1.0 - edgeX * edgeY);

          float scanlines = 0.72 + 0.28 * sin(vUv.y * 140.0 - uTime * 8.0);
          float sweepBand = exp(-pow((vUv.y - fract(uTime * 0.45)) * 9.0, 2.0)) * 0.45;

          float alpha = (0.14 * scanlines + sweepBand + border * 0.78);
          vec3 col = uColor * (0.65 + border * 1.1 + sweepBand);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
        }
      `,
    });
    return { mat, uniforms };
  }

  function createStratumGlassShader({ fillHex, edgeHex, opacity, isThreat, clipSide }) {
    const uniforms = {
      uBladeX: { value: 0 },
      uTime: { value: 0 },
      uFill: { value: new THREE.Color(fillHex) },
      uEdge: { value: new THREE.Color(edgeHex).multiplyScalar(isThreat ? 1.75 : 1.05) },
      uSeamColor: { value: new THREE.Color('#E11D2E').multiplyScalar(2.3) },
      uOpacity: { value: opacity },
      uClipSide: { value: clipSide },
      uIsThreat: { value: isThreat ? 1.0 : 0.0 },
    };
    animRefs.thermalUniforms.push(uniforms);

    return new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        uniform float uBladeX;
        uniform float uTime;
        uniform vec3 uFill;
        uniform vec3 uEdge;
        uniform vec3 uSeamColor;
        uniform float uOpacity;
        uniform float uClipSide;
        uniform float uIsThreat;

        void main() {
          float signedDist = (vWorldPos.x - uBladeX) * uClipSide;
          if (signedDist < 0.0) discard;

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - abs(dot(viewDir, vWorldNormal)), 2.2);

          float bx = step(vUv.x, 0.012) + step(0.988, vUv.x);
          float by = step(vUv.y, 0.018) + step(0.982, vUv.y);
          float frame = clamp(bx + by, 0.0, 1.0);

          float scan = 0.9 + 0.1 * sin(vUv.y * 120.0 + uTime * 3.0);
          float microGrid = (step(0.96, fract(vUv.x * 16.0)) + step(0.96, fract(vUv.y * 10.0))) * 0.08;

          float seam = exp(-signedDist * 26.0);
          float seamCore = exp(-signedDist * 75.0);

          vec3 baseCol = uFill * scan + uEdge * (fresnel * 0.45 + microGrid * (0.4 + 0.6 * uIsThreat));
          baseCol = mix(baseCol, uEdge, frame * 0.92);
          baseCol += uSeamColor * (seam * 0.85 + seamCore * 0.95);

          float alpha = clamp(uOpacity + frame * 0.58 + fresnel * 0.22 + seam * 0.78, 0.0, 0.96);
          gl_FragColor = vec4(baseCol, alpha);
        }
      `,
    });
  }

  function createClippedSlabShader({ colorHex, emissiveBoost, clipSide }) {
    const uniforms = {
      uBladeX: { value: 0 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex).multiplyScalar(emissiveBoost) },
      uSeamColor: { value: new THREE.Color('#E11D2E').multiplyScalar(2.4) },
      uClipSide: { value: clipSide },
      uPulse: { value: emissiveBoost > 1.2 ? 1.0 : 0.0 },
    };
    animRefs.thermalUniforms.push(uniforms);

    return new THREE.ShaderMaterial({
      uniforms,
      transparent: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        uniform float uBladeX;
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uSeamColor;
        uniform float uClipSide;
        uniform float uPulse;
        void main() {
          float signedDist = (vWorldPos.x - uBladeX) * uClipSide;
          if (signedDist < 0.0) discard;
          float seam = exp(-signedDist * 32.0);
          float pulse = 1.0 + uPulse * (0.14 * sin(uTime * 4.8));
          vec3 col = uColor * pulse + uSeamColor * seam * 0.9;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  function handleContextLost(e) {
    e.preventDefault();
    webglReady = false;
    if (fallbackEl) fallbackEl.classList.add('active');
  }

  try {
    if (!canvas) throw new Error('Missing #xray-canvas');
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    const initW = canvas.clientWidth || window.innerWidth;
    const initH = canvas.clientHeight || window.innerHeight;
    const maxDpr = sceneState.isMobile ? 1.5 : 1.75;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(initW, initH, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#09090B');
    scene.fog = new THREE.FogExp2('#09090B', 0.02);

    camera = new THREE.PerspectiveCamera(
      sceneState.isMobile ? 50 : 36,
      initW / initH,
      0.1,
      150
    );

    // Procedural Neutral Cool-White Studio Reflections (PMREMGenerator — ZERO blue/cyan tint)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#060608');

    const whiteSoftbox = new THREE.MeshBasicMaterial({ color: '#F4F4F5' });
    const greyRimStrip = new THREE.MeshBasicMaterial({ color: '#A1A1AA' });
    const stripGeo1 = new THREE.PlaneGeometry(18, 2.0);
    const stripGeo2 = new THREE.PlaneGeometry(18, 1.5);
    const stripGeo3 = new THREE.PlaneGeometry(22, 1.4);

    const stripTop1 = new THREE.Mesh(stripGeo1, whiteSoftbox);
    stripTop1.position.set(0, 10, -4);
    stripTop1.rotation.x = Math.PI / 2;
    envScene.add(stripTop1);

    const stripTop2 = new THREE.Mesh(stripGeo2, whiteSoftbox);
    stripTop2.position.set(0, 10, 8);
    stripTop2.rotation.x = Math.PI / 2;
    envScene.add(stripTop2);

    const stripSide = new THREE.Mesh(stripGeo3, greyRimStrip);
    stripSide.position.set(-10, 2, 0);
    stripSide.rotation.y = Math.PI / 2;
    envScene.add(stripSide);

    envRenderTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRenderTarget.texture;
    stripGeo1.dispose();
    stripGeo2.dispose();
    stripGeo3.dispose();
    whiteSoftbox.dispose();
    greyRimStrip.dispose();
    pmrem.dispose();

    // Studio Back-Rim + Key Lighting
    scene.add(new THREE.HemisphereLight('#D4D4D8', '#09090B', 0.35));

    const backRim = new THREE.DirectionalLight('#F4F4F5', 1.65);
    backRim.position.set(0, 7, -64);
    scene.add(backRim);

    const frontKey = new THREE.DirectionalLight('#E4E4E7', 0.95);
    frontKey.position.set(8, 10, 14);
    scene.add(frontKey);

    const sideFill = new THREE.DirectionalLight('#71717A', 0.5);
    sideFill.position.set(-10, -4, -22);
    scene.add(sideFill);

    // Selective Optical Bloom Pipeline
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        sceneState.isMobile ? 0.42 : 0.56,
        0.42,
        0.76
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch (postErr) {
      console.warn('Post-processing fallback to direct render:', postErr);
      sceneState.bloomEnabled = false;
      if (tickBloom) tickBloom.textContent = 'OFF';
    }

    webglReady = true;
  } catch (err) {
    console.warn('WebGL unavailable:', err);
    if (fallbackEl) fallbackEl.classList.add('active');
  }

  if (webglReady) {
    const hdrRedMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#E11D2E').multiplyScalar(1.85),
      toneMapped: false,
    });

    const machinedGraphiteMat = new THREE.MeshStandardMaterial({
      color: '#27272A',
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.35,
    });

    /* --- Ambient Floating Calibration Dust & Depth Grid Specks --- */
    const speckCount = 220;
    const speckGeo = new THREE.BoxGeometry(0.026, 0.026, 0.026);
    const speckMat = new THREE.MeshBasicMaterial({ color: '#52525B' });
    const specks = new THREE.InstancedMesh(speckGeo, speckMat, speckCount);
    const sDummy = new THREE.Object3D();
    let seed = 1337;
    for (let i = 0; i < speckCount; i++) {
      seed = (seed * 16807) % 2147483647;
      const rx = ((seed % 1000) / 1000 - 0.5) * 26;
      seed = (seed * 16807) % 2147483647;
      const ry = ((seed % 1000) / 1000 - 0.5) * 14;
      seed = (seed * 16807) % 2147483647;
      const rz = 9 - ((seed % 1000) / 1000) * 70;
      sDummy.position.set(rx, ry, rz);
      sDummy.updateMatrix();
      specks.setMatrixAt(i, sDummy.matrix);
    }
    specks.instanceMatrix.needsUpdate = true;
    scene.add(specks);
    animRefs.specks = specks;

    /* =======================================================================
       STOP 01 — THE FRONT DOOR (z = 0)
       ======================================================================= */
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, 0);
    scene.add(gateGroup);
    animRefs.gateGroup = gateGroup;

    const outerReticle = new THREE.Mesh(
      new THREE.TorusGeometry(2.58, 0.024, 16, 108),
      machinedGraphiteMat
    );
    gateGroup.add(outerReticle);

    const innerReticle = new THREE.Mesh(
      new THREE.TorusGeometry(2.16, 0.014, 12, 84),
      new THREE.MeshBasicMaterial({ color: '#3F3F46' })
    );
    gateGroup.add(innerReticle);

    const tickCount = 48;
    const tickInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.11, 0.018, 0.018),
      new THREE.MeshBasicMaterial({ color: '#71717A' }),
      tickCount
    );
    const tDummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      const r = 2.74;
      tDummy.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      tDummy.rotation.set(0, 0, a);
      tDummy.scale.set(i % 4 === 0 ? 1.7 : 0.85, 1, 1);
      tDummy.updateMatrix();
      tickInst.setMatrixAt(i, tDummy.matrix);
    }
    tickInst.instanceMatrix.needsUpdate = true;
    gateGroup.add(tickInst);

    const heroPageGroup = new THREE.Group();
    heroPageGroup.rotation.y = 1.15;
    gateGroup.add(heroPageGroup);
    animRefs.heroPageGroup = heroPageGroup;

    const mainPlaneGeo = new THREE.BoxGeometry(2.1, 2.8, 0.035);
    const mainPlane = new THREE.Mesh(
      mainPlaneGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#18181B',
        roughness: 0.22,
        metalness: 0.65,
        clearcoat: 0.8,
        envMapIntensity: 1.4,
      })
    );
    const mainPlaneEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(mainPlaneGeo),
      new THREE.LineBasicMaterial({ color: '#F4F4F5', transparent: true, opacity: 0.9 })
    );
    heroPageGroup.add(mainPlane, mainPlaneEdge);

    for (let g = 1; g <= 4; g++) {
      const isThreat = g === 4 || g === 2;
      const zLayer = -g * 0.17;
      const ghostGeo = new THREE.PlaneGeometry(1.98, 2.64);
      const edgeMat = new THREE.LineBasicMaterial({
        color: isThreat ? '#E11D2E' : '#71717A',
        transparent: true,
        opacity: 0.28,
      });
      const fillMat = new THREE.MeshBasicMaterial({
        color: isThreat ? '#E11D2E' : '#27272A',
        transparent: true,
        opacity: 0.04,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ghostMesh = new THREE.Mesh(ghostGeo, fillMat);
      const ghostEdge = new THREE.LineSegments(new THREE.EdgesGeometry(ghostGeo), edgeMat);
      ghostMesh.add(ghostEdge);
      ghostMesh.position.z = zLayer;
      heroPageGroup.add(ghostMesh);
      animRefs.ghostLayers.push({ z: zLayer, edgeMat, fillMat, isThreat });
    }

    const scanShader = createScanSheetShader();
    const scanSheet = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 3.35), scanShader.mat);
    heroPageGroup.add(scanSheet);
    animRefs.scanSheet = scanSheet;
    animRefs.scanSheetUniforms = scanShader.uniforms;

    const orbitCount = 18;
    const orbitGeo = new THREE.OctahedronGeometry(0.068, 0);
    const orbitMat = new THREE.MeshStandardMaterial({
      color: '#D4D4D8',
      roughness: 0.25,
      metalness: 0.9,
    });
    const orbitNodes = new THREE.InstancedMesh(orbitGeo, orbitMat, orbitCount);
    for (let i = 0; i < orbitCount; i++) {
      animRefs.orbitMeta.push({
        angle: (i / orbitCount) * Math.PI * 2,
        radius: 2.34 + (i % 3) * 0.14,
        speed: 0.34 + (i % 4) * 0.06,
        zOff: ((i % 5) - 2) * 0.2,
      });
    }
    gateGroup.add(orbitNodes);
    animRefs.orbitNodes = orbitNodes;

    /* =======================================================================
       STOP 02 — LOCKED PREVIEW CAGE (z = -16)
       ======================================================================= */
    const cageGroup = new THREE.Group();
    cageGroup.position.set(0, 0, -16);
    scene.add(cageGroup);
    animRefs.cageGroup = cageGroup;

    const geoRadius = 2.38;
    const icosaGeo = new THREE.IcosahedronGeometry(geoRadius, 1);
    const crystalShell = new THREE.Mesh(
      icosaGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#121215',
        transparent: true,
        opacity: 0.24,
        roughness: 0.08,
        metalness: 0.2,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        reflectivity: 0.95,
        envMapIntensity: 1.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const crystalWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(icosaGeo),
      new THREE.LineBasicMaterial({ color: '#D4D4D8', transparent: true, opacity: 0.48 })
    );
    cageGroup.add(crystalShell, crystalWire);

    const cagedPageGeo = new THREE.BoxGeometry(0.96, 1.38, 0.09);
    const cagedPage = new THREE.Mesh(cagedPageGeo, machinedGraphiteMat);
    const cagedEdgeGeo = new THREE.BoxGeometry(0.98, 1.4, 0.11);
    const cagedEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(cagedEdgeGeo),
      new THREE.LineBasicMaterial({ color: '#F4F4F5', transparent: true, opacity: 0.85 })
    );
    cagedEdgeGeo.dispose();
    cageGroup.add(cagedPage, cagedEdge);

    const tendrilDirs = [
      new THREE.Vector3(0.9, 0.4, 0.3),
      new THREE.Vector3(-0.85, 0.45, -0.2),
      new THREE.Vector3(0.3, -0.9, 0.35),
      new THREE.Vector3(-0.4, -0.75, -0.5),
      new THREE.Vector3(0.7, -0.2, -0.68),
      new THREE.Vector3(-0.65, 0.25, 0.7),
    ];
    tendrilDirs.forEach((d, idx) => {
      d.normalize();
      const len = 1.92;
      const tGeo = new THREE.CylinderGeometry(0.017, 0.017, len, 6);
      tGeo.translate(0, len * 0.5, 0);
      tGeo.rotateX(Math.PI / 2);
      const tMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#E11D2E').multiplyScalar(1.8),
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(tGeo, tMat);
      mesh.lookAt(d);
      cageGroup.add(mesh);

      const flareMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#E11D2E').multiplyScalar(2.0),
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const flareRing = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.14, 24), flareMat);
      flareRing.position.copy(d).multiplyScalar(len);
      flareRing.lookAt(d.clone().multiplyScalar(len + 1));
      cageGroup.add(flareRing);

      animRefs.tendrils.push({ mesh, mat: tMat, flareRing, flareMat, phase: idx * 0.88 });
    });

    /* =======================================================================
       STOP 03 — WHAT'S HIDDEN (z = -32): 6 HIDDEN LAYERS ACCORDION
       ======================================================================= */
    const splitGroup = new THREE.Group();
    splitGroup.position.set(0, 0, -32);
    scene.add(splitGroup);

    const humanGlassMat = createStratumGlassShader({
      fillHex: '#18181B',
      edgeHex: '#F4F4F5',
      opacity: 0.92,
      isThreat: false,
      clipSide: -1.0,
    });
    const humanPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.65), humanGlassMat);
    humanPlane.position.z = 0.02;
    splitGroup.add(humanPlane);

    const humanHeadMat = createClippedSlabShader({ colorHex: '#F4F4F5', emissiveBoost: 1.0, clipSide: -1.0 });
    const humanCopyMat = createClippedSlabShader({ colorHex: '#A1A1AA', emissiveBoost: 0.92, clipSide: -1.0 });

    const visibleRows = [
      { x: -0.7, y: 0.88, w: 2.5, h: 0.2, mat: humanHeadMat },
      { x: -0.2, y: 0.50, w: 3.5, h: 0.1, mat: humanCopyMat },
      { x: -0.4, y: 0.28, w: 3.1, h: 0.1, mat: humanCopyMat },
      { x: -0.3, y: 0.06, w: 3.3, h: 0.1, mat: humanCopyMat },
      { x: -0.9, y: -0.34, w: 2.0, h: 0.16, mat: humanHeadMat },
      { x: -0.25, y: -0.64, w: 3.4, h: 0.1, mat: humanCopyMat },
      { x: -0.55, y: -0.86, w: 2.8, h: 0.1, mat: humanCopyMat },
    ];
    visibleRows.forEach(r => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h, 0.03), r.mat);
      bar.position.set(r.x, r.y, 0.05);
      splitGroup.add(bar);
    });

    const strataSpecs = [
      { name: 'Page', z: 0.0, fill: '#27272A', edge: '#E4E4E7', op: 0.24, threat: false },
      { name: 'Invisible', z: -0.38, fill: '#18181B', edge: '#E11D2E', op: 0.36, threat: true, pinId: 'pin-opacity', px: 0.95, py: 0.72 },
      { name: 'Notes', z: -0.76, fill: '#121215', edge: '#71717A', op: 0.30, threat: false },
      { name: 'Data Tags', z: -1.14, fill: '#18181B', edge: '#E11D2E', op: 0.38, threat: true, pinId: 'pin-jsonld', px: 0.65, py: -0.05 },
      { name: 'Labels', z: -1.52, fill: '#121215', edge: '#52525B', op: 0.26, threat: false },
      { name: 'Tricks', z: -1.90, fill: '#450A0A', edge: '#E11D2E', op: 0.50, threat: true, pinId: 'pin-prompt', px: 1.15, py: -0.78 },
    ];

    strataSpecs.forEach(st => {
      const layerGroup = new THREE.Group();
      layerGroup.position.set(0, 0, st.z);

      const glassMat = createStratumGlassShader({
        fillHex: st.fill,
        edgeHex: st.edge,
        opacity: st.op,
        isThreat: st.threat,
        clipSide: 1.0,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.65), glassMat);
      layerGroup.add(plane);

      const slabMat = createClippedSlabShader({
        colorHex: st.threat ? '#E11D2E' : '#3F3F46',
        emissiveBoost: st.threat ? 1.85 : 0.95,
        clipSide: 1.0,
      });
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(st.threat ? 1.9 : 2.6, 0.22, 0.045),
        slabMat
      );
      slab.position.set(st.px || 0.45, st.py || 0.25, 0.025);
      layerGroup.add(slab);

      splitGroup.add(layerGroup);
      animRefs.strataGroups.push({ group: layerGroup, targetZ: st.z });

      if (st.pinId) {
        const pinEl = document.getElementById(st.pinId);
        if (pinEl) {
          animRefs.leaderAnchors.push({
            el: pinEl,
            localX: st.px,
            worldPos: new THREE.Vector3(st.px, st.py, -32 + st.z),
          });
        }
      }
    });

    const cornerCoords = [[2.2, 1.325], [2.2, -1.325]];
    cornerCoords.forEach(([cx, cy]) => {
      const beamGeo = new THREE.CylinderGeometry(0.006, 0.006, 1.9, 6);
      beamGeo.rotateX(Math.PI / 2);
      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({ color: '#52525B', transparent: true, opacity: 0.5 })
      );
      beam.position.set(cx, cy, -0.95);
      splitGroup.add(beam);
      animRefs.depthBeams.push(beam);
    });

    const bladeGroup = new THREE.Group();
    bladeGroup.position.set(0, 0, -0.95);

    const bladeSheet = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 3.1),
      new THREE.MeshBasicMaterial({
        color: '#E11D2E',
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    bladeSheet.rotation.y = Math.PI / 2;
    bladeGroup.add(bladeSheet);

    const bladeFrontEdge = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 3.12, 0.032),
      hdrRedMat
    );
    bladeFrontEdge.position.set(0, 0, 1.22);
    bladeGroup.add(bladeFrontEdge);

    const caliperGeo = new THREE.BoxGeometry(0.18, 0.09, 2.5);
    const calTop = new THREE.Mesh(caliperGeo, machinedGraphiteMat);
    calTop.position.set(0, 1.58, 0);
    const calBot = new THREE.Mesh(caliperGeo, machinedGraphiteMat);
    calBot.position.set(0, -1.58, 0);
    bladeGroup.add(calTop, calBot);

    splitGroup.add(bladeGroup);
    animRefs.bladeGroup = bladeGroup;

    /* =======================================================================
       STOP 04 — SAFETY SCORE RETICLE (z = -48)
       ======================================================================= */
    const verdictGroup = new THREE.Group();
    verdictGroup.position.set(0, 0, -48);
    scene.add(verdictGroup);

    const contourRadii = [2.48, 2.04, 1.62, 1.24, 0.88];
    contourRadii.forEach((rad, idx) => {
      const cMat = new THREE.MeshStandardMaterial({
        color: idx >= 2 ? '#E11D2E' : '#52525B',
        emissive: idx >= 2 ? '#E11D2E' : '#000000',
        emissiveIntensity: idx >= 2 ? 1.25 : 0.0,
        roughness: 0.3,
        metalness: 0.85,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.025, 14, 96), cMat);
      ring.position.z = (idx - 2) * 0.14;
      verdictGroup.add(ring);
      animRefs.contourRings.push({ mesh: ring, mat: cMat, idx });
    });

    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.rotation.z = angle;

      const tickMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#E11D2E').multiplyScalar(1.7),
        toneMapped: false,
      });
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.042, 0.042), tickMat);
      tick.position.set(1.35, 0, 0.18);
      pivot.add(tick);

      verdictGroup.add(pivot);
      animRefs.reticleCrosshairs.push({ tick, mat: tickMat });
    }

    const coreMat = new THREE.MeshStandardMaterial({
      color: '#18181B',
      emissive: '#E11D2E',
      emissiveIntensity: 2.1,
      roughness: 0.22,
      metalness: 0.88,
      toneMapped: false,
    });
    const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), coreMat);
    verdictGroup.add(coreMesh);
    animRefs.coreMesh = coreMesh;

    const coreLight = new THREE.PointLight('#E11D2E', 5.2, 18);
    coreLight.position.set(0, 0, -46.8);
    scene.add(coreLight);
    animRefs.coreLight = coreLight;
  }

  /* =========================================================================
     CAMERA SPLINE CHOREOGRAPHY
     ========================================================================= */
  const cameraPosCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.45, 0.65, 6.45),
    new THREE.Vector3(-1.98, 0.88, -10.3),
    new THREE.Vector3(-3.45, 1.38, -24.6),
    new THREE.Vector3(0.25, 0.35, -40.1),
    new THREE.Vector3(0.0, -0.55, -42.5),
  ]);

  const cameraTargetCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(0.0, 0.0, -16.0),
    new THREE.Vector3(0.25, 0.0, -32.7),
    new THREE.Vector3(0.0, 0.0, -48.0),
    new THREE.Vector3(0.0, 0.78, -49.6),
  ]);

  const camPos = new THREE.Vector3(2.45, 0.65, 6.45);
  const camTarget = new THREE.Vector3(0.0, 0.0, 0.0);
  let currentFov = sceneState.isMobile ? 50 : 36;

  const clock = new THREE.Clock();
  const tmpPos = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpProj = new THREE.Vector3();
  const orbitDummy = new THREE.Object3D();
  const hotRed = new THREE.Color('#E11D2E').multiplyScalar(1.8);
  const brittleGrey = new THREE.Color('#3F3F46');

  function onVisibilityChange() {
    paused = document.hidden;
    if (!paused) {
      clock.getDelta();
    }
  }

  function onResize() {
    sceneState.isMobile = window.innerWidth < 768;
    if (!webglReady || !renderer || !camera) return;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, sceneState.isMobile ? 1.5 : 1.75));
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h);
  }

  function onPointerMove(e) {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    sceneState.pointerX = ((e.clientX - rect.left) / w) * 2 - 1;
    sceneState.pointerY = ((e.clientY - rect.top) / h) * 2 - 1;
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  function animate() {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    if (paused || !webglReady) return;

    const rawDelta = clock.getDelta();
    const delta = Math.min(rawDelta, 0.05);
    const elapsed = clock.getElapsedTime();

    if (sceneState.bloomEnabled && rawDelta > 0.036) {
      slowFrameStreak++;
      if (slowFrameStreak > 45) {
        sceneState.bloomEnabled = false;
        if (tickBloom) tickBloom.textContent = 'LOW';
      }
    } else {
      slowFrameStreak = Math.max(0, slowFrameStreak - 1);
    }

    if (!sceneState.reducedMotion) {
      if (animRefs.scanSheetUniforms) animRefs.scanSheetUniforms.uTime.value = elapsed;
      animRefs.thermalUniforms.forEach(u => { u.uTime.value = elapsed; });
    }

    const desiredT = sceneState.reducedMotion ? STOP_T[sceneState.activeStop] : sceneState.targetProgress;
    sceneState.scrollProgress = sceneState.reducedMotion
      ? desiredT
      : THREE.MathUtils.damp(sceneState.scrollProgress, desiredT, 5.8, delta);

    cameraPosCurve.getPointAt(sceneState.scrollProgress, tmpPos);
    cameraTargetCurve.getPointAt(sceneState.scrollProgress, tmpTarget);

    if (sceneState.isMobile) {
      tmpTarget.y -= 0.4;
    }

    if (!sceneState.reducedMotion && !sceneState.isMobile) {
      tmpPos.x += sceneState.pointerX * 0.34;
      tmpPos.y -= sceneState.pointerY * 0.18;
    }

    if (sceneState.reducedMotion) {
      camPos.copy(tmpPos);
      camTarget.copy(tmpTarget);
    } else {
      camPos.x = THREE.MathUtils.damp(camPos.x, tmpPos.x, 6.4, delta);
      camPos.y = THREE.MathUtils.damp(camPos.y, tmpPos.y, 6.4, delta);
      camPos.z = THREE.MathUtils.damp(camPos.z, tmpPos.z, 6.4, delta);
      camTarget.x = THREE.MathUtils.damp(camTarget.x, tmpTarget.x, 6.4, delta);
      camTarget.y = THREE.MathUtils.damp(camTarget.y, tmpTarget.y, 6.4, delta);
      camTarget.z = THREE.MathUtils.damp(camTarget.z, tmpTarget.z, 6.4, delta);
    }

    camera.position.copy(camPos);
    camera.lookAt(camTarget);

    const targetFov = sceneState.isMobile ? 50 : STOP_FOV_DESKTOP[sceneState.activeStop];
    currentFov = sceneState.reducedMotion ? targetFov : THREE.MathUtils.damp(currentFov, targetFov, 5, delta);
    if (Math.abs(camera.fov - currentFov) > 0.02) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    if (tickZ) tickZ.textContent = `${camera.position.z >= 0 ? '+' : ''}${camera.position.z.toFixed(1)}`;

    if (animRefs.scanSheet && !sceneState.reducedMotion) {
      const sheetZ = Math.sin(elapsed * 1.45) * 0.82;
      animRefs.scanSheet.position.z = sheetZ;

      if (animRefs.heroPageGroup) {
        animRefs.heroPageGroup.position.y = Math.sin(elapsed * 0.9) * 0.06;
      }

      animRefs.ghostLayers.forEach(gl => {
        const proximity = Math.exp(-Math.pow((sheetZ - gl.z) * 5.2, 2));
        gl.edgeMat.opacity = (gl.isThreat ? 0.35 : 0.2) + proximity * 0.65;
        gl.fillMat.opacity = 0.03 + proximity * (gl.isThreat ? 0.24 : 0.1);
      });
    }

    if (animRefs.orbitNodes && !sceneState.reducedMotion) {
      animRefs.orbitMeta.forEach((o, i) => {
        const a = o.angle + elapsed * o.speed;
        orbitDummy.position.set(Math.cos(a) * o.radius, Math.sin(a) * o.radius, o.zOff);
        orbitDummy.rotation.set(elapsed * 0.85, a, 0);
        orbitDummy.updateMatrix();
        animRefs.orbitNodes.setMatrixAt(i, orbitDummy.matrix);
      });
      animRefs.orbitNodes.instanceMatrix.needsUpdate = true;
    }

    if (animRefs.cageGroup && !sceneState.reducedMotion) {
      animRefs.cageGroup.rotation.y += delta * 0.15;
      animRefs.cageGroup.rotation.x = Math.sin(elapsed * 0.35) * 0.08;

      animRefs.tendrils.forEach(t => {
        const cyc = (elapsed * 0.72 + t.phase) % 1.0;
        const ext = Math.min(1.0, cyc * 2.25);
        t.mesh.scale.set(1, 1, ext);

        const impactWindow = Math.exp(-Math.pow((cyc - 0.45) * 14.0, 2));
        t.flareMat.opacity = impactWindow * 0.9;
        t.flareRing.scale.setScalar(0.6 + impactWindow * 1.4);

        const frozen = cyc > 0.46 ? Math.min(1.0, (cyc - 0.46) * 2.8) : 0;
        t.mat.color.copy(hotRed).lerp(brittleGrey, frozen);
      });
    }

    const accordionFactor = sceneState.activeStop === 2 ? 1.0 : 0.34;
    animRefs.strataGroups.forEach(st => {
      const desiredZ = st.targetZ * accordionFactor;
      st.group.position.z = sceneState.reducedMotion
        ? desiredZ
        : THREE.MathUtils.damp(st.group.position.z, desiredZ, 5.5, delta);
    });

    const showLeaders = sceneState.activeStop === 2;
    animRefs.leaderAnchors.forEach(a => {
      const uncovered = showLeaders && a.localX > sceneState.bladeX + 0.1;
      if (!uncovered) {
        a.el.classList.remove('visible');
        return;
      }
      tmpProj.copy(a.worldPos).project(camera);
      if (tmpProj.z > 1) {
        a.el.classList.remove('visible');
        return;
      }
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      const sx = (tmpProj.x * 0.5 + 0.5) * cw;
      const sy = (-tmpProj.y * 0.5 + 0.5) * ch;
      a.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      a.el.classList.add('visible');
    });

    if (animRefs.coreMesh) {
      if (!sceneState.reducedMotion) {
        if (sceneState.verdict === 'safe') {
          animRefs.contourRings.forEach((r, i) => {
            r.mesh.rotation.z += delta * (i % 2 === 0 ? 0.34 : -0.24);
          });
          animRefs.coreMesh.rotation.y += delta * 0.55;
          animRefs.coreMesh.scale.setScalar(1.0);
        } else if (sceneState.verdict === 'caution') {
          const step = Math.floor(elapsed) * 0.32;
          animRefs.contourRings.forEach((r, i) => {
            r.mesh.rotation.z = THREE.MathUtils.damp(
              r.mesh.rotation.z,
              i % 2 === 0 ? step : -step,
              9,
              delta
            );
          });
          animRefs.coreMesh.rotation.y += delta * 0.25;
          animRefs.coreMesh.scale.setScalar(1.0);
        } else {
          animRefs.coreMesh.scale.setScalar(1.0 + Math.sin(elapsed * 7.8) * 0.06);
          animRefs.coreMesh.rotation.y += delta * 1.05;
        }
      }

      const crossRadius = sceneState.verdict === 'block' ? 0.72 : sceneState.verdict === 'caution' ? 1.15 : 1.56;
      animRefs.reticleCrosshairs.forEach(c => {
        c.tick.position.x = sceneState.reducedMotion
          ? crossRadius
          : THREE.MathUtils.damp(c.tick.position.x, crossRadius, 8, delta);
      });
    }

    if (sceneState.bloomEnabled && composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function start() {
    if (!disposed && rafId === null) {
      animate();
    }
  }

  function setScrollTarget(progress, activeStop) {
    sceneState.targetProgress = progress;
    sceneState.activeStop = activeStop;
  }

  function setBladeX(bladeX) {
    sceneState.bladeX = bladeX;
    animRefs.thermalUniforms.forEach(u => { u.uBladeX.value = bladeX; });
    if (animRefs.bladeGroup) {
      animRefs.bladeGroup.position.x = bladeX;
    }
  }

  function setReducedMotion(reduced) {
    sceneState.reducedMotion = Boolean(reduced);
  }

  function setVerdictState(verdictKey) {
    if (!['safe', 'caution', 'block'].includes(verdictKey)) return;
    sceneState.verdict = verdictKey;
    if (!webglReady || !animRefs.coreMesh || !animRefs.coreLight) return;

    const coreMat = animRefs.coreMesh.material;
    const coreLight = animRefs.coreLight;

    if (verdictKey === 'safe') {
      coreMat.emissive.set('#F4F4F5');
      coreMat.emissiveIntensity = 1.1;
      coreLight.color.set('#F4F4F5');
      coreLight.intensity = 3.4;
      animRefs.contourRings.forEach((r, i) => {
        r.mat.color.set(i % 2 === 0 ? '#F4F4F5' : '#A1A1AA');
        r.mat.emissive.set(i % 2 === 0 ? '#E4E4E7' : '#000000');
        r.mat.emissiveIntensity = i % 2 === 0 ? 0.55 : 0.0;
      });
      animRefs.reticleCrosshairs.forEach(c => c.mat.color.set('#D4D4D8'));
    } else if (verdictKey === 'caution') {
      coreMat.emissive.set('#991B1B');
      coreMat.emissiveIntensity = 1.6;
      coreLight.color.set('#991B1B');
      coreLight.intensity = 4.0;
      animRefs.contourRings.forEach((r, i) => {
        const isCrim = i % 2 === 1;
        r.mat.color.set(isCrim ? '#991B1B' : '#71717A');
        r.mat.emissive.set(isCrim ? '#991B1B' : '#000000');
        r.mat.emissiveIntensity = isCrim ? 1.1 : 0.0;
      });
      animRefs.reticleCrosshairs.forEach(c => c.mat.color.set('#991B1B').multiplyScalar(1.4));
    } else {
      coreMat.emissive.set('#E11D2E');
      coreMat.emissiveIntensity = 2.15;
      coreLight.color.set('#E11D2E');
      coreLight.intensity = 5.4;
      animRefs.contourRings.forEach((r, i) => {
        const isHot = i >= 2;
        r.mat.color.set(isHot ? '#E11D2E' : '#3F3F46');
        r.mat.emissive.set(isHot ? '#E11D2E' : '#000000');
        r.mat.emissiveIntensity = isHot ? 1.35 : 0.0;
      });
      animRefs.reticleCrosshairs.forEach(c => c.mat.color.set('#E11D2E').multiplyScalar(1.75));
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointermove', onPointerMove);
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
    }

    if (scene) {
      const disposedGeos = new Set();
      const disposedMats = new Set();
      scene.traverse(obj => {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
          disposedGeos.add(obj.geometry);
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach(m => {
            if (m && !disposedMats.has(m)) {
              m.dispose();
              disposedMats.add(m);
            }
          });
        }
      });
    }

    if (envRenderTarget) {
      envRenderTarget.dispose();
      envRenderTarget = null;
    }
    if (bloomPass && typeof bloomPass.dispose === 'function') {
      bloomPass.dispose();
    }
    if (composer && typeof composer.dispose === 'function') {
      composer.dispose();
    }
    if (renderer) {
      renderer.dispose();
    }
    webglReady = false;
  }

  return {
    start,
    setScrollTarget,
    setBladeX,
    setReducedMotion,
    setVerdictState,
    dispose,
    isReducedMotion: () => sceneState.reducedMotion,
    isWebglReady: () => webglReady,
  };
}
