import { type Announcement } from "./api";

// Listes découpées en vraies pages (/offres, /offres/page/2…) : chaque publication a ainsi un lien que Google peut suivre.
export const LIST_PAGE_SIZE = 20;
export const LIST_PATHS: Record<string, string> = { jobs: "/offres", tenders: "/appels-offres" };

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / LIST_PAGE_SIZE));
export const listPageHref = (base: string, page: number) => (page <= 1 ? base : `${base}/page/${page}`);

// Numéros affichés : première, dernière, voisines de la page actuelle et une sur cinq, pour que Google atteigne vite
// les offres anciennes (0 = « … »).
export function pageNumbers(current: number, pages: number): number[] {
  const kept = Array.from({ length: pages }, (_, index) => index + 1).filter(
    (page) => page === 1 || page === pages || page % 5 === 0 || Math.abs(page - current) <= 1
  );
  return kept.flatMap((page, index) => {
    const gap = index > 0 ? page - kept[index - 1] : 1;
    if (gap === 2) return [page - 1, page];
    return gap > 2 ? [0, page] : [page];
  });
}

// Champs utiles à une ligne de liste. Le texte complet des offres n'est pas envoyé avec la page (il représentait
// l'essentiel de son poids) : la recherche le demande à /textes/… seulement quand le visiteur s'en sert.
export function toListItems(items: Announcement[]): Announcement[] {
  return items.map((item) => ({
    id: item.id,
    slug: item.slug,
    title: item.title,
    company: item.company,
    location: item.location,
    description: "",
    category: item.category,
    contract_type: item.contract_type || undefined,
    created_at: item.created_at,
    deadline: item.deadline || undefined,
    salary: item.salary || undefined,
    featured: item.featured || undefined,
    verified: item.verified || undefined,
    has_cover: item.has_cover || undefined,
    media_version: item.has_cover ? item.media_version : undefined,
  }));
}

export const TEXT_CATEGORIES: Record<string, string> = {
  offres: "Offre d’emploi",
  "appels-offres": "Appel d’offre",
  annonces: "Annonce",
};
