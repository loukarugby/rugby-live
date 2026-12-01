// Frontend : demande les données à NOTRE backend (/api/...) et les affiche.
const COMPS = [['top14', 'Top 14'], ['prod2', 'Pro D2'], ['france', 'XV de France']];
let comp = 'top14', vue = 'matchs', matchs = null, classements = {}, classErr = {}, maj = null, erreur = false;
let cal = {}, calErr = {}, calAt = {}, calRelance = {}, journeeChoisie = {}; // calendrier de la saison, par compétition
const $ = s => document.querySelector(s);
const TOUS_CHAMPS = [['top14', 'Top 14'], ['prod2', 'Pro D2'], ['france', 'XV de France']];
const MAX_FAVORIS = 8;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function charger(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erreur || r.status);
  return j;
}
async function majMatchs() {
  try { const j = await charger('/api/matchs'); matchs = j.competitions; maj = new Date(j.majServeur); erreur = false; majPastille(); }
  catch { erreur = true; }
  render();
}
// Le serveur ne demande le calendrier à Highlightly qu'une fois par semaine : ici on ne fait que le relire chez lui (gratuit).
async function majCalendrier(k = comp) {
  try { cal[k] = await charger('/api/calendrier?comp=' + k); calErr[k] = null; calAt[k] = Date.now(); }
  catch (e) { calErr[k] = e.message; }
  if (cal[k]?.enCours && !calRelance[k]) calRelance[k] = setTimeout(() => { calRelance[k] = null; majCalendrier(k); }, 3000); // le serveur est en train de le charger : on revient voir dans 3 s
  render();
  if (vue === 'classement' && comp === 'france' && k === 'france' && !classements[cleClass()]) majClassement(); // le classement attendait la liste des compétitions
}
// Tant que le calendrier n'est pas arrivé (ou en cours de chargement) on le relit souvent, ensuite toutes les 10 minutes.
const calendrierAJour = k => cal[k]?.complet && !cal[k].enCours && Date.now() - (calAt[k] || 0) < 10 * 60e3;
// XV de France : plusieurs compétitions (Six Nations, tests d'automne...), chacune avec son propre classement.
let ligueClass = null; // identifiant de la compétition choisie dans l'onglet Classement du XV de France
const liguesFrance = () => cal.france?.ligues || [];
function ligueChoisie() {
  const l = liguesFrance();
  if (!l.length) return null;
  if (l.some(x => x.id === ligueClass)) return ligueClass;
  return (l.find(x => /six nations/i.test(x.name)) || l[0]).id; // par défaut : le Six Nations, sinon la première
}
const cleClass = () => comp !== 'france' ? comp : (ligueChoisie() ? 'ligue-' + ligueChoisie() : null);
async function majClassement() {
  const k = cleClass();
  if (!k) { render(); return; } // France : on attend d'abord de connaître ses compétitions (calendrier)
  try { classements[k] = await charger('/api/classements?comp=' + k); classErr[k] = null; }
  catch (e) { classErr[k] = e.message; }
  render();
}

function onglets(el, items, courant, fn) {
  el.innerHTML = '';
  items.forEach(([k, l]) => {
    const b = document.createElement('button');
    b.textContent = l; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === courant);
    b.onclick = () => fn(k); el.appendChild(b);
  });
}

// Logo d'une équipe. Sans logo (ou si l'image ne charge pas), on affiche un rond de couleur avec ses initiales.
const initiales = n => { const mots = String(n || '?').trim().split(/[\s-]+/).filter(Boolean); return (mots.length > 1 ? mots[0][0] + mots[1][0] : String(n || '?').trim().slice(0, 2)).toUpperCase(); };
const teinte = n => [...String(n)].reduce((t, c) => (t * 31 + c.charCodeAt(0)) % 360, 7);
const logoHtml = (nom, url, classe = 'lg') => url
  ? `<img class="${classe}" src="${esc(url)}" alt="" loading="lazy" data-n="${esc(nom)}" onerror="logoErreur(this)">`
  : `<span class="${classe} ph" style="background:hsl(${teinte(nom)} 45% 38%)">${esc(initiales(nom))}</span>`;
