"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import type { MemoryNode } from "@/lib/types";
import { EMOTION_REGIONS, nodeAnchor, nodeRegion } from "@/lib/emotions";

export type Graph3DNode = MemoryNode & { val: number; x?: number; y?: number; z?: number };

export type Graph3DLink = {
  id: string;
  source: string;
  target: string;
  label: string | null;
};

export type GraphScene3DProps = {
  nodes: Graph3DNode[];
  links: Graph3DLink[];
  matchedIds: Set<string> | null;
  selectedId: string | null;
  width: number;
  height: number;
  onSelect: (id: string | null) => void;
  onEngineStop: () => void;
};

type ForceLike = {
  strength?: (value: number) => ForceLike;
  distance?: (value: number) => ForceLike;
};

type ForceGraphHandle = {
  d3Force: (name: string, force?: unknown) => ForceLike | undefined;
  d3ReheatSimulation: () => void;
  scene: () => THREE.Scene;
  cameraPosition: (
    position: { x: number; y: number; z: number },
    lookAt?: { x: number; y: number; z: number },
    transitionMs?: number,
  ) => void;
};

type ForceGraphComponent = React.ComponentType<
  Record<string, unknown> & { ref?: React.Ref<ForceGraphHandle> }
>;

// O pacote tipa os acessores com generics bem rígidos; usamos um cast único.
const ForceGraph = ForceGraph3D as unknown as ForceGraphComponent;

const LABEL_SCALE = 0.082;

const BRAIN = { x: 118, y: 96, z: 138 };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ellipsoidPointCloud({
  count,
  radii,
  center = [0, 0, 0],
  seed,
  color,
  opacity,
  size,
  warp,
}: {
  count: number;
  radii: [number, number, number];
  center?: [number, number, number];
  seed: number;
  color: string;
  opacity: number;
  size: number;
  warp?: (x: number, y: number, z: number) => [number, number, number];
}) {
  const random = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const base = new THREE.Color(color);
  const tint = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const phi = Math.acos(1 - 2 * t);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(theta);

    // giros/giros: ondulação da superfície para lembrar o córtex
    const gyri =
      Math.sin(nx * 9 + ny * 6 + nz * 4) * 0.5 +
      Math.sin(nz * 11 - ny * 5 + nx * 3) * 0.35 +
      Math.sin(nx * 17 + nz * 13) * 0.15;
    const depth = 1 + gyri * 0.075;

    let x = nx * radii[0] * depth;
    let y = ny * radii[1] * depth;
    let z = nz * radii[2] * depth;
    if (warp) [x, y, z] = warp(x, y, z);

    positions[i * 3] = x + center[0];
    positions[i * 3 + 1] = y + center[1];
    positions[i * 3 + 2] = z + center[2];

    tint.copy(base).multiplyScalar(0.72 + random() * 0.5);
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
    sizeAttenuation: true,
  });

  return new THREE.Points(geometry, material);
}

/**
 * Superfície do cérebro: elipsoide deformado por lobos (frontal, temporais,
 * occipital), base achatada e fissura longitudinal entre os hemisférios.
 */
function brainSurface(nx: number, ny: number, nz: number): [number, number, number] {
  const lobe = (dx: number, dy: number, dz: number, sharp: number) =>
    Math.pow(Math.max(0, nx * dx + ny * dy + nz * dz), sharp);

  const scale =
    1 +
    0.16 * lobe(0.86, -0.34, 0.2, 3) +
    0.16 * lobe(-0.86, -0.34, 0.2, 3) +
    0.1 * lobe(0, 0.12, 0.99, 4) +
    0.05 * lobe(0, 0.2, -0.98, 4) -
    0.1 * Math.pow(Math.max(0, -ny), 2);

  // giros: ondulação fina da superfície
  const wrinkle =
    Math.sin(nx * 15 + ny * 9) * Math.cos(nz * 12 - ny * 6) * 4 +
    Math.sin(nz * 19 + nx * 11) * 1.6;

  let x = nx * BRAIN.x * scale + (nx >= 0 ? 2.5 : -2.5) + nx * wrinkle;
  let y = ny * BRAIN.y * scale + ny * wrinkle;
  let z = nz * BRAIN.z * scale + nz * wrinkle;

  // base achatada
  if (y < -54) y = -54 + (y + 54) * 0.55;

  return [x, y, z];
}

