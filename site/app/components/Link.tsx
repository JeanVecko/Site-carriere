import NextLink from "next/link";
import type { ComponentProps } from "react";

// Lien interne du site, sans préchargement automatique.
// Par défaut, Next.js télécharge à l'avance chaque page dont un lien est visible à l'écran : une seule visite
// de la liste des offres déclenchait ainsi plus de 40 requêtes vers Vercel (quota du CDN dépassé).
// La page est désormais chargée au clic, ce qui reste rapide grâce au cache du CDN.
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