function logoErreur(img) { // appelée par l'image quand elle ne charge pas
  const r = document.createElement('span');
  r.className = img.className + ' ph'; r.style.background = `hsl(${teinte(img.dataset.n)} 45% 38%)`; r.textContent = initiales(img.dataset.n);
  img.replaceWith(r);
}

function ligne(m, avecLigue) {
  const heure = new Date(m.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
  const centre = m.status === 'up' ? heure : m.status === 'autre' ? '–' : `${esc(m.scoreHome)} - ${esc(m.scoreAway)}`;
  const pied = m.status === 'live' ? `● ${esc(m.label)}` : esc(m.label);
  const comp = avecLigue && m.league ? `<div class="pl">${esc(m.league)}</div>` : ''; // sur sa propre ligne : un long nom de compétition n'écrase plus les équipes
  return `<div class="m ${esc(m.status)}${m.fr ? ' fr' : ''}"><div class="t">${logoHtml(m.home, m.logoHome)}<span>${esc(m.home)}</span></div><div class="sc">${centre}<small>${pied}</small></div><div class="t a">${logoHtml(m.away, m.logoAway)}<span>${esc(m.away)}</span></div>${comp}</div>`;
}

// Logo d'une équipe : celui du classement s'il existe, sinon celui trouvé dans ses matchs (même équipe, même nom).
function logosParNom() {
  const m = new Map();
  const ajouter = (nom, url) => { if (nom && url) { const k = normNom(nom); if (!m.has(k)) m.set(k, url); } };
  for (const x of [...Object.values(matchs || {}).flat(), ...Object.values(cal).flatMap(c => c?.matchs || [])]) { ajouter(x.home, x.logoHome); ajouter(x.away, x.logoAway); }
  return m;
}
function logoEquipe(nom, direct, carte) {
  if (direct) return direct;
  const k = normNom(nom);
  if (carte.has(k)) return carte.get(k);
  for (const [n, u] of carte) if (n.length >= 4 && k.length >= 4 && (n.includes(k) || k.includes(n))) return u;
  return undefined;
}

const logosDemandes = {};
// Le calendrier sert ici à deux choses : les logos manquants et la vérification du classement (voir noteRetard).
// Il est chargé une seule fois par compétition et par session.
function assurerCalendrier() { if (!logosDemandes[comp]) { logosDemandes[comp] = true; if (!calendrierAJour(comp)) majCalendrier(comp); } }

// Compare le nombre de matchs que compte le classement avec le nombre de matchs terminés du calendrier :
// si le classement en compte moins, c'est Highlightly qui n'a pas encore mis son classement à jour.
function noteRetard(rows) {
  const source = comp === 'france' ? cal.france : cal[comp];
  if (!source?.complet) return '';
  const id = ligueChoisie();
  const finis = source.matchs.filter(m => m.status === 'ft' && (comp !== 'france' || m.ligueId === id)).length;
  const comptes = rows.reduce((t, r) => t + (+r.j || 0), 0) / 2;
  if (!(finis - comptes >= 1)) return '';
  return `<p class="alerte">⚠️ Le classement fourni par Highlightly semble en retard : il compte ${esc(Math.round(comptes))} matchs joués, le calendrier en compte ${esc(finis)}. L’appli le redemande chaque matin ; il se corrigera dès que Highlightly l’aura mis à jour.</p>`;
}
function tableau(rows, qual) {
  const carte = logosParNom();
  const logos = rows.map(r => logoEquipe(r.equipe, r.logo, carte));
  // Aucun logo pour certaines équipes : on charge le calendrier (une fois) qui en contient.
  return `<div class="wrap"><table><thead><tr><th>#</th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Pts</th></tr></thead><tbody>${
    rows.map((r, i) => `<tr class="${i < qual ? 'qual' : ''}${normNom(r.equipe) === 'france' ? ' fr' : ''}"><td>${esc(r.rang)}</td><td><div class="eq">${logoHtml(r.equipe, logos[i], 'lg p')}<span>${esc(r.equipe)}</span></div></td><td>${esc(r.j)}</td><td>${esc(r.g)}</td><td>${esc(r.n)}</td><td>${esc(r.p)}</td><td>${esc(r.pts)}</td></tr>`).join('')}</tbody></table></div>`;
}

// --- Calendrier de la saison et derniers résultats ---
const dateParis = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const jourLong = iso => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
const jourCourt = iso => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
const periode = l => { const d = jourCourt(l[0].start), f = jourCourt(l[l.length - 1].start); return d === f ? d : `${d} → ${f}`; };
const nomSaison = n => Number.isFinite(n) ? `${n}/${String(n + 1).slice(2)}` : '';

// Découpe les matchs d'une compétition en "tranches" : journées pour le Top 14 / la Pro D2, compétitions pour le XV de France.
function tranches(k) {
  const matchs = [...(cal[k]?.matchs || [])].sort((a, b) => new Date(a.start) - new Date(b.start));
  const par = new Map();
  for (const m of matchs) {
    const cle = k === 'france' ? (m.ligueId ?? m.league) : (m.journee ? `J${m.journee}` : `D${dateParis(m.start)}`);
    if (!par.has(cle)) par.set(cle, { cle, nom: k === 'france' ? m.league : (m.journee ? `Journée ${m.journee}` : `Matchs du ${jourCourt(m.start)}`), ordre: m.journee ? +m.journee : 0, matchs: [] });
    par.get(cle).matchs.push(m);
  }
  const l = [...par.values()];
  if (k !== 'france' && l.every(t => t.ordre)) l.sort((a, b) => a.ordre - b.ordre);
  return l;
}
const termine = m => m.status === 'ft';
const aVenir = m => m.status === 'up' || m.status === 'live';

// Tranche affichée par défaut : la première qui n'est pas entièrement jouée (sinon la dernière).
function trancheAuto(l) { return Math.max(0, l.findIndex(t => t.matchs.some(aVenir)) === -1 ? l.length - 1 : l.findIndex(t => t.matchs.some(aVenir))); }

function etatCalendrier(k) {
  if (cal[k]?.matchs?.length) return '';
  if (!cal[k]) return `<div class="vide">${calErr[k] ? 'Calendrier indisponible pour le moment (' + esc(calErr[k]) + ').' : 'Chargement…'}</div>`;
  if (cal[k].enCours) return '<div class="vide">Chargement du calendrier…</div>';
  return `<div class="vide">${cal[k].erreur ? 'Calendrier indisponible pour le moment : ' + esc(cal[k].erreur) + ' Nouvelle tentative automatique.' : 'Calendrier pas encore disponible.'}</div>`;
}

function parJour(liste, avecLigue) {
  return [...new Set(liste.map(m => dateParis(m.start)))].map(j => {
    const duJour = liste.filter(m => dateParis(m.start) === j);
    return `<h3 class="jour">${esc(jourLong(duJour[0].start))}</h3>` + duJour.map(m => ligne(m, avecLigue)).join('');
  }).join('');
}

// Sous les matchs du jour : la dernière journée réellement jouée (avec ses dates), même s'il y a eu une pause depuis.
function sectionDerniers() {
  const vide = etatCalendrier(comp);
  if (vide) return '<h2>Derniers résultats</h2>' + vide;
  const joues = cal[comp].matchs.filter(termine);
  if (!joues.length) return '<h2>Derniers résultats</h2><div class="vide">Aucun match joué pour l’instant cette saison.</div>';
  let liste, titre;
  if (comp === 'france') {
    const dernier = new Date(joues[joues.length - 1].start).getTime();
    liste = joues.filter(m => dernier - new Date(m.start).getTime() < 10 * 86400e3);
    titre = [...new Set(liste.map(m => m.league))].join(' · ');
  } else {
    const t = tranches(comp).filter(t => t.matchs.some(termine)).pop();
    liste = t.matchs.filter(termine); titre = t.nom;
  }
  return `<h2>Derniers résultats <small>${esc(titre)} · ${esc(periode(liste))}</small></h2>` + parJour(liste, comp === 'france');
}

function vueCalendrier() {
  const vide = etatCalendrier(comp);
  if (vide) return vide;
  const l = tranches(comp);
  let i = journeeChoisie[comp] ?? trancheAuto(l);
  i = Math.min(Math.max(i, 0), l.length - 1);
  const t = l[i];
  let h = '';
  if (l.length > 1) {
    h += `<div class="pager"><button type="button" id="prec" aria-label="${comp === 'france' ? 'Compétition précédente' : 'Journée précédente'}" ${i === 0 ? 'disabled' : ''}>‹</button>`
      + `<select id="selJournee" aria-label="${comp === 'france' ? 'Choisir la compétition' : 'Choisir la journée'}">${l.map((x, n) => `<option value="${n}" ${n === i ? 'selected' : ''}>${esc(x.nom)} · ${esc(periode(x.matchs))}</option>`).join('')}</select>`
      + `<button type="button" id="suiv" aria-label="${comp === 'france' ? 'Compétition suivante' : 'Journée suivante'}" ${i === l.length - 1 ? 'disabled' : ''}>›</button></div>`;
  }
  h += `<p class="saison">Saison ${esc(nomSaison(cal[comp].saison))} · ${esc(l.length)} ${comp === 'france' ? 'compétition' : 'journée'}${l.length > 1 ? 's' : ''}</p>`;
  h += `<h2>${esc(t.nom)} <small>${esc(periode(t.matchs))}</small></h2>` + parJour(t.matchs, false);
  const maj = cal[comp].majServeur ? new Date(cal[comp].majServeur).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }) : '';
  return h + `<p class="petit">Calendrier actualisé chaque semaine${maj ? ' (dernière mise à jour : ' + esc(maj) + ')' : ''} ; les scores se complètent après chaque match.</p>`;
}

