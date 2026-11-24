import * as THREE from "three";
import { renderAvatarSvg } from "open-bot-avatar";
import { avatarForRegion } from "@/lib/avatar";

/**
 * As bolinhas que viajavam pelas conexões agora são os mesmos avatares
 * emocionais do app — em 3D.
 *
 * Como funciona a otimização:
 * - a arte de cada região é renderizada uma única vez num canvas e vira uma
 *   textura de cartão (mesma definição/personagem dos avatares 2D);
 * - todos os cartões de uma região são um `InstancedMesh` (1 draw call por
 *   região), compartilhando a mesma geometria e a mesma textura;
 * - o brilho de todos os avatares é outro `InstancedMesh` único;
 * - o cartão tem espessura e chanfro reais, é iluminado pela cena e acompanha
 *   a câmera no eixo vertical, então se comporta como objeto 3D no grafo.
 */

const MAX_AVATARS = 64;
const CARD_SCALE = 5.2;
const CARD_THICKNESS = 0.07;
const TRAVEL_SPEED = 0.00019;
const BOB_AMPLITUDE = 1.1;
const TEXTURE_SIZE = 256;

type Point = { x?: number; y?: number; z?: number };
type Endpoint = string | (Point & { id?: string }) | null | undefined;

export type AvatarLink = {
  id: string;
  source: Endpoint;
  target: Endpoint;
};

export type AvatarFleetNode = Point & {
  id?: string;
  region: string;
  color: string;
};

type NodesById = Map<string, AvatarFleetNode>;

