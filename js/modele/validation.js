import { dateValide } from './calendrier.js';

export function validerEnfant(enfant) {
  const erreurs = [];
  for (const champ of ['nom', 'prenom', 'sexe', 'dateNaissance', 'parent', 'telephone', 'quartier']) {
    if (!String(enfant[champ] || '').trim()) erreurs.push(`Le champ ${champ} est obligatoire`);
  }
  if (enfant.dateNaissance && !dateValide(enfant.dateNaissance)) erreurs.push('Date de naissance invalide');
  if (enfant.sexe && !['F', 'M'].includes(enfant.sexe)) erreurs.push('Le sexe doit être Féminin ou Masculin');
  return erreurs;
}

export function validerAdministration(administration) {
  const erreurs = [];
  if (!administration.enfantId) erreurs.push('Enfant obligatoire');
  if (!administration.codeVaccin) erreurs.push('Vaccin obligatoire');
  if (!dateValide(administration.date || '')) erreurs.push('Date de vaccination invalide');
  if (!String(administration.lot || '').trim()) erreurs.push('Numéro de lot obligatoire');
  return erreurs;
}

export function validerCalendrier(vaccins) {
  if (!Array.isArray(vaccins) || !vaccins.length) return ['Le calendrier doit contenir des vaccins'];
  const codes = new Set();
  const erreurs = [];
  for (const vaccin of vaccins) {
    if (!vaccin.code || !vaccin.nom) erreurs.push('Code et nom de vaccin obligatoires');
    if (codes.has(vaccin.code)) erreurs.push(`Code vaccinal dupliqué : ${vaccin.code}`);
    codes.add(vaccin.code);
    if (!Number.isInteger(vaccin.ageJours) && !Number.isInteger(vaccin.mois)) {
      erreurs.push(`Âge recommandé invalide pour ${vaccin.code}`);
    }
  }
  return erreurs;
}