function brancherCalendrier() {
  const l = tranches(comp);
  const aller = n => { journeeChoisie[comp] = Math.min(Math.max(n, 0), l.length - 1); render(); };
  const courant = () => Math.min(Math.max(journeeChoisie[comp] ?? trancheAuto(l), 0), l.length - 1);
  $('#prec')?.addEventListener('click', () => aller(courant() - 1));
  $('#suiv')?.addEventListener('click', () => aller(courant() + 1));
  $('#selJournee')?.addEventListener('change', e => aller(+e.target.value));
}

// --- Réglages : équipes favorites (plusieurs) et championnats suivis, gardés dans le téléphone ---
const lireListe = k => { try { const v = JSON.parse(stock.lire(k)); return Array.isArray(v) ? v : null; } catch { return null; } };
function favoris() {
  const l = lireListe('equipesFavorites');
  if (l) return l;
  const ancien = stock.lire('equipeFavorite'); // anciennes versions : une seule équipe
  return ancien ? [ancien] : [];
}
const ecrireFavoris = l => stock.ecrire('equipesFavorites', JSON.stringify(l));
const champsNotif = () => lireListe('champsNotif') || TOUS_CHAMPS.map(c => c[0]);

// Même règle que le serveur pour reconnaître une équipe : sans accents ni majuscules, "contient".
const normNom = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const joueur = (m, f) => [m.home, m.away].some(n => { const a = normNom(n); return a === f || (a.length >= 3 && f.includes(a)) || (f.length >= 3 && a.includes(f)); });

