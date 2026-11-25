"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import type { MemoryNode } from "@/lib/types";
import { EMOTION_REGIONS, nodeAnchor, nodeRegion, regionCenter } from "@/lib/emotions";
import type { EmotionRegion } from "@/lib/emotions";
import { createNodeAvatar, poseNodeAvatar, type NodeAvatar } from "@/components/NodeAvatar3D";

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
  /** Tema claro: rótulos e anéis precisam de tinta escura para aparecer. */
  light?: boolean;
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
const LABEL_MAX_CHARS = 26;
/** Acima disso, só o nó ativo mostra rótulo — o resto aparece no hover. */
const DENSE_NODES = 40;

const WHITE = new THREE.Color(0xffffff);
/** Tinta dos rótulos por tema (o sprite multiplica o texto branco do canvas). */
const LABEL_DARK = 0xbfc6d2;
const LABEL_LIGHT = 0x3b2350;
const RING_DARK = 0xffffff;
const RING_LIGHT = 0x2b1436;

type NodePulse = {
  group: THREE.Group;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
};

type NodeVisual = {
  group: THREE.Group;
  /** O nó é o avatar 3D do seu sentimento. */
  avatar: NodeAvatar;
  halo: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  selectionRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | null;
  pulse: NodePulse | null;
  label: THREE.Sprite | null;
  radius: number;
  color: THREE.Color;
  /** Nó atual: o loop de animação lê a posição viva da simulação. */
  node: Graph3DNode | null;
  /** Fase própria para o balanço de cada personagem não sincronizar. */
  phase: number;
  /** Quando o nó entrou na cena: alimenta a animação de nascimento. */
  bornAt: number;
  /** Escala animada (hover/seleção), independente da escala natural. */
  scale: number;
};

type VisualState = {
  selectedId: string | null;
  matchedIds: Set<string> | null;
  workingIds: Set<string> | null;
  dense: boolean;
  light: boolean;
};

/**
 * Brilho suave atrás de cada constelação — só das regiões que têm nós.
 * Textura menor (128px) e sem blending aditivo no claro: menos preenchimento de
 * tela por sprite, que era o maior custo de GPU do mapa.
 */
function buildRegionHubs(light: boolean, regions: EmotionRegion[]) {
  const group = new THREE.Group();
  const sprites: THREE.Sprite[] = [];

  for (const region of regions) {
    const size = 128;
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

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: light ? 0.22 : 0.42,
      depthWrite: false,
      blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
    });

    const sprite = new THREE.Sprite(material);
    const scale = region.radius * 3.4;
    sprite.scale.set(scale, scale, 1);
    const [cx, cy, cz] = regionCenter(region);
    sprite.position.set(cx, cy, cz);
    sprite.userData.baseOpacity = material.opacity;
    sprite.userData.phase = sprites.length * 0.9;
    sprites.push(sprite);
    group.add(sprite);
  }

  group.userData.sprites = sprites;
  return group;
}

/** Rótulo do nó como sprite (canvas -> textura): sempre de frente para a câmera. */
function createLabelSprite(text: string) {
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
  // Branco puro: brilho e transparência vêm do material, sem redesenhar o canvas.
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      color: 0xbfc6d2,
      opacity: 0.74,
    }),
  );
  sprite.scale.set(canvas.width * LABEL_SCALE, canvas.height * LABEL_SCALE, 1);
  sprite.userData.text = text;
  return sprite;
}

