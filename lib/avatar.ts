import { getExample, type AvatarDefinition } from "open-bot-avatar";
import { EMOTION_REGIONS } from "@/lib/emotions";

/**
 * Cada região emocional ganha um personagem próprio.
 * A definição segue o contrato do Open Bot Avatar: um path em 0 0 100 100 + olhos.
 * A cor, o volume, o olhar e a animação ficam a cargo do renderer.
 */
const CUSTOM: Record<string, AvatarDefinition> = {
  amor: {
    version: 1,
    id: "heart",
    name: "Coração",
    body: {
      path: "M50 86C25 70 14 57 14 43C14 30 24 21 35 21C42 21 47 25 50 30C53 25 58 21 65 21C76 21 86 30 86 43C86 57 75 70 50 86Z",
    },
    eyes: { x: 50, y: 45, spacing: 13, scale: 1 },
  },
  paixao: {
    version: 1,
    id: "flame",
    name: "Chama",
    body: {
      path: "M50 8C58 24 78 38 78 58C78 75 65 88 50 88C35 88 22 75 22 58C22 43 31 35 38 27C41 35 46 39 50 40C53 30 51 18 50 8Z",
    },
    eyes: { x: 50, y: 60, spacing: 12, scale: 0.95 },
  },
  alegria: {
    version: 1,
    id: "sun",
    name: "Sol",
    body: {
      path: "M50 24A28 28 0 1 0 50 80A28 28 0 1 0 50 24ZM43 8H57V21H43ZM43 83H57V92H43ZM8 43H21V57H8ZM79 43H92V57H79Z",
    },
    eyes: { x: 50, y: 52, spacing: 13, scale: 1.05 },
  },
  tristeza: {
    version: 1,
    id: "cloud",
    name: "Nuvem",
    body: {
      path: "M28 79C16 79 9 71 9 61C9 50 17 43 27 42C29 28 40 18 52 18C66 18 77 29 78 43C87 46 92 53 92 62C92 72 85 79 74 79Z",
    },
    eyes: { x: 49, y: 52, spacing: 12, scale: 1 },
  },
  saudade: {
    version: 1,
    id: "moon",
    name: "Lua",
    body: {
      path: "M42 8A34 34 0 1 0 42 76A34 34 0 1 0 42 8ZM60 12A30 30 0 1 1 60 72A30 30 0 1 1 60 12Z",
    },
    eyes: { x: 21, y: 42, spacing: 10, scale: 0.9 },
  },
  medo: {
    version: 1,
    id: "shield",
    name: "Escudo",
    body: {
      path: "M50 8L84 22V50C84 70 69 83 50 91C31 83 16 70 16 50V22L50 8Z",
    },
    eyes: { x: 50, y: 47, spacing: 13, scale: 1 },
  },
  ansiedade: {
    version: 1,
    id: "storm",
    name: "Tempestade",
    body: {
      path: "M28 62C17 62 10 55 10 46C10 36 18 29 27 28C29 16 39 8 50 8C63 8 73 17 74 30C83 32 88 38 88 47C88 56 81 62 71 62H61L47 84H56L50 94L70 68H60L66 62Z",
    },
    eyes: { x: 48, y: 38, spacing: 12, scale: 1 },
  },
  raiva: {
    version: 1,
    id: "bomb",
    name: "Bomba",
    body: {
      path: "M46 26A32 32 0 1 0 46 90A32 32 0 1 0 46 26ZM62 28C68 20 74 15 82 10L87 17C79 23 73 28 68 36Z",
    },
    eyes: { x: 46, y: 58, spacing: 13, scale: 1 },
  },
  esperanca: {
    version: 1,
    id: "star",
    name: "Estrela",
    body: {
      path: "M50 6L61 36H94L67 55L77 88L50 68L23 88L33 55L6 36H39Z",
    },
    eyes: { x: 50, y: 50, spacing: 11, scale: 0.95 },
  },
  vergonha: {
    version: 1,
    id: "drop",
    name: "Gota",
    body: {
      path: "M50 8C50 8 84 46 84 63C84 82 69 93 50 93C31 93 16 82 16 63C16 46 50 8 50 8Z",
    },
    eyes: { x: 50, y: 64, spacing: 12, scale: 1 },
  },
  tedio: {
    version: 1,
    id: "clock",
    name: "Relógio",
    body: {
      path: "M50 18A34 34 0 1 0 50 86A34 34 0 1 0 50 18ZM43 6H57V20H43ZM36 84H48V92H36ZM52 84H64V92H52Z",
    },
    eyes: { x: 50, y: 49, spacing: 12, scale: 1 },
  },
};

const BUILT_IN: Record<string, string> = {
  humor: "controller",
  gratidao: "watering-can",
  calma: "sprout",
  confianca: "barbell",
  curiosidade: "lightbulb",
};

const DEFINITIONS = new Map<string, AvatarDefinition>();

for (const [regionId, definition] of Object.entries(CUSTOM)) {
  DEFINITIONS.set(regionId, definition);
}

for (const [regionId, exampleId] of Object.entries(BUILT_IN)) {
  const definition = getExample(exampleId);
  if (definition) DEFINITIONS.set(regionId, definition);
}

const FALLBACK_ID = "curiosidade";

export type RegionAvatar = {
  /** id da região emocional */
  id: string;
  label: string;
  color: string;
  definition: AvatarDefinition;
};

export function avatarForRegion(regionId?: string | null): RegionAvatar {
  const region =
    EMOTION_REGIONS.find((item) => item.id === regionId) ??
    EMOTION_REGIONS.find((item) => item.id === FALLBACK_ID)!;

  return {
    id: region.id,
    label: region.label,
    color: region.color,
    definition: DEFINITIONS.get(region.id) ?? DEFINITIONS.get(FALLBACK_ID)!,
  };
}

export function hasAvatar(regionId: string): boolean {
  return DEFINITIONS.has(regionId);
}

/** Cor do corpo do avatar: a mesma energia da região. */
export function avatarColor(regionId?: string | null): string {
  return avatarForRegion(regionId).color;
}
