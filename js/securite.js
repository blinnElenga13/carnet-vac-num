// PIN et chiffrement local : la clé reste en mémoire, jamais dans le code source.
// Les anciennes payloads (iv + donnees) restent compatibles avec AES-GCM.
const encodeur = new TextEncoder();
const decodeur = new TextDecoder();
const ITERATIONS = 100000;
// Les clés d’index restent en mémoire et sont associées à la clé AES.
const clesIndex = new WeakMap();

export function octetsVersBase64(octets) {
  let binaire = '';
  for (const octet of octets) binaire += String.fromCharCode(octet);
  return btoa(binaire);
}

export function base64VersOctets(texte) {
  const binaire = atob(texte);
  return Uint8Array.from(binaire, (caractere) => caractere.charCodeAt(0));
}

function versHex(tampon) {
  return [...new Uint8Array(tampon)].map((octet) => octet.toString(16).padStart(2, '0')).join('');
}

async function empreintePin(pin, sel, iterations = ITERATIONS) {
  const materiau = await crypto.subtle.importKey(
    'raw', encodeur.encode(pin), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: sel, iterations, hash: 'SHA-256' }, materiau, 256
  );
  return versHex(bits);
}

// Format utilisé par la toute première version du projet.
async function empreinteAncienne(pin, sel) {
  const donnees = encodeur.encode(`${octetsVersBase64(sel)}:${pin}`);
  return versHex(await crypto.subtle.digest('SHA-256', donnees));
}

export async function deriveCle(pin, sel, iterations = ITERATIONS) {
  const materiau = await crypto.subtle.importKey(
    'raw', encodeur.encode(pin), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: sel, iterations, hash: 'SHA-256' },
    materiau,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function deriveCleIndex(pin, sel, iterations = ITERATIONS) {
  const suffixe = encodeur.encode(':index');
  const selIndex = new Uint8Array(sel.length + suffixe.length);
  selIndex.set(sel);
  selIndex.set(suffixe, sel.length);
  const materiau = await crypto.subtle.importKey(
    'raw', encodeur.encode(pin), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: selIndex, iterations, hash: 'SHA-256' }, materiau, 256
  );
  return crypto.subtle.importKey('raw', bits, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function creerPin(pin) {
  if (!/^\d{4}$/.test(pin)) throw new Error('Le code PIN doit contenir exactement 4 chiffres.');
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const iterations = ITERATIONS;
  const [verifier, cle, cleIndex] = await Promise.all([
    empreintePin(pin, sel, iterations),
    deriveCle(pin, sel, iterations),
    deriveCleIndex(pin, sel, iterations)
  ]);
  clesIndex.set(cle, cleIndex);
  return {
    parametres: {
      cle: 'pin',
      sel: octetsVersBase64(sel),
      verifier,
      iterations,
      algorithme: 'pbkdf2-sha256',
      version: 2
    },
    cle
  };
}

export async function verifierPin(pin, parametres) {
  if (!parametres?.sel || !parametres?.verifier) return null;
  const sel = base64VersOctets(parametres.sel);
  const iterations = parametres.iterations || ITERATIONS;
  // Sans iterations ni algorithme, il s’agit du vérificateur SHA-256 historique.
  const ancienneVersion = !parametres.algorithme && !parametres.iterations;
  const calcule = ancienneVersion
    ? await empreinteAncienne(pin, sel)
    : await empreintePin(pin, sel, iterations);
  if (calcule !== parametres.verifier) return null;
  // La dérivation AES-GCM est identique à celle de la première version :
  // les payloads historiques peuvent donc être déchiffrées avec le PIN d’origine.
  const [cle, cleIndex] = await Promise.all([
    deriveCle(pin, sel, iterations),
    deriveCleIndex(pin, sel, iterations)
  ]);
  clesIndex.set(cle, cleIndex);
  return cle;
}

export async function creerVerrou(cle, type, enfantId, codeVaccin) {
  const cleIndex = clesIndex.get(cle);
  if (!cleIndex) throw new Error('La clé de verrouillage n’est pas disponible.');
  if (!['admin', 'rdv'].includes(type)) throw new Error('Type de verrou invalide.');
  const signature = await crypto.subtle.sign(
    'HMAC', cleIndex, encodeur.encode(`${type}|${enfantId}|${codeVaccin}`)
  );
  return `${type}:${octetsVersBase64(new Uint8Array(signature))}`;
}

export function estPayloadChiffre(valeur) {
  return Boolean(valeur?.payload && valeur.payload.iv && valeur.payload.donnees);
}

export async function chiffrerObjet(cle, objet) {
  if (!cle) throw new Error('Une clé de chiffrement est obligatoire.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const clair = encodeur.encode(JSON.stringify(objet));
  const chiffre = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, clair);
  return {
    version: 2,
    algorithme: 'AES-GCM',
    iv: octetsVersBase64(iv),
    donnees: octetsVersBase64(new Uint8Array(chiffre))
  };
}

export async function dechiffrerObjet(cle, payload) {
  if (!cle) throw new Error('Déverrouillez l’application avant de lire les données.');
  if (!payload?.iv || !payload?.donnees) throw new Error('Payload chiffré invalide.');
  try {
    const iv = base64VersOctets(payload.iv);
    const chiffre = base64VersOctets(payload.donnees);
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cle, chiffre);
    return JSON.parse(decodeur.decode(clair));
  } catch {
    throw new Error('Impossible de déchiffrer les données. Vérifiez le PIN utilisé lors de leur création.');
  }
}
