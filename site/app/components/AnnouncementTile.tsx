import Link from "@/app/components/Link";
import { Building2, CalendarClock, MapPin, Megaphone, Star } from "lucide-react";
import VerifiedBadge from "./VerifiedBadge";
import SaveOffer from "./SaveOffer";
import { type Announcement, companyAvatar, decodeEntities, detailHref, formatDate, isExpired, mediaUrl, timeAgo } from "../lib/api";
import { displayTitle } from "../lib/titles";

// Carte visuelle d'une annonce (page Annonces) : vignette de l'image jointe, ou visuel de remplacement.
export default function AnnouncementTile({ item }: { item: Announcement }) {
  const expired = isExpired(item);
  const avatar = companyAvatar(item.company);
  return (
    <li className="pub-tile-host">
      <Link className={`pub-tile${expired ? " is-expired" : ""}${item.featured && !expired ? " is-featured" : ""}`} href={detailHref(item)}>
        <span className="pub-tile-cover">
          {item.has_cover ? (
            // eslint-disable-next-line @next/next/no-img-element -- image servie par l'API
            <img src={mediaUrl(item, "cover")} alt="" loading="lazy" />
          ) : (
            <span className={`pub-tile-placeholder tone-${avatar.tone}`} aria-hidden="true">
              <Megaphone size={26} />
              <b>{avatar.initial}</b>
            </span>
          )}
          {expired && <span className="pub-tile-badge">Expirée</span>}
          {item.featured && !expired && (
            <span className="pub-tile-badge pub-tile-featured">
              <Star size={12} aria-hidden="true" /> À la une
            </span>
          )}
        </span>
        <span className="pub-tile-body">
          <span className="pub-tile-date" suppressHydrationWarning>
            {timeAgo(item.created_at)}
          </span>
          <span className="pub-tile-title">{displayTitle(decodeEntities(item.title))}</span>
          <span className="pub-tile-meta">
            <span className="pub-company">
              <Building2 size={13} aria-hidden="true" /> {decodeEntities(item.company)}
              {item.verified && <VerifiedBadge compact />}
            </span>
            <span>
              <MapPin size={13} aria-hidden="true" /> {decodeEntities(item.location)}
            </span>
          </span>
          <span className={`pub-job-expiry${expired ? " is-expired" : ""}`}>
            <CalendarClock size={14} aria-hidden="true" />
            {item.deadline
              ? `${expired ? "A expiré le" : "Expire le"} ${formatDate(item.deadline)}`
              : "Date d’expiration non précisée"}
          </span>
        </span>
      </Link>
      <SaveOffer item={item} />
    </li>
  );
}
