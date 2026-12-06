// Point d'entrée du site sur Cloudflare Workers.
// - fetch : toutes les visites sont servies par Next.js (adapté par OpenNext dans .open-next/worker.js).
// - scheduled : tâche du matin (voir "triggers" dans wrangler.jsonc), qui remplace la tâche planifiée de Vercel.
//   Elle appelle /api/cron/alerts avec le secret CRON_SECRET : envoi des alertes e-mail et rafraîchissement des pages.
// @ts-expect-error : fichier produit par « opennextjs-cloudflare build »
import openNext from "./.open-next/worker.js";

const worker = {
  fetch: openNext.fetch,

  async scheduled(_controller, env, ctx) {
    const request = new Request("https://www.carrieresrdc.com/api/cron/alerts", {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    ctx.waitUntil(
      openNext.fetch(request, env, ctx).then(async (response) => {
        console.log(`Tâche du matin : ${response.status} ${await response.text()}`);
      }),
    );
  },
};

export default worker;
