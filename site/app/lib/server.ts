// Fonctions utilisées uniquement côté serveur (pages rendues pour Google, sitemap).
import { cache } from "react";
import { API_BASE, type Announcement, type Company, type CompanySummary, type PublicStats } from "./api";
import type { Article, ArticleSummary } from "./articles";

// Adresse publique du site (liens canoniques, sitemap, partage). En production : le domaine carrieresrdc.com
// (version www, vers laquelle Vercel redirige). NEXT_PUBLIC_SITE_URL permet de la changer sans toucher au code.
const PRODUCTION_SITE_URL = "https://www.carrieresrdc.com";
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_ENV === "production"
    ? PRODUCTION_SITE_URL
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : // Hors Vercel (Cloudflare) : la version de production vise le domaine, le serveur de développement localhost.
        process.env.NODE_ENV === "production"
        ? PRODUCTION_SITE_URL
        : "http://localhost:3000")
).replace(/\/$/, "");

// Image de partage générale (WhatsApp, Facebook), à répéter dans les pages qui définissent leur propre openGraph.
export const SHARE_IMAGES = [{ url: `${SITE_URL}/opengraph-image`, width: 1200, height: 630, type: "image/png", alt: "Carrières RDC — offres d’emploi, annonces et appels d’offres en RDC" }];

// Les pages ne redemandent pas les offres à l'API toutes les minutes (cela réveillait la base en continu) :
// elles sont rafraîchies à chaque publication depuis l'admin et chaque matin par la tâche planifiée ;
// 12 h est seulement un délai de secours.
const REVALIDATE_SECONDS = 43200;

// Lecture d'une donnée publique de l'API, en distinguant « n'existe pas » (404 : null) de « API muette ».
// L'API (Render) peut être lente à se réveiller : un deuxième essai est fait après une courte pause, avec une
// adresse légèrement différente pour ne pas relire une réponse en erreur gardée en cache. Si l'API reste muette,
// une erreur est levée : Next.js garde alors la dernière version de la page au lieu d'afficher « Page introuvable »
// ou une liste vide pendant 12 h (et, pour une page jamais préparée, la page d'erreur propose de réessayer).
// Pendant la construction du site seulement, on se contente de la valeur de secours (la construction n'échoue pas).
const IS_BUILD = process.env.NEXT_PHASE === "phase-production-build";

async function readApi<T>(path: string, fallback: T | null): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = attempt === 0 ? `${API_BASE}${path}` : `${API_BASE}${path}${path.includes("?") ? "&" : "?"}essai=2`;
      const response = await fetch(url, {
        next: { revalidate: REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(attempt === 0 ? 20000 : 30000),
      });
      if (response.status === 404) return null;
      if (response.ok) return (await response.json()) as T;
    } catch {
      // délai dépassé ou réseau coupé : nouvel essai
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (IS_BUILD) return fallback;
  throw new Error(`API Carrières RDC indisponible (${path})`);
}

// Une publication par son adresse (comptable-senior), son numéro (12) ou l'ancien format (12-comptable-senior).
export const fetchAnnouncement = cache(async (key: string): Promise<Announcement | null> => {
  if (!/^[a-z0-9-]{1,120}$/.test(key)) return null;
  const load = (value: string) => readApi<Announcement>(`/announcements/${value}`, null);
  // Ancien format (12-titre) : par le numéro si l'adresse complète n'est pas reconnue.
  const legacy = /^(\d+)-/.exec(key);
  return (await load(key)) || (legacy ? await load(legacy[1]) : null);
});

// Liste publique (optionnellement d'une seule catégorie), mise en cache côté serveur.
export async function fetchAnnouncements(category?: string): Promise<Announcement[]> {
  const query = category ? `?category=${encodeURIComponent(category)}` : "";
  return (await readApi<Announcement[]>(`/announcements${query}`, [])) ?? [];
}

// Entreprises qui ont une page publique (annuaire), et la page d'une entreprise.
export async function fetchCompanies(): Promise<CompanySummary[]> {
  return (await readApi<CompanySummary[]>("/companies", [])) ?? [];
}

export const fetchCompany = cache(async (slug: string): Promise<Company | null> => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  return readApi<Company>(`/companies/${slug}`, null);
});

// Conseils carrière publiés (liste sans le texte) et un article complet.
// Totaux publics (page Recruteurs), rafraîchis toutes les heures et dès que l'administrateur change le réglage.
export async function fetchPublicStats(): Promise<PublicStats> {
  try {
    const response = await fetch(`${API_BASE}/stats/public`, { next: { revalidate: 3600 } });
    return response.ok ? ((await response.json()) as PublicStats) : { enabled: false };
  } catch {
    return { enabled: false };
  }
}

export async function fetchArticles(limit?: number): Promise<ArticleSummary[]> {
  try {
    const response = await fetch(`${API_BASE}/articles${limit ? `?limit=${limit}` : ""}`, { next: { revalidate: REVALIDATE_SECONDS } });
    return response.ok ? ((await response.json()) as ArticleSummary[]) : [];
  } catch {
    return [];
  }
}

export const fetchArticle = cache(async (slug: string): Promise<Article | null> => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  try {
    const response = await fetch(`${API_BASE}/articles/${slug}`, { next: { revalidate: REVALIDATE_SECONDS } });
    return response.ok ? ((await response.json()) as Article) : null;
  } catch {
    return null;
  }
});
