// Titres d'offres écrits tout en majuscules (« WAREHOUSING & DISTRIBUTION ADVISOR ») : affichés en minuscules
// avec une majuscule au début (« Warehousing & distribution advisor »), plus lisible et plus professionnel.
// Les sigles restent en majuscules (RH, RDC, ONG, CICR, WASH, H/F…). Un titre déjà en minuscules n'est pas modifié.
// Sert seulement à l'affichage : le titre enregistré, l'adresse de la page et le référencement ne changent pas.

const ACRONYMS = new Set([
  "RH", "RDC", "DRC", "ONG", "NGO", "ONU", "OIM", "IOM", "IRC", "CICR", "ICRC", "FICR", "IFRC", "UNICEF", "PNUD", "UNDP", "PAM", "WFP",
  "OMS", "WHO", "HCR", "UNHCR", "USAID", "FHI", "MSF", "IT", "TIC", "ICT", "BTP", "SA", "SARL", "SAS", "ASBL", "PME", "CDI", "CDD", "HSE",
  "QHSE", "WASH", "PCI", "IPC", "MEAL", "VBG", "GBV", "B2B", "B2C", "CEO", "CFO", "COO", "CTO", "DG", "DAF", "DRH", "KPI", "SAP", "ERP",
  "IA", "AI", "UX", "UI", "TV", "PMNS", "RISE", "SERA", "FONGI", "HF", "H/F", "F/H", "M/F", "BI", "SIG", "GIS", "ICT4D", "FMCG", "PR",
  "RSE", "CSR", "NIA", "MMG", "ITM", "IFC", "BAD", "AFDB", "CNSS", "INPP", "ONEM", "IPR", "DGI", "DGDA", "BCC", "TVA", "VIH", "HIV",
]);
// Villes, provinces et pays : gardent leur majuscule (« Officier RH zone Kinshasa », « Superviseur Nord-Kivu »).
const PLACES = new Set([
  "kinshasa", "lubumbashi", "goma", "bukavu", "kolwezi", "kisangani", "matadi", "mbuji", "mayi", "kananga", "likasi", "kikwit",
  "mbandaka", "uvira", "butembo", "beni", "bunia", "kindu", "kalemie", "kamina", "boma", "muanda", "moanda", "tshikapa", "gemena",
  "isiro", "kenge", "inongo", "lusambo", "kabinda", "mwene", "ditu", "kasumbalesa", "fungurume", "kipushi", "kasai", "kasaï", "katanga",
  "kivu", "ituri", "tanganyika", "lualaba", "kongo", "kwilu", "kwango", "maniema", "sankuru", "lomami", "tshopo", "equateur", "équateur",
  "mongala", "ubangi", "uele", "tshuapa", "maï", "mai", "ndombe", "congo", "afrique", "brazzaville", "kigali", "kampala", "nairobi",
]);
const SMALL_FIRST = /^\p{Ll}/u;

function isMostlyUpper(text: string) {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 8) return false;
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  return upper / letters.length > 0.8;
}

// Un « mot » : garde les sigles, met le reste en minuscules (les parties séparées par / ( ) - restent traitées une par une).
function lowerWord(word: string): string {
  return word.replace(/[\p{L}\d&]+/gu, (part) => {
    const bare = part.toUpperCase();
    if (ACRONYMS.has(bare) || /\d/.test(part)) return part;
    const lower = part.toLowerCase();
    if (PLACES.has(lower)) return lower.charAt(0).toUpperCase() + lower.slice(1);
    return lower;
  });
}

export function displayTitle(raw: string): string {
  const title = (raw || "").trim();
  if (!isMostlyUpper(title)) return title;
  const words = title.split(/(\s+)/).map((token) => {
    if (/^\s+$/.test(token)) return token;
    // Sigle entre parenthèses (« (PMNS) », « (P-2) ») : conservé tel quel.
    if (/^[HFM]\/[HFM]$/i.test(token)) return token.toUpperCase();
    if (/^\([\p{Lu}\d\-/]{2,5}\)$/u.test(token)) return token;
    return lowerWord(token);
  });
  let text = words.join("");
  // Majuscule au début, et après un tiret long ou deux-points (« Ingénieur d'études – Infrastructures »).
  text = text.replace(/^(\P{L}*)(\p{L})/u, (_, lead, letter) => lead + letter.toUpperCase());
  text = text.replace(/([–—:]\s+)(\p{Ll})/gu, (_, sep, letter) => sep + letter.toUpperCase());
  // Provinces composées : « nord-Kivu » → « Nord-Kivu », « haut-Katanga » → « Haut-Katanga ».
  text = text.replace(/(^|[^\p{L}])(nord|sud|haut|bas)-(?=\p{Lu})/gu, (_, lead, word) => lead + word.charAt(0).toUpperCase() + word.slice(1) + "-");
  // « Kasaï-oriental » → « Kasaï-Oriental », « Kongo-central » → « Kongo-Central ».
  text = text.replace(/(\p{Lu}\p{Ll}+-)(oriental|central|occidental)(?![\p{L}])/gu, (_, place, word) => place + word.charAt(0).toUpperCase() + word.slice(1));
  return SMALL_FIRST.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
