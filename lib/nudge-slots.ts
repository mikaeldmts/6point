/**
 * Horários da pergunta do dia (fuso de São Paulo).
 *
 * Módulo sem dependências: o servidor (`lib/nudges`) e o app Android
 * (`lib/native-notifications`) precisam dos mesmos horários.
 */
export const NUDGE_SLOTS = ["09:00", "15:00", "20:30"] as const;