// --- Carte « Prochain match de mon équipe » (aucune requête : calendrier + matchs du jour déjà reçus) ---
function dansDelai(iso) {
  const min = Math.round((new Date(iso) - Date.now()) / 60000);
  if (min <= 0) return 'imminent';
  if (min < 60) return `dans ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `dans ${h} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}`;
  return `dans ${Math.floor(h / 24)} j${h % 24 ? ' ' + (h % 24) + ' h' : ''}`;
}
const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);

function sectionProchains() {
  const favs = favoris();
  if (!favs.length) return '';
  const duJour = new Map(Object.values(matchs || {}).flat().map(m => [m.id, m]));
  const candidats = new Map();
  for (const k of ['top14', 'prod2']) for (const m of cal[k]?.matchs || []) candidats.set(m.id, duJour.get(m.id) || m); // le match du jour est plus frais
  for (const m of duJour.values()) candidats.set(m.id, m);
  const limite = Date.now() - 3 * 3600e3;
  const prochains = [...candidats.values()].filter(m => m.status === 'live' || (m.status === 'up' && new Date(m.start) > limite))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const calendriersPrets = ['top14', 'prod2'].every(k => cal[k]?.complet);
  const cartes = new Map(), sans = [];
  for (const f of favs) {
    const m = prochains.find(x => joueur(x, normNom(f)));
    if (!m) { sans.push(f); continue; }
    if (!cartes.has(m.id)) cartes.set(m.id, { m, noms: [] });
    cartes.get(m.id).noms.push(f);
  }
  let h = `<h2>${favs.length > 1 ? 'Prochains matchs de mes équipes' : 'Prochain match de mon équipe'}</h2>`;
  for (const { m, noms } of [...cartes.values()].sort((a, b) => new Date(a.m.start) - new Date(b.m.start))) {
    const quand = m.status === 'live' ? '<b>● En direct</b>' : `${esc(majuscule(jourLong(m.start)))} · ${esc(dansDelai(m.start))}`;
    h += `<div class="pro"><p class="qui">⭐ ${esc(noms.join(' · '))}</p>${ligne(m, true)}<p class="quand">${quand}</p></div>`;
  }
  if (sans.length) {
    h += `<div class="vide">${calendriersPrets ? `Aucun prochain match connu pour ${esc(sans.join(', '))} (le calendrier n’est publié que jusqu’à une certaine journée).` : 'Chargement du calendrier…'}</div>`;
  }
  return h;
}

// --- Pastille sur l'icône de l'appli : nombre de matchs en direct (quand l'appli est fermée, c'est le serveur qui la met à jour) ---
function majPastille() {
  if (!matchs || !('setAppBadge' in navigator)) return;
  const favs = favoris().map(normNom), champs = notif.abonne ? champsNotif() : TOUS_CHAMPS.map(c => c[0]);
  const n = Object.entries(matchs).reduce((t, [k, l]) => t + l.filter(m => m.status === 'live' && ((champs.includes(k) && (k !== 'france' || m.fr)) || favs.some(f => joueur(m, f)))).length, 0);
  (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); // sur iPhone : nécessite l'autorisation des notifications
}

function render() {
  onglets($('#comp'), COMPS, comp, k => { comp = k; vue = 'matchs'; render(); if (!calendrierAJour(k)) majCalendrier(k); });
  onglets($('#vue'), [['matchs', 'Matchs du jour'], ['calendrier', 'Calendrier'], ['classement', 'Classement']], vue, k => { vue = k; render(); if (k === 'classement') majClassement(); if (k === 'calendrier' && !calendrierAJour(comp)) majCalendrier(); });

  // Si le menu des journées est ouvert, on ne reconstruit pas la page (cela le fermerait) : seul le statut est rafraîchi.
  const figer = ['selJournee', 'selLigue'].includes(document.activeElement?.id);
  let h = '';
  if (vue === 'calendrier') {
    h = vueCalendrier();
  } else if (vue === 'classement') {
    const k = cleClass(), rows = k && classements[k];
    if (comp === 'france') {
      const l = liguesFrance();
      if (l.length) h += `<div class="pager un"><select id="selLigue" aria-label="Choisir la compétition">${l.map(x => `<option value="${x.id}" ${x.id === ligueChoisie() ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>`;
    }
    if (comp !== 'france') assurerCalendrier();
    h += rows?.length ? tableau(rows, { top14: 6, prod2: 2 }[comp]) + noteRetard(rows)
      : rows ? '<div class="vide">Cette compétition n’a pas de classement (matchs isolés).</div>'
      : `<div class="vide">${k && classErr[k] ? 'Classement indisponible : ' + esc(classErr[k]) : comp === 'france' && !k && calErr.france ? 'Compétitions du XV de France indisponibles : ' + esc(calErr.france) : 'Chargement…'}</div>`;
  } else {
    h += sectionProchains();
    if (matchs) {
      h += `<h2>Matchs du jour</h2>`;
      const liste = matchs[comp] || [];
      if (!liste.length) h += '<div class="vide">Aucun match aujourd’hui. Consulte le calendrier ou le classement.</div>';
      else if (comp === 'france') {
        const groupes = [...new Set(liste.map(m => m.league))];
        h += groupes.map(g => `<h3 class="jour">${esc(g)}</h3>` + liste.filter(m => m.league === g).map(m => ligne(m)).join('')).join('');
      } else h += liste.map(m => ligne(m)).join('');
    }
    h += sectionDerniers();
  }
  if (!figer) {
    $('#out').innerHTML = h;
    if (vue === 'calendrier') brancherCalendrier();
    $('#selLigue')?.addEventListener('change', e => { ligueClass = +e.target.value; render(); if (!classements[cleClass()]) majClassement(); });
  }

  const nb = matchs ? Object.values(matchs).flat().filter(m => m.status === 'live').length : 0;
  const heure = maj ? maj.toLocaleTimeString('fr-FR') : '';
  $('#statut').innerHTML = !navigator.onLine ? `Hors connexion · données de ${heure}`
    : erreur ? `Serveur injoignable · données de ${heure || 'jamais chargées'}`
    : `${nb ? `<b>● ${nb} match${nb > 1 ? 's' : ''} en direct</b> · ` : ''}mis à jour à ${heure}`;
}

