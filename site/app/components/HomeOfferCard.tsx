import Link from "@/app/components/Link";
import { ArrowUpRight, CalendarClock, MapPin } from "lucide-react";
import VerifiedBadge from "./VerifiedBadge";
import SaveOffer from "./SaveOffer";
import { type Announcement, companyAvatar, daysLeft, decodeEntities, detailHref, formatDate, timeAgo } from "../lib/api";
import { displayTitle } from "../lib/titles";
import { cityLabel } from "../lib/cities";

// Date limite : « Ferme dans N jours » quand elle approche (7 jours ou moins).
function deadlineText(deadline?: string | null): { text: string; soon: boolean } {
  const left = daysLeft(deadline);
  if (left === null) return { text: "Date limite non précisée", soon: false };
  if (left === 0) return { text: "Ferme aujourd’hui", soon: true };
  if (left === 1) return { text: "Ferme demain", soon: true };
  if (left > 1 && left <= 7) return { text: `Ferme dans ${left} jours`, soon: true };
  return { text: `Jusqu’au ${formatDate(deadline)}`, soon: false };
}

/** Carte d'une offre récente, pour la grille « Dernières offres d'emploi » de l'accueil. */
export default function HomeOfferCard({ item }: { item: Announcement }) {
  const company = decodeEntities(item.company);
  const avatar = companyAvatar(company);
  const city = cityLabel(item.location) || "RDC";
  const deadline = deadlineText(item.deadline);
  return (
    <li className="hl-card-host">
      <Link className="hl-card" href={detailHref(item)}>
        <span className="hl-card-top">
          <span className={`hl-avatar${avatar.tone % 2 ? " is-gold" : ""}`} aria-hidden="true">{avatar.initial}</span>
          <span className="hl-company">
            <span className="hl-company-name">{company}</span>
            {item.verified && <VerifiedBadge compact />}
          </span>
        </span>
        <span className="hl-title">{displayTitle(decodeEntities(item.title))}</span>
        <span className="hl-meta">
          <span className="hl-city"><MapPin size={14} aria-hidden="true" /> {city}</span>
          {item.contract_type && item.contract_type !== "Autre" && <span className="hl-contract">{item.contract_type}</span>}
          <span className="hl-ago" suppressHydrationWarning>{timeAgo(item.created_at)}</span>
        </span>
        <span className="hl-foot">
          <span className={`hl-deadline${deadline.soon ? " is-soon" : ""}`} suppressHydrationWarning>
            <CalendarClock size={14} aria-hidden="true" /> {deadline.text}
          </span>
          <span className="hl-go" aria-hidden="true"><ArrowUpRight size={17} /></span>
        </span>
      </Link>
      <SaveOffer item={item} />
    </li>
  );
}
