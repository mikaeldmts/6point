"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import type { MemoryNode } from "@/lib/types";
import { EMOTION_REGIONS, nodeAnchor, nodeRegion, regionCenter } from "@/lib/emotions";

export type Graph3DNode = MemoryNode & { val: number; x?: number; y?: number; z?: number };

export type Graph3DLink = {
  id: string;
  source: string;
  target: string;
  label: string | null;
};

/** Comandos de câmera enviados pela barra de ferramentas do mapa. */
export type GraphCameraCommand = {
  type: "zoom-in" | "zoom-out" | "reset" | "focus";
  nodeId?: string | null;
  /** Garante que o mesmo comando possa ser repetido. */
  nonce: number;
};

export type GraphScene3DProps = {
  nodes: Graph3DNode[];
  links: Graph3DLink[];
  matchedIds: Set<string> | null;
  selectedId: string | null;
  /** Nós que a IA está criando agora: ganham um anel pulsante. */
  workingIds?: Set<string> | null;
  width: number;
  height: number;
  cameraCommand?: GraphCameraCommand | null;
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
  cameraPosition: (
    position: { x: number; y: number; z: number },
    lookAt?: { x: number; y: number; z: number },
    transitionMs?: number,
  ) => void;
  camera?: () => THREE.Camera;
  controls?: () => { target: THREE.Vector3 };
};

type ForceGraphComponent = React.ComponentType<
  Record<string, unknown> & { ref?: React.Ref<ForceGraphHandle> }
>;

// O pacote tipa os acessores com generics bem rígidos; usamos um cast único.
const ForceGraph = ForceGraph3D as unknown as ForceGraphComponent;

const LABEL_SCALE = 0.062;

/** Brilho suave atrás de cada constelação, para separar as cores por assunto. */
function buildRegionHubs() {
  const group = new THREE.Group();

  for (const region of EMOTION_REGIONS) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, hexToRgba(region.color, 0.34));
    gradient.addColorStop(0.45, hexToRgba(region.color, 0.12));
    gradient.addColorStop(1, hexToRgba(region.color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const scale = region.radius * 3.4;
    sprite.scale.set(scale, scale, 1);
    const [cx, cy, cz] = regionCenter(region);
    sprite.position.set(cx, cy, cz);
    group.add(sprite);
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
  workingIds,
  width,
  height,
  cameraCommand,
  onSelect,
  onEngineStop,
}: GraphScene3DProps) {
  const graphRef = useRef<ForceGraphHandle | null>(null);
  const appliedCommand = useRef(-1);

  const hubGroup = useMemo(() => buildRegionHubs(), []);

  // Anéis dos nós em criação: brilham e giram enquanto o agente trabalha.
  const pulseRings = useRef(new Map<string, THREE.Mesh>());
  const pulseSeq = useRef(0);

  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      const t = now / 1000;
      for (const [key, ring] of pulseRings.current) {
        // o force-graph recria os objetos quando os dados mudam: remove os órfãos
        if (!ring.parent) {
          pulseRings.current.delete(key);
          continue;
        }
        const wave = (Math.sin(t * 2.6) + 1) / 2;
        ring.scale.setScalar(1 + wave * 0.4);
        ring.rotation.z = t * 0.9;
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.28 + wave * 0.5;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      pulseRings.current.clear();
    };
  }, []);

  // O brilho das constelações é adicionado direto na cena do force-graph.
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    const scene = (graph as unknown as { scene?: () => THREE.Scene }).scene?.();
    if (!scene) return;

    scene.add(hubGroup);

    const frame = setTimeout(() => {
      if (typeof graph.cameraPosition === "function") {
        graph.cameraPosition({ x: 30, y: 22, z: 275 }, { x: 0, y: 0, z: 0 }, 0);
      }
    }, 250);

    return () => {
      clearTimeout(frame);
      scene.remove(hubGroup);
    };
  }, [hubGroup]);

  // Cada nó é ancorado na constelação do seu sentimento: os assuntos se
  // organizam por energia, mesmo sem nenhuma conexão.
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

  // Zoom, recentralizar e voar até um nó: dá ao mapa os controles de um app.
  useEffect(() => {
    if (!cameraCommand || appliedCommand.current === cameraCommand.nonce) return;
    const graph = graphRef.current;
    if (!graph) return;
    appliedCommand.current = cameraCommand.nonce;

    if (cameraCommand.type === "reset") {
      graph.cameraPosition({ x: 30, y: 22, z: 275 }, { x: 0, y: 0, z: 0 }, 700);
      return;
    }

    if (cameraCommand.type === "focus") {
      const node = nodes.find((item) => item.id === cameraCommand.nodeId);
      if (!node) return;
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const z = node.z ?? 0;
      const distance = Math.hypot(x, y, z) || 1;
      const ratio = 1 + 78 / distance;
      graph.cameraPosition({ x: x * ratio, y: y * ratio, z: z * ratio }, { x, y, z }, 900);
      return;
    }

    const camera = graph.camera?.();
    if (!camera) return;
    const target = graph.controls?.()?.target ?? new THREE.Vector3(0, 0, 0);
    const factor = cameraCommand.type === "zoom-in" ? 0.78 : 1.28;
    const next = camera.position.clone().sub(target).multiplyScalar(factor).add(target);
    graph.cameraPosition({ x: next.x, y: next.y, z: next.z }, target, 260);
  }, [cameraCommand, nodes]);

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
          opacity: dimmed ? 0.01 : selected ? 0.16 : 0.05,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(halo);

      if (workingIds?.has(node.id)) {
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 2.6, 16, 16),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.14,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        group.add(halo);

        const pulse = new THREE.Mesh(
          new THREE.RingGeometry(radius * 1.7, radius * 2, 48),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.7,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        group.add(pulse);
        pulseRings.current.set(`${node.id}:${pulseSeq.current++}`, pulse);
      }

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

      // Com o mapa cheio, só o nó ativo ganha rótulo — o resto aparece no hover.
      const dense = nodes.length > 40;
      if (!dense || selected) {
        const title = node.title.length > 26 ? `${node.title.slice(0, 26)}…` : node.title;
        const label = createLabel(title || " ", selected, dimmed);
        if (label) {
          label.position.set(0, radius + 2.6, 0);
          group.add(label);
        }
      }

      return group;
    },
    [matchedIds, nodes.length, selectedId, workingIds],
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
      onEngineStop={onEngineStop}
      onBackgroundClick={() => onSelect(null)}
      onNodeClick={(node: Graph3DNode) => onSelect(node.id)}
    />
  );
}
