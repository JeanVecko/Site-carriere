import Link from "@/app/components/Link";
import { ArrowRight, BriefcaseBusiness, CalendarDays, MapPin, Star } from "lucide-react";
import VerifiedBadge from "./VerifiedBadge";
import SaveOffer from "./SaveOffer";
import CompanyLogo from "./CompanyLogo";
import { type Announcement, type CompanySummary, decodeEntities, detailHref, formatDate } from "../lib/api";
import { displayTitle } from "../lib/titles";

/** Carte large de l'accueil pour une publication « à la une », avec le logo de l'entreprise. */
export default function HomeFeaturedCard({ item, company }: { item: Announcement; company?: CompanySummary }) {
  const name = decodeEntities(item.company);
  return (
    <li className="hl-card-host hl-star">
      <Link className="hl-card" href={detailHref(item)}>
        <CompanyLogo company={company ?? { slug: "", name, has_logo: false, logo_version: null }} size={84} />
        <span className="hl-star-body">
          <span className="hl-star-badge"><Star size={13} aria-hidden="true" /> À la une</span>
          <span className="hl-title">{displayTitle(decodeEntities(item.title))}</span>
          <span className="hl-company">
            <span className="hl-company-name">{name}</span>
            {item.verified && <VerifiedBadge compact />}
          </span>
          <span className="hl-meta">
            <span className="hl-chip"><MapPin size={14} aria-hidden="true" /> <span>{decodeEntities(item.location)}</span></span>
            {item.contract_type && item.contract_type !== "Autre" && (
              <span className="hl-chip"><BriefcaseBusiness size={14} aria-hidden="true" /> <span>{item.contract_type}</span></span>
            )}
            {item.deadline && (
              <span className="hl-chip"><CalendarDays size={14} aria-hidden="true" /> <span>Jusqu’au {formatDate(item.deadline)}</span></span>
            )}
          </span>
        </span>
        <span className="hl-go">{item.category === "Offre d’emploi" ? "Voir l’offre" : item.category === "Annonce" ? "Voir l’annonce" : "Voir l’avis"} <ArrowRight size={15} aria-hidden="true" /></span>
      </Link>
      <SaveOffer item={item} />
    </li>
  );
}