function createVisual(
  radius: number,
  regionId: string,
  color: THREE.Color,
  phase: number,
): NodeVisual {
  const group = new THREE.Group();

  const avatar = createNodeAvatar(regionId, radius, color);
  group.add(avatar.group);

  // halo suave na cor da energia do nó
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 2.2, 12, 8),
    new THREE.MeshBasicMaterial({
      color: color.clone(),
      transparent: true,
      opacity: 0.05,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  group.add(halo);

  return {
    group,
    avatar,
    halo,
    selectionRing: null,
    pulse: null,
    label: null,
    radius,
    color: color.clone(),
    node: null,
    phase,
    bornAt: typeof performance === "undefined" ? Date.now() : performance.now(),
    scale: 1,
  };
}

function ensureSelectionRing(visual: NodeVisual, color = RING_DARK) {
  if (visual.selectionRing) {
    visual.selectionRing.material.color.set(color);
    return visual.selectionRing;
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(visual.radius * 1.55, visual.radius * 1.78, 40),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  visual.selectionRing = ring;
  visual.group.add(ring);
  return ring;
}

function ensurePulse(visual: NodeVisual, ringColor = RING_DARK) {
  if (visual.pulse) {
    visual.pulse.ring.material.color.set(ringColor);
    return visual.pulse;
  }
  const group = new THREE.Group();

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(visual.radius * 2.6, 12, 8),
    new THREE.MeshBasicMaterial({
      color: visual.color.clone(),
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  group.add(halo);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(visual.radius * 1.7, visual.radius * 2, 40),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(ring);

  visual.pulse = { group, ring, halo };
  visual.group.add(group);
  return visual.pulse;
}

/**
 * Aplica seleção, busca e criação no objeto que já existe. Antes cada clique
 * recriava todos os nós (geometria, materiais e texturas de rótulo); agora só
 * mudamos propriedades — nada é alocado no caminho do clique.
 */
function paintVisual(visual: NodeVisual, node: Graph3DNode, state: VisualState) {
  const selected = state.selectedId === node.id;
  const dimmed = state.matchedIds ? !state.matchedIds.has(node.id) : false;
  const working = state.workingIds?.has(node.id) ?? false;

  // Um avatar representante por nó: sentimento > região salva > assunto > fallback.
  const region = nodeRegion(node);
  visual.node = node;
  visual.color.set(region.color);

  // Sentimento editado troca o personagem do nó (e só ele).
  if (visual.avatar.region !== region.id) {
    visual.group.remove(visual.avatar.group);
    visual.avatar.dispose();
    visual.avatar = createNodeAvatar(region.id, visual.radius, visual.color);
    visual.group.add(visual.avatar.group);
  }

  const body = visual.avatar.body.material;
  body.color.copy(visual.color);
  body.emissive
    .copy(visual.color)
    .multiplyScalar(selected ? 0.9 : working ? 0.55 : 0.3);
  if (selected) body.emissive.lerp(WHITE, 0.12);
  body.opacity = dimmed ? 0.14 : 1;

  const eyeOpacity = dimmed ? 0.08 : 1;
  for (const eye of visual.avatar.eyes) eye.material.opacity = eyeOpacity;

  visual.halo.material.color.copy(visual.color);
  visual.halo.material.opacity = dimmed ? 0.01 : selected ? 0.16 : 0.05;

  const ringColor = state.light ? RING_LIGHT : RING_DARK;

  if (selected) {
    ensureSelectionRing(visual, ringColor).visible = true;
  } else if (visual.selectionRing) {
    visual.selectionRing.visible = false;
  }

  if (working) {
    const pulse = ensurePulse(visual, ringColor);
    pulse.group.visible = true;
    pulse.halo.material.opacity = 0.14;
  } else if (visual.pulse) {
    visual.pulse.group.visible = false;
  }

  const title =
    node.title.length > LABEL_MAX_CHARS ? `${node.title.slice(0, LABEL_MAX_CHARS)}…` : node.title;
  const wantsLabel = !state.dense || selected;

  if (wantsLabel) {
    if (visual.label && visual.label.userData.text !== title) {
      visual.group.remove(visual.label);
      visual.label.material.map?.dispose();
      visual.label.material.dispose();
      visual.label = null;
    }
    if (!visual.label) {
      const label = createLabelSprite(title || " ");
      if (label) {
        label.position.set(0, visual.radius + 2.6, 0);
        visual.group.add(label);
        visual.label = label;
      }
    }
  }

  if (visual.label) {
    visual.label.visible = wantsLabel;
    visual.label.material.color.set(selected ? (state.light ? RING_LIGHT : 0xffffff) : state.light ? LABEL_LIGHT : LABEL_DARK);
    visual.label.material.opacity = selected ? 0.95 : dimmed ? 0.16 : 0.82;
  }
}

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16) || 160;
  const g = parseInt(value.slice(2, 4), 16) || 160;
  const b = parseInt(value.slice(4, 6), 16) || 160;
  return `rgba(${r},${g},${b},${alpha})`;
}

function endpointId(value: unknown) {
  if (typeof value === "string") return value;
  return (value as { id?: string } | undefined)?.id ?? "";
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
  light = false,
  onSelect,
  onEngineStop,
}: GraphScene3DProps) {
  const graphRef = useRef<ForceGraphHandle | null>(null);
  const appliedCommand = useRef(-1);
  const visualsRef = useRef(new Map<string, NodeVisual>());
  /** Nó sob o cursor — lido pelo loop de animação, sem re-render. */
  const hoverRef = useRef<string | null>(null);
  /** Respeita quem pediu menos movimento no sistema. */
  const reduceMotion = useRef(false);

  const hubRegions = useMemo(() => {
    const present = new Set(nodes.map((node) => nodeRegion(node).id));
    return EMOTION_REGIONS.filter((region) => present.has(region.id));
  }, [nodes]);

  const hubGroup = useMemo(() => buildRegionHubs(light, hubRegions), [hubRegions, light]);
  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduceMotion.current = media.matches;
    const onChange = () => {
      reduceMotion.current = media.matches;
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Limita o pixel ratio: em telas retina o render virava 3x mais caro sem
  // ganho visível no grafo.
  useEffect(() => {
    const renderer = (
      graphRef.current as unknown as { renderer?: () => THREE.WebGLRenderer } | null
    )?.renderer?.();
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  }, []);

  const regionData = useMemo(() => {
    const colors = new Map<string, string>();
    for (const node of nodes) colors.set(node.id, nodeRegion(node).color);
    return { colors };
  }, [nodes]);

  const dense = nodes.length > DENSE_NODES;

  // O force-graph consulta o estado atual no instante em que desenha um nó novo.
  const stateRef = useRef<VisualState>({
    selectedId,
    matchedIds,
    workingIds: workingIds ?? null,
    dense,
    light,
  });
  stateRef.current = { selectedId, matchedIds, workingIds: workingIds ?? null, dense, light };

  // Um único loop para todas as animações: nada é alocado por quadro, o que
  // está fora da câmera nem é visitado e a pose roda a ~30fps (o suficiente para
  // parecer vivo sem custar o dobro).
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;

    let frame = 0;
    let lastPose = 0;
    let lastTime = 0;

    const frustum = new THREE.Frustum();
    const projection = new THREE.Matrix4();
    const sphere = new THREE.Sphere();

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);

      const time = now / 1000;
      const dt = lastTime ? Math.min(0.1, time - lastTime) : 0.016;
      lastTime = time;

      const camera = graph.camera?.() ?? null;
      if (camera) {
        camera.updateMatrixWorld();
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projection);
      }

      // constelações respirando — 16 sprites, custo desprezível
      const hubs = hubGroup.userData.sprites as THREE.Sprite[] | undefined;
      if (hubs && !reduceMotion.current) {
        for (const sprite of hubs) {
          const base = (sprite.userData.baseOpacity as number) ?? 0.4;
          const phase = (sprite.userData.phase as number) ?? 0;
          sprite.material.opacity = base * (0.72 + 0.28 * Math.sin(time * 0.7 + phase));
        }
      }

      if (now - lastPose < 33) return;
      lastPose = now;

      const hovered = hoverRef.current;
      const selected = stateRef.current.selectedId;
      const cameraPosition = camera?.position ?? null;

      for (const visual of visualsRef.current.values()) {
        const node = visual.node;
        if (!node) continue;

        // culling: só anima o que está em cena
        if (camera && cameraPosition) {
          sphere.center.set(node.x ?? 0, node.y ?? 0, node.z ?? 0);
          sphere.radius = visual.radius * 6;
          if (!frustum.intersectsSphere(sphere)) continue;
          if (cameraPosition.distanceToSquared(sphere.center) > 1_600_000) continue;
        }

        const age = now - visual.bornAt;
        let factor: number;

        if (age < 620) {
          // nasce com um "pop" elástico, como adesivo colando na tela
          const t = Math.min(1, age / 620);
          const eased = 1 - Math.pow(1 - t, 3);
          factor = 0.55 + eased * 0.45 + Math.sin(t * Math.PI) * 0.08;
          visual.scale = factor;
          visual.halo.material.opacity = Math.min(0.34, 0.05 + (1 - t) * 0.3);
        } else {
          const target = hovered === node.id ? 1.16 : selected === node.id ? 1.07 : 1;
          visual.scale += (target - visual.scale) * Math.min(1, dt * 12);
          factor = visual.scale;
        }

        visual.avatar.group.scale.setScalar(visual.avatar.baseScale * factor);

        // anéis dos nós em criação: brilham e giram enquanto o agente trabalha
        if (visual.pulse?.group.visible) {
          const wave = (Math.sin(time * 2.6) + 1) / 2;
          visual.pulse.group.scale.setScalar(1 + wave * 0.4);
          visual.pulse.ring.rotation.z = time * 0.9;
          visual.pulse.ring.material.opacity = 0.28 + wave * 0.5;
        }

        // anel de seleção girando devagar: mais vida, custo zero
        if (visual.selectionRing?.visible) {
          visual.selectionRing.rotation.z += dt * 0.9;
        }

        if (!reduceMotion.current) {
          poseNodeAvatar(visual.avatar, node, cameraPosition, time, visual.phase);
        }
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [hubGroup]);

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
      // as texturas dos brilhos são recriadas quando o mapa muda de regiões
      for (const sprite of (hubGroup.userData.sprites as THREE.Sprite[] | undefined) ?? []) {
        sprite.material.map?.dispose();
        sprite.material.dispose();
      }
    };
  }, [hubGroup]);

  // Só reaquece a simulação quando a constelação realmente muda: um refresh
  // que devolve os mesmos nós não deve fazer o grafo inteiro se mexer.
  const layoutSignature = useMemo(
    () => nodes.map((node) => `${node.id}:${nodeRegion(node).id}`).join("|"),
    [nodes],
  );
  const layoutRef = useRef("");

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

    if (layoutRef.current !== layoutSignature) {
      layoutRef.current = layoutSignature;
      graph.d3ReheatSimulation();
    }
  }, [layoutSignature, nodes]);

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

  // O callback dos nós precisa ser estável: se a identidade muda, o force-graph
  // descarta e recria os objetos de todos os nós.
  const nodeThreeObject = useCallback((node: Graph3DNode) => {
    const visuals = visualsRef.current;
    const radius = Math.round(Math.cbrt(Math.max(1, node.val)) * 320) / 100;
    const region = nodeRegion(node);

    let visual = visuals.get(node.id);
    if (!visual) {
      visual = createVisual(
        radius,
        region.id,
        new THREE.Color(region.color),
        visuals.size * 1.7,
      );
      visuals.set(node.id, visual);
    }

    paintVisual(visual, node, stateRef.current);
    return visual.group;
  }, []);

  // Seleção, busca, criação e título mudam só propriedades — sem recriar visual.
  useEffect(() => {
    const state: VisualState = {
      selectedId,
      matchedIds,
      workingIds: workingIds ?? null,
      dense: nodes.length > DENSE_NODES,
      light,
    };
    stateRef.current = state;

    const visuals = visualsRef.current;
    const alive = new Set<string>();

    for (const node of nodes) {
      alive.add(node.id);
      const visual = visuals.get(node.id);
      if (visual) paintVisual(visual, node, state);
    }

    // Nós removidos: o force-graph descarta o objeto; liberamos os materiais
    // (a geometria é compartilhada por região) e soltamos a referência.
    for (const [id, visual] of visuals) {
      if (alive.has(id)) continue;
      visual.avatar.dispose();
      visual.label?.material.map?.dispose();
      visual.label?.material.dispose();
      visuals.delete(id);
    }
  }, [light, matchedIds, nodes, selectedId, workingIds]);

  const nodeLabel = useCallback(
    (node: Graph3DNode) => `${node.title}${node.emotion ? ` · ${node.emotion}` : ""}`,
    [],
  );

  const nodeVal = useCallback((node: Graph3DNode) => node.val, []);

  // Cor da sinapse já em rgba: antes cada frame montava dezenas de strings novas.
  const linkColorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const link of links) {
      const hex = regionData.colors.get(endpointId(link.source)) ?? "#8e8e9c";
      map.set(link.id, hexToRgba(hex, 0.42));
    }
    return map;
  }, [links, regionData]);

  const linkColor = useCallback(
    (link: Graph3DLink) => linkColorById.get(link.id) ?? "rgba(142,142,156,0.42)",
    [linkColorById],
  );

  const particleColor = useCallback(
    (link: Graph3DLink) => linkColorById.get(link.id) ?? "rgba(142,142,156,0.6)",
    [linkColorById],
  );

  // Partículas só nas sinapses de um mapa pequeno: dá o efeito de energia
  // correndo pelo grafo sem pesar em mapas grandes.
  const particleCount = useCallback(
    () => (reduceMotion.current || links.length > 120 ? 0 : 1),
    [links.length],
  );

  const handleBackgroundClick = useCallback(() => onSelect(null), [onSelect]);

  const handleNodeClick = useCallback((node: Graph3DNode) => onSelect(node.id), [onSelect]);

  const handleNodeHover = useCallback((node: Graph3DNode | null) => {
    hoverRef.current = node?.id ?? null;
  }, []);

  return (
    <ForceGraph
      ref={graphRef}
      width={width}
      height={height}
      graphData={graphData}
      backgroundColor="rgba(0,0,0,0)"
      // Os avatares dos nós continuam se mexendo com a simulação parada, então
      // o desenho não pausa.
      rendererConfig={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      autoPauseRedraw={false}
      showNavInfo={false}
      nodeId="id"
      nodeVal={nodeVal}
      nodeLabel={nodeLabel}
      nodeThreeObject={nodeThreeObject}
      nodeThreeObjectExtend={false}
      linkColor={linkColor}
      linkOpacity={0.75}
      linkWidth={0.7}
      linkDirectionalParticles={particleCount}
      linkDirectionalParticleWidth={1.7}
      linkDirectionalParticleSpeed={0.006}
      linkDirectionalParticleColor={particleColor}
      d3VelocityDecay={0.26}
      cooldownTicks={140}
      warmupTicks={12}
      onEngineStop={onEngineStop}
      onBackgroundClick={handleBackgroundClick}
      onNodeClick={handleNodeClick}
      onNodeHover={handleNodeHover}
    />
  );
}
