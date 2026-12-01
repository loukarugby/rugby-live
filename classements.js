// Quand faut-il redemander un classement ?
//
// Un classement ne change que lorsqu'un match se termine. On le garde donc (en mémoire et dans
// data/classements.json) et on ne le redemande que dans ces cas :
//  1. Après un match : le serveur note la fin des matchs qu'il voit passer (coup d'envoi + 2 h). Un classement
//     plus ancien que cette fin est "périmé" : il est redemandé UNE fois, au prochain affichage.
//     Si Highlightly n'a pas encore mis son classement à jour (le nombre de matchs joués n'a pas bougé),
//     on réessaie 30 min plus tard, 3 fois au maximum.
//  2. Chaque MATIN (à partir de 8 h, heure de Paris) : Highlightly met parfois son classement à jour très tard,
//     après nos réessais de la veille, et le serveur peut ne pas avoir vu passer certains matchs (il dormait).
//     Au premier affichage de la journée, on redemande donc le classement s'il y a eu un match depuis sa
//     dernière vraie mise à jour (d'après le calendrier de la saison). Si le calendrier dit qu'aucun match n'a
//     eu lieu, on ne dépense rien. S'il n'est pas disponible, on redemande quand même (au plus 1 fois par jour).
//  3. Garde-fou : un classement plus vieux que 4 jours est redemandé quand même.
// Une compétition sans classement (tournoi à matchs isolés) est mémorisée vide et ne déclenche ni 1 ni 2.
const stockage = require('./stockage');

const FICHIER = 'classements.json';
const DUREE_MATCH_MIN = 120;
const RETRY_MIN = 30;
const MAX_RETRY = 3;
const HEURE_MATIN = 8;
const AGE_MAX_S = +process.env.REFRESH_STANDINGS_S || 4 * 86400;

const matchsJoues = lignes => (lignes || []).reduce((total, r) => total + (+r.j || 0), 0);

// Dernier "8 h du matin" heure de Paris (aujourd'hui s'il est plus de 8 h, sinon hier), en millisecondes.
function dernierMatin(maintenant = Date.now()) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(maintenant));
  const v = t => +parties.find(x => x.type === t).value;
  const heureParisCommeUTC = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  const decalage = heureParisCommeUTC - Math.floor(maintenant / 1000) * 1000; // 1 h ou 2 h selon l'heure d'été
  const seuil = Date.UTC(v('year'), v('month') - 1, v('day'), HEURE_MATIN) - (v('hour') < HEURE_MATIN ? 86400e3 : 0);
  return seuil - decalage;
}

// sonde(cle, depuis, maintenant) → true / false / null : un match s'est-il terminé depuis `depuis` ? (null = on ne sait pas)
function creerClassements({ sonde } = {}) {
  const sauve = stockage.lire(FICHIER) || {};
  const fins = sauve.fins || {};           // cle → instant à partir duquel un classement plus ancien est périmé
  const modifies = sauve.modifies || {};   // cle → dernière fois où le classement a VRAIMENT changé (plus de matchs joués)
  const essais = {};                       // cle → réessais déjà faits parce que Highlightly n'avait pas encore mis à jour

  // À appeler avec les matchs du jour à chaque mise à jour (même clés que /api/matchs : top14, prod2, france).
  // Pour le XV de France, chaque compétition (Six Nations, tests d'automne...) a son propre classement : "ligue-<id>".
  function noterMatchs(donnees) {
    let change = false;
    for (const [comp, liste] of Object.entries(donnees || {})) {
      for (const m of liste || []) {
        if (m.status !== 'ft') continue;
        const cle = comp === 'france' ? (m.ligueId ? 'ligue-' + m.ligueId : null) : comp;
        if (!cle) continue;
        const fin = new Date(m.start).getTime() + DUREE_MATCH_MIN * 60e3;
        if (Number.isFinite(fin) && fin > (fins[cle] || 0)) { fins[cle] = fin; change = true; }
      }
    }
    if (change) sauver();
  }

  const avecDonnees = c => !!c.donnees && c.donnees.length > 0; // [] = compétition sans classement

  // Le classement en cache est-il périmé à cause d'un match terminé depuis ?
  const perimeParMatch = (cle, c, maintenant) => avecDonnees(c) && !!fins[cle] && maintenant >= fins[cle] && fins[cle] > c.at;

  // Vérification du matin : null (rien à faire), 'certain' (un match a été joué depuis la dernière vraie mise à jour)
  // ou 'incertain' (on ne sait pas : calendrier absent).
  function perimeMatin(cle, c, maintenant) {
    if (!avecDonnees(c) || c.at >= dernierMatin(maintenant)) return null; // déjà vérifié depuis ce matin
    const depuis = modifies[cle] || c.at;
    if (fins[cle] > depuis && maintenant >= fins[cle]) return 'certain'; // match vu passer par le serveur
    const vu = sonde ? sonde(cle, depuis, maintenant) : null;
    if (vu === false) return null;
    return vu === true ? 'certain' : 'incertain';
  }

  const perime = (cle, c, maintenant = Date.now()) =>
    !c.donnees || perimeParMatch(cle, c, maintenant) || !!perimeMatin(cle, c, maintenant) || maintenant - c.at > AGE_MAX_S * 1000;

  // Avait-on une bonne raison de croire qu'un match avait eu lieu ? (sinon pas de réessais inutiles)
  const pourUnMatch = (cle, c, maintenant = Date.now()) => !!c && (perimeParMatch(cle, c, maintenant) || perimeMatin(cle, c, maintenant) === 'certain');

  // Après un chargement réussi : si on l'avait demandé à cause d'un match mais que rien n'a changé chez
  // Highlightly (pas plus de matchs joués), on prévoit un nouvel essai dans 30 min.
  function apres(cle, anciennes, nouvelles, parUnMatch, maintenant = Date.now()) {
    const vide = !nouvelles || !nouvelles.length;
    const progres = !vide && (!anciennes || !anciennes.length || matchsJoues(nouvelles) > matchsJoues(anciennes));
    if (progres) modifies[cle] = maintenant;
    if (vide) { delete fins[cle]; essais[cle] = 0; }                       // pas de classement pour cette compétition
    else if (parUnMatch && !progres && (essais[cle] || 0) < MAX_RETRY) {
      essais[cle] = (essais[cle] || 0) + 1;
      fins[cle] = maintenant + RETRY_MIN * 60e3;
    } else essais[cle] = 0;
    sauver();
  }

  // Sauvegarde / relecture (meilleur effort : le disque de Render gratuit est effacé à chaque déploiement).
  let lies = {};
  const lier = caches => { lies = caches; }; // le serveur nous donne son cache en mémoire, qu'on sauvegarde tel quel
  function sauver() {
    const donnees = {};
    for (const [nom, c] of Object.entries(lies)) if (nom.startsWith('classement-') && c.donnees) donnees[nom.slice(11)] = { donnees: c.donnees, at: c.at };
    stockage.ecrire(FICHIER, { fins, modifies, donnees });
  }
  const relire = () => sauve.donnees || {};

  const iso = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, new Date(v).toISOString()]));
  const diagnostic = () => ({
    apresMatchsFinisAu: iso(fins),
    dernierChangementReelLe: iso(modifies),
    prochaineVerificationMatinale: 'dès ' + HEURE_MATIN + ' h, au premier affichage du classement',
    ageMaxJours: AGE_MAX_S / 86400,
  });

  return { noterMatchs, perime, perimeParMatch, perimeMatin, pourUnMatch, apres, lier, sauver, relire, diagnostic, dernierMatin };
}

module.exports = { creerClassements, dernierMatin };
