import React, { useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass';
import { FilesetResolver, HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { AppInternalState, TreeConfig, UIStatus } from '../types';

interface SceneProps {
  photoUrls: string[];
  onStatusChange: (status: UIStatus) => void;
  onLoadingChange: (isLoading: boolean, text?: string) => void;
}

const CONFIG: TreeConfig = {
  colors: {
    emerald: new THREE.Color('#022b1c'),
    gold: new THREE.Color('#FFD700'),
    red: new THREE.Color('#8B0000'),
    brown: new THREE.Color('#3d2817'),
  },
  settings: {
    particleCount: 25000,
    branchLayers: 18,
    sphereCount: 80,
    giftCount: 50,
    photoSize: 1.2,
  },
};

const INITIAL_STATE: AppInternalState = {
  mode: 'FORMED',
  rotationY: 0,
  scale: 1,
  targetRotationY: 0,
  targetScale: 1,
  handDetected: false,
  photoMode: false,
  activePhoto: 0,
  photoSwitchCooldown: 0,
};

const Scene = React.memo(({ photoUrls, onStatusChange, onLoadingChange }: SceneProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  
  // Refs to keep track of mutable 3D/AI state without re-rendering
  const stateRef = useRef<AppInternalState>({ ...INITIAL_STATE });
  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    composer: EffectComposer;
    treeGroup: THREE.Group;
    photosGroup: THREE.Group;
    geometry: THREE.BufferGeometry;
    material: THREE.ShaderMaterial;
    sphereMesh: THREE.InstancedMesh;
    boxMesh: THREE.InstancedMesh;
    sphereData: any[];
    boxData: any[];
    photoMeshes: THREE.Mesh[];
    clock: THREE.Clock;
    frameId: number;
    predictFrameId: number;
  } | null>(null);

  const aiRef = useRef<{
    handLandmarker: HandLandmarker | null;
    lastVideoTime: number;
  }>({ handLandmarker: null, lastVideoTime: -1 });

  // --- Helper Functions ---

  const generateTreeData = () => {
    const pos: number[] = [], target: number[] = [], chaos: number[] = [], colors: number[] = [], sizes: number[] = [];
    const layers = CONFIG.settings.branchLayers;
    const treeHeight = 16;
    const maxRadius = 7.5;

    function getSpherePos(radius: number) {
      const u = Math.random(); const v = Math.random();
      const theta = 2 * Math.PI * u; const phi = Math.acos(2 * v - 1);
      const r = Math.cbrt(Math.random()) * radius;
      return new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi));
    }

    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      const yBase = -treeHeight / 2 + t * treeHeight;
      const layerRadius = maxRadius * (1 - t) * 0.95 + 0.2;
      const branchesInLayer = Math.floor(8 + (1 - t) * 15);
      const layerOffset = Math.random() * Math.PI * 2;

      for (let b = 0; b < branchesInLayer; b++) {
        const angle = (b / branchesInLayer) * Math.PI * 2 + layerOffset;
        const particlesPerBranch = Math.floor(80 * (1 - t * 0.3));
        const branchVec = new THREE.Vector3(Math.cos(angle), -0.25, Math.sin(angle)).normalize();

        for (let k = 0; k < particlesPerBranch; k++) {
          const r = (k / particlesPerBranch) * layerRadius;
          const droop = Math.pow(r / layerRadius, 2) * 1.5;
          const noise = new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6);
          const tx = branchVec.x * r + noise.x;
          const ty = yBase + branchVec.y * r - droop + noise.y;
          const tz = branchVec.z * r + noise.z;

          target.push(tx, ty, tz);
          pos.push(tx, ty, tz);

          const cPos = getSpherePos(28);
          chaos.push(cPos.x, cPos.y, cPos.z);

          const distRatio = k / particlesPerBranch;
          let c: THREE.Color;
          if (distRatio < 0.1) c = CONFIG.colors.brown;
          else if (distRatio > 0.95) c = CONFIG.colors.gold;
          else c = CONFIG.colors.emerald;

          colors.push(c.r, c.g, c.b);
          sizes.push(Math.random() * 0.25 + 0.1);
        }
      }
    }
    return { pos, target, chaos, colors, sizes };
  };

  const getOrnamentPositions = (count: number, height: number, radiusBase: number, depthScale: number) => {
    const data = [];
    for (let i = 0; i < count; i++) {
      const y = (Math.random() - 0.5) * height;
      const t = (y + height / 2) / height;
      const r = radiusBase * (1 - t) * 0.9;
      const angle = Math.random() * Math.PI * 2;
      const finalR = r * (Math.random() * 0.3 + depthScale);
      const target = new THREE.Vector3(Math.cos(angle) * finalR, y, Math.sin(angle) * finalR);
      const chaos = new THREE.Vector3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40);
      data.push({ target, chaos, scale: Math.random() * 0.5 + 0.5, speed: Math.random() * 0.5 + 0.5, rotSpeed: Math.random() * 2, currentPos: target.clone() });
    }
    return data;
  };

  const loadPhotoTexture = (url: string): THREE.Texture => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return new THREE.Texture();
    canvas.width = 512; canvas.height = 640;

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 640);
    ctx.fillStyle = '#ccc'; ctx.font = '30px Arial'; ctx.textAlign = 'center';
    ctx.fillText("Loading...", 256, 320);

    const texture = new THREE.CanvasTexture(canvas);
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
      ctx.fillStyle = '#dadada';
      ctx.fillRect(0, 0, 512, 640);
      const aspect = img.width / img.height;
      const targetAspect = 460 / 500;
      let drawW, drawH, ox, oy;
      if (aspect > targetAspect) {
        drawH = 500; drawW = 500 * aspect;
        ox = 26 - (drawW - 460) / 2; oy = 26;
      } else {
        drawW = 460; drawH = 460 / aspect;
        ox = 26; oy = 26 - (drawH - 500) / 2;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(26, 26, 460, 500);
      ctx.clip();
      ctx.drawImage(img, ox, oy, drawW, drawH);
      ctx.restore();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.fillRect(26, 26, 460, 500);
      ctx.fillStyle = '#1f1f1f';
      ctx.font = 'bold 30px cursive';
      ctx.textAlign = 'center';
      ctx.fillText("Merry Christmas", 256, 600);
      texture.needsUpdate = true;
    };
    img.src = url;
    return texture;
  };

  // --- Main Effects ---

  // 1. Initialize Three.js Scene
  useEffect(() => {
    if (!containerRef.current) return;

    // Scene Setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#000502');
    scene.fog = new THREE.FogExp2('#000502', 0.02);

    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 3, 26);

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    containerRef.current.appendChild(renderer.domElement);

    // Lights
    const ambientLight = new THREE.AmbientLight('#022b1c', 2.0);
    scene.add(ambientLight);
    const topLight = new THREE.SpotLight('#ffdd88', 1200);
    topLight.position.set(5, 20, 5);
    topLight.angle = 0.6;
    topLight.castShadow = true;
    scene.add(topLight);
    const bottomLight = new THREE.PointLight('#ff8800', 50, 25);
    bottomLight.position.set(0, -8, 2);
    scene.add(bottomLight);

    // Tree Geometry
    const treeData = generateTreeData();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(treeData.pos, 3));
    geometry.setAttribute('target', new THREE.Float32BufferAttribute(treeData.target, 3));
    geometry.setAttribute('chaos', new THREE.Float32BufferAttribute(treeData.chaos, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(treeData.colors, 3));
    geometry.setAttribute('size', new THREE.Float32BufferAttribute(treeData.sizes, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        attribute vec3 color;
        attribute float size;
        varying vec3 vColor;
        void main() {
            vColor = color;
            vec3 pos = position;
            float wind = sin(uTime * 1.2 + pos.x * 0.4 + pos.y * 0.2) * 0.08;
            pos.x += wind;
            vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
            gl_PointSize = size * (800.0 / -mvPosition.z);
            gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
            vec2 uv = gl_PointCoord - vec2(0.5);
            float dist = length(uv);
            if (dist > 0.5) discard;
            float alpha = 1.0 - smoothstep(0.3, 0.5, dist);
            gl_FragColor = vec4(vColor * 1.2, alpha); 
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });

    const treePoints = new THREE.Points(geometry, material);
    const treeGroup = new THREE.Group();
    treeGroup.position.y = 2.0;
    treeGroup.add(treePoints);
    scene.add(treeGroup);

    // Ornaments
    const sphereGeo = new THREE.SphereGeometry(0.25, 16, 16);
    const sphereMat = new THREE.MeshStandardMaterial({
      color: CONFIG.colors.gold, roughness: 0.1, metalness: 1.0, emissive: CONFIG.colors.gold, emissiveIntensity: 0.4
    });
    const sphereMesh = new THREE.InstancedMesh(sphereGeo, sphereMat, CONFIG.settings.sphereCount);
    const sphereData = getOrnamentPositions(CONFIG.settings.sphereCount, 15, 7.0, 0.8);
    treeGroup.add(sphereMesh);

    const boxGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    const boxMat = new THREE.MeshStandardMaterial({
      color: CONFIG.colors.red, roughness: 0.3, metalness: 0.1
    });
    const boxMesh = new THREE.InstancedMesh(boxGeo, boxMat, CONFIG.settings.giftCount);
    const boxData = getOrnamentPositions(CONFIG.settings.giftCount, 14, 6.5, 0.7);
    treeGroup.add(boxMesh);

    // Photos Group
    const photosGroup = new THREE.Group();
    treeGroup.add(photosGroup);

    // Composer
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.4, 0.85);
    bloom.threshold = 0.6; bloom.strength = 1.2; bloom.radius = 0.5;
    composer.addPass(bloom);

    const clock = new THREE.Clock();

    // Resize Handler
    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      composer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // Mouse Fallbacks
    const handleMouseDown = () => { if (!stateRef.current.handDetected) stateRef.current.mode = 'CHAOS'; };
    const handleMouseUp = () => { if (!stateRef.current.handDetected) stateRef.current.mode = 'FORMED'; };
    const handleMouseMove = (e: MouseEvent) => {
      if (!stateRef.current.handDetected) {
        const x = (e.clientX / window.innerWidth) * 2 - 1;
        stateRef.current.targetRotationY = x * 0.5;
      }
    };
    const handleWheel = (e: WheelEvent) => {
      if (!stateRef.current.handDetected) {
        stateRef.current.targetScale += e.deltaY * -0.001;
        stateRef.current.targetScale = Math.max(0.5, Math.min(1.5, stateRef.current.targetScale));
      }
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('wheel', handleWheel);

    threeRef.current = {
      scene, camera, renderer, composer, treeGroup, photosGroup,
      geometry, material, sphereMesh, boxMesh, sphereData, boxData,
      photoMeshes: [], clock, frameId: 0, predictFrameId: 0
    };

    // Animation Loop
    const dummy = new THREE.Object3D();
    const tempVec = new THREE.Vector3();
    const tempVec2 = new THREE.Vector3();

    const updateInstancedSystem = (mesh: THREE.InstancedMesh, data: any[], delta: number, isChaos: boolean, time: number) => {
        const speed = isChaos ? 2.0 : 3.0;
        data.forEach((item, i) => {
            const dest = isChaos ? item.chaos : item.target;
            // Linear interpolate current pos
            item.currentPos.lerp(dest, delta * item.speed * speed);
            dummy.position.copy(item.currentPos);
            
            if (isChaos) {
                dummy.rotation.x += item.rotSpeed * delta;
                dummy.rotation.y += item.rotSpeed * delta;
            } else {
                dummy.rotation.set(0, 0, 0);
                dummy.rotation.z = Math.sin(time + i) * 0.1;
            }
            dummy.scale.setScalar(item.scale);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
    };

    const animate = () => {
      if (!threeRef.current) return;
      const { 
        geometry, material, treeGroup, sphereMesh, boxMesh, 
        sphereData, boxData, photoMeshes, photosGroup, composer, clock 
      } = threeRef.current;
      
      const delta = clock.getDelta();
      const time = clock.getElapsedTime();
      const state = stateRef.current;

      const isChaos = state.mode === 'CHAOS';
      state.photoSwitchCooldown = Math.max(0, state.photoSwitchCooldown - delta);
      const inGallery = state.photoMode && photoMeshes.length > 0;

      // Global Rotation/Scale
      state.rotationY += (state.targetRotationY - state.rotationY) * 4 * delta;
      state.scale += (state.targetScale - state.scale) * 4 * delta;
      treeGroup.rotation.y = state.rotationY;
      treeGroup.scale.setScalar(state.scale);

      // Tree Particles
      const posAttr = geometry.attributes.position;
      const targetAttr = geometry.attributes.target;
      const chaosAttr = geometry.attributes.chaos;
      const pSpeed = isChaos ? 2.5 : 3.5;

      // Note: Accessing TypedArray directly for performance
      for (let i = 0; i < posAttr.count; i++) {
        const ix = i * 3;
        const tx = isChaos ? chaosAttr.getX(i) : targetAttr.getX(i);
        const ty = isChaos ? chaosAttr.getY(i) : targetAttr.getY(i);
        const tz = isChaos ? chaosAttr.getZ(i) : targetAttr.getZ(i);

        const cx = posAttr.getX(i);
        const cy = posAttr.getY(i);
        const cz = posAttr.getZ(i);

        posAttr.setXYZ(
            i,
            cx + (tx - cx) * pSpeed * delta,
            cy + (ty - cy) * pSpeed * delta,
            cz + (tz - cz) * pSpeed * delta
        );
      }
      posAttr.needsUpdate = true;
      material.uniforms.uTime.value = time;

      // Ornaments
      updateInstancedSystem(sphereMesh, sphereData, delta, isChaos, time);
      updateInstancedSystem(boxMesh, boxData, delta, isChaos, time);

      // Photos
      const activeIndex = inGallery ? state.activePhoto : 0;
      const count = photoMeshes.length;

      photoMeshes.forEach((mesh, i) => {
        if (inGallery) {
          let offset = i - activeIndex;
          if (offset > count / 2) offset -= count;
          if (offset < -count / 2) offset += count;
          const absOffset = Math.abs(offset);
          
          tempVec.set(offset * 2.8, 1.5 - absOffset * 0.4, 8 + absOffset * 2.4);
          mesh.position.lerp(tempVec, delta * 5);

          const scaleTarget = offset === 0 ? 5 : THREE.MathUtils.clamp(3.2 - absOffset * 0.7, 1.2, 3.2);
          const nextScale = THREE.MathUtils.lerp(mesh.scale.x, scaleTarget, delta * 5);
          mesh.scale.setScalar(nextScale);

          const opacityTarget = offset === 0 ? 1 : 0.55;
          // @ts-ignore
          mesh.material.opacity = THREE.MathUtils.lerp(mesh.material.opacity, opacityTarget, delta * 6);
          mesh.lookAt(camera.position);
          mesh.rotation.z = 0;
        } else {
          const dest = isChaos ? mesh.userData.chaosPos : mesh.userData.targetPos;
          tempVec.copy(dest);
          mesh.position.lerp(tempVec, delta * 2.5);
          
          const sDest = isChaos ? mesh.userData.largeScale : mesh.userData.baseScale;
          const s = THREE.MathUtils.lerp(mesh.scale.x, sDest, delta * 3);
          mesh.scale.setScalar(s);
          
           // @ts-ignore
          mesh.material.opacity = THREE.MathUtils.lerp(mesh.material.opacity, 1, delta * 6);

          if (isChaos) {
            mesh.lookAt(camera.position);
            mesh.rotation.z = Math.sin(time * 2 + mesh.userData.phase) * 0.1;
          } else {
            tempVec2.copy(mesh.position).multiplyScalar(2);
            mesh.lookAt(tempVec2);
          }
        }
      });

      composer.render();
      threeRef.current!.frameId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      if (threeRef.current) {
        cancelAnimationFrame(threeRef.current.frameId);
        cancelAnimationFrame(threeRef.current.predictFrameId);
        threeRef.current.renderer.dispose();
        threeRef.current.composer.dispose();
      }
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('wheel', handleWheel);
    };
  }, []);

  // 2. Initialize AI (MediaPipe)
  useEffect(() => {
    const initAI = async () => {
      try {
        onLoadingChange(true, "Loading AI Model...");
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
        );
        const handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        
        aiRef.current.handLandmarker = handLandmarker;
        onLoadingChange(true, "Requesting Camera...");

        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && videoRef.current) {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            videoRef.current.srcObject = stream;
            videoRef.current.onloadeddata = () => {
                onLoadingChange(false);
                onStatusChange({ text: "AI READY: SHOW HAND", color: '#0f0' });
                predictWebcam();
            };
        } else {
             throw new Error("Camera not supported");
        }

      } catch (error) {
        console.error("AI Init Error:", error);
        onLoadingChange(false);
        onStatusChange({ text: "MOUSE MODE ONLY", color: 'red' });
      }
    };

    initAI();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 3. Update Photos when prop changes
  useEffect(() => {
    if (!threeRef.current) return;
    const { photosGroup, photoMeshes } = threeRef.current;

    // Cleanup existing
    while (photosGroup.children.length) {
        const m = photosGroup.children.pop() as THREE.Mesh;
        if (m.material instanceof THREE.MeshBasicMaterial && m.material.map) {
             m.material.map.dispose();
        }
        if (m.geometry) m.geometry.dispose();
    }
    photoMeshes.length = 0;
    stateRef.current.activePhoto = 0;

    const totalPhotos = 15;
    const photoGeo = new THREE.PlaneGeometry(CONFIG.settings.photoSize * 0.8, CONFIG.settings.photoSize);

    for (let i = 0; i < totalPhotos; i++) {
        const url = photoUrls[i % photoUrls.length];
        const tex = loadPhotoTexture(url);
        const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true });
        mat.opacity = 1;
        mat.color.setScalar(0.85);
        mat.toneMapped = false; // Important for bloom
        const mesh = new THREE.Mesh(photoGeo, mat);

        const angle = (i / totalPhotos) * Math.PI * 2 + (Math.random() * 0.5);
        const y = (Math.random() - 0.5) * 11;
        const r = 7.5 * (1 - (y + 8) / 16) + 0.5;
        const targetPos = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
        targetPos.multiplyScalar(1.05);

        mesh.userData = {
            targetPos: targetPos,
            chaosPos: new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 15, 12 + Math.random() * 8),
            baseScale: 1.0,
            largeScale: 4.5,
            phase: Math.random() * 100,
            index: i
        };
        mesh.position.copy(targetPos);
        mesh.lookAt(0, 0, 25);
        photosGroup.add(mesh);
        photoMeshes.push(mesh);
    }
    // Update ref with new meshes
    threeRef.current.photoMeshes = photoMeshes;

  }, [photoUrls]);

  // --- AI Prediction Loop ---
  const predictWebcam = () => {
    if (!threeRef.current) return;
    
    const video = videoRef.current;
    const { handLandmarker } = aiRef.current;

    if (video && handLandmarker && video.currentTime !== aiRef.current.lastVideoTime) {
        aiRef.current.lastVideoTime = video.currentTime;
        const startTimeMs = performance.now();
        const result = handLandmarker.detectForVideo(video, startTimeMs);
        
        const state = stateRef.current;

        if (result.landmarks && result.landmarks.length > 0) {
            state.handDetected = true;
            const lm = result.landmarks[0];
            const xNorm = THREE.MathUtils.clamp(lm[9].x, 0, 1);
            const yNorm = THREE.MathUtils.clamp(lm[9].y, 0, 1);
            const wasPhotoMode = state.photoMode;
            
            // Map Y pos to scale
            state.targetScale = THREE.MathUtils.clamp(1.5 - yNorm, 0.6, 1.6);

            // Check for Fist (Distance from wrist to fingertips)
            const wrist = lm[0];
            const tips = [8, 12, 16, 20];
            let d = 0;
            tips.forEach(i => d += Math.sqrt(Math.pow(lm[i].x - wrist.x, 2) + Math.pow(lm[i].y - wrist.y, 2)));
            d /= 4;

            if (d < 0.15) {
                // Fist
                if (state.mode !== 'FORMED') {
                    state.mode = 'FORMED';
                    state.photoMode = false;
                    state.photoSwitchCooldown = 0;
                    onStatusChange({ text: "FIST: FORM TREE", color: '#0f0' });
                }
            } else {
                // Open Hand
                if (state.mode !== 'CHAOS') {
                    state.mode = 'CHAOS';
                }
                state.photoMode = state.targetScale > 1.1;

                if (state.photoMode) {
                    if (!wasPhotoMode) {
                        state.photoSwitchCooldown = 0.2;
                        onStatusChange({ text: "GALLERY: MOVE HAND LEFT/RIGHT", color: '#00d5ff' });
                    }
                    // Gallery Navigation
                    state.targetRotationY += (0 - state.targetRotationY) * 0.4;
                     if (state.photoSwitchCooldown <= 0) {
                         // Check X position for swipe
                        if (xNorm > 0.7) {
                           cyclePhoto(1);
                           state.photoSwitchCooldown = 0.6;
                        } else if (xNorm < 0.3) {
                            cyclePhoto(-1);
                            state.photoSwitchCooldown = 0.6;
                        }
                     }
                } else {
                     if (wasPhotoMode || state.mode === 'CHAOS') {
                         onStatusChange({ text: "OPEN: UNLEASH", color: '#f00' });
                     }
                }
            }

            if (!state.photoMode) {
                state.targetRotationY = (0.5 - xNorm) * 3;
            }

        } else {
             if (state.handDetected) {
                 state.handDetected = false;
                 state.photoMode = false;
                 state.photoSwitchCooldown = 0;
                 onStatusChange({ text: "NO HAND - MOUSE MODE", color: '#D4AF37' });
             }
        }
    }
    
    threeRef.current.predictFrameId = requestAnimationFrame(predictWebcam);
  };

  const cyclePhoto = (direction: number) => {
    if (!threeRef.current?.photoMeshes.length) return;
    const len = threeRef.current.photoMeshes.length;
    stateRef.current.activePhoto = (stateRef.current.activePhoto + direction + len) % len;
  };

  return (
    <>
      <div ref={containerRef} id="canvas-container" className="absolute top-0 left-0 w-full h-full z-10" />
      <video 
        ref={videoRef} 
        id="webcam-preview" 
        autoPlay 
        playsInline 
        muted 
        className="fixed bottom-5 right-5 w-40 h-32 border-2 border-[#D4AF37] rounded-lg opacity-70 transform -scale-x-100 z-30 object-cover bg-gray-900 pointer-events-none" 
      />
    </>
  );
});

export default Scene;