import { decodeEntities } from "../../lib/api";
import { TEXT_CATEGORIES } from "../../lib/listing";
import { fetchAnnouncements } from "../../lib/server";

// Texte des publications, par numéro : chargé par les listes quand le visiteur lance une recherche.
// Même cache que les listes : rafraîchi à chaque publication et chaque matin.
export const dynamic = "force-static";
export const revalidate = 43200;
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(TEXT_CATEGORIES).map((categorie) => ({ categorie }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ categorie: string }> }) {
  const items = await fetchAnnouncements(TEXT_CATEGORIES[(await params).categorie]);
  const texts = Object.fromEntries(items.map((item) => [String(item.id), decodeEntities(item.description || "").toLowerCase()]));
  return Response.json(texts, { headers: { "X-Robots-Tag": "noindex" } });
}
