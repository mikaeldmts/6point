// 6point — service worker mínimo.
// Necessário para o navegador tratar o app como instalável. Não guarda
// páginas em cache para nunca servir memória/estado desatualizado.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Passthrough: o app é sempre buscado na rede.
});

// ---------------------------------------------------------------
// Push do navegador (PWA): exibe a notificação mesmo com o app fechado.
// ---------------------------------------------------------------
self.addEventListener("push", (event) => {
  let data = { title: "6point", body: "", url: "/" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Payload não-JSON: usa o texto cru, se houver.
    if (event.data) data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag || "6point",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      // Foca uma janela aberta do app se houver; senão abre uma nova.
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate?.(url).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
