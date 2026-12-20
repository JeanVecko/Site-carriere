import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SITE_URL } from "./server";

// Ressources communes aux images générées côté serveur (aperçus des offres, kit de diffusion, affiches de vœux).

export async function logoDataUrl(): Promise<string | null> {
  // Serveur Node (next start, Vercel) : lecture directe du fichier.
  try {
    const data = await readFile(join(process.cwd(), "public/og-logo.png"));
    return `data:image/png;base64,${data.toString("base64")}`;
  } catch {
    // Cloudflare Workers : pas de disque, le logo est demandé aux fichiers publics du site.
  }
  try {
    const response = await fetch(`${SITE_URL}/og-logo.png`);
    if (!response.ok) return null;
    return `data:image/png;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

// Police du site (Plus Jakarta Sans) chargée depuis Google Fonts au premier appel ; sans elle, police par défaut.
export type Font = { name: string; data: ArrayBuffer; weight: 500 | 700 | 800; style: "normal" };
let fontsPromise: Promise<Font[]> | null = null;
async function loadFont(weight: Font["weight"], family = "Plus+Jakarta+Sans", name = "Jakarta"): Promise<Font> {
  // Sans navigateur moderne déclaré, Google Fonts renvoie la police en TTF (format lu par ImageResponse).
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@${weight}`)).text();
  const url = /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
  if (!url) throw new Error("police introuvable");
  const response = await fetch(url);
  if (!response.ok) throw new Error("police indisponible");
  return { name, data: await response.arrayBuffer(), weight, style: "normal" };
}
export function siteFonts(): Promise<Font[]> {
  fontsPromise ??= Promise.all([loadFont(500), loadFont(700), loadFont(800)]).catch(() => {
    fontsPromise = null; // nouvel essai au prochain appel
    return [];
  });
  return fontsPromise;
}

// Police des titres des affiches d'offres (Space Grotesk) : utilisée par le style « Affiche » des souhaits.
let posterFontsPromise: Promise<Font[]> | null = null;
export function posterFonts(): Promise<Font[]> {
  posterFontsPromise ??= Promise.all([loadFont(700, "Space+Grotesk", "Grotesk")]).catch(() => {
    posterFontsPromise = null;
    return [];
  });
  return posterFontsPromise;
}
