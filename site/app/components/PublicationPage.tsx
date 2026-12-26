import type { Metadata } from "next";
import Link from "@/app/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import {
  Banknote,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CalendarDays,
  ExternalLink,
  FileText,
  Hourglass,
  MapPin,
  Phone,
  Send,
  ShieldAlert,
  UsersRound,
} from "lucide-react";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";
import ViewTracker from "./ViewTracker";
import ShareButtons from "./ShareButtons";
import OfferRow from "./OfferRow";
import VerifiedBadge from "./VerifiedBadge";
import ReportOffer from "./ReportOffer";
import SaveOffer from "./SaveOffer";
import CompanyLogo from "./CompanyLogo";
import OfferDescription from "./OfferDescription";
import ApplyForm from "./ApplyForm";
import CopyText from "./CopyText";
import "../fiche-emploi.css";
import { similarJobs } from "../lib/similar";
import { structureDescription } from "../lib/structure";
import { displayTitle } from "../lib/titles";
import { citiesOf, cityHref } from "../lib/cities";
import { seoDescription, seoTitle, shareTitle } from "../lib/seo";
import { contractHref, CONTRACT_PAGES } from "../lib/contracts";
import { SOCIAL_NETWORKS } from "./SocialLinks";
import {
  companyHref,
  companyLogoUrl,
  API_BASE,
  applyTarget,
  mediaUrl,
  termsFor,
  type ApplyTarget,
  companyAvatar,
  daysLeft,
  decodeEntities,
  detailHref,
  formatDate,
  isExpired,
  paragraphs,
  type Announcement,
  type Company,
} from "../lib/api";
import { fetchAnnouncement, fetchAnnouncements, fetchCompany, SITE_URL } from "../lib/server";

// Page de détail commune aux trois adresses : /offre/…, /annonce/… et /appel-offre/….
// Chaque route (app/offre, app/annonce, app/appel-offre) l'utilise avec sa propre base.

// Active la mise en cache (ISR) des pages : les publications actuelles sont préparées à la construction,
// les nouvelles le sont à leur première visite, puis toutes sont servies depuis le cache et rafraîchies
// à chaque publication depuis l’admin et chaque matin (voir lib/server.ts).
export async function publicationStaticParams(base: string) {
  // Liste lue fraîchement (sans cache) : on ne prépare jamais une offre supprimée entre-temps.
  try {
    const response = await fetch(`${API_BASE}/announcements`, { cache: "no-store" });
    if (!response.ok) return [];
    const items = (await response.json()) as Announcement[];
    return items
      .map((item) => detailHref(item))
      .filter((href) => href.startsWith(`${base}/`))
      .map((href) => ({ slug: href.slice(base.length + 1) }));
  } catch {
    return []; // API indisponible : les pages seront préparées à leur première visite
  }
}

export type PublicationProps = { params: Promise<{ slug: string }> };

const CATEGORY_PAGES: Record<string, { href: string; label: string }> = {
  "Offre d’emploi": { href: "/offres", label: "Offres d’emploi en RDC" },
  Annonce: { href: "/annonces", label: "Annonces" },
  "Appel d’offre": { href: "/appels-offres", label: "Appels d’offres en RDC" },
};

// Valeurs attendues par Google pour employmentType.
const EMPLOYMENT_TYPES: Record<string, string> = {
  CDI: "FULL_TIME",
  CDD: "TEMPORARY",
  Stage: "INTERN",
  Consultance: "CONTRACTOR",
  "Temps partiel": "PART_TIME",
  Intérim: "TEMPORARY",
  Bénévolat: "VOLUNTEER",
  Autre: "OTHER",
};

// Adresse demandée, telle quelle (l'API la reconnaît, ainsi que les anciens liens /offre/12-titre).
function keyFromSlug(slug: string): string {
  try {
    return decodeURIComponent(slug).toLowerCase();
  } catch {
    return "";
  }
}

