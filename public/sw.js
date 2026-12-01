// Service worker : rend l'appli installable et utilisable hors connexion.
// Les pages et scripts de l'appli sont lus sur le réseau en priorité (la copie gardée ne sert qu'hors connexion ou si le
// réseau est trop lent) : une nouvelle version déployée s'affiche donc d'elle-même, sans toucher à ce numéro.
// (Changer ce numéro vide simplement les anciennes copies.)
const VERSION = 'rugby-v7';
const COQUE = ['/', '/index.html', '/app.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/fond.webp'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUE)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Notification envoyée par le serveur (même appli fermée) : on l'affiche.
// Le "tag" fait que chaque nouvelle notification remplace la précédente : une seule notification qui se met à jour.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Rugby en direct', body: e.data ? e.data.text() : '' }; }
  // Pastille sur l'icône (iPhone installé sur l'écran d'accueil, Android, ordinateur) = nombre de matchs en direct
  const pastille = typeof d.badge === 'number' && self.navigator && 'setAppBadge' in self.navigator
    ? (d.badge > 0 ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge()).catch(() => {})
    : null;
  e.waitUntil(Promise.all([pastille, self.registration.showNotification(d.title || 'Rugby en direct', {
    body: d.body || '',
    tag: d.tag || 'rugby-live',
    icon: '/icon-192.png',
    silent: !!d.silent,
    renotify: !!d.renotify && !d.silent,
    requireInteraction: !!d.requireInteraction,
    data: { url: d.url || '/' },
  })]));
});

// Un appui sur la notification ouvre (ou ramène au premier plan) l'appli.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(fenetres => {
    const ouverte = fenetres.find(c => 'focus' in c);
    return ouverte ? ouverte.focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || '/');
  }));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Données : le réseau d'abord (pour avoir du frais), la dernière copie en secours.
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(e.request)
        .then(r => { if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); } return r; })
        .catch(() => caches.match(e.request))
    );
    return;
  }
  // Images (logo, photo de fond) : le cache d'abord, elles ne changent presque jamais.
  if (/\.(png|webp|jpg|jpeg|svg|ico)$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(rep => { if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); } return rep; })));
    return;
  }
  // Page et scripts : le réseau d'abord (3,5 s maximum), la copie gardée en secours.
  e.respondWith(new Promise(resolve => {
    const secours = () => caches.match(e.request).then(r => r && resolve(r));
    const delai = setTimeout(secours, 3500);
    fetch(e.request)
      .then(rep => { clearTimeout(delai); if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); } resolve(rep); })
      .catch(() => { clearTimeout(delai); caches.match(e.request).then(r => r ? resolve(r) : resolve(Response.error())); });
  }));
});
