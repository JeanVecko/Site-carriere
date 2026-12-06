// Configuration de l'hébergement sur Cloudflare Workers (adaptateur OpenNext).
// - Cache des pages (rafraîchies toutes les 12 h ou à chaque publication) : Workers KV.
// - Rafraîchissement « à la demande » (revalidatePath depuis l'admin et la tâche du matin) : base D1.
// - File de rafraîchissement : en mémoire (suffisant pour le trafic du site, sans Durable Objects).
// Ces trois services sont inclus dans la formule gratuite de Cloudflare.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";

export default defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  tagCache: d1NextTagCache,
  queue: memoryQueue,
});
