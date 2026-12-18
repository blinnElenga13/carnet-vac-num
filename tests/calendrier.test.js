import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calculerDatePrevue,
  genererRendezvous,
  preparerRendezvous,
  formaterCasImpose,
  rechercherEnfants,
  statistiquesMensuelles
} from '../js/modele/calendrier.js';
import { validerAdministration, validerCalendrier, validerEnfant } from '../js/modele/validation.js';

const donnees = JSON.parse(readFileSync(new URL('../donnees.json', import.meta.url), 'utf8'));
const vaccins = donnees.vaccins;

test('dates du calendrier : jours et mois calendaires', () => {
  const attendues = {
    BCG: '2026-10-01',
    PENTA1: '2026-11-12',
    PENTA2: '2026-12-10',
    PENTA3: '2027-01-07',
    'RR-FJ': '2027-07-01'
  };
  for (const vaccin of vaccins) {
    assert.equal(calculerDatePrevue('2026-10-01', vaccin), attendues[vaccin.code]);
  }
});

test('la naissance génère un rendez-vous pour chaque vaccin du calendrier', () => {
  const enfant = { id: 1, dateNaissance: '2026-10-01' };
  const rendezvous = genererRendezvous(enfant, vaccins);
  assert.equal(rendezvous.length, 5);
  assert.equal(rendezvous[0].codeVaccin, 'BCG');
  assert.equal(rendezvous[0].datePrevue, '2026-10-01');
  assert.ok(rendezvous.every((r) => r.statut === 'prévu'));
});

test('une date passée sans administration est manquée et son retard est exact', () => {
  const rdv = { enfantId: 1, codeVaccin: 'PENTA2', datePrevue: '2026-12-10', statut: 'prévu' };
  assert.equal(preparerRendezvous(rdv, [], '2026-12-10').statut, 'prévu');
  const enRetard = preparerRendezvous(rdv, [], '2026-12-14');
  assert.equal(enRetard.statut, 'manqué');
  assert.equal(enRetard['retard'], 4);
});

test('une administration fait passer le rendez-vous à fait', () => {
  const rdv = { enfantId: 1, codeVaccin: 'PENTA1', datePrevue: '2026-11-12', statut: 'prévu' };
  const administration = { enfantId: 1, codeVaccin: 'PENTA1', date: '2026-11-12' };
  assert.equal(preparerRendezvous(rdv, [administration], '2026-12-14').statut, 'fait');
});

test('cas de test imposé : sortie exacte demandée dans le sujet', () => {
  const attendu = 'Enfant né le 01/10/2026, date du jour 14/12/2026\n'
    + 'PENTA1 prévu le 12/11/2026 (fait) · PENTA2 prévu le 10/12/2026 → EN RETARD de 4 jours\n'
    + 'PENTA3 prévu le 07/01/2027 · RR-FJ prévu le 01/07/2027';
  assert.equal(formaterCasImpose(donnees.casTest, vaccins), attendu);
});

test('recherche sans accents par nom, parent ou quartier', () => {
  const enfants = [
    { nom: 'NGOMA', prenom: 'Exaucé', parent: 'Diallo', quartier: 'Mbou' },
    { nom: 'MOUKOKO', prenom: 'Grâce', parent: 'Mboukou', quartier: 'Centre' }
  ];
  assert.equal(rechercherEnfants(enfants, 'exauce').length, 1);
  assert.equal(rechercherEnfants(enfants, 'diallo')[0].nom, 'NGOMA');
  assert.equal(rechercherEnfants(enfants, 'mbou').length, 2);
});

test('statistiques mensuelles : doses et taux de couverture', () => {
  const enfants = [{ id: 1 }, { id: 2 }];
  const administrations = [
    { enfantId: 1, codeVaccin: 'PENTA1', date: '2026-12-05' },
    { enfantId: 1, codeVaccin: 'PENTA2', date: '2026-12-06' },
    { enfantId: 2, codeVaccin: 'PENTA1', date: '2026-11-01' }
  ];
  const stats = statistiquesMensuelles(administrations, enfants, vaccins, '2026-12');
  assert.equal(stats.dosesTotal, 2);
  assert.equal(stats.couvertureGenerale, 50);
  assert.equal(stats.parVaccin.find((v) => v.code === 'PENTA1').couverture, 50);
  assert.equal(stats.parVaccin.find((v) => v.code === 'PENTA2').doses, 1);
});

test('validation du calendrier et du numéro de lot', () => {
  assert.deepEqual(validerCalendrier(vaccins), []);
  assert.ok(validerCalendrier([{ code: 'X', nom: 'X' }]).length > 0);
  assert.ok(validerAdministration({ enfantId: 1, codeVaccin: 'BCG', date: '2026-10-01', lot: '' }).length > 0);
  const enfantValide = {
    nom: 'NGOMA', prenom: 'Amina', sexe: 'F', dateNaissance: '2026-10-01',
    parent: 'Diallo', telephone: '06 123 4567', quartier: 'Mbou'
  };
  assert.deepEqual(validerEnfant(enfantValide), []);
  assert.ok(validerEnfant({ ...enfantValide, sexe: 'A' }).length > 0);
});
