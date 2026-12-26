// Offres d'emploi similaires : d'abord le même métier (mots de l'intitulé en commun), puis la même ville et le même contrat.
// La base n'a pas de champ « secteur » : l'intitulé est la seule information fiable sur le métier.
import { decodeEntities, isExpired, type Announcement } from "./api";
import { citiesOf } from "./cities";

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Mots trop généraux pour rapprocher deux métiers, comparés sur leurs 6 premières lettres.
const GENERIC = new Set(
  ("responsable assistant assistante charge chargee directeur directrice chef agent officier officer manager senior junior national nationale " +
    "international internationale principal principale poste postes consultant consultante superviseur superviseure coordinateur coordinatrice coordonnateur " +
    "specialiste expert experte adjoint adjointe technicien technicienne ingenieur ingenieure stage stagiaire professionnel professionnelle gestion " +
    "projet projets programme programmes service services pour avec dans zone base pays province republique democratique congo recrutement offre emploi travail")
    .split(" ")
    .map((word) => word.slice(0, 6)),
);

// Familles de métiers : débuts de mots (sans accents) qui rapprochent deux intitulés différents (« Auditeur » et « Comptable »).
const FAMILIES: RegExp[] = [
  /\b(audit|compta|financ|fiscal|tresor|budget|account|caissi|controle interne|controle de gestion)/,
  /\b(logisti|achat|approvisionn|procurement|supply|magasin|entrepot|stock|warehous|flotte|transport|chauffeur|livreur)/,
  /\b(medecin|infirmi|sante|pharmac|nutrition|epidemi|laborant|laboratoire|biomedic|sage.femme|clini|hopital|medical)/,
  /\b(informati|develop|logiciel|software|reseau|systeme|data|donnees|digital|web|cyber)/,
  /\b(electri|mecani|maintenan|froid|soud|industriel|automati|instrument)/,
  /\b(genie civil|btp|construct|batiment|architect|topograph|chantier|infrastructure|wash)/,
  /\b(mine|minier|miniere|geolog|metallurg|concentr|teneurs|extraction)/,
  /\b(commerc|vente|vendeu|marketing|client|sales|relation client)/,
  /\b(ressources humaines|rh|recrut|talent|paie)\b/,
  /\b(protection|genre|vbg|social|communautaire|psycho|enfant)/,
  /\b(suivi|evaluation|meal|redevabilite|apprentissage)/,
  /\b(communic|journalis|media|graphi|redact)/,
  /\b(agro|agri|elevage|foret|environnement|climat)/,
  /\b(securite|surete|security|hse|gardien)/,
  /\b(jurid|avocat|legal|conformite)/,
  /\b(secretaire|receptionn|administratif|administrative|bureau|intendan)/,
  /\b(enseign|professeur|formateur|education|ecole)/,
];
const familiesOf = (item: Announcement) => {
  const title = fold(decodeEntities(item.title));
  return FAMILIES.flatMap((pattern, index) => (pattern.test(title) ? [index] : []));
};

function tradeWords(item: Announcement): Set<string> {
  const cities = new Set(citiesOf(item).flatMap((city) => fold(city.name).split(/[^a-z]+/)));
  const words = fold(decodeEntities(item.title)).replace(/\([a-z]{1,5}\)/g, "").split(/[^a-z]+/);
  return new Set(words.filter((word) => word.length >= 4 && !cities.has(word)).map((word) => word.slice(0, 6)).filter((stem) => !GENERIC.has(stem)));
}

/** Au plus `limit` offres encore ouvertes : celles du même métier ; s'il y en a moins de 3, on complète avec la même ville. */
export function similarJobs(item: Announcement, all: Announcement[], limit = 4): Announcement[] {
  const trade = tradeWords(item);
  const families = new Set(familiesOf(item));
  const cities = new Set(citiesOf(item).map((city) => city.slug));
  const ranked = all
    .filter((entry) => entry.category === item.category && String(entry.id) !== String(item.id) && !isExpired(entry))
    .map((entry, index) => {
      const common = [...tradeWords(entry)].filter((stem) => trade.has(stem)).length;
      const sameCity = citiesOf(entry).some((city) => cities.has(city.slug));
      const sameContract = Boolean(item.contract_type) && item.contract_type !== "Autre" && entry.contract_type === item.contract_type;
      const sameFamily = familiesOf(entry).some((family) => families.has(family));
      const sameTrade = common > 0 || sameFamily;
      return { entry, index, sameTrade, sameCity, score: Math.min(common, 2) * 3 + (sameFamily ? 3 : 0) + (sameCity ? 2 : 0) + (sameContract ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const sameTrade = ranked.filter((candidate) => candidate.sameTrade);
  const kept = sameTrade.length >= 3 ? sameTrade : [...sameTrade, ...ranked.filter((candidate) => !candidate.sameTrade && candidate.sameCity)].slice(0, Math.max(3, sameTrade.length));
  return kept.slice(0, limit).map(({ entry }) => entry);
}