function roundedRect(shape: THREE.Shape, x: number, y: number, size: number, radius: number) {
  const r = Math.min(radius, size / 2);
  shape.moveTo(x + r, y);
  shape.lineTo(x + size - r, y);
  shape.quadraticCurveTo(x + size, y, x + size, y + r);
  shape.lineTo(x + size, y + size - r);
  shape.quadraticCurveTo(x + size, y + size, x + size - r, y + size);
  shape.lineTo(x + r, y + size);
  shape.quadraticCurveTo(x, y + size, x, y + size - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/** Cartão com cantos arredondados e chanfro: um objeto 3D fino, não um sprite. */
function buildCardGeometry() {
  const shape = roundedRect(new THREE.Shape(), -0.5, -0.5, 1, 0.2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: CARD_THICKNESS,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geometry.center();
  geometry.computeBoundingBox();

  const box = geometry.boundingBox;
  const position = geometry.getAttribute("position");
  if (box) {
    const width = box.max.x - box.min.x || 1;
    const height = box.max.y - box.min.y || 1;
    const uv = new Float32Array(position.count * 2);
    for (let index = 0; index < position.count; index += 1) {
      uv[index * 2] = (position.getX(index) - box.min.x) / width;
      uv[index * 2 + 1] = (position.getY(index) - box.min.y) / height;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }

  return geometry;
}

function drawPlate(ctx: CanvasRenderingContext2D, color: string) {
  const size = TEXTURE_SIZE;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = "#0b0c12";
  ctx.fillRect(0, 0, size, size);

  const tint = ctx.createRadialGradient(size / 2, size * 0.4, 0, size / 2, size * 0.4, size * 0.78);
  tint.addColorStop(0, hexToRgba(color, 0.22));
  tint.addColorStop(0.55, hexToRgba(color, 0.1));
  tint.addColorStop(1, hexToRgba(color, 0.02));
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, size, size);

  // base mais escura embaixo, para o personagem ganhar contraste
  const shade = ctx.createLinearGradient(0, size * 0.45, 0, size);
  shade.addColorStop(0, "rgba(6,7,11,0)");
  shade.addColorStop(1, "rgba(6,7,11,0.5)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);

  // borda interna na cor da energia
  ctx.strokeStyle = hexToRgba(color, 0.75);
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, size - 12, size - 12);
}

function drawAvatar(ctx: CanvasRenderingContext2D, image: CanvasImageSource, size: number, color: string) {
  const art = Math.round(size * 0.72);
  const offset = Math.round((size - art) / 2);
  // brilho na cor da energia: o personagem se destaca do vidro escuro
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 22;
  ctx.drawImage(image, offset, offset, art, art);
  ctx.restore();
  ctx.drawImage(image, offset, offset, art, art);
}

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16) || 160;
  const g = parseInt(value.slice(2, 4), 16) || 160;
  const b = parseInt(value.slice(4, 6), 16) || 160;
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Textura do cartão de uma região: a moldura é pintada na hora (o avatar aparece
 * assim que o SVG termina de carregar, sem bloquear o grafo).
 */
function createCardTexture(regionId: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");

  if (ctx) drawPlate(ctx, color);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  if (ctx) {
    const avatar = avatarForRegion(regionId);
    const svg = renderAvatarSvg(avatar.definition, {
      color,
      size: TEXTURE_SIZE,
      time: 0,
      state: "idle",
      mood: "neutral",
      depth: 7,
    });
    const image = new Image();
    image.onload = () => {
      drawPlate(ctx, color);
      drawAvatar(ctx, image, TEXTURE_SIZE, color);
      texture.needsUpdate = true;
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  return texture;
}

function resolve(endpoint: Endpoint, nodes: NodesById): AvatarFleetNode | null {
  if (!endpoint) return null;
  if (typeof endpoint === "string") return nodes.get(endpoint) ?? null;
  return endpoint as AvatarFleetNode;
}

type RegionGroup = {
  mesh: THREE.InstancedMesh;
  texture: THREE.CanvasTexture;
  face: THREE.MeshLambertMaterial;
  side: THREE.MeshLambertMaterial;
  slots: number;
};

type Entry = {
  link: AvatarLink;
  region: string;
  slot: number;
};

export type ConnectionAvatars = ReturnType<typeof createConnectionAvatars>;

export function createConnectionAvatars() {
  const object = new THREE.Group();
  object.name = "connection-avatars";

  const geometry = buildCardGeometry();
  const groups = new Map<string, RegionGroup>();
  let entries: Entry[] = [];
  let signature = "";

  const glowGeometry = new THREE.SphereGeometry(1, 10, 7);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.InstancedMesh(glowGeometry, glowMaterial, MAX_AVATARS);
  glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glow.frustumCulled = false;
  glow.raycast = () => {};
  glow.count = 0;
  object.add(glow);

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const phases = new Float32Array(MAX_AVATARS);
  for (let index = 0; index < MAX_AVATARS; index += 1) {
    phases[index] = (index * 0.6180339887) % 1;
  }

  function groupFor(regionId: string) {
    const existing = groups.get(regionId);
    if (existing) return existing;

    const avatar = avatarForRegion(regionId);
    const texture = createCardTexture(regionId, avatar.color);
    const face = new THREE.MeshLambertMaterial({
      map: texture,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: 0.7,
    });
    const side = new THREE.MeshLambertMaterial({
      color: new THREE.Color(avatar.color).multiplyScalar(0.55),
    });

    const mesh = new THREE.InstancedMesh(geometry, [face, side], MAX_AVATARS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.count = 0;
    object.add(mesh);

    const group: RegionGroup = { mesh, texture, face, side, slots: 0 };
    groups.set(regionId, group);
    return group;
  }

  return {
    object,

    /**
     * Distribui as conexões entre os avatares (um por sinapse, com teto).
     * Cada região vira um InstancedMesh; conexões repetidas ganham fase própria.
     */
    setLinks(links: AvatarLink[], nodes: NodesById) {
      const nextSignature = `${links.length}:${links.map((link) => link.id).join("|")}:${links
        .map((link) => resolve(link.source, nodes)?.region ?? "")
        .join("|")}`;
      if (nextSignature === signature) return;
      signature = nextSignature;

      for (const group of groups.values()) {
        group.slots = 0;
        group.mesh.count = 0;
      }

      const total = Math.min(links.length, MAX_AVATARS);
      entries = [];

      for (let index = 0; index < total; index += 1) {
        const linkIndex = links.length > MAX_AVATARS ? Math.floor((index * links.length) / total) : index;
        const link = links[linkIndex];
        if (!link) continue;

        const source = resolve(link.source, nodes);
        const region = source?.region ?? "curiosidade";
        const group = groupFor(region);

        entries.push({ link, region, slot: group.slots });
        group.slots += 1;
        group.mesh.count = group.slots;

        tint.set(source?.color ?? "#8e8e9c");
        glow.setColorAt(entries.length - 1, tint);
      }

      glow.count = entries.length;
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
    },

    /** Posiciona e orienta cada cartão ao longo da sua conexão, a cada quadro. */
    update(nodes: NodesById, elapsed: number, camera: THREE.Vector3 | null) {
      if (entries.length === 0) return;

      const used = new Set<RegionGroup>();

      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]!;
        const group = groups.get(entry.region);
        if (!group) continue;

        const from = resolve(entry.link.source, nodes);
        const to = resolve(entry.link.target, nodes);

        if (!from || !to || typeof from.x !== "number" || typeof to.x !== "number") {
          dummy.position.set(0, 0, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          group.mesh.setMatrixAt(entry.slot, dummy.matrix);
          glow.setMatrixAt(index, dummy.matrix);
          used.add(group);
          continue;
        }

        const t = (elapsed * TRAVEL_SPEED + phases[index % MAX_AVATARS]!) % 1;
        const fromY = from.y ?? 0;
        const x = from.x + (to.x - from.x) * t;
        const z = (from.z ?? 0) + ((to.z ?? 0) - (from.z ?? 0)) * t;
        const y =
          fromY +
          ((to.y ?? 0) - fromY) * t +
          Math.sin(elapsed * 0.0016 + index * 1.7) * BOB_AMPLITUDE;

        dummy.position.set(x, y, z);
        // Virado para a câmera no eixo vertical + leve inclinação: o cartão tem
        // espessura e chanfro, então a leitura 3D aparece conforme o grafo gira.
        dummy.rotation.set(
          -0.16 + Math.sin(elapsed * 0.0011 + index) * 0.07,
          camera ? Math.atan2(camera.x - x, camera.z - z) : 0,
          Math.sin(elapsed * 0.0009 + index * 0.7) * 0.05,
        );
        dummy.scale.setScalar(CARD_SCALE);
        dummy.updateMatrix();
        group.mesh.setMatrixAt(entry.slot, dummy.matrix);

        dummy.scale.setScalar(CARD_SCALE * 0.6);
        dummy.updateMatrix();
        glow.setMatrixAt(index, dummy.matrix);

        used.add(group);
      }

      for (const group of used) group.mesh.instanceMatrix.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true;
    },

    dispose() {
      object.clear();
      geometry.dispose();
      glowGeometry.dispose();
      glowMaterial.dispose();
      glow.dispose();
      for (const group of groups.values()) {
        group.texture.dispose();
        group.face.dispose();
        group.side.dispose();
        group.mesh.dispose();
      }
      groups.clear();
      entries = [];
    },
  };
}
