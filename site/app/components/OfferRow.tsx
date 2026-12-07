import Link from "@/app/components/Link";
import { ArrowRight, Building2, CalendarClock, Clock, MapPin, Star } from "lucide-react";
import VerifiedBadge from "./VerifiedBadge";
import SaveOffer from "./SaveOffer";
import { type Announcement, companyAvatar, daysLeft, decodeEntities, detailHref, formatDate, isExpired, timeAgo } from "../lib/api";
import { displayTitle } from "../lib/titles";

// Date limite proche (7 jours ou moins) : texte en rouge « Ferme aujourd’hui / demain / dans N jours ».
function closingSoon(deadline?: string | null): string | null {
  const left = daysLeft(deadline);
  if (left === null || left < 0 || left > 7) return null;
  if (left === 0) return "Ferme aujourd’hui";
  if (left === 1) return "Ferme demain";
  return `Ferme dans ${left} jours`;
}

// Fiche d'une offre dans une liste (accueil et pages de catégorie).
export default function OfferRow({ item, showCategory = false }: { item: Announcement; showCategory?: boolean }) {
  const expired = isExpired(item);
  const avatar = companyAvatar(item.company);
  const soon = expired ? null : closingSoon(item.deadline);
  return (
    <li className="pub-job-host">
      <Link className={`pub-job${expired ? " is-expired" : ""}${item.featured && !expired ? " is-featured" : ""}`} href={detailHref(item)}>
        <span className={`pub-avatar tone-${avatar.tone}`} aria-hidden="true">
          {avatar.initial}
        </span>
        <span className="pub-job-main">
          <span className="pub-job-title">{displayTitle(decodeEntities(item.title))}</span>
          <span className="pub-job-meta">
            <span className="pub-company">
              <Building2 size={14} aria-hidden="true" /> {decodeEntities(item.company)}
              {item.verified && <VerifiedBadge compact />}
            </span>
            <span>
              <MapPin size={14} aria-hidden="true" /> {decodeEntities(item.location)}
            </span>
            <span className="pub-job-date-mobile" suppressHydrationWarning>
              <Clock size={14} aria-hidden="true" /> {timeAgo(item.created_at)}
            </span>
          </span>
          <span className="pub-tags">
            {item.featured && !expired && (
              <span className="pub-tag pub-tag-featured">
                <Star size={12} aria-hidden="true" /> À la une
              </span>
            )}
            {showCategory && item.category && <span className="pub-tag">{item.category}</span>}
            {item.contract_type && <span className="pub-tag pub-tag-gold">{item.contract_type}</span>}
            {expired && <span className="pub-tag pub-tag-red">Expirée</span>}
          </span>
          <span className={`pub-job-expiry${expired ? " is-expired" : ""}${soon ? " is-soon" : ""}`} suppressHydrationWarning>
            <CalendarClock size={14} aria-hidden="true" />
            {soon
              ? `${soon} (${formatDate(item.deadline)})`
              : item.deadline
                ? `${expired ? "A expiré le" : "Expire le"} ${formatDate(item.deadline)}`
                : "Date d’expiration non précisée"}
          </span>
        </span>
        <span className="pub-job-side">
          <span className="pub-job-date" suppressHydrationWarning>
            {timeAgo(item.created_at)}
          </span>
          <span className="pub-job-arrow" aria-hidden="true">
            <ArrowRight size={16} />
          </span>
        </span>
      </Link>
      <SaveOffer item={item} />
    </li>
  );
}
