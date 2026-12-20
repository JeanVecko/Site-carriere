// Calendrier des publications sur les réseaux (admin → Publications). Rien n'est publié automatiquement :
// l'administrateur coche chaque réseau une fois la publication faite.
import { OCCASIONS, Occasion, PROMO_THEMES, PromoTheme, dayValue, suggestPromoTheme } from "./greetings";

export type SocialChannel = "facebook" | "whatsapp" | "tiktok";
export type SocialKind = "promo" | "voeux" | "offre" | "autre";
export type SocialPost = {
  id: number;
  day: string;
  kind: SocialKind;
  title: string;
  theme: string;
  announcement_id: number | null;
  channels: Partial<Record<SocialChannel, string>>;
  created_at: string;
  offer_slug?: string | null;
  offer_title?: string | null;
  offer_category?: string | null;
};
export type SocialWeek = { from: string; to: string; posts: SocialPost[]; shared_offer_ids: string[] };
export type SocialStats = { month: string; channels: Array<{ channel: SocialChannel; posts: number; views: number; applies: number }> };

export const SOCIAL_CHANNELS: Array<{ id: SocialChannel; label: string; short: string }> = [
  { id: "facebook", label: "Facebook", short: "FB" },
  { id: "whatsapp", label: "WhatsApp", short: "WA" },
  { id: "tiktok", label: "TikTok", short: "TT" },
];
export const SOCIAL_KINDS: Record<SocialKind, string> = { promo: "Promotion", voeux: "Vœux", offre: "Offre", autre: "Autre" };

export const promoLabel = (theme: string) => PROMO_THEMES.find((item) => item.id === theme)?.label || theme;
export const occasionLabel = (occasion: string) => OCCASIONS.find((item) => item.id === occasion)?.label || occasion;

// Semaine du lundi au dimanche contenant la date donnée (dates AAAA-MM-JJ, heure locale).
export function weekDays(reference: Date): string[] {
  const monday = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => dayValue(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index)));
}

export type SocialSuggestion = { kind: "promo" | "voeux"; key: string; title: string };

// Affiches conseillées pour un jour : le thème de promotion du jour, et des vœux les jours qui s'y prêtent
// (lundi, vendredi, 1er du mois, Nouvel An, 30 juin, Noël).
export function daySuggestions(day: string): SocialSuggestion[] {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, month - 1, date);
  const items: SocialSuggestion[] = [];
  let occasion: Occasion | null = null;
  if (month === 1 && date === 1) occasion = "annee";
  else if (month === 12 && date === 25) occasion = "noel";
  else if (month === 6 && date === 30) occasion = "independance";
  else if (date === 1) occasion = "mois";
  else if (value.getDay() === 1) occasion = "semaine";
  else if (value.getDay() === 5) occasion = "weekend";
  else if (value.getDay() === 0) occasion = "dimanche";
  if (occasion) items.push({ kind: "voeux", key: occasion, title: `Vœux · ${occasionLabel(occasion)}` });
  const theme: PromoTheme = suggestPromoTheme(value);
  items.push({ kind: "promo", key: theme, title: `Promotion · ${promoLabel(theme)}` });
  return items;
}

export const isPublished = (post: SocialPost) => SOCIAL_CHANNELS.some((channel) => post.channels[channel.id]);
export const missingChannels = (post: SocialPost) => SOCIAL_CHANNELS.filter((channel) => !post.channels[channel.id]);
