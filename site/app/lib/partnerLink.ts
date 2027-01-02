// Lien de suivi d'un partenaire : /recruteurs?utm_source=nationshub&utm_medium=partner&utm_campaign=…
// La provenance est gardée 30 jours à partir du premier clic, dans ce navigateur seulement, puis effacée.
const KEY = "carrieres-partenaire";
const ATTRIBUTION_MS = 30 * 24 * 60 * 60 * 1000;

export const TRACKED_PARTNERS: Record<string, string> = { nationshub: "Nations Hub" };

export type PartnerLink = { source: string; first_click_at: string };

function read(): PartnerLink | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null") as PartnerLink | null;
    const age = Date.now() - Date.parse(saved?.first_click_at || "");
    if (saved && Object.hasOwn(TRACKED_PARTNERS, saved.source) && age >= 0 && age <= ATTRIBUTION_MS) return saved;
    localStorage.removeItem(KEY);
  } catch {
    // Stockage indisponible ou valeur abîmée : pas de provenance gardée.
  }
  return null;
}

/** Provenance partenaire en cours. `arrived` : la page vient d'être ouverte par le lien du partenaire. */
export function partnerLink(): { link: PartnerLink | null; arrived: boolean } {
  const source = (new URLSearchParams(window.location.search).get("utm_source") || "").toLowerCase();
  const arrived = Object.hasOwn(TRACKED_PARTNERS, source);
  const saved = read();
  if (!arrived || saved) return { link: saved, arrived }; // le premier clic compte : un nouveau clic ne prolonge pas le délai
  const link = { source, first_click_at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(link));
  } catch {
    // Navigation privée stricte : la provenance vaut alors pour cette page seulement.
  }
  return { link, arrived };
}
