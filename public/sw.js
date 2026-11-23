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