// --- Notification permanente du match en direct (Web Push) ---
const ecrireListe = (k, l) => stock.ecrire(k, JSON.stringify(l));
const stock = {
  lire: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  ecrire: (k, v) => { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
const notif = { support: false, serveur: null, abonne: false, occupe: false, msg: '' };

function cleVersOctets(b64) {
  const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

async function postJSON(url, corps) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || r.status);
}
const envoyerAbonnement = (sub, test) => postJSON('/api/push/abonner', { subscription: sub.toJSON(), equipes: favoris(), champs: champsNotif(), test: !!test });

let equipes = null, equipesEnCours = false; // { top14: [...], prod2: [...], complet }
const notifBloquee = () => typeof Notification !== 'undefined' && Notification.permission === 'denied';

function renderNotif() {
  const favs = favoris(), champs = champsNotif();
  const cloche = $('#cloche'), sel = $('#fav'), interrupteur = $('#notifOn');
  cloche.classList.toggle('on', notif.abonne);
  cloche.title = notif.abonne ? 'Notifications activées' + (favs.length ? ' · ' + favs.join(', ') : '') : 'Notifications désactivées';

  interrupteur.checked = notif.abonne;
  interrupteur.disabled = notif.occupe || !notif.support || !notif.serveur?.actif || notifBloquee();
  document.querySelectorAll('#champs input').forEach(i => { i.checked = champs.includes(i.dataset.champ); });

  $('#favListe').innerHTML = favs.length
    ? favs.map(n => `<span class="chip">${esc(n)}<button type="button" data-retirer="${esc(n)}" aria-label="Retirer ${esc(n)}">×</button></span>`).join('')
    : '<span class="aide">Aucune équipe favorite pour l’instant.</span>';

  // Menu d'ajout : les clubs du Top 14, puis ceux de la Pro D2 (jamais d'équipe nationale), sans ceux déjà choisis
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const groupe = (nom, l) => { const r = (l || []).filter(n => !favs.includes(n)); return r.length ? `<optgroup label="${nom}">${r.map(n => opt(n, n)).join('')}</optgroup>` : ''; };
  sel.innerHTML = opt('', favs.length >= MAX_FAVORIS ? `Maximum ${MAX_FAVORIS} équipes` : '➕ Ajouter une équipe…') + groupe('Top 14', equipes?.top14) + groupe('Pro D2', equipes?.prod2);
  sel.value = '';
  sel.disabled = equipesEnCours || favs.length >= MAX_FAVORIS;

  $('#notifMsg').textContent = notif.msg
    || (notifBloquee() ? 'Notifications bloquées : autorise-les pour ce site dans les réglages du téléphone.'
      : equipesEnCours ? 'Chargement des équipes…'
      : notif.abonne ? 'Activées : tu es prévenu des matchs en direct (championnats cochés + équipes favorites), même appli fermée. Le nombre de matchs en direct s’affiche sur l’icône.'
      : notif.support && notif.serveur?.actif ? 'Active l’interrupteur pour être prévenu. Tes équipes favorites servent aussi à la carte « Prochain match ».' : '');
}

async function initNotif() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installee = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    notif.msg = ios && !installee
      ? 'Sur iPhone : ajoute d’abord l’appli à l’écran d’accueil (Partager → « Sur l’écran d’accueil »), puis ouvre-la depuis son icône.'
      : 'Ce navigateur ne sait pas afficher de notifications.';
    return renderNotif();
  }
  notif.support = true;
  try { notif.serveur = await charger('/api/push/config'); }
  catch { notif.msg = 'Serveur injoignable pour le moment.'; return renderNotif(); }
  if (!notif.serveur.actif) { notif.msg = 'Notifications pas encore configurées sur le serveur (clés VAPID : voir le README).'; return renderNotif(); }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  notif.abonne = !!sub && Notification.permission === 'granted';
  renderNotif();
  // À chaque ouverture on "réinscrit" l'abonnement : si le serveur a redémarré et tout oublié, c'est réparé.
  if (notif.abonne) envoyerAbonnement(sub).catch(() => {});
}

