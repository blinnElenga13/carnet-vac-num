// Règles métier pures : aucune dépendance au navigateur.
const MOTIF_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const JOUR_MS = 24 * 60 * 60 * 1000;

export function dateValide(iso) {
  const correspondance = MOTIF_DATE.exec(iso || '');
  if (!correspondance) return false;
  const [, annee, mois, jour] = correspondance.map(Number);
  const date = new Date(Date.UTC(annee, mois - 1, jour));
  return date.getUTCFullYear() === annee
    && date.getUTCMonth() === mois - 1
    && date.getUTCDate() === jour;
}

function dateUtc(iso) {
  if (!dateValide(iso)) throw new Error(`Date invalide : ${iso}`);
  const [annee, mois, jour] = iso.split('-').map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour));
}

function versISO(date) {
  return date.toISOString().slice(0, 10);
}

export function formatterDate(iso) {
  if (!dateValide(iso)) throw new Error(`Date invalide : ${iso}`);
  const [annee, mois, jour] = iso.split('-');
  return `${jour}/${mois}/${annee}`;
}

export function ajouterJours(iso, nombre) {
  if (!Number.isInteger(nombre)) throw new Error('Le nombre de jours doit être entier');
  const date = dateUtc(iso);
  date.setUTCDate(date.getUTCDate() + nombre);
  return versISO(date);
}

export function ajouterMois(iso, nombre) {
  if (!Number.isInteger(nombre)) throw new Error('Le nombre de mois doit être entier');
  const date = dateUtc(iso);
  const jourInitial = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + nombre);
  const dernierJour = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(jourInitial, dernierJour));
  return versISO(date);
}

export function calculerDatePrevue(dateNaissance, vaccin) {
  if (!dateValide(dateNaissance)) throw new Error('Date de naissance invalide');
  if (Number.isInteger(vaccin.mois)) return ajouterMois(dateNaissance, vaccin.mois);
  if (Number.isInteger(vaccin.ageJours)) return ajouterJours(dateNaissance, vaccin.ageJours);
  throw new Error(`Âge recommandé absent pour ${vaccin.code}`);
}

export function genererRendezvous(enfant, vaccins) {
  if (!enfant.id) throw new Error('Identifiant enfant absent');
  return vaccins.map((vaccin) => ({
    enfantId: enfant.id,
    codeVaccin: vaccin.code,
    datePrevue: calculerDatePrevue(enfant.dateNaissance, vaccin),
    statut: 'prévu'
  }));
}

export function calculerStatut(rendezvous, administrations = [], dateDuJour) {
  if (!dateValide(dateDuJour)) throw new Error('Date du jour invalide');
  const dejaFait = rendezvous.statut === 'fait' || administrations.some((a) =>
    String(a.enfantId) === String(rendezvous.enfantId) && a.codeVaccin === rendezvous.codeVaccin);
  if (dejaFait) return 'fait';
  // La date prévue elle-même n’est pas en retard : elle est attendu ce jour-là.
  return rendezvous.datePrevue < dateDuJour ? 'manqué' : 'prévu';
}

export function joursDeRetard(rendezvous, dateDuJour) {
  const retard = Math.round((dateUtc(dateDuJour) - dateUtc(rendezvous.datePrevue)) / JOUR_MS);
  return Math.max(0, retard);
}

export function preparerRendezvous(rendezvous, administrations = [], dateDuJour) {
  const statut = calculerStatut(rendezvous, administrations, dateDuJour);
  return {
    ...rendezvous,
    statut,
    retard: statut === 'manqué' ? joursDeRetard(rendezvous, dateDuJour) : 0
  };
}

export function formaterRendezvous(rendezvous) {
  let texte = `${rendezvous.codeVaccin} prévu le ${formatterDate(rendezvous.datePrevue)}`;
  if (rendezvous.statut === 'fait') texte += ' (fait)';
  if (rendezvous.statut === 'manqué') texte += ` → EN RETARD de ${rendezvous['retard']} jours`;
  return texte;
}

export function formaterCasImpose(cas, vaccins) {
  const codes = cas.codes || vaccins.map((v) => v.code);
  const rendezvous = genererRendezvous(cas.enfant, vaccins)
    .filter((r) => codes.includes(r.codeVaccin))
    .map((r) => preparerRendezvous(r, cas.administrations, cas.dateDuJour));
  const lignes = rendezvous.map(formaterRendezvous);
  const groupes = [];
  for (let i = 0; i < lignes.length; i += 2) groupes.push(lignes.slice(i, i + 2).join(' · '));
  return `Enfant né le ${formatterDate(cas.enfant.dateNaissance)}, date du jour ${formatterDate(cas.dateDuJour)}\n${groupes.join('\n')}`;
}

function normaliser(texte) {
  return String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function rechercherEnfants(enfants, texte) {
  const recherche = normaliser(texte.trim());
  if (!recherche) return [...enfants];
  return enfants.filter((enfant) => normaliser(
    `${enfant.nom} ${enfant.prenom} ${enfant.parent} ${enfant.quartier}`
  ).includes(recherche));
}

function pourcentage(part, total) {
  return total ? Math.round((part / total) * 1000) / 10 : 0;
}

export function statistiquesMensuelles(administrations, enfants, vaccins, mois) {
  const idsEnfants = new Set(enfants.map((e) => String(e.id)));
  const duMois = administrations.filter((a) => a.date.startsWith(mois) && idsEnfants.has(String(a.enfantId)));
  const parVaccin = vaccins.map((vaccin) => {
    const doses = duMois.filter((a) => a.codeVaccin === vaccin.code);
    const ids = new Set(doses.map((a) => String(a.enfantId)));
    return {
      code: vaccin.code,
      nom: vaccin.nom,
      doses: doses.length,
      enfants: ids.size,
      couverture: pourcentage(ids.size, enfants.length)
    };
  });
  const idsGlobal = new Set(duMois.map((a) => String(a.enfantId)));
  return {
    parVaccin,
    dosesTotal: duMois.length,
    enfantsAvecDoses: idsGlobal.size,
    couvertureGenerale: pourcentage(idsGlobal.size, enfants.length)
  };
}
