// Villes de la RDC reconnues dans le champ « Localisation » des offres, pour les pages /emplois/[ville].
// Une offre peut viser plusieurs villes (« Kinshasa, Matadi et Lubumbashi ») : elle apparaît alors sur chacune.
import { type Announcement, decodeEntities, isExpired } from "./api";

// province : la province de la ville (champ « addressRegion » des données JobPosting lues par Google).
type City = { name: string; slug: string; province: string; aliases?: string[] };

export const DRC_CITIES: City[] = [
  { name: "Kinshasa", slug: "kinshasa", province: "Kinshasa" },
  { name: "Lubumbashi", slug: "lubumbashi", province: "Haut-Katanga" },
  { name: "Goma", slug: "goma", province: "Nord-Kivu" },
  { name: "Bukavu", slug: "bukavu", province: "Sud-Kivu" },
  { name: "Kisangani", slug: "kisangani", province: "Tshopo" },
  { name: "Kolwezi", slug: "kolwezi", province: "Lualaba" },
  { name: "Matadi", slug: "matadi", province: "Kongo-Central" },
  { name: "Mbuji-Mayi", slug: "mbuji-mayi", province: "Kasaï-Oriental", aliases: ["mbuji mayi", "mbujimayi"] },
  { name: "Kananga", slug: "kananga", province: "Kasaï-Central" },
  { name: "Bunia", slug: "bunia", province: "Ituri" },
  { name: "Uvira", slug: "uvira", province: "Sud-Kivu" },
  { name: "Kalemie", slug: "kalemie", province: "Tanganyika" },
  { name: "Likasi", slug: "likasi", province: "Haut-Katanga" },
  { name: "Kikwit", slug: "kikwit", province: "Kwilu" },
  { name: "Boma", slug: "boma", province: "Kongo-Central" },
  { name: "Muanda", slug: "muanda", province: "Kongo-Central", aliases: ["moanda"] },
  { name: "Kindu", slug: "kindu", province: "Maniema" },
  { name: "Mbandaka", slug: "mbandaka", province: "Équateur" },
  { name: "Tshikapa", slug: "tshikapa", province: "Kasaï" },
  { name: "Butembo", slug: "butembo", province: "Nord-Kivu" },
  { name: "Beni", slug: "beni", province: "Nord-Kivu" },
  { name: "Gemena", slug: "gemena", province: "Sud-Ubangi" },
  { name: "Isiro", slug: "isiro", province: "Haut-Uele" },
  { name: "Bandundu", slug: "bandundu", province: "Kwilu" },
  { name: "Kamina", slug: "kamina", province: "Haut-Lomami" },
  { name: "Mwene-Ditu", slug: "mwene-ditu", province: "Lomami", aliases: ["mwene ditu"] },
  { name: "Kenge", slug: "kenge", province: "Kwango" },
  { name: "Gbadolite", slug: "gbadolite", province: "Nord-Ubangi" },
  { name: "Lodja", slug: "lodja", province: "Sankuru" },
  { name: "Kabinda", slug: "kabinda", province: "Lomami" },
  { name: "Mongbwalu", slug: "mongbwalu", province: "Ituri" },
  { name: "Aru", slug: "aru", province: "Ituri" },
  { name: "Inongo", slug: "inongo", province: "Mai-Ndombe" },
  { name: "Lisala", slug: "lisala", province: "Mongala" },
  { name: "Buta", slug: "buta", province: "Bas-Uele" },
  { name: "Kasumbalesa", slug: "kasumbalesa", province: "Haut-Katanga" },
];

const normalize = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const MATCHERS = DRC_CITIES.map((city) => ({
  city,
  patterns: [city.name, ...(city.aliases || [])].map((name) => new RegExp(`(^| )${normalize(name)}( |$)`)),
}));

/** Villes citées dans la localisation d'une offre (dans l'ordre de la liste). */
export function citiesOf(item: Pick<Announcement, "location">): City[] {
  const text = normalize(item.location || "");
  return MATCHERS.filter(({ patterns }) => patterns.some((pattern) => pattern.test(text))).map(({ city }) => city);
}

export function cityBySlug(slug: string): City | undefined {
  return DRC_CITIES.find((city) => city.slug === slug);
}

/**
 * Nom de ville propre pour les listes « Où ? » et les filtres : « KINSHASA » et « Kinshasa, CD » donnent « Kinshasa »,
 * « NORD-KIVU » donne « Nord-Kivu ». Une localisation qui ne nomme que le pays (« RD Congo ») ne donne rien.
 */
export function cityLabel(location?: string | null): string {
  const text = decodeEntities(location || "");
  const known = citiesOf({ location: text })[0];
  if (known) return known.name;
  const first = text.split(/[·,(/]| - | et /)[0].trim();
  if (!first || /^(rd ?c(ongo)?|rdc|congo|cd)$/i.test(first)) return "";
  return first.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase());
}

/** Offres d'emploi encore ouvertes d'une ville. */
export function jobsInCity(items: Announcement[], slug: string): Announcement[] {
  return items.filter((item) => item.category === "Offre d’emploi" && citiesOf(item).some((city) => city.slug === slug));
}

/** Villes qui ont au moins une offre d'emploi ouverte, de la plus fournie à la moins fournie. */
export function citiesWithJobs(items: Announcement[]): Array<City & { count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.category !== "Offre d’emploi" || isExpired(item)) continue;
    for (const city of citiesOf(item)) counts.set(city.slug, (counts.get(city.slug) || 0) + 1);
  }
  return DRC_CITIES.filter((city) => counts.has(city.slug))
    .map((city) => ({ ...city, count: counts.get(city.slug)! }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
}

export const cityHref = (slug: string) => `/emplois/${slug}`;
