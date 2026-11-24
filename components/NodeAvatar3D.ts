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
 * A geometria de cada região é montada uma única vez e clonada por nó, porque o
 * force-graph descarta as geometrias dos nós que saem do grafo.
 */

const UNIT = 0.01; // uma unidade do viewBox 0 0 100 100
const DEPTH = 22; // espessura do corpo, em unidades do viewBox
const BEVEL = 5;

const BODY_CACHE = new Map<string, THREE.BufferGeometry>();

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
      bevelSegments: 3,
      curveSegments: 9,
    });
    // SVG tem o eixo y para baixo; aqui vira um objeto centrado no nó.
    geometry.scale(UNIT, -UNIT, UNIT);
    geometry.translate(-0.5, 0.5, 0);
  } else {
    geometry = new THREE.SphereGeometry(0.46, 18, 12);
  }

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) geometry.translate(0, 0, -(box.min.z + box.max.z) / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  BODY_CACHE.set(regionId, geometry);
  return geometry;
}

export type NodeAvatar = {
  region: string;
  group: THREE.Group;
  body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  eyes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  radius: number;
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

  const geometry = bodyGeometryFor(regionId).clone();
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
  const eyeWidth = 0.042 * eyeScale;
  const eyeHeight = 0.112 * eyeScale;
  const eyeGeometry = new THREE.CapsuleGeometry(
    eyeWidth / 2,
    Math.max(0.004, eyeHeight - eyeWidth),
    4,
    10,
  );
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

  // Escala uma vez: o avatar ocupa cerca de duas vezes o raio antigo do nó.
  group.scale.setScalar(radius * 2.5);

  return {
    region: regionId,
    group,
    body,
    eyes,
    radius,
    dispose() {
      geometry.dispose();
      material.dispose();
      eyeGeometry.dispose();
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
