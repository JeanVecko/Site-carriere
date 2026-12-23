// Signale à Bing (protocole IndexNow, partagé avec d'autres moteurs) les offres ajoutées, modifiées, retirées ou expirées.
// Google n'utilise pas IndexNow : il continue de lire le sitemap.
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { API_BASE, detailHref, isExpired, type Announcement } from "./api";
import { SITE_URL } from "./server";

// Clé publique par principe : Bing la relit sur https://www.carrieresrdc.com/<clé>.txt (fichier du dossier public/)
// pour vérifier que l'envoi vient bien du site. Si elle change, renommer aussi ce fichier.
const INDEXNOW_KEY = "b1cd9ee46165ee4aebf005569b7d9e89";
// Bing refuse souvent (429) les envois venant des serveurs partagés de Cloudflare : l'adresse commune d'IndexNow,
// qui transmet aussi à Bing, est alors essayée.
const INDEXNOW_ENDPOINTS = ["https://www.bing.com/indexnow", "https://api.indexnow.org/indexnow"];
const PRODUCTION_ORIGIN = "https://www.carrieresrdc.com";
// Liste des offres au dernier envoi réussi, dans le même espace KV que le cache des pages.
const SNAPSHOT_KEY = "indexnow/offres";
const MAX_URLS = 10000; // limite d'IndexNow par envoi

type Store = { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<unknown> };
export type Snapshot = Record<string, string>;

// Empreinte courte du contenu visible d'une offre (FNV-1a) : elle change dès que le texte change.
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function snapshotOf(items: Announcement[]): Snapshot {
  const snapshot: Snapshot = {};
  for (const item of items) {
    if (isExpired(item)) continue;
    const { title, company, location, description, contract_type, deadline, apply_contact, salary } = item;
    snapshot[detailHref(item)] = fingerprint(
      JSON.stringify([title, company, location, description, contract_type, deadline, apply_contact, salary]),
    );
  }
  return snapshot;
}

// Adresses ajoutées ou modifiées, puis adresses disparues (Bing y trouvera une page retirée ou expirée).
export function changedPaths(previous: Snapshot, current: Snapshot): string[] {
  const updated = Object.keys(current).filter((path) => previous[path] !== current[path]);
  const removed = Object.keys(previous).filter((path) => !(path in current));
  return [...updated, ...removed];
}

// Ne lève jamais d'erreur : un échec ici ne doit pas gêner une publication. La liste n'est enregistrée qu'après
// un envoi accepté, donc un envoi raté est repris au rafraîchissement suivant.
export async function notifyIndexNow(): Promise<void> {
  try {
    if (SITE_URL !== PRODUCTION_ORIGIN) return;
    const store = (getCloudflareContext().env as unknown as { NEXT_INC_CACHE_KV?: Store }).NEXT_INC_CACHE_KV;
    if (!store) return;

    // Lecture directe, sans le cache des pages. Une réponse en erreur ou vide n'est jamais prise pour des suppressions.
    const response = await fetch(`${API_BASE}/announcements`, { cache: "no-store", signal: AbortSignal.timeout(25000) });
    if (!response.ok) return console.log(`IndexNow : API ${response.status}`);
    const items = (await response.json()) as Announcement[];
    if (!Array.isArray(items) || items.length === 0) return;

    const current = snapshotOf(items);
    const previous = JSON.parse((await store.get(SNAPSHOT_KEY)) || "{}") as Snapshot;
    const paths = changedPaths(previous, current).slice(0, MAX_URLS);
    if (paths.length === 0) return;

    const body = JSON.stringify({
      host: new URL(SITE_URL).host,
      key: INDEXNOW_KEY,
      keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
      urlList: paths.map((path) => `${SITE_URL}${path}`),
    });
    for (const endpoint of INDEXNOW_ENDPOINTS) {
      const status = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }).then(
        (sent) => sent.status,
        () => 0, // pas de réponse
      );
      console.log(`IndexNow : ${paths.length} adresse(s), ${new URL(endpoint).host}, réponse ${status}`);
      if (status === 200 || status === 202) {
        await store.put(SNAPSHOT_KEY, JSON.stringify(current));
        return;
      }
    }
  } catch (error) {
    console.log(`IndexNow impossible : ${error}`);
  }
}
