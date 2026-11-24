"use client";

import { useCallback } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import type { MemoryNode } from "@/lib/types";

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

// O pacote tipa os acessores com generics bem rígidos; usamos um cast único.
const ForceGraph = ForceGraph3D as unknown as React.ComponentType<Record<string, unknown>>;

const LABEL_SCALE = 0.058;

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
  const nodeThreeObject = useCallback(
    (node: Graph3DNode) => {
      const group = new THREE.Group();
      const radius = Math.cbrt(Math.max(1, node.val)) * 3.2;
      const selected = selectedId === node.id;
      const dimmed = matchedIds ? !matchedIds.has(node.id) : false;

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 24, 24),
        new THREE.MeshLambertMaterial({
          color: selected ? 0xffffff : 0xd8d8d8,
          emissive: selected ? 0x3a3a3a : 0x0a0a0a,
          transparent: dimmed,
          opacity: dimmed ? 0.16 : 1,
        }),
      );
      group.add(sphere);

      // halo suave em volta do nó
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 2.1, 16, 16),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: dimmed ? 0.01 : selected ? 0.1 : 0.04,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(halo);

      if (selected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(radius * 1.55, radius * 1.75, 48),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.55,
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
      width={width}
      height={height}
      graphData={{ nodes, links, }}
      backgroundColor="rgba(0,0,0,0)"
      rendererConfig={{ antialias: true, alpha: true }}
      showNavInfo={false}
      nodeId="id"
      nodeVal={(node: Graph3DNode) => node.val}
      nodeLabel={(node: Graph3DNode) => node.title}
      nodeThreeObject={nodeThreeObject}
      nodeThreeObjectExtend={false}
      linkColor={() => "rgba(170,170,170,0.32)"}
      linkOpacity={0.7}
      linkWidth={0.6}
      linkDirectionalParticles={2}
      linkDirectionalParticleWidth={1.1}
      linkDirectionalParticleSpeed={0.005}
      linkDirectionalParticleColor={() => "#c4c4c4"}
      d3VelocityDecay={0.28}
      cooldownTicks={160}
      warmupTicks={30}
      cameraPosition={{ x: 0, y: 40, z: 260 }}
      onEngineStop={onEngineStop}
      onBackgroundClick={() => onSelect(null)}
      onNodeClick={(node: Graph3DNode) => onSelect(node.id)}
    />
  );
}
