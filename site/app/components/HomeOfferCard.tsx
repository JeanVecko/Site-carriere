import Link from "@/app/components/Link";
import { ArrowRight, BriefcaseBusiness, FileText, MapPin } from "lucide-react";
import VerifiedBadge from "./VerifiedBadge";
import SaveOffer from "./SaveOffer";
import { type Announcement, companyAvatar, daysLeft, decodeEntities, detailHref, formatDate, timeAgo } from "../lib/api";
import { displayTitle } from "../lib/titles";
import { cityLabel } from "../lib/cities";

// Date limite : « Dans N jours » quand elle approche (7 jours ou moins).
function deadlineText(deadline?: string | null): { text: string; soon: boolean } {
  const left = daysLeft(deadline);
  if (left === null) return { text: "Non précisée", soon: false };
  if (left === 0) return { text: "Aujourd’hui", soon: true };
  if (left === 1) return { text: "Demain", soon: true };
  if (left > 1 && left <= 7) return { text: `Dans ${left} jours`, soon: true };
  return { text: formatDate(deadline), soon: false };
}

/** Carte de l'accueil : offre d'emploi (bleu marine) ou appel d'offres (doré). */
export default function HomeOfferCard({ item }: { item: Announcement }) {
  const company = decodeEntities(item.company);
  const tender = item.category === "Appel d’offre";
  // Un appel d'offres couvre souvent plusieurs provinces : on les garde toutes. Pour un emploi, la ville suffit.
  const place = (tender ? decodeEntities(item.location) : cityLabel(item.location)) || "RDC";
  const deadline = deadlineText(item.deadline);
  return (
    <li className={`hl-card-host${tender ? " is-tender" : ""}`}>
      <Link className="hl-card" href={detailHref(item)}>
        <span className="hl-card-top">
          <span className="hl-avatar" aria-hidden="true">{tender ? <FileText size={21} /> : companyAvatar(company).initial}</span>
          <span className="hl-org">
            <span className="hl-company">
              <span className="hl-company-name">{company}</span>
              {item.verified && <VerifiedBadge compact />}
            </span>
            <span className="hl-ago" suppressHydrationWarning>{timeAgo(item.created_at)}</span>
          </span>
        </span>
        <span className="hl-title">{displayTitle(decodeEntities(item.title))}</span>
        <span className="hl-meta">
          <span className="hl-chip"><MapPin size={14} aria-hidden="true" /> <span>{place}</span></span>
          {item.contract_type && item.contract_type !== "Autre" && (
            <span className="hl-chip"><BriefcaseBusiness size={14} aria-hidden="true" /> <span>{item.contract_type}</span></span>
          )}
        </span>
        <span className="hl-foot">
          <span className={`hl-deadline${deadline.soon ? " is-soon" : ""}`}>
            <small>Date limite</small>
            <strong suppressHydrationWarning>{deadline.text}</strong>
          </span>
          <span className="hl-go">{tender ? "Voir l’avis" : "Voir l’offre"} <ArrowRight size={15} aria-hidden="true" /></span>
        </span>
      </Link>
      <SaveOffer item={item} />
    </li>
  );
}