async function activerNotif() {
  notif.occupe = true; notif.msg = ''; renderNotif();
  try {
    if (await Notification.requestPermission() !== 'granted') throw new Error('permission refusée : autorise les notifications pour ce site dans les réglages du téléphone');
    const reg = await navigator.serviceWorker.ready;
    const cle = cleVersOctets(notif.serveur.cle);
    let sub = await reg.pushManager.getSubscription();
    const memeCle = s => { const k = s.options?.applicationServerKey; return !k || (k.byteLength === cle.length && new Uint8Array(k).every((v, i) => v === cle[i])); };
    if (sub && !memeCle(sub)) { await sub.unsubscribe(); sub = null; } // clés VAPID changées côté serveur
    sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
    await envoyerAbonnement(sub, true);
    notif.abonne = true;
  } catch (e) { notif.msg = 'Impossible d’activer : ' + e.message; }
  notif.occupe = false; renderNotif();
}

async function couperNotif() {
  notif.occupe = true; notif.msg = ''; renderNotif();
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await postJSON('/api/push/desabonner', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    notif.abonne = false;
  } catch (e) { notif.msg = 'Impossible de désactiver : ' + e.message; }
  notif.occupe = false; renderNotif();
}

// Prévient le serveur que l'équipe favorite a changé.
async function resynchroniser() {
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await envoyerAbonnement(sub); }
  catch { /* réessayé à la prochaine ouverture de l'appli */ }
}

