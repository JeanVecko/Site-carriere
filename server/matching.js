// Tri automatique des candidatures (sans IA, gratuit) : critères de l'offre comparés au texte du CV et aux
// réponses du formulaire. Le score aide le recruteur à classer ; il ne rejette jamais personne.
// Seuls des critères professionnels sont utilisés : diplôme, expérience, compétences, langues.

// Niveaux d'études (années après le Diplôme d'État).
export const EDUCATION_LEVELS = [
  { value: 0, label: 'Diplôme d’État (D6)' },
  { value: 3, label: 'Graduat ou Licence LMD (Bac+3)' },
  { value: 5, label: 'Licence ancien système ou Master (Bac+5)' },
  { value: 8, label: 'Doctorat' },
];
const LEVEL_LABEL = (value) => EDUCATION_LEVELS.find((level) => level.value === value)?.label || `Bac+${value}`;

const STOP_WORDS = new Set(('a au aux avec bon bonne bonnes bons ce ces cette dans de des du elle en est et etre etc exemple '
  + 'il ils la le les leur leurs ma mais me meme mes moins mon ne ni nos notre nous ou par pas plus pour qu que qui sa sans se ses '
  + 'son sont sur ta te tes ton tous tout toute toutes tres un une vos votre vous ans annee annees minimum maximum min max '
  + 'avoir capacite capable connaissance connaissances maitrise maitriser bonne excellente excellent parfaite parfait '
  + 'requis requise souhaite souhaitee souhaitable atout serait apprecie appreciee obligatoire obligatoires niveau domaine '
  + 'similaire similaires equivalent autre autres etc profil recherche candidat candidate experience experiences '
  + 'diplome universitaire formation preuve sens esprit aptitude aptitudes faire etre lors afin ainsi '
  + 'deux trois quatre cinq six sept huit neuf dix quinze dont mois professionnelle professionnel pertinente pertinent poste').split(' '));

// Mots équivalents : un critère qui contient la clé est satisfait si le CV contient l'un des mots.
const SYNONYMS = {
  anglais: ['anglais', 'english'],
  francais: ['francais', 'french'],
  informatique: ['informatique', 'excel', 'word', 'office', 'ordinateur'],
  office: ['office', 'excel', 'word', 'powerpoint'],
  comptabilite: ['comptabilite', 'comptable', 'ohada', 'sage', 'syscohada'],
  permis: ['permis', 'conduire'],
  conduite: ['conduite', 'conduire', 'permis'],
};
const LANGUAGES = { francais: 'Français', anglais: 'Anglais', swahili: 'Swahili', lingala: 'Lingala', tshiluba: 'Tshiluba', kikongo: 'Kikongo', portugais: 'Portugais' };

