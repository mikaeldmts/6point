import * as THREE from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { avatarForRegion } from "@/lib/avatar";

/**
 * O nó do grafo é o próprio avatar 3D do sentimento.
 *
 * A silhueta da região (a mesma arte do avatar 2D) vira um sólido extrudado com
 * chanfro e os olhos são cápsulas 3D na frente da face. Nada de sprite nem de
 * cartão virado para a câmera: o objeto tem volume, recebe a luz da cena e
 * mostra a espessura quando o grafo gira.
 *
 * Desempenho: a geometria é compartilhada entre todos os nós da mesma região
 * (antes cada nó clonava a extrusão inteira — dezenas de milhares de vértices
 * duplicados na GPU). Só o material é por nó, porque a cor/opacidade muda com a
 * seleção. O `dispose` das geometrias compartilhadas é neutralizado para o
 * force-graph não liberar buffers que os outros nós ainda usam.
 */

const UNIT = 0.01; // uma unidade do viewBox 0 0 100 100
const DEPTH = 22; // espessura do corpo, em unidades do viewBox
const BEVEL = 5;

const BODY_CACHE = new Map<string, THREE.BufferGeometry>();
const EYE_CACHE = new Map<number, THREE.CapsuleGeometry>();
const SHARED_GEOMETRIES = new Set<THREE.BufferGeometry>();

/** Marca a geometria como vitalícia: tolera o dispose do force-graph. */
function shareGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
  if (!SHARED_GEOMETRIES.has(geometry)) {
    SHARED_GEOMETRIES.add(geometry);
    geometry.dispose = () => {};
  }
  return geometry;
}

function shapesFor(path: string): THREE.Shape[] {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${path}"/></svg>`;
  const data = new SVGLoader().parse(svg);
  return data.paths.flatMap((item) => item.toShapes());
}

function bodyGeometryFor(regionId: string) {
  const cached = BODY_CACHE.get(regionId);
  if (cached) return cached;

  const shapes = shapesFor(avatarForRegion(regionId).definition.body.path);

  let geometry: THREE.BufferGeometry;
  if (shapes.length > 0) {
    geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: BEVEL * 0.7,
      // menos segmentos: o chanfro continua redondo e o grafo fica mais leve
      bevelSegments: 2,
      curveSegments: 6,
    });
    // SVG tem o eixo y para baixo; aqui vira um objeto centrado no nó.
    geometry.scale(UNIT, -UNIT, UNIT);
    geometry.translate(-0.5, 0.5, 0);
  } else {
    geometry = new THREE.SphereGeometry(0.46, 14, 10);
  }

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) geometry.translate(0, 0, -(box.min.z + box.max.z) / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  shareGeometry(geometry);
  BODY_CACHE.set(regionId, geometry);
  return geometry;
}

function eyeGeometryFor(eyeScale: number) {
  const key = Math.round(eyeScale * 100);
  const cached = EYE_CACHE.get(key);
  if (cached) return cached;

  const eyeWidth = 0.042 * eyeScale;
  const eyeHeight = 0.112 * eyeScale;
  const geometry = new THREE.CapsuleGeometry(
    eyeWidth / 2,
    Math.max(0.004, eyeHeight - eyeWidth),
    3,
    8,
  );
  shareGeometry(geometry);
  EYE_CACHE.set(key, geometry);
  return geometry;
}

export type NodeAvatar = {
  region: string;
  group: THREE.Group;
  body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  eyes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  radius: number;
  /** Escala natural do personagem (sem hover/pop): a animação multiplica por ela. */
  baseScale: number;
  dispose: () => void;
};

/** Corpo + olhos 3D de um sentimento, com o tamanho do nó. */
export function createNodeAvatar(
  regionId: string,
  radius: number,
  color: THREE.Color,
): NodeAvatar {
  const avatar = avatarForRegion(regionId);
  const group = new THREE.Group();

  const geometry = bodyGeometryFor(regionId);
  const material = new THREE.MeshLambertMaterial({
    color: color.clone(),
    emissive: color.clone().multiplyScalar(0.3),
    transparent: true,
    opacity: 1,
  });

  const body = new THREE.Mesh(geometry, material);
  group.add(body);

  // Olhos: as mesmas medidas do renderer 2D (4 x 11 unidades), em cápsulas 3D.
  const definition = avatar.definition;
  const eyeScale = definition.eyes.scale ?? 1;
  const eyeGeometry = eyeGeometryFor(eyeScale);
  const eyeMaterial = new THREE.MeshBasicMaterial({
    color: 0x101018,
    transparent: true,
    opacity: 1,
  });

  const front = (geometry.boundingBox?.max.z ?? DEPTH * UNIT * 0.5) * 0.9;
  const eyes: NodeAvatar["eyes"] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    eye.position.set(
      definition.eyes.x * UNIT - 0.5 + (side * definition.eyes.spacing * 0.5) * UNIT,
      (50 - definition.eyes.y) * UNIT,
      front,
    );
    group.add(eye);
    eyes.push(eye);
  }

  // Escala um vez: o avatar ocupa cerca de duas vezes o raio antigo do nó.
  const baseScale = radius * 2.5;
  group.scale.setScalar(baseScale);

  return {
    region: regionId,
    group,
    body,
    eyes,
    radius,
    baseScale,
    dispose() {
      // geometria é compartilhada: só o material (único por nó) sai da GPU
      material.dispose();
      eyeMaterial.dispose();
    },
  };
}

/**
 * Vira o personagem para a câmera, com um leve balanço e inclinação: é o que
 * faz o volume e o chanfro aparecerem enquanto o grafo gira.
 */
export function poseNodeAvatar(
  avatar: NodeAvatar,
  node: { x?: number; y?: number; z?: number },
  camera: THREE.Vector3 | null,
  time: number,
  phase: number,
) {
  const x = node.x ?? 0;
  const z = node.z ?? 0;
  const yaw = camera ? Math.atan2(camera.x - x, camera.z - z) : 0;

  avatar.group.rotation.set(
    Math.sin(time * 1.15 + phase) * 0.06,
    yaw - 0.16 + Math.sin(time * 0.8 + phase) * 0.22,
    Math.sin(time * 0.95 + phase * 1.7) * 0.055,
  );
  avatar.group.position.y = Math.sin(time * 1.5 + phase) * avatar.radius * 0.06;
}
