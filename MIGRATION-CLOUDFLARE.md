# Passage du site de Vercel à Cloudflare Workers

Le code est prêt et testé en local (simulateur Cloudflare) : toutes les pages, les images de partage,
le kit de diffusion, les logos, le sitemap et la tâche du matin fonctionnent. Taille du programme :
2,25 Mo compressés (limite de la formule gratuite : 3 Mo).

Vercel reste en ligne pendant toutes les étapes 1 à 4 : le site ne s'arrête jamais.

## Étape 1 — Créer les deux espaces de stockage (vous, sur dash.cloudflare.com)

1. **Storage & databases → Workers KV → Create instance**
   Nom : `carrieres-rdc-cache` → Create. Copiez l'**ID** affiché.
2. **Storage & databases → D1 SQL database → Create database**
   Nom : `carrieres-rdc-cache` → Create. Copiez le **Database ID**.

Envoyez-moi les deux ID (ce ne sont pas des secrets). Je les place dans `site/wrangler.jsonc`,
puis je mets le code en ligne sur GitHub (après votre « mets en ligne »).

## Étape 2 — Brancher GitHub (vous)

**Compute → Workers & Pages → Create → Import a repository** → GitHub → `Site-carriere`.

| Réglage | Valeur |
|---|---|
| Project name | `carrieres-rdc` (doit être exactement ce nom) |
| Root directory | `site` |
| Build command | `npx opennextjs-cloudflare build` |
| Deploy command | `npx opennextjs-cloudflare deploy` |

Variables (Settings → Variables and secrets), à recopier depuis Vercel → Settings → Environment Variables :

- `CRON_SECRET` : type **Secret**, même valeur que sur Vercel (c'est vous qui la collez).
- Les variables `NEXT_PUBLIC_…` présentes sur Vercel : aussi en **Build variables** (elles sont
  intégrées au moment de la construction).

## Étape 3 — Tester la copie (moi, puis vous)

Le site de test est à l'adresse `https://carrieres-rdc.<votre-compte>.workers.dev`.
Je vérifie toutes les pages, le rafraîchissement après publication depuis l'admin, et les images.

## Étape 4 — Basculer le domaine (vous, guidé)

1. Worker `carrieres-rdc` → **Settings → Domains & Routes → Add → Custom domain** :
   `www.carrieresrdc.com`, puis `carrieresrdc.com` (Cloudflare remplace les anciennes lignes DNS vers Vercel).
2. Redirection `carrieresrdc.com` → `www.carrieresrdc.com` (règle « Redirect Rules », je vous la donne).
3. **Désactiver la tâche du matin sur Vercel** (sinon les alertes e-mail partent deux fois) :
   je retire `crons` de `vercel.json`.

Retour en arrière possible à tout moment : retirer les domaines personnalisés du Worker et remettre
les deux lignes DNS vers Vercel (A `216.198.79.1`, CNAME `www` → `cname.vercel-dns.com`).