export async function publicationMetadata({ params }: PublicationProps): Promise<Metadata> {
  const item = await fetchAnnouncement(keyFromSlug((await params).slug));
  if (!item) return { title: "Publication introuvable — Carrières RDC" };
  const title = seoTitle(item);
  const shared = shareTitle(item);
  const description = seoDescription(item);
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}${detailHref(item)}` },
    openGraph: {
      title: shared,
      description,
      url: `${SITE_URL}${detailHref(item)}`,
      type: "article",
      siteName: "Carrières RDC",
      locale: "fr_CD",
    },
    twitter: { card: "summary_large_image", title: shared, description },
    robots: isExpired(item) ? { index: false } : undefined,
  };
}

// Nombre de postes, seulement s'il est écrit dans l'intitulé (« Auditeurs juniors (2 postes) ») : la base n'a pas ce champ.
function openingsOf(title: string): number | null {
  const count = Number(title.match(/(?:^|[^\d.,])(\d{1,3})\s+postes?\b/i)?.[1]);
  return count > 0 ? count : null;
}

// Coordonnée de candidature : une adresse web seule s'affiche par son site, tout autre texte reste tel quel.
function contactCard(contact: string, apply: ApplyTarget | null): { label: string; text: string; copy?: string } {
  const value = contact.trim();
  if (apply?.kind === "web" && /^(https?:\/\/|www\.)\S+$/i.test(value)) {
    try {
      return { label: "Site de candidature", text: new URL(apply.href).hostname.replace(/^www\./, "") };
    } catch {
      return { label: "Site de candidature", text: value };
    }
  }
  if (apply?.kind === "email" && /^\S+@\S+$/.test(value)) return { label: "Adresse e-mail", text: value, copy: value };
  if ((apply?.kind === "phone" || apply?.kind === "whatsapp") && /^[\d\s+().-]+$/.test(value)) return { label: "Téléphone", text: value, copy: value };
  return { label: "Contact", text: value };
}

// Données structurées "JobPosting" : permettent à Google d'afficher l'offre dans sa recherche d'emplois.
function jobPostingJsonLd(item: Announcement, company: Company | null) {
  const openings = openingsOf(decodeEntities(item.title));
  const data: Record<string, unknown> = {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: displayTitle(decodeEntities(item.title)),
    url: `${SITE_URL}${detailHref(item)}`,
    identifier: { "@type": "PropertyValue", name: decodeEntities(item.company), value: String(item.id) },
    description: paragraphs(item.description || "").map((p) => `<p>${escapeForHtml(p)}</p>`).join(""),
    datePosted: item.created_at,
    hiringOrganization: {
      "@type": "Organization",
      name: decodeEntities(item.company),
      // Page de l'entreprise sur le site, quand sa fiche est publiée.
      ...(item.company_slug ? { sameAs: `${SITE_URL}${companyHref(item.company_slug)}` } : {}),
      ...(company?.has_logo ? { logo: `${SITE_URL}${companyLogoUrl(company)}` } : {}),
    },
    ...(openings ? { totalJobOpenings: openings } : {}),
    // Une adresse par ville reconnue (« Kinshasa et Goma » → deux lieux) : Google classe l'offre dans chaque ville.
    // La province (addressRegion) aide Google à classer l’offre dans les recherches par région.
    jobLocation: (citiesOf(item).length
      ? citiesOf(item).map((city) => ({ addressLocality: city.name, addressRegion: city.province }))
      : [{ addressLocality: decodeEntities(item.location) }]
    ).map((address) => ({
      "@type": "Place",
      address: { "@type": "PostalAddress", ...address, addressCountry: "CD" },
    })),
    // Candidature possible directement sur le site (offres des entreprises partenaires).
    directApply: Boolean(item.on_site_apply),
  };
  if (item.deadline) data.validThrough = `${item.deadline}T23:59:59+01:00`;
  if (item.contract_type && EMPLOYMENT_TYPES[item.contract_type]) data.employmentType = EMPLOYMENT_TYPES[item.contract_type];
  // "<" est échappé pour qu'aucun texte ne puisse fermer la balise <script>.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// Icône WhatsApp au même format que les icônes lucide (prop size), pour le bouton « Postuler sur WhatsApp ».
function WhatsAppIcon({ size = 16 }: { size?: number }) {
  const path = SOCIAL_NETWORKS.find((network) => network.name === "WhatsApp")?.path || "";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d={path} />
    </svg>
  );
}

function escapeForHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export default async function PublicationPage({ params, base }: PublicationProps & { base: string }) {
  const { slug } = await params;
  const item = await fetchAnnouncement(keyFromSlug(slug));
  if (!item) notFound();

  // Adresse canonique : /offre/titre, /annonce/titre ou /appel-offre/titre selon la catégorie
  // (redirige les anciens liens, les titres modifiés et les publications changées de catégorie).
  const canonical = detailHref(item);
  if (decodeURIComponent(`${base}/${slug}`) !== decodeURIComponent(canonical)) permanentRedirect(canonical);

  const expired = isExpired(item);
  const remaining = daysLeft(item.deadline);
  const apply = applyTarget(item.apply_contact, decodeEntities(item.title), item.category);
  // Vocabulaire de la catégorie : une annonce (formation, événement…) se dit « S’inscrire », pas « Postuler ».
  const terms = termsFor(item.category);
  const applyHref = apply?.href ?? null;
  // Lien web et WhatsApp : nouvel onglet ; e-mail et téléphone : l'application correspondante s'ouvre.
  const applyIsWeb = apply?.kind === "web" || apply?.kind === "whatsapp";
  const APPLY_TEXT: Record<ApplyTarget["kind"], string> = terms.applyText;
  const ApplyIcon = !apply ? Send : apply.kind === "web" ? ExternalLink : apply.kind === "phone" ? Phone : apply.kind === "whatsapp" ? WhatsAppIcon : Send;
  const isJob = item.category === "Offre d’emploi";
  const categoryPage = CATEGORY_PAGES[item.category || ""] || { href: "/", label: "Accueil" };
  const avatar = companyAvatar(item.company);
  const title = decodeEntities(item.title);
  // Titre affiché : les titres tout en majuscules passent en minuscules (sigles conservés).
  const shownTitle = displayTitle(title);

  // Sur une offre d'emploi, « Autre » et « Non précisée » n'apprennent rien : ces lignes sont masquées.
  const contractType = isJob && item.contract_type === "Autre" ? "" : item.contract_type || "";
  const openings = isJob ? openingsOf(title) : null;
  const facts = [
    { icon: Building2, label: terms.orgLabel, value: decodeEntities(item.company) },
    { icon: MapPin, label: "Lieu", value: decodeEntities(item.location) },
    { icon: BriefcaseBusiness, label: terms.typeLabel, value: contractType },
    { icon: Banknote, label: terms.priceLabel, value: item.salary || "" },
    { icon: UsersRound, label: "Nombre de postes", value: openings ? String(openings) : "" },
    { icon: CalendarDays, label: "Publiée le", value: formatDate(item.created_at) },
    { icon: CalendarClock, label: item.category === "Appel d’offre" ? "Date d’expiration" : terms.deadlineLabel, value: item.deadline ? formatDate(item.deadline) : isJob ? "" : "Non précisée" },
  ].filter((fact) => fact.value);

  // Page de l'entreprise (si sa fiche est publiée) : encadré « À propos de l'employeur ».
  const company = item.company_slug ? await fetchCompany(item.company_slug) : null;
  // Offres similaires : même ville et même type de contrat d’abord, puis les plus récentes. Ces liens entre offres
  // aident aussi Google à découvrir et explorer les autres pages du site.
  const itemCities = new Set(citiesOf(item).map((city) => city.slug));
  const relevance = (entry: Announcement) =>
    (citiesOf(entry).some((city) => itemCities.has(city.slug)) ? 2 : 0) + (item.contract_type && entry.contract_type === item.contract_type ? 1 : 0);
  const others = await fetchAnnouncements();
  const similar = isJob ? similarJobs(item, others) : others
    .filter((entry) => entry.category === item.category && String(entry.id) !== String(item.id) && !isExpired(entry))
    .map((entry, index) => ({ entry, index, score: relevance(entry) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4)
    .map(({ entry }) => entry);
  // Pages « Offres d’emploi à Kinshasa » et « Offres de stage en RDC » de cette offre, pour les liens de la fiche.
  const cityPage = isJob ? citiesOf(item)[0] : undefined;
  const contractPage = isJob ? CONTRACT_PAGES.find((page) => page.type === item.contract_type) : undefined;
  const countdown =
    remaining === null
      ? null
      : expired
        ? { tone: "is-closed", text: "La date limite est dépassée" }
        : remaining === 0
          ? { tone: "is-soon", text: `Dernier jour ${terms.actionPhrase}` }
          : { tone: remaining <= 7 ? "is-soon" : "is-open", text: `Plus que ${remaining} jour${remaining > 1 ? "s" : ""} ${terms.actionPhrase}` };
  const applyLabel = isJob ? "Postuler à cette offre" : terms.action;
  const contact = contactCard(item.apply_contact || "", apply);
  const hasGuide = isJob && structureDescription(item.description || "").some((section) => section.kind === "docs");
  const scope = isJob ? " fe" : ""; // styles propres à la fiche d'une offre d'emploi (fiche-emploi.css)
  const factsList = (
    <dl className="pub-facts-list">
      {facts.map(({ icon: Icon, label, value }) => (
        <div key={label}>
          <Icon size={17} aria-hidden="true" />
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
  // Entreprise partenaire : le candidat postule sur le site (formulaire, CV), sa candidature va dans l'espace recruteur.
  const onSiteApply = isJob && !expired && Boolean(item.on_site_apply);
  const canApply = !expired && (onSiteApply || Boolean(item.apply_contact));
  // Bouton « Postuler » du bandeau et de la barre mobile : lien de candidature ou messagerie directement,
  // sinon (adresse de dépôt…) il descend vers l'encadré « Postuler ».
  const ctaProps = applyHref && !onSiteApply
    ? { href: applyHref, "data-apply": apply?.kind, ...(applyIsWeb ? { target: "_blank", rel: "noreferrer" } : {}) }
    : { href: "#postuler" };
  const CtaIcon = onSiteApply ? Send : ApplyIcon;

  return (
    <>
      <SiteHeader active={categoryPage.href} />
      <ViewTracker id={String(item.id)} />
      {isJob && !expired && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jobPostingJsonLd(item, company) }} />
      )}

      <section className={`pub-offer-hero oh2 oh3${scope}`}>
        <div className="pub-container">
          <nav className="pub-breadcrumb pub-breadcrumb-light" aria-label="Fil d’Ariane">
            <Link href="/">Accueil</Link> <span aria-hidden="true">/</span>{" "}
            <Link href={categoryPage.href}>{categoryPage.label}</Link> <span aria-hidden="true">/</span>{" "}
            <span className="pub-breadcrumb-current">{shownTitle}</span>
          </nav>
          <div className="pub-offer-hero-main oh2-main">
            {company ? (
              <CompanyLogo company={company} size={72} />
            ) : (
              <span className={`pub-avatar oh2-avatar tone-${avatar.tone}`} aria-hidden="true">
                {avatar.initial}
              </span>
            )}
            <div className="pub-offer-hero-text oh2-text">
              <p className="oh2-kicker">
                <span>{item.category}</span>
                {item.featured && !expired && <span className="oh2-badge is-featured">★ À la une</span>}
                {expired ? (
                  <span className="oh2-badge is-closed">{terms.noun === "annonce" ? "Annonce expirée" : "Offre expirée"}</span>
                ) : (
                  <span className="oh2-badge is-open">En cours</span>
                )}
              </p>
              <h1>{shownTitle}</h1>
              <p className="oh3-company">
                <Building2 size={17} aria-hidden="true" />
                {company ? <Link href={companyHref(company.slug)}>{decodeEntities(item.company)}</Link> : <span>{decodeEntities(item.company)}</span>}
                {item.verified && <VerifiedBadge />}
              </p>
              <ul className="oh2-facts oh3-facts">
                {item.location && (
                  <li>
                    <MapPin size={16} aria-hidden="true" />{" "}
                    {cityPage ? <Link className="oh3-fact-link" href={cityHref(cityPage.slug)}>{decodeEntities(item.location)}</Link> : decodeEntities(item.location)}
                  </li>
                )}
                {contractType && (
                  <li>
                    <BriefcaseBusiness size={16} aria-hidden="true" />{" "}
                    {contractPage ? <Link className="oh3-fact-link" href={contractHref(contractPage.slug)}>{contractType}</Link> : contractType}
                  </li>
                )}
                {item.salary && (
                  <li>
                    <Banknote size={16} aria-hidden="true" /> {item.salary}
                  </li>
                )}
                {isJob && item.created_at && (
                  <li>
                    <CalendarDays size={16} aria-hidden="true" /> Publiée le {formatDate(item.created_at)}
                  </li>
                )}
                {item.deadline && (
                  <li className={!expired && remaining !== null && remaining <= 7 ? "is-soon" : undefined}>
                    <CalendarClock size={16} aria-hidden="true" /> {expired ? "Expirée le" : "Clôture le"} {formatDate(item.deadline)}
                  </li>
                )}
              </ul>
            </div>
            <div className="pub-offer-hero-actions oh3-panel">
              {countdown && (
                <p className={`oh3-countdown ${countdown.tone}`}>
                  <Hourglass size={15} aria-hidden="true" /> {countdown.text}
                </p>
              )}
              {canApply && (
                <a className="pub-btn pub-btn-gold pub-offer-hero-cta" {...ctaProps}>
                  <CtaIcon size={16} /> {applyLabel}
                </a>
              )}
              <SaveOffer item={item} variant="button" />
            </div>
          </div>
        </div>
      </section>

      <main className={`pub-container pub-offer${scope}`}>
        <article className="pub-offer-main">
          {isJob && (
            <section className="pub-offer-card fe-summary" aria-labelledby="facts-title">
              <h2 id="facts-title">L’offre en bref</h2>
              {factsList}
            </section>
          )}
          {/* Description découpée en cartes : présentation, responsabilités, profil, documents… */}
          {item.description && <OfferDescription text={item.description} defaultTitle={terms.descriptionHeading} job={isJob ? { apply: expired ? null : apply } : undefined} />}

          {((item.media && item.media.length > 0) || item.source_url) && (
          <section className="pub-offer-card pub-offer-files">
          {item.media && item.media.length > 0 && (
            <section className="pub-prose pub-media" aria-label="Documents de l’offre">
              <h2>Documents</h2>
              {item.media.map((file, index) =>
                file.type === "application/pdf" ? (
                  <a className="pub-pdf" href={mediaUrl(item, index)} download={file.name} key={`${file.name}-${index}`}>
                    <FileText size={26} aria-hidden="true" />
                    <span>{file.name}</span>
                    <small>Télécharger</small>
                  </a>
                ) : (
                  // Image servie par l'API comme un fichier (mis en cache), et non intégrée dans la page.
                  // eslint-disable-next-line @next/next/no-img-element -- image servie par l'API
                  <img
                    key={`${file.name}-${index}`}
                    src={mediaUrl(item, index)}
                    alt={`Document de l’offre : ${file.name}`}
                    loading="lazy"
                    decoding="async"
                  />
                )
              )}
            </section>
          )}

          {item.source_url && (
            <p className="pub-source">
              Source :{" "}
              <a href={item.source_url} target="_blank" rel="noreferrer nofollow">
                voir la publication d’origine
              </a>
            </p>
          )}
          </section>
          )}
        </article>

        <aside className="pub-aside">
          <section className="pub-offer-card pub-apply" id="postuler" aria-labelledby="apply-title">
            <h2 id="apply-title">{isJob && expired ? "Offre expirée" : applyLabel}</h2>
            <p className="pub-apply-sub">
              {isJob && expired ? "Cette offre n’accepte plus de candidatures." : onSiteApply ? "Candidature directe, gratuite et sans compte : elle est envoyée à l’entreprise." : terms.actionSub}
            </p>
            {countdown && (
              <p className={`pub-countdown ${countdown.tone}`}>
                <Hourglass size={16} aria-hidden="true" /> {countdown.text}
              </p>
            )}
            {onSiteApply ? (
              <ApplyForm offerId={item.id!} company={decodeEntities(item.company)} />
            ) : canApply ? (
              <>
                {isJob ? (
                  <div className="pub-apply-contact fe-contact">
                    <span>
                      <small>{contact.label}</small>
                      <strong>{contact.text}</strong>
                    </span>
                    {contact.copy && <CopyText text={contact.copy} label={apply?.kind === "email" ? "Copier l’adresse e-mail" : "Copier le numéro"} />}
                  </div>
                ) : (
                  <div className="pub-apply-contact">{item.apply_contact}</div>
                )}
                {applyHref && (
                  <a
                    className="pub-btn pub-btn-gold pub-btn-block"
                    href={applyHref}
                    data-apply={apply?.kind}
                    target={applyIsWeb ? "_blank" : undefined}
                    rel="noreferrer"
                  >
                    <ApplyIcon size={16} />
                    {apply ? APPLY_TEXT[apply.kind] : applyLabel}
                  </a>
                )}
              </>
            ) : (
              !expired && <p className="pub-apply-sub">{terms.noContact}</p>
            )}
            {isJob && !expired && (item.deadline || hasGuide) && (
              <div className="fe-apply-notes">
                {item.deadline && <p>Date limite : <strong>{formatDate(item.deadline)}</strong></p>}
                {hasGuide && <a href="#consignes">Lire les consignes de candidature</a>}
              </div>
            )}
            {isJob && expired && (
              <a className="pub-btn pub-btn-outline pub-btn-block" href={similar.length > 0 ? "#similaires" : categoryPage.href}>
                {similar.length > 0 ? "Voir les offres similaires" : "Voir les offres ouvertes"}
              </a>
            )}
          </section>

          {!isJob && (
            <section className="pub-offer-card" aria-labelledby="facts-title">
              <h3 id="facts-title" className="pub-card-title">En bref</h3>
              {factsList}
            </section>
          )}

          {company && (
            <section className="pub-offer-card pub-employer" aria-labelledby="employer-title">
              <h3 id="employer-title" className="pub-card-title">À propos de l’employeur</h3>
              <div className="pub-employer-head">
                <CompanyLogo company={company} size={52} />
                <div>
                  <strong>
                    {company.name}
                    {company.verified && <VerifiedBadge compact />}
                  </strong>
                  <small>
                    {company.sector}
                    {company.city ? ` · ${company.city}` : ""}
                  </small>
                </div>
              </div>
              <p>{company.description.length > 220 ? `${company.description.slice(0, 220).trim()}…` : company.description}</p>
              {isJob && /^https?:\/\//i.test(company.website || "") && (
                <a className="fe-website" href={company.website} target="_blank" rel="noreferrer nofollow">
                  <ExternalLink size={15} aria-hidden="true" /> {company.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}
                </a>
              )}
              <Link className="pub-btn pub-btn-outline pub-btn-block" href={companyHref(company.slug)}>
                Voir la page{company.offers.length > 1 ? ` et ses ${company.offers.length} offres` : ""}
              </Link>
            </section>
          )}

          <section className="pub-offer-card pub-share" aria-labelledby="share-title">
            <h3 id="share-title" className="pub-card-title">Partager cette {terms.noun === "appel d’offres" ? "publication" : terms.noun}</h3>
            <ShareButtons url={`${SITE_URL}${canonical}`} title={title} linkedin={isJob} />
          </section>

          {/* Mention anti-arnaque : seulement pour les offres d'emploi. Les appels d'offres (frais de dossier) et les
              annonces de prestataires (services payants) peuvent légitimement comporter des frais. */}
          {isJob && (
            <aside className="pub-warning">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                <strong>Aucun frais ne doit vous être demandé pour postuler.</strong> Si l’on vous réclame de l’argent,
                ne payez pas et signalez-le-nous.
              </p>
            </aside>
          )}
          <ReportOffer id={item.id!} />
          {item.category === "Annonce" && (
            <aside className="pub-warning">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                <strong>Carrières RDC n’encaisse aucun paiement pour les organisateurs.</strong> Réglez les éventuels frais
                uniquement auprès de l’organisateur, contre un reçu.
              </p>
            </aside>
          )}
        </aside>
      </main>

      {similar.length > 0 && (
        <section className={`pub-container pub-similar${scope}`} id={isJob ? "similaires" : undefined} aria-labelledby="similar-title">
          <div className="pub-list-head">
            <h2 id="similar-title">{terms.similarTitle}</h2>
            <Link className="pub-link-btn" href={categoryPage.href}>
              Tout voir
            </Link>
          </div>
          <ul className="pub-jobs">
            {similar.map((entry) => (
              <OfferRow key={String(entry.id)} item={entry} />
            ))}
          </ul>
          {(cityPage || contractPage) && (
            <p className="pub-similar-more">
              {cityPage && <Link href={cityHref(cityPage.slug)}>Toutes les offres d’emploi à {cityPage.name}</Link>}
              {contractPage && <Link href={contractHref(contractPage.slug)}>{contractPage.heading}</Link>}
            </p>
          )}
        </section>
      )}

      {canApply && (
        <div className={`pub-apply-bar${scope}`}>
          <SaveOffer item={item} />
          <a className="pub-btn pub-btn-gold pub-btn-block" {...ctaProps}>
            <CtaIcon size={16} /> {applyLabel}
          </a>
        </div>
      )}
      <SiteFooter />
    </>
  );
}
