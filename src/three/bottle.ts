import * as THREE from 'three';
import { BH, BOTTLE_COUNT, FLAVOURS, type Flavour } from '../data/flavours';
import {
  patchBackLabelMaterial,
  patchGlassMaterial,
  type BackLabelUniforms,
} from './shaders';
import { createRadialGlowTexture, createRowGlowTexture } from './textures';

export function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x2c1b17);

  const panels: Array<{
    w: number;
    h: number;
    color: number;
    mult: number;
    pos: [number, number, number];
  }> = [
    { w: 1.0, h: 16, color: 0xffffff, mult: 7, pos: [-5.5, 0, 4.2] },
    { w: 0.55, h: 16, color: 0xffffff, mult: 5, pos: [4.8, 0.5, 3.6] },
    { w: 0.35, h: 16, color: 0xfff4ea, mult: 3.5, pos: [1.4, 0, 6.5] },
    { w: 12, h: 2.5, color: 0xfff1e6, mult: 2.4, pos: [0, 7.5, 1.5] },
    { w: 10, h: 9, color: 0xff9466, mult: 1.3, pos: [0, -1, -8] },
    { w: 7, h: 8, color: 0xffc6a8, mult: 1.1, pos: [-8, -1, -3] },
    { w: 7, h: 8, color: 0xffb08c, mult: 0.9, pos: [8, -1, -2] },
  ];

  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.w, p.h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(p.color).multiplyScalar(p.mult),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }

  const envTex = pmrem.fromScene(envScene, 0.035).texture;
  for (const child of envScene.children) {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
  }
  pmrem.dispose();
  return envTex;
}

export interface BottleGeometries {
  glass: THREE.LatheGeometry;
  liquid: THREE.LatheGeometry;
  cap: THREE.LatheGeometry;
  frontLabel: THREE.CylinderGeometry;
  backLabel: THREE.CylinderGeometry;
}

export function createSharedBottleGeometries(): BottleGeometries {
  // Glass profile: 140-point centripetal Catmull-Rom, 112 lathe segments
  const glassCtrl: Array<[number, number]> = [
    [0, 0],
    [0.4, 0],
    [0.485, 0.022],
    [0.515, 0.085],
    [0.52, 0.16],
    [0.52, 1.08],
    [0.524, 1.2],
    [0.517, 1.33],
    [0.47, 1.5],
    [0.385, 1.69],
    [0.295, 1.86],
    [0.24, 2.0],
    [0.217, 2.12],
    [0.21, 2.21],
    [0.226, 2.245],
    [0.229, 2.31],
    [0.214, 2.34],
    [0.18, 2.345],
  ];
  const glassCurve = new THREE.CatmullRomCurve3(
    glassCtrl.map(([r, y]) => new THREE.Vector3(r, y, 0)),
    false,
    'centripetal'
  );
  const glassPts = glassCurve.getPoints(139).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  const glass = new THREE.LatheGeometry(glassPts, 112);

  // Liquid profile: 96 lathe segments
  const liquidPts: Array<[number, number]> = [
    [0, 0.06],
    [0.38, 0.06],
    [0.465, 0.09],
    [0.49, 0.16],
    [0.49, 1.08],
    [0.493, 1.2],
    [0.487, 1.33],
    [0.443, 1.5],
    [0.36, 1.69],
    [0.272, 1.86],
    [0.214, 2.0],
    [0.196, 2.12],
    [0.19, 2.24],
    [0, 2.24],
  ];
  const liquid = new THREE.LatheGeometry(
    liquidPts.map(([r, y]) => new THREE.Vector2(r, y)),
    96
  );

  // Crown cap profile: 126 lathe segments + 21 crimps below y 2.4
  const capPts: Array<[number, number]> = [
    [0, 2.425],
    [0.17, 2.425],
    [0.222, 2.415],
    [0.244, 2.39],
    [0.252, 2.36],
    [0.254, 2.3],
    [0.246, 2.285],
  ];
  const cap = new THREE.LatheGeometry(
    capPts.map(([r, y]) => new THREE.Vector2(r, y)),
    126
  );
  const posAttr = cap.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    if (y < 2.4) {
      const phi = Math.atan2(z, x);
      const crimp = 1 + 0.04 * Math.pow(Math.max(0, Math.cos(21 * phi)), 0.7);
      posAttr.setXYZ(i, x * crimp, y, z * crimp);
    }
  }
  posAttr.needsUpdate = true;
  cap.computeVertexNormals();

  // Front label: open CylinderGeometry radius .528, height .94, arc (.94*2)/.528 centred on +z
  const frontArc = (0.94 * 2) / 0.528;
  const frontLabel = new THREE.CylinderGeometry(
    0.528,
    0.528,
    0.94,
    64,
    1,
    true,
    -frontArc / 2,
    frontArc
  );

  // Back label: open cylinder radius .528, height .88, arc 2.4 centred on pi
  const backLabel = new THREE.CylinderGeometry(
    0.528,
    0.528,
    0.88,
    64,
    1,
    true,
    Math.PI - 1.2,
    2.4
  );

  return { glass, liquid, cap, frontLabel, backLabel };
}

