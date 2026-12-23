import { displayTitle } from "./titles";
import { citiesOf } from "./cities";
import { decodeEntities, formatDate, paragraphs, type Announcement } from "./api";

// Titres et descriptions affichés par Google et Bing. Au-delà de ces longueurs, les moteurs coupent le texte.
const TITLE_MAX = 65;
const DESCRIPTION_MAX = 158;
const BRAND = " | Carrières RDC";

const KINDS: Record<string, string> = {
  CDI: "offre d’emploi CDI",
  CDD: "offre d’emploi CDD",
  Stage: "offre de stage",
  Consultance: "mission de consultance",
  "Temps partiel": "offre d’emploi à temps partiel",
  Intérim: "offre d’emploi en intérim",
  Bénévolat: "mission de bénévolat",
};

// Coupe à la fin d'un mot, sans laisser de ponctuation ni de petit mot (« de », « et »…) avant les points de suspension.
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.5) cut = cut.slice(0, space);
  // Parenthèse ouverte mais pas refermée : « Responsable (Field Grant » → « Responsable ».
  cut = cut.replace(/\s+\([^)]*$/, "") || cut;
  const loose = /(?:[\s,;:.(–—-]+|\s(?:de|du|des|d’|d'|la|le|les|l’|l'|et|en|à|a|au|aux|un|une|pour|par|sur|dans|of|and|the|&))$/i;
  while (loose.test(cut)) cut = cut.replace(loose, "");
  return `${cut}…`;
}

// Nom court d'une organisation : son sigle s'il est entre parenthèses (« Première Urgence Internationale (PUI) » → « PUI »),
// sinon la partie avant un tiret ou une parenthèse.
export function shortCompany(name: string): string {
  const acronym = name.match(/\(([\p{Lu}\d][\p{L}\d&.\- ]{1,11})\)/u)?.[1];
  if (acronym && acronym === acronym.toUpperCase()) return acronym;
  return name.split(/\s+[–—-]\s+|\s*\(/)[0].trim() || name;
}

function titleWithCity(item: Announcement): { title: string; city: string } {
  const title = displayTitle(decodeEntities(item.title)).trim();
  const city = citiesOf(item)[0]?.name;
  const add = item.category === "Offre d’emploi" && city && !title.toLowerCase().includes(city.toLowerCase());
  return { title, city: add ? ` à ${city}` : "" };
}

// Titre complet, pour les partages (WhatsApp, Facebook) : « Comptable à Kinshasa — Société X | Carrières RDC ».
export function shareTitle(item: Announcement): string {
  const { title, city } = titleWithCity(item);
  return `${title}${city} — ${decodeEntities(item.company)}${BRAND}`;
}

// Titre pour les moteurs de recherche : le poste et la ville d'abord. S'il est trop long, on retire dans l'ordre
// le nom du site, le nom long de l'organisation, les précisions entre parenthèses, l'organisation, puis on coupe l'intitulé.
export function seoTitle(item: Announcement): string {
  const { title: raw, city } = titleWithCity(item);
  // « Directeur pays – RDC à Bukavu » : la ville suffit.
  const title = city ? raw.replace(/\s+[–—-]\s+RDC$/i, "") : raw;
  const company = decodeEntities(item.company);
  const short = shortCompany(company);
  // Organisation déjà citée dans l'intitulé : inutile de la répéter.
  const known = title.toLowerCase().includes(short.replace(/^Projet\s+/i, "").toLowerCase());
  const by = (name: string) => (known ? "" : ` — ${name}`);
  const bare = title.replace(/\s+\([^)]{4,}\)/g, "").trim() || title;
  const options = [
    `${title}${city}${by(company)}${BRAND}`,
    `${title}${city}${by(company)}`,
    `${title}${city}${by(short)}${BRAND}`,
    `${title}${city}${by(short)}`,
    `${bare}${city}${by(short)}`,
    `${title}${city}`,
    `${bare}${city}`,
  ];
  return options.find((option) => option.length <= TITLE_MAX) ?? `${cutText(bare, TITLE_MAX - city.length - 1)}${city}`;
}

// Description pour les moteurs : l'intitulé, le contrat, la ville, l'organisation et la date limite, puis le début du texte.
// L'intitulé vient en premier pour que deux offres d'une même organisation n'aient jamais la même description.
export function seoDescription(item: Announcement): string {
  const { title } = titleWithCity(item);
  const company = decodeEntities(item.company);
  const name = company.length <= 40 ? company : cutText(shortCompany(company), 35);
  const text = paragraphs(item.description || "").join(" ").replace(/\s+/g, " ").trim();
  const limit = item.deadline ? ` Date limite : ${formatDate(item.deadline)}.` : "";
  const place = citiesOf(item)[0]?.name;
  let lead = `${cutText(title, 90)}. `;
  if (item.category === "Offre d’emploi") {
    const kind = KINDS[item.contract_type ?? ""] ?? "offre d’emploi";
    const rest = ` : ${kind}${place ? ` à ${place}` : " en RDC"} chez ${name}.${limit} `;
    lead = `${cutText(title, Math.min(65, DESCRIPTION_MAX - rest.length))}${rest}`;
  } else if (item.category === "Appel d’offre") {
    lead = `${cutText(title, 90)}.${limit} `;
  }
  // Moins de 25 caractères restants : un bout de phrase n'apporterait rien.
  return DESCRIPTION_MAX - lead.length < 25 ? lead.trim() : cutText(lead + text, DESCRIPTION_MAX - 1);
}