/** Cérebro translúcido + nuvem de pontos na superfície. */
function buildBrain() {
  const group = new THREE.Group();

  const shellGeometry = new THREE.IcosahedronGeometry(1, 5);
  const positions = shellGeometry.attributes.position as THREE.BufferAttribute;
  const vertex = new THREE.Vector3();

  for (let i = 0; i < positions.count; i += 1) {
    vertex.fromBufferAttribute(positions, i).normalize();
    const [x, y, z] = brainSurface(vertex.x, vertex.y, vertex.z);
    positions.setXYZ(i, x, y, z);
  }
  positions.needsUpdate = true;
  shellGeometry.computeVertexNormals();

  const shell = new THREE.Mesh(
    shellGeometry,
    new THREE.MeshPhongMaterial({
      color: 0x93a0bd,
      emissive: 0x111726,
      specular: 0x2a3450,
      shininess: 40,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  group.add(shell);

  // malha bem sutil: dá a leitura do volume sem competir com os nós
  const wire = new THREE.Mesh(
    shellGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xa8b3cc,
      wireframe: true,
      transparent: true,
      opacity: 0.045,
      depthWrite: false,
    }),
  );
  group.add(wire);

  // pontos na superfície (textura de córtex)
  const dots = 22000;
  const dotPositions = new Float32Array(dots * 3);
  const random = mulberry32(20261124);
  const dotColors = new Float32Array(dots * 3);
  const base = new THREE.Color("#aab4cd");
  const tint = new THREE.Color();

  for (let i = 0; i < dots; i += 1) {
    const t = (i + 0.5) / dots;
    const phi = Math.acos(1 - 2 * t);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(theta);
    const [x, y, z] = brainSurface(nx, ny, nz);

    dotPositions[i * 3] = x;
    dotPositions[i * 3 + 1] = y;
    dotPositions[i * 3 + 2] = z;

    tint.copy(base).multiplyScalar(0.7 + random() * 0.5);
    dotColors[i * 3] = tint.r;
    dotColors[i * 3 + 1] = tint.g;
    dotColors[i * 3 + 2] = tint.b;
  }

  const dotGeometry = new THREE.BufferGeometry();
  dotGeometry.setAttribute("position", new THREE.BufferAttribute(dotPositions, 3));
  dotGeometry.setAttribute("color", new THREE.BufferAttribute(dotColors, 3));
  group.add(
    new THREE.Points(
      dotGeometry,
      new THREE.PointsMaterial({
        size: 0.95,
        vertexColors: true,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    ),
  );

  // cerebelo (atrás e abaixo)
  const cerebellum = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshPhongMaterial({
      color: 0x8b96b0,
      emissive: 0x101522,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  cerebellum.scale.set(48, 30, 42);
  cerebellum.position.set(0, -56, -84);
  group.add(cerebellum);

  group.add(
    ellipsoidPointCloud({
      count: 4200,
      radii: [48, 30, 42],
      center: [0, -56, -84],
      seed: 601,
      color: "#8b94ab",
      opacity: 0.3,
      size: 0.9,
    }),
  );

  // tronco encefálico
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(9, 13, 52, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x8993a8,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  stem.position.set(0, -72, -54);
  stem.rotation.x = -0.28;
  group.add(stem);

  return group;
}

/** Aura colorida de cada região energética, dentro do cérebro. */
function buildRegionAuras() {
  const group = new THREE.Group();

  for (const region of EMOTION_REGIONS) {
    const color = new THREE.Color(region.color);
    const aura = new THREE.Mesh(
      new THREE.SphereGeometry(region.radius * 1.05, 20, 20),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.045,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    aura.position.set(region.anchor[0], region.anchor[1], region.anchor[2]);
    group.add(aura);
  }

  return group;
}

/** Rótulo do nó como sprite (canvas -> textura): sempre de frente para a câmera. */
function createLabel(text: string, selected: boolean, dimmed: boolean) {
  const fontSize = 44;
  const padding = 10;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + padding * 2;
  canvas.height = fontSize + padding * 2;

  ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = selected ? "#ffffff" : dimmed ? "rgba(226,232,240,0.16)" : "rgba(226,232,240,0.74)";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    }),
  );
  sprite.scale.set(canvas.width * LABEL_SCALE, canvas.height * LABEL_SCALE, 1);
  return sprite;
}

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16) || 160;
  const g = parseInt(value.slice(2, 4), 16) || 160;
  const b = parseInt(value.slice(4, 6), 16) || 160;
  return `rgba(${r},${g},${b},${alpha})`;
}

export default function GraphScene3D({
  nodes,
  links,
  matchedIds,
  selectedId,
  width,
  height,
  onSelect,
  onEngineStop,
}: GraphScene3DProps) {
  const graphRef = useRef<ForceGraphHandle | null>(null);

  const brainGroup = useMemo(() => buildBrain(), []);
  const auraGroup = useMemo(() => buildRegionAuras(), []);

  // O cérebro é adicionado direto na cena do force-graph (ele não usa children).
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || typeof graph.scene !== "function") return;
    const scene = graph.scene();
    scene.add(brainGroup);
    scene.add(auraGroup);

    // Enquadra o cérebro inteiro sem depender do auto-zoom do pacote.
    const frame = setTimeout(() => {
      if (typeof graph.cameraPosition === "function") {
        graph.cameraPosition({ x: 45, y: 28, z: 400 }, { x: 0, y: -8, z: 0 }, 0);
      }
    }, 250);

    return () => {
      clearTimeout(frame);
      scene.remove(brainGroup);
      scene.remove(auraGroup);
    };
  }, [brainGroup, auraGroup]);

  // Cada nó é ancorado na sua região energética: os assuntos se espalham
  // pelo cérebro conforme o sentimento que carregam.
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || typeof graph.d3Force !== "function") return;

    const charge = graph.d3Force("charge");
    charge?.strength?.(-16);

    const linkForce = graph.d3Force("link");
    linkForce?.distance?.(26)?.strength?.(0.06);

    const pull = (alpha: number) => {
      for (const node of nodes) {
        const [targetX, targetY, targetZ] = nodeAnchor(node);
        const current = node as unknown as {
          x?: number;
          y?: number;
          z?: number;
          vx?: number;
          vy?: number;
          vz?: number;
        };
        current.vx = (current.vx ?? 0) + (targetX - (current.x ?? targetX)) * alpha * 0.2;
        current.vy = (current.vy ?? 0) + (targetY - (current.y ?? targetY)) * alpha * 0.2;
        current.vz = (current.vz ?? 0) + (targetZ - (current.z ?? targetZ)) * alpha * 0.2;
      }
    };

    graph.d3Force("emotion", pull);
    graph.d3ReheatSimulation();
  }, [nodes]);

  const colorsByNodeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of nodes) map.set(node.id, nodeRegion(node).color);
    return map;
  }, [nodes]);

  const nodeThreeObject = useCallback(
    (node: Graph3DNode) => {
      const group = new THREE.Group();
      const radius = Math.cbrt(Math.max(1, node.val)) * 3.2;
      const selected = selectedId === node.id;
      const dimmed = matchedIds ? !matchedIds.has(node.id) : false;
      const region = nodeRegion(node);
      const color = new THREE.Color(region.color);

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 24, 24),
        new THREE.MeshLambertMaterial({
          color: selected ? 0xffffff : color,
          emissive: color.clone().multiplyScalar(selected ? 0.5 : 0.26),
          transparent: dimmed,
          opacity: dimmed ? 0.16 : 1,
        }),
      );
      group.add(sphere);

      // halo suave na cor da energia do nó
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 2.2, 16, 16),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: dimmed ? 0.01 : selected ? 0.16 : 0.07,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(halo);

      if (selected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(radius * 1.55, radius * 1.78, 48),
          new THREE.MeshBasicMaterial({
            color: selected ? 0xffffff : color,
            transparent: true,
            opacity: 0.7,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      }

      const title = node.title.length > 26 ? `${node.title.slice(0, 26)}…` : node.title;
      const label = createLabel(title || " ", selected, dimmed);
      if (label) {
        label.position.set(0, radius + 2.6, 0);
        group.add(label);
      }

      return group;
    },
    [matchedIds, selectedId],
  );

  return (
    <ForceGraph
      ref={graphRef}
      width={width}
      height={height}
      graphData={{ nodes, links }}
      backgroundColor="rgba(0,0,0,0)"
      rendererConfig={{ antialias: true, alpha: true }}
      showNavInfo={false}
      nodeId="id"
      nodeVal={(node: Graph3DNode) => node.val}
      nodeLabel={(node: Graph3DNode) => `${node.title}${node.emotion ? ` · ${node.emotion}` : ""}`}
      nodeThreeObject={nodeThreeObject}
      nodeThreeObjectExtend={false}
      linkColor={(link: Graph3DLink) => {
        const source = link.source as unknown;
        const sourceId =
          typeof source === "string" ? source : ((source as Graph3DNode | undefined)?.id ?? "");
        return hexToRgba(colorsByNodeId.get(sourceId) ?? "#8e8e9c", 0.42);
      }}
      linkOpacity={0.75}
      linkWidth={0.7}
      linkDirectionalParticles={2}
      linkDirectionalParticleWidth={1.2}
      linkDirectionalParticleSpeed={0.005}
      linkDirectionalParticleColor={(link: Graph3DLink) => {
        const source = link.source as unknown;
        const sourceId =
          typeof source === "string" ? source : ((source as Graph3DNode | undefined)?.id ?? "");
        return colorsByNodeId.get(sourceId) ?? "#c4c4cc";
      }}
      d3VelocityDecay={0.26}
      cooldownTicks={200}
      warmupTicks={20}
      cameraPosition={{ x: 60, y: 30, z: 330 }}
      onEngineStop={onEngineStop}
      onBackgroundClick={() => onSelect(null)}
      onNodeClick={(node: Graph3DNode) => onSelect(node.id)}
    />
  );
}