export interface BottleInstance {
  index: number;
  flavour: Flavour;
  root: THREE.Group;
  body: THREE.Group;
  glassMesh: THREE.Mesh;
  liquidMat: THREE.MeshPhysicalMaterial;
  capMat: THREE.MeshStandardMaterial;
  frontMat: THREE.MeshPhysicalMaterial;
  backMat: THREE.MeshPhysicalMaterial;
  backUniforms: BackLabelUniforms;
  baseLiquidColor: THREE.Color;
  hoverLift: number;
  hoverBright: number;
}

export function createBottleInstances(
  geos: BottleGeometries,
  dropletNormal: THREE.Texture,
  frontTextures: THREE.Texture[],
  backTextures: THREE.Texture[]
): BottleInstance[] {
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x000000,
    roughness: 0.04,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 2.1,
    ior: 1.5,
    normalMap: dropletNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
  });
  patchGlassMaterial(glassMat);

  const bottles: BottleInstance[] = [];

  for (let i = 0; i < BOTTLE_COUNT; i++) {
    const fIdx = i % 8;
    const flavour = FLAVOURS[fIdx];

    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = -BH / 2;
    root.add(body);

    const baseLiquidColor = new THREE.Color(flavour.liquid);
    const liquidMat = new THREE.MeshPhysicalMaterial({
      color: baseLiquidColor.clone(),
      roughness: 0.22,
      emissive: baseLiquidColor.clone(),
      emissiveIntensity: 0.42,
      clearcoat: 0.7,
      clearcoatRoughness: 0.12,
    });
    const liquidMesh = new THREE.Mesh(geos.liquid, liquidMat);
    liquidMesh.renderOrder = 0;
    body.add(liquidMesh);

    const capMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(flavour.cap),
      metalness: 0.55,
      roughness: 0.32,
    });
    const capMesh = new THREE.Mesh(geos.cap, capMat);
    capMesh.renderOrder = 0;
    body.add(capMesh);

    const frontMat = new THREE.MeshPhysicalMaterial({
      map: frontTextures[fIdx],
      alphaTest: 0.5,
      roughness: 0.55,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
    });
    const frontMesh = new THREE.Mesh(geos.frontLabel, frontMat);
    frontMesh.position.y = 0.6;
    frontMesh.renderOrder = 1;
    body.add(frontMesh);

    const backMat = new THREE.MeshPhysicalMaterial({
      map: backTextures[fIdx],
      alphaTest: 0.5,
      roughness: 0.55,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
    });
    const backUniforms = patchBackLabelMaterial(backMat);
    const backMesh = new THREE.Mesh(geos.backLabel, backMat);
    backMesh.position.y = 0.62;
    backMesh.renderOrder = 1;
    body.add(backMesh);

    const glassMesh = new THREE.Mesh(geos.glass, glassMat);
    glassMesh.renderOrder = 3;
    glassMesh.userData.bottleIndex = i;
    body.add(glassMesh);

    bottles.push({
      index: i,
      flavour,
      root,
      body,
      glassMesh,
      liquidMat,
      capMat,
      frontMat,
      backMat,
      backUniforms,
      baseLiquidColor,
      hoverLift: 0,
      hoverBright: 0,
    });
  }

  return bottles;
}

export interface HeroDisc {
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  cylMat: THREE.MeshPhysicalMaterial;
}

export function createHeroDisc(): HeroDisc {
  const group = new THREE.Group();

  const cylGeo = new THREE.CylinderGeometry(1, 1, 0.05, 96);
  const cylMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.1,
    clearcoat: 1,
    depthWrite: false,
  });
  const cylMesh = new THREE.Mesh(cylGeo, cylMat);
  cylMesh.position.y = -0.025;
  cylMesh.renderOrder = 1;
  group.add(cylMesh);

  const ringGeo = new THREE.TorusGeometry(1, 0.007, 16, 128);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(FLAVOURS[0].cap).lerp(new THREE.Color(0xffffff), 0.25).multiplyScalar(1.5),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.renderOrder = 2;
  group.add(ringMesh);

  const glowGeo = new THREE.PlaneGeometry(3.2, 1.1);
  const glowMat = new THREE.MeshBasicMaterial({
    map: createRadialGlowTexture(),
    color: new THREE.Color(FLAVOURS[0].cap),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  glowMesh.rotation.x = -Math.PI / 2 + 0.14;
  glowMesh.position.y = -0.04;
  glowMesh.renderOrder = 0;
  group.add(glowMesh);

  return { group, ringMat, glowMat, cylMat };
}

export interface RowGlow {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export function createRowGlow(): RowGlow {
  const geo = new THREE.CylinderGeometry(0.544, 0.544, 0.3, 48, 1, true, Math.PI - 1.05, 2.1);
  const mat = new THREE.MeshBasicMaterial({
    map: createRowGlowTexture(),
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return { mesh, mat };
}