// Liste des clubs (demandée au serveur à l'ouverture du menu ; le serveur la garde en cache 12 h).
async function remplirEquipes() {
  if (equipes?.complet || equipesEnCours) return;
  equipesEnCours = true; renderNotif();
  try {
    equipes = await charger('/api/equipes');
    if (equipes.complet) { // un favori qui n'existe plus dans la liste (ex. ancienne équipe nationale) est retiré
      const valides = new Set([...equipes.top14, ...equipes.prod2]), f = favoris(), garde = f.filter(n => valides.has(n));
      if (garde.length !== f.length) { ecrireFavoris(garde); if (notif.abonne) resynchroniser(); render(); }
    }
  } catch { /* réessayé à la prochaine ouverture du menu */ }
  equipesEnCours = false; renderNotif();
}

function ouvrirMenu(ouvert) {
  $('#menuNotif').hidden = !ouvert;
  $('#cloche').setAttribute('aria-expanded', String(ouvert));
  if (ouvert) remplirEquipes();
}
$('#cloche').addEventListener('click', () => {
  const ouvrir = $('#menuNotif').hidden;
  ouvrirMenu(ouvrir);
  // Le toucher sur la cloche est le bon moment pour demander l'autorisation (obligatoire sur iPhone : il faut un geste)
  if (ouvrir && notif.support && notif.serveur?.actif && Notification.permission === 'default') Notification.requestPermission().then(renderNotif).catch(() => {});
});
document.addEventListener('click', e => { if (!$('#menuNotif').hidden && !e.target.closest('#menuNotif, #cloche')) ouvrirMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') ouvrirMenu(false); });

// Interrupteur général
$('#notifOn').addEventListener('change', e => { if (e.target.checked) activerNotif(); else couperNotif(); });

// Championnats suivis
$('#champs').addEventListener('change', () => {
  ecrireListe('champsNotif', [...document.querySelectorAll('#champs input')].filter(i => i.checked).map(i => i.dataset.champ));
  renderNotif(); majPastille(); if (notif.abonne) resynchroniser();
});

// Équipes favorites : ajout (menu) et retrait (croix)
function changerFavoris(l) {
  ecrireFavoris(l); renderNotif(); render(); majPastille();
  if (notif.abonne) resynchroniser();
  chargerCalendriersFavoris();
}
$('#fav').addEventListener('change', () => {
  const v = $('#fav').value, f = favoris();
  if (v && !f.includes(v) && f.length < MAX_FAVORIS) changerFavoris([...f, v]); else renderNotif();
});
$('#favListe').addEventListener('click', e => {
  const n = e.target.closest('[data-retirer]')?.dataset.retirer;
  if (n) changerFavoris(favoris().filter(x => x !== n));
});

// Polling : toutes les 30 s tant que l'appli est visible (le serveur, lui, protège le quota grâce à son cache).
// Le calendrier n'est relu chez le serveur que s'il n'est pas encore arrivé, puis toutes les 10 minutes (scores fusionnés).
// Les calendriers du Top 14 et de la Pro D2 servent aussi à la carte « Prochain match » dès qu'une équipe est en favori.
const calendriersUtiles = () => [...new Set([comp, ...(favoris().length ? ['top14', 'prod2'] : [])])];
const chargerCalendriersFavoris = () => calendriersUtiles().forEach(k => { if (!calendrierAJour(k)) majCalendrier(k); });
const rafraichir = () => { majMatchs(); chargerCalendriersFavoris(); };
rafraichir();
initNotif();
setInterval(() => { if (document.visibilityState === 'visible') rafraichir(); }, 30000);
setInterval(() => { if (vue === 'classement' && document.visibilityState === 'visible') majClassement(); }, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rafraichir(); });
addEventListener('online', rafraichir); addEventListener('offline', render);

if ('serviceWorker' in navigator) {
  // Quand une nouvelle version de l'appli prend le relais, la page se recharge une fois toute seule.
  const dejaInstallee = !!navigator.serviceWorker.controller;
  let rechargee = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (dejaInstallee && !rechargee) { rechargee = true; location.reload(); } });
  navigator.serviceWorker.register('/sw.js').then(reg => reg.update()).catch(() => {});
}
