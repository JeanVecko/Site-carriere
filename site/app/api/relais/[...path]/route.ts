import { API_BASE } from "../../../lib/api";
import { canRelay } from "../../../lib/relay";

// Transmet à l'API un envoi public que le navigateur du visiteur n'a pas pu faire directement (voir lib/relay.ts).
async function relay(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = `/${(await params).path.join("/")}`;
  if (!canRelay(request.method, path)) return Response.json({ error: "Adresse inconnue." }, { status: 404 });

  // Seuls ces en-têtes sont transmis : jamais les cookies ni les jetons de connexion.
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const userAgent = request.headers.get("user-agent");
  if (userAgent) headers["User-Agent"] = userAgent;
  // Adresse du visiteur : les limites anti-abus de l'API s'appliquent par personne, pas à tout le site.
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (ip) headers["X-Forwarded-For"] = ip;

  const upstream = await fetch(`${API_BASE}${path}${new URL(request.url).search}`, {
    method: request.method,
    headers,
    body: request.method === "POST" ? await request.arrayBuffer() : undefined,
    cache: "no-store",
  }).catch(() => null);
  if (!upstream) {
    return Response.json({ error: "Le serveur ne répond pas. Réessayez dans une minute." }, { status: 502 });
  }
  return new Response(upstream.status === 204 ? null : await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export { relay as GET, relay as POST };
