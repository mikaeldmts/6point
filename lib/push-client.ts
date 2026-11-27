"use client";

/**
 * Push do navegador no lado do cliente (PWA).
 *
 * Compartilhado entre o botão discreto do cabeçalho (`PushSetup`) e o menu de
 * configurações (`NotificationSettings`), para que ligar/desligar as
 * notificações tenha um comportamento só.
 */

export type PushState = "unsupported" | "denied" | "subscribed" | "granted" | "default";

const urlBase64ToUint8Array = (base64: string) => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
};

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Estado atual: assinatura ativa, permissão dada, pendente, negada ou sem suporte. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const existing = registration ? await registration.pushManager.getSubscription() : null;
    if (existing) return "subscribed";
  } catch {
    // segue para o estado da permissão
  }

  return Notification.permission === "granted" ? "granted" : "default";
}

/** Pede permissão, cria a assinatura e registra no servidor. */
export async function enablePush(): Promise<boolean> {
  if (!pushSupported()) return false;

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;

  const response = await fetch("/api/push");
  if (!response.ok) return false;
  const { publicKey } = (await response.json()) as { publicKey: string };

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  const saved = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });

  return saved.ok;
}

/** Remove a assinatura deste navegador (servidor + navegador). */
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;

  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;

  await fetch(`/api/push?endpoint=${encodeURIComponent(subscription.endpoint)}`, {
    method: "DELETE",
  }).catch(() => {});
  await subscription.unsubscribe().catch(() => {});
}
