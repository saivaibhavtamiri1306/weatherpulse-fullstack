import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Globe, Sparkles, RotateCw, ZoomIn, ZoomOut, Compass } from 'lucide-react';

function buildEarthTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Deep ocean gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0c4a6e');
  grad.addColorStop(0.5, '#0369a1');
  grad.addColorStop(1, '#082f49');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle lat/lon telemetry grid
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }

  // Stylized procedural continents
  const landmasses = [
    // North America
    [[70, 55], [140, 40], [160, 82], [128, 118], [92, 108], [62, 82]],
    // South America
    [[140, 128], [176, 146], [164, 208], [142, 224], [130, 172]],
    // Europe
    [[238, 46], [292, 42], [298, 78], [244, 84]],
    // Africa
    [[236, 94], [298, 92], [312, 146], [282, 204], [252, 186], [230, 128]],
    // Asia + India
    [[298, 44], [428, 48], [446, 108], [398, 128], [374, 148], [358, 118], [308, 104]],
    // Australia
    [[392, 162], [448, 164], [452, 202], [404, 206]]
  ];

  ctx.fillStyle = '#10b981';
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1.5;
  landmasses.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Polar ice caps
  ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 242, 512, 14);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function latLonToVector3(lat, lon, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  const x = -(radius * Math.sin(phi) * Math.cos(theta));
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

export default function Weather3DStudio({
  theme = 'clear',
  isDay = true,
  latitude = 17.6868,
  longitude = 83.2185,
  locationName = 'Visakhapatnam',
  windSpeedKmh = 12,
  darkMode = true
}) {
  const mountRef = useRef(null);
  const [sceneMode, setSceneMode] = useState('sky'); // 'sky' | 'globe'
  const [overrideTheme, setOverrideTheme] = useState(null);
  const [autoSpin, setAutoSpin] = useState(true);
  const zoomRef = useRef(5.2);
  const activeTheme = overrideTheme || theme;

  useEffect(() => {
    setOverrideTheme(null);
  }, [theme, locationName]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 320;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0.6, zoomRef.current);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, isDay ? 0.85 : 0.45));
    const keyLight = new THREE.DirectionalLight(isDay ? 0xfff7ed : 0x93c5fd, 1.35);
    keyLight.position.set(5, 6, 5);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x38bdf8, 1.1, 20);
    rimLight.position.set(-4, -2, 3);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const animatables = {
      sunGroup: null,
      cloudGroup: null,
      rainDrops: [],
      snowFlakes: [],
      lightning: null,
      windRings: [],
      satelliteOrbit: null,
      beaconPulse: null,
      stars: null
    };

    if (sceneMode === 'globe') {
      // 3D Earth Telemetry Globe
      const earthGeo = new THREE.SphereGeometry(1.65, 48, 48);
      const earthMat = new THREE.MeshPhongMaterial({
        map: buildEarthTexture(),
        shininess: 22,
        specular: new THREE.Color(0x38bdf8)
      });
      const earthMesh = new THREE.Mesh(earthGeo, earthMat);
      rootGroup.add(earthMesh);

      // Atmospheric Halo
      const atmoGeo = new THREE.SphereGeometry(1.78, 36, 36);
      const atmoMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.15,
        side: THREE.BackSide
      });
      rootGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

      // Pulsing 3D GPS Pin at exact (latitude, longitude)
      const pinPos = latLonToVector3(latitude, longitude, 1.68);
      const pinMat = new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 0.9
      });
      const pinHead = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 16), pinMat);
      pinHead.position.copy(pinPos);
      rootGroup.add(pinHead);

      const pulseRing = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.17, 24),
        new THREE.MeshBasicMaterial({ color: 0xfda4af, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      pulseRing.position.copy(pinPos.clone().multiplyScalar(1.02));
      pulseRing.lookAt(pinPos.clone().multiplyScalar(2));
      rootGroup.add(pulseRing);
      animatables.beaconPulse = pulseRing;

      // Rotate Earth initially so the GPS pin faces the camera
      const targetRotY = -(longitude + 90) * (Math.PI / 180);
      const targetRotX = Math.max(-0.9, Math.min(0.9, latitude * (Math.PI / 180) * 0.6));
      rootGroup.rotation.set(targetRotX, targetRotY, 0);

      // Orbiting 3D Weather Satellite
      const satOrbit = new THREE.Group();
      const satBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.1, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.25 })
      );
      const solarWing = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.02, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x2563eb, emissive: 0x1d4ed8, emissiveIntensity: 0.35 })
      );
      const sat = new THREE.Group();
      sat.add(satBody, solarWing);
      sat.position.set(2.35, 0.45, 0);
      satOrbit.add(sat);
      satOrbit.rotation.z = 0.35;
      scene.add(satOrbit);
      animatables.satelliteOrbit = satOrbit;
    } else {
      // 3D Weather Sculpture Diorama
      const showSun = activeTheme === 'clear' || activeTheme === 'cloudy';
      const showClouds = activeTheme !== 'clear' || !isDay;

      if (showSun && isDay) {
        const sunGroup = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.95, 2),
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xf59e0b,
            emissiveIntensity: 0.85,
            roughness: 0.2
          })
        );
        sunGroup.add(core);
        for (let i = 0; i < 10; i++) {
          const ray = new THREE.Mesh(
            new THREE.ConeGeometry(0.13, 0.48, 8),
            new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 0.6 })
          );
          const angle = (i / 10) * Math.PI * 2;
          ray.position.set(Math.cos(angle) * 1.32, Math.sin(angle) * 1.32, 0);
          ray.rotation.z = angle - Math.PI / 2;
          sunGroup.add(ray);
        }
        sunGroup.position.set(activeTheme === 'cloudy' ? 0.95 : 0, activeTheme === 'cloudy' ? 0.65 : 0.15, -0.3);
        rootGroup.add(sunGroup);
        animatables.sunGroup = sunGroup;
      }

      if (!isDay) {
        // 3D Cratered Moon + Starfield
        const moonGroup = new THREE.Group();
        const moon = new THREE.Mesh(
          new THREE.SphereGeometry(0.88, 32, 32),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x94a3b8, emissiveIntensity: 0.25, roughness: 0.85 })
        );
        moonGroup.add(moon);
        [[-0.3, 0.25, 0.78], [0.25, -0.2, 0.8], [0.05, 0.45, 0.72]].forEach(([x, y, z]) => {
          const crater = new THREE.Mesh(
            new THREE.SphereGeometry(0.15, 14, 14),
            new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.95 })
          );
          crater.position.set(x, y, z);
          moonGroup.add(crater);
        });
        moonGroup.position.set(activeTheme === 'clear' ? 0 : 0.95, 0.55, -0.35);
        rootGroup.add(moonGroup);
        animatables.sunGroup = moonGroup;

        const starGeo = new THREE.BufferGeometry();
        const starPts = [];
        for (let i = 0; i < 160; i++) {
          starPts.push((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 7, -3 - Math.random() * 4);
        }
        starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
        const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.06 }));
        scene.add(stars);
        animatables.stars = stars;
      }

      if (showClouds) {
        const cloudGroup = new THREE.Group();
        const cloudColor = activeTheme === 'storm' ? 0x475569 : activeTheme === 'rain' ? 0x94a3b8 : 0xf8fafc;
        const cloudMat = new THREE.MeshStandardMaterial({
          color: cloudColor,
          roughness: 0.65,
          metalness: 0.05
        });
        const puffs = [
          [-1.05, 0.15, 0.1, 0.62],
          [-0.45, 0.48, 0.25, 0.82],
          [0.32, 0.52, 0.15, 0.88],
          [1.02, 0.22, 0.05, 0.65],
          [0.0, 0.08, 0.35, 0.72],
          [-0.62, -0.02, -0.15, 0.55]
        ];
        puffs.forEach(([x, y, z, r]) => {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 24), cloudMat);
          puff.position.set(x, y, z);
          cloudGroup.add(puff);
        });
        cloudGroup.position.y = activeTheme === 'rain' || activeTheme === 'storm' || activeTheme === 'snow' ? 0.55 : -0.05;
        rootGroup.add(cloudGroup);
        animatables.cloudGroup = cloudGroup;
      }

      if (activeTheme === 'rain' || activeTheme === 'storm') {
        const dropGeo = new THREE.CylinderGeometry(0.015, 0.032, 0.32, 8);
        const dropMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.85
        });
        for (let i = 0; i < 36; i++) {
          const drop = new THREE.Mesh(dropGeo, dropMat);
          drop.position.set((Math.random() - 0.5) * 2.6, Math.random() * 2.4 - 1.5, (Math.random() - 0.5) * 1.1);
          drop.rotation.z = -0.18;
          drop.userData.speed = 0.055 + Math.random() * 0.04;
          rootGroup.add(drop);
          animatables.rainDrops.push(drop);
        }
      }

      if (activeTheme === 'storm') {
        const shape = new THREE.Shape();
        shape.moveTo(0.12, 0.5);
        shape.lineTo(-0.22, 0.02);
        shape.lineTo(0.02, 0.02);
        shape.lineTo(-0.18, -0.65);
        shape.lineTo(0.28, -0.08);
        shape.lineTo(0.04, -0.08);
        shape.closePath();
        const bolt = new THREE.Mesh(
          new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: false }),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.5 })
        );
        bolt.position.set(0, -0.42, 0.35);
        rootGroup.add(bolt);
        animatables.lightning = bolt;
      }

      if (activeTheme === 'snow') {
        const flakeGeo = new THREE.OctahedronGeometry(0.075, 0);
        const flakeMat = new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0xbae6fd,
          emissiveIntensity: 0.5
        });
        for (let i = 0; i < 34; i++) {
          const flake = new THREE.Mesh(flakeGeo, flakeMat);
          flake.position.set((Math.random() - 0.5) * 2.8, Math.random() * 2.4 - 1.4, (Math.random() - 0.5) * 1.2);
          flake.userData = { speed: 0.015 + Math.random() * 0.018, phase: Math.random() * Math.PI * 2 };
          rootGroup.add(flake);
          animatables.snowFlakes.push(flake);
        }
      }

      // Wind Telemetry Rings
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(1.75 + i * 0.32, 0.015, 10, 64, Math.PI * 1.25),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 - i * 0.1 })
        );
        ring.rotation.x = Math.PI / 2.2 + i * 0.25;
        ring.position.y = -0.75 + i * 0.2;
        rootGroup.add(ring);
        animatables.windRings.push(ring);
      }
    }

    // Mouse / Touch 360° Orbit Controls
    let isDragging = false;
    let prev = { x: 0, y: 0 };

    const onDown = (e) => {
      isDragging = true;
      const pt = e.touches ? e.touches[0] : e;
      prev = { x: pt.clientX, y: pt.clientY };
    };
    const onMove = (e) => {
      if (!isDragging) return;
      const pt = e.touches ? e.touches[0] : e;
      const dx = pt.clientX - prev.x;
      const dy = pt.clientY - prev.y;
      rootGroup.rotation.y += dx * 0.01;
      rootGroup.rotation.x = Math.max(-1.1, Math.min(1.1, rootGroup.rotation.x + dy * 0.008));
      prev = { x: pt.clientX, y: pt.clientY };
    };
    const onUp = () => { isDragging = false; };

    const dom = renderer.domElement;
    dom.style.cursor = 'grab';
    dom.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    dom.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 320;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId;
    const clock = new THREE.Clock();
    const spinSpeed = Math.max(0.003, Math.min(0.016, windSpeedKmh / 2400));

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      camera.position.z += (zoomRef.current - camera.position.z) * 0.1;

      if (autoSpin && !isDragging) {
        rootGroup.rotation.y += sceneMode === 'globe' ? 0.0038 : spinSpeed;
      }

      if (animatables.sunGroup) {
        animatables.sunGroup.rotation.z = t * 0.35;
        const pulse = 1 + Math.sin(t * 2.2) * 0.04;
        animatables.sunGroup.scale.set(pulse, pulse, pulse);
      }
      if (animatables.cloudGroup) {
        animatables.cloudGroup.position.y += Math.sin(t * 1.4) * 0.0018;
      }
      animatables.rainDrops.forEach((drop) => {
        drop.position.y -= drop.userData.speed;
        drop.position.x -= drop.userData.speed * 0.16;
        if (drop.position.y < -1.6) {
          drop.position.y = 0.45;
          drop.position.x = (Math.random() - 0.5) * 2.5;
        }
      });
      animatables.snowFlakes.forEach((flake) => {
        flake.position.y -= flake.userData.speed;
        flake.position.x += Math.sin(t * 1.8 + flake.userData.phase) * 0.005;
        flake.rotation.x += 0.02;
        flake.rotation.y += 0.025;
        if (flake.position.y < -1.6) {
          flake.position.y = 0.55;
          flake.position.x = (Math.random() - 0.5) * 2.6;
        }
      });
      if (animatables.lightning) {
        const flash = Math.sin(t * 6.5) > 0.86;
        animatables.lightning.visible = flash;
      }
      animatables.windRings.forEach((ring, i) => {
        ring.rotation.z += (0.012 + windSpeedKmh * 0.0005) * (i % 2 === 0 ? 1 : -1);
      });
      if (animatables.satelliteOrbit) {
        animatables.satelliteOrbit.rotation.y = t * 0.55;
      }
      if (animatables.beaconPulse) {
        const s = 1 + ((t * 1.4) % 1) * 1.4;
        animatables.beaconPulse.scale.set(s, s, 1);
        animatables.beaconPulse.material.opacity = 1 - ((t * 1.4) % 1);
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      dom.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      dom.removeEventListener('touchstart', onDown);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, [sceneMode, activeTheme, isDay, latitude, longitude, windSpeedKmh, autoSpin]);

  const cardBg = darkMode
    ? 'bg-slate-900/75 border-slate-700/70 text-slate-100'
    : 'bg-white/90 border-slate-200 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <section id="studio-3d" className={`rounded-2xl border p-5 backdrop-blur-xl shadow-xl ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-sky-500" />
            Interactive Three.js 3D Atmosphere &amp; Live Earth Globe Studio
          </h3>
          <p className={`text-xs ${muted}`}>
            Drag 360° to orbit · Morphs with live weather &amp; Time-Travel Scrubber · GPS Beacon locked to {latitude.toFixed(4)}, {longitude.toFixed(4)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSceneMode('sky')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              sceneMode === 'sky'
                ? 'bg-sky-600 text-white shadow'
                : darkMode ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> 3D Sky Model
          </button>
          <button
            type="button"
            onClick={() => setSceneMode('globe')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              sceneMode === 'globe'
                ? 'bg-emerald-600 text-white shadow'
                : darkMode ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> 3D Earth Globe
          </button>
          <button
            type="button"
            onClick={() => setAutoSpin((s) => !s)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border ${
              darkMode ? 'border-slate-700 bg-slate-800/80 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <RotateCw className={`w-3.5 h-3.5 ${autoSpin ? 'animate-spin' : ''}`} />
            {autoSpin ? 'Spin ON' : 'Spin OFF'}
          </button>
          <button
            type="button"
            aria-label="Zoom In"
            onClick={() => { zoomRef.current = Math.max(3.2, zoomRef.current - 0.55); }}
            className={`p-1.5 rounded-lg border ${darkMode ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-50'}`}
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom Out"
            onClick={() => { zoomRef.current = Math.min(7.5, zoomRef.current + 0.55); }}
            className={`p-1.5 rounded-lg border ${darkMode ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-50'}`}
          >
            <ZoomOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className={`relative rounded-xl overflow-hidden border ${
          darkMode
            ? 'border-slate-700/80 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950/60'
            : 'border-slate-200 bg-gradient-to-br from-sky-100 via-indigo-50 to-slate-100'
        }`}
      >
        <div ref={mountRef} className="w-full h-[310px] sm:h-[340px]" />

        <div className="absolute bottom-3 left-3 flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-slate-950/70 text-sky-200 backdrop-blur">
          <Compass className="w-3.5 h-3.5 text-rose-400" />
          {sceneMode === 'globe'
            ? `Live 3D Beacon: ${locationName} (${latitude.toFixed(3)}°, ${longitude.toFixed(3)}°)`
            : `3D Sculpture: ${activeTheme.toUpperCase()} · Wind ${Math.round(windSpeedKmh)} km/h`}
        </div>
      </div>

      {sceneMode === 'sky' && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className={`text-xs font-semibold ${muted}`}>Inspector Models:</span>
          {[
            { id: null, label: 'Live Sync' },
            { id: 'clear', label: '☀️ 3D Sun' },
            { id: 'cloudy', label: '⛅ 3D Clouds' },
            { id: 'rain', label: '🌧️ 3D Rain' },
            { id: 'storm', label: '⛈️ 3D Storm & Bolt' },
            { id: 'snow', label: '❄️ 3D Snow' }
          ].map((item) => (
            <button
              key={String(item.id)}
              type="button"
              onClick={() => setOverrideTheme(item.id)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold transition ${
                overrideTheme === item.id
                  ? 'bg-sky-600 text-white'
                  : darkMode ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
