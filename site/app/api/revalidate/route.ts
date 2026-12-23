import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { API_BASE } from "../../lib/api";
import { notifyIndexNow } from "../../lib/indexnow";

// Appelé par l'espace admin après une publication, une modification ou une suppression, et par l'API quand un
// recruteur retire une offre (poste pourvu) : toutes les pages (accueil, listes, offres) sont rafraîchies à leur
// prochaine visite, au lieu d'attendre le rafraîchissement du matin.
export async function POST(request: Request) {
  // L'API s'identifie avec le secret partagé de la tâche planifiée (CRON_SECRET ici, ALERTS_SECRET sur Render).
  const secret = process.env.CRON_SECRET;
  const fromApi = Boolean(secret) && request.headers.get("x-alerts-secret") === secret;

  if (!fromApi) {
    const authorization = request.headers.get("authorization");
    if (!authorization) return Response.json({ error: "Authentification requise." }, { status: 401 });
    // Le jeton est vérifié par l'API sur une route réservée à l'administrateur.
    const check = await fetch(`${API_BASE}/messages`, { headers: { Authorization: authorization }, cache: "no-store" }).catch(() => null);
    if (!check?.ok) return Response.json({ error: "Accès refusé." }, { status: 403 });
  }

  revalidatePath("/", "layout");
  // Après la réponse, pour ne pas faire attendre la publication : signale à Bing les offres qui ont changé.
  after(notifyIndexNow);
  return Response.json({ revalidated: true });
}