export function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ');
}
const words = (text) => normalize(text).split(/[^a-z0-9+#]+/).filter(Boolean);
// Racine courte : « comptabilité » et « comptable » se rejoignent (6 premières lettres).
const stem = (word) => (word.length > 6 ? word.slice(0, 6) : word.replace(/(s|x)$/, ''));
export const significantTerms = (text) => [...new Set(words(text).filter((word) => (word.length >= 3 || /[+#]/.test(word)) && !/^\d+$/.test(word) && !STOP_WORDS.has(word)).map(stem))];

// Index du texte du CV : ensemble des racines présentes.
export function indexText(text) {
  return new Set(words(text).map(stem));
}

/* ---------- Critères proposés à partir du texte de l'offre ---------- */

// Tous les niveaux d'études cités dans un texte (offre ou CV).
function educationLevels(text) {
  const t = normalize(text).replace(/\s+/g, ' ');
  const found = [...t.matchAll(/bac\s*\+\s*(\d)/g)].map((m) => (Number(m[1]) >= 8 ? 8 : Number(m[1]) >= 5 ? 5 : Number(m[1]) >= 2 ? 3 : 0));
  if (/\bdoctorat\b|\bphd\b|\bph\.d\b/.test(t)) found.push(8);
  // « Licence » LMD : Bac+3 ; ancien système : Bac+5. « Licence » d'un logiciel ou permis : ignorée.
  if (/licence \(?(?:lmd|professionnelle|bachelor)|\bbachelor\b/.test(t)) found.push(3);
  else if (/^[^a-z0-9\n]*licence\b(?! (?:logiciel|d exploitation|de conduire))/m.test(normalize(text)) || /\blicence en\b|\blicenciee?s?\b|(?:diplome de|titulaire d une|niveau|niveau de|minimum une) licence\b/.test(t)) found.push(5);
  if (/(?<!scrum )\bmasters?\b(?! class| data| card)/.test(t)) found.push(5);
  // « maîtrise de Sage » est une compétence ; seul le diplôme de maîtrise compte.
  if (/(?:diplome de|titulaire d une) maitrise\b|\bdea\b|\bdess\b|ingenieure? civile?\b|diplome d etudes (?:superieures|specialisees|approfondies)/.test(t)) found.push(5);
  // « Diplôme universitaire » sans précision : à partir du graduat.
  if (!found.length && /diplome (?:universitaire|d universite|superieur|d enseignement superieur|d etudes universitaires)\b/.test(t)) found.push(3);
  // « DES » (diplôme) en majuscules, jamais le mot « des ».
  if (/\bDES en\b/.test(String(text || ''))) found.push(5);
  if (/\bgraduat\b|\bgraduee?s?\b|\bbts\b|\bdut\b/.test(t)) found.push(3);
  if (/diplomee? d etat|\bd6\b|\bbaccalaureat\b/.test(t)) found.push(0);
  return found;
}
// Niveau demandé par une offre : le plus bas des diplômes acceptés. Le Diplôme d'État ne compte que s'il est
// le seul cité ou explicitement accepté (il figure souvent dans les pièces du dossier).
function detectEducation(text) {
  const found = educationLevels(text);
  if (!found.length) return null;
  if (found.includes(0) && /diplomee? d etat (?:ou|au moins|minimum|au minimum|et plus)\b|(?:au moins|minimum) (?:un |le )?diplome d etat/.test(normalize(text).replace(/\s+/g, ' '))) return 0;
  const higher = found.filter((level) => level > 0);
  return higher.length ? Math.min(...higher) : 0;
}

const NUMBER_WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15 };
// Années d'expérience demandées : « 3 ans », « 5 années », « trois (3) ans », « un an », « 2 à 3 ans »…
function detectExperience(text) {
  const t = normalize(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/\b[a-z]+ ?\( ?(\d{1,2}) ?\)/g, '$1')
    .replace(/\b(une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze)(?= (?:a [a-z0-9]+ )?(?:ans?|annees?)\b)/g, (word) => NUMBER_WORDS[word]);
  const years = '(\\d{1,2}) ?(?:(?:a|-|–|ou|et) ?\\d{1,2} ?)?(?:ans?|annees?)\\b';
  const patterns = [new RegExp(`(?<!\\d)${years}[^.;\\n]{0,30}?\\bexperiences?\\b`, 'g'), new RegExp(`\\bexperiences?\\b[^.;\\n\\d]{0,60}?${years}`, 'g')];
  const all = [];
  for (const pattern of patterns) {
    for (const match of t.matchAll(pattern)) {
      const before = t.slice(Math.max(0, match.index - 45), match.index);
      // Ni l'âge du candidat, ni l'ancienneté de l'entreprise (« forte de 20 ans d'expérience »).
      if (/\bagee?s?\b|\bage\b|\bfort(?:e|s|es)? de\b|\bnotre\b|\bnous\b|\bcumul/.test(before) || /\bage(?:e|s|es)?\b/.test(match[0])) continue;
      // « 5 ans d'expérience, dont 3 ans en gestion » : le total demandé est 5 ans.
      if (/\bdont (?:au moins |minimum )?$/.test(before) || /\bdont\b/.test(match[0].slice(0, match[0].lastIndexOf(match[1])))) continue;
      all.push(Number(match[1]));
    }
  }
  const valid = all.filter((n) => n > 0 && n <= 30);
  return valid.length ? Math.min(...valid) : null;
}
// Lignes de la partie « Profil / Compétences / Qualifications » de l'offre (puces).
function profileLines(text) {
  const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const start = lines.findIndex((line) => /^(profil|comp[ée]tences|qualifications|exigences|conditions requises|crit[èe]res)/i.test(normalize(line).replace(/^[^a-z]+/, '')));
  if (start === -1) return [];
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/:\s*$/.test(line) && !/^[-•*✓▪◦·]/.test(line)) break; // rubrique suivante (« Dossier de candidature : »)
    if (/^(dossier|documents?|comment postuler|candidature|pi[eè]ces|avantages|conditions|lieu|date)/i.test(line)) break;
    out.push(line.replace(/^[-•*✓▪◦·\d.)]+\s*/, '').replace(/[;.]$/, '').trim());
    if (out.length >= 12) break;
  }
  return out.filter((line) => line.length >= 3 && line.length <= 220);
}

// Critères par défaut d'une offre, modifiables ensuite par le recruteur.
export function suggestCriteria(offer) {
  const text = `${offer.title || ''}\n${offer.description || ''}`;
  const items = [];
  const education = detectEducation(text);
  if (education !== null) items.push({ type: 'education', value: education, required: false });
  const experience = detectExperience(text);
  if (experience !== null) items.push({ type: 'experience', value: experience, required: false });
  const t = normalize(text);
  for (const [key, label] of Object.entries(LANGUAGES)) if (new RegExp(`\\b${key}\\b`).test(t)) items.push({ type: 'language', value: label, required: false });
  for (const line of profileLines(offer.description)) {
    const n = normalize(line);
    if (detectEducation(line) !== null && /dipl|bac|licen|master|gradu|doctor/.test(n)) continue; // déjà le critère diplôme
    // « 3 ans d'expérience » seul : déjà le critère expérience. « 3 ans d'expérience en logistique » : garde « logistique ».
    if (detectExperience(line) !== null && significantTerms(line).length === 0) continue;
    if (Object.keys(LANGUAGES).some((key) => n.includes(key)) && significantTerms(line).length <= 4) continue;
    const terms = significantTerms(line);
    if (terms.length) items.push({ type: 'skill', value: line.slice(0, 120), required: false });
  }
  // Sans rubrique « Profil » : on prend le titre du poste comme compétence principale.
  if (!items.some((item) => item.type === 'skill') && offer.title) items.push({ type: 'skill', value: String(offer.title).slice(0, 120), required: false });
  return items.slice(0, 15);
}

// Nettoie des critères envoyés par le recruteur. Renvoie { criteria } ou { error }.
export function cleanCriteria(input) {
  if (!Array.isArray(input)) return { error: 'Critères invalides.' };
  const out = [];
  for (const raw of input.slice(0, 20)) {
    const required = Boolean(raw?.required);
    if (raw?.type === 'education' && EDUCATION_LEVELS.some((level) => level.value === Number(raw.value))) out.push({ type: 'education', value: Number(raw.value), required });
    else if (raw?.type === 'experience' && Number(raw.value) >= 0 && Number(raw.value) <= 40) out.push({ type: 'experience', value: Math.round(Number(raw.value)), required });
    else if ((raw?.type === 'skill' || raw?.type === 'language') && typeof raw.value === 'string' && raw.value.trim().length >= 2) {
      out.push({ type: raw.type, value: raw.value.trim().slice(0, 120), required });
    }
  }
  if (out.filter((item) => item.type === 'education').length > 1 || out.filter((item) => item.type === 'experience').length > 1) return { error: 'Un seul critère de diplôme et un seul d’expérience.' };
  if (!out.length) return { error: 'Gardez au moins un critère.' };
  return { criteria: out };
}

/* ---------- Score d'une candidature ---------- */

const WEIGHTS = { education: 20, experience: 25, skill: 45, language: 10 };

// Niveau d'études visible dans le CV (si le candidat n'a pas répondu) : le plus élevé.
function educationInCv(text) {
  const found = educationLevels(text);
  return found.length ? Math.max(...found) : null;
}
// Part des termes d'un critère trouvés dans le CV (synonymes compris).
function termCoverage(value, cvIndex) {
  const terms = significantTerms(value);
  if (!terms.length) return 0;
  let found = 0;
  for (const term of terms) {
    const alternatives = SYNONYMS[term] || Object.entries(SYNONYMS).find(([key]) => stem(key) === term)?.[1] || [term];
    if (alternatives.some((alt) => cvIndex.has(stem(alt)))) found += 1;
  }
  return found / terms.length;
}

/**
 * Score de 0 à 100 (ou null si le CV n'a pas de texte lisible), avec le détail critère par critère.
 * title : intitulé du poste, pour savoir si l'expérience déclarée est dans le même domaine.
 * answers : { education: niveau, experience: années } déclarés dans le formulaire (facultatifs).
 */
export function scoreApplication({ criteria, title = '', cvText, answers = {} }) {
  const readable = String(cvText || '').replace(/\s+/g, ' ').trim().length >= 80;
  if (!readable) return { score: null, details: [{ label: 'CV non lisible automatiquement (document scanné ou image) : à lire vous-même', ok: null }] };
  const cvIndex = indexText(cvText);
  const groups = { education: [], experience: [], skill: [], language: [] };
  const details = [];
  let missedRequired = false;

  // Expérience dans le domaine : le CV parle du métier (intitulé du poste) ou d'une partie des compétences demandées.
  const skills = criteria.filter((item) => item.type === 'skill').map((item) => termCoverage(item.value, cvIndex));
  const known = significantTerms(title).length > 0 || skills.length > 0;
  const related = !known || termCoverage(title, cvIndex) >= 0.5 || (skills.length > 0 && skills.filter((value) => value >= 0.3).length / skills.length >= 0.34);

  for (const item of criteria) {
    let credit = 0;
    let label = '';
    if (item.type === 'education') {
      const declared = Number.isFinite(answers.education) ? answers.education : null;
      const level = declared ?? educationInCv(cvText);
      credit = level === null ? 0 : level >= item.value ? 1 : level >= item.value - 2 && item.value > 0 ? 0.5 : 0;
      label = `Diplôme : ${LEVEL_LABEL(item.value)} minimum${level === null ? ' (non indiqué)' : credit < 1 ? ` (candidat : ${LEVEL_LABEL(level)})` : ''}`;
    } else if (item.type === 'experience') {
      const years = Number.isFinite(answers.experience) ? answers.experience : null;
      credit = years === null ? 0 : item.value === 0 ? 1 : Math.min(1, years / item.value);
      if (!related && item.value > 0) credit *= 0.25; // expérience dans un autre métier : compte peu
      label = `Expérience : ${item.value} an${item.value > 1 ? 's' : ''} minimum${years === null ? ' (non indiquée)' : ` (candidat : ${years} an${years > 1 ? 's' : ''}${!related && years > 0 ? ', autre domaine d’après le CV' : ''})`}`;
    } else {
      const coverage = termCoverage(item.value, cvIndex);
      credit = coverage >= 0.6 ? 1 : coverage >= 0.3 ? 0.5 : 0;
      label = item.type === 'language' ? `Langue : ${item.value}` : item.value;
    }
    groups[item.type].push(credit);
    if (item.required && credit < 1) missedRequired = true;
    details.push({ label, ok: credit >= 1 ? true : credit > 0 ? 'partial' : false, required: Boolean(item.required) });
  }

  let total = 0;
  let weight = 0;
  for (const [type, credits] of Object.entries(groups)) {
    if (!credits.length) continue;
    total += WEIGHTS[type] * (credits.reduce((sum, value) => sum + value, 0) / credits.length);
    weight += WEIGHTS[type];
  }
  let score = weight ? Math.round((total / weight) * 100) : null;
  // Un critère indispensable manquant : le candidat passe dans « les autres » (moins de 70 %), sans être écarté.
  if (score !== null && missedRequired) score = Math.min(score, 69);
  return { score, details };
}

// Groupes affichés au recruteur.
export function scoreGroup(score) {
  if (score === null || score === undefined) return 'illisible';
  if (score >= 95) return '95';
  if (score >= 85) return '85';
  if (score >= 75) return '75';
  if (score >= 70) return '70';
  return 'autres';
}

/* ---------- Texte d'un CV en PDF ---------- */

let pdfjsPromise = null;
export async function extractPdfText(buffer, { timeoutMs = 15000, maxPages = 6 } = {}) {
  pdfjsPromise ||= import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfjs = await pdfjsPromise;
  const work = (async () => {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
    let text = '';
    for (let page = 1; page <= Math.min(doc.numPages, maxPages); page += 1) {
      const content = await (await doc.getPage(page)).getTextContent();
      text += `${content.items.map((item) => item.str).join(' ')}\n`;
    }
    await doc.destroy();
    return text.replace(/[ \t]+/g, ' ').slice(0, 60000);
  })();
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Lecture du CV trop longue.')), timeoutMs).unref?.());
  return Promise.race([work, timeout]);
}
