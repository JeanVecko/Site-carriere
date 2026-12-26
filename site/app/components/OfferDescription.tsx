import type { ReactNode } from "react";
import { BadgeCheck, ChevronRight, CircleCheck, FileText, Gift, Info } from "lucide-react";
import { type SectionKind, structureDescription } from "../lib/structure";
import type { ApplyTarget } from "../lib/api";
import { displayTitle } from "../lib/titles";

// Icône des éléments de liste selon le genre de section.
const ITEM_ICON: Record<SectionKind, typeof ChevronRight> = {
  intro: ChevronRight,
  tasks: ChevronRight,
  profile: CircleCheck,
  docs: FileText,
  perks: Gift,
  other: ChevronRight,
};
// Petite icône à côté du titre de section.
const TITLE_ICON: Partial<Record<SectionKind, typeof ChevronRight>> = { tasks: BadgeCheck, profile: CircleCheck, docs: FileText, perks: Gift, intro: Info };

// Adresses web et e-mail du texte, rendues cliquables sur la fiche d'une offre d'emploi. Le texte affiché ne change pas.
const LINKS = /((?:https?:\/\/|www\.)[^\s<>"«»]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,})/gi;
const bareUrl = (url: string) => url.replace(/^https?:\/\//i, "").replace(/\/$/, "").toLowerCase();

function linkify(text: string, apply?: ApplyTarget | null): ReactNode {
  const parts = text.split(LINKS);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const tail = part.match(/[).,;:!?]+$/)?.[0] || "";
    const shown = tail ? part.slice(0, -tail.length) : part;
    const email = !/^(https?:|www\.)/i.test(shown);
    const href = email ? `mailto:${shown}` : /^https?:/i.test(shown) ? shown : `https://${shown}`;
    // Même destination que le bouton « Postuler » : le clic est compté comme lui (data-apply, lu par ViewTracker).
    const isApply = apply && (email ? apply.kind === "email" && apply.href.toLowerCase().startsWith(href.toLowerCase()) : bareUrl(apply.href) === bareUrl(href));
    return (
      <span key={index}>
        <a href={href} data-apply={isApply ? apply.kind : undefined} {...(email ? {} : { target: "_blank", rel: "noreferrer nofollow" })}>{shown}</a>
        {tail}
      </span>
    );
  });
}

// Texte avec passages en gras écrits **ainsi**.
function rich(text: string, link: (value: string) => ReactNode = (value) => value): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return link(text);
  return parts.map((part, index) =>
    /^\*\*[^*]+\*\*$/.test(part) ? <strong key={index}>{link(part.slice(2, -2))}</strong> : <span key={index}>{link(part.replace(/\*\*/g, ""))}</span>,
  );
}

// « MISSIONS PRINCIPALES » s'affiche « Missions principales » (sigles conservés).
function calmTitle(title: string, kind: SectionKind): string {
  const calm = displayTitle(title);
  return kind !== "other" && calm.length > 4 && calm === calm.toUpperCase() ? calm.charAt(0) + calm.slice(1).toLowerCase() : calm;
}

// Description d'une offre présentée en cartes : présentation, responsabilités, profil, documents…
// `asCards` : chaque section dans sa propre carte (fiche publique) ; sinon un seul bloc (aperçu des formulaires).
// `job` : fiche d'une offre d'emploi (titres sans majuscules forcées, liens cliquables, repère vers les consignes).
export default function OfferDescription({
  text,
  defaultTitle,
  asCards = true,
  job,
}: {
  text: string;
  defaultTitle?: string;
  asCards?: boolean;
  job?: { apply: ApplyTarget | null };
}) {
  const sections = structureDescription(text, defaultTitle);
  const link = job ? (value: string) => linkify(value, job.apply) : undefined;
  const guide = job ? sections.findIndex((section) => section.kind === "docs") : -1;
  return (
    <>
      {sections.map((section, index) => {
        const TitleIcon = TITLE_ICON[section.kind];
        const ItemIcon = ITEM_ICON[section.kind];
        return (
          <section key={index} id={index === guide ? "consignes" : undefined} className={`${asCards ? "pub-offer-card " : ""}pub-desc pub-desc-${section.kind}`}>
            <h2>
              {TitleIcon && <TitleIcon size={18} aria-hidden="true" />}
              {job ? calmTitle(section.title, section.kind) : section.title}
            </h2>
            {section.blocks.map((block, blockIndex) =>
              block.type === "p" ? (
                <p key={blockIndex}>{rich(block.text, link)}</p>
              ) : block.type === "sub" ? (
                <h3 key={blockIndex}>{job ? displayTitle(block.text) : block.text}</h3>
              ) : block.ordered ? (
                <ol key={blockIndex}>
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>
                      <b className="pub-desc-num" aria-hidden="true">{itemIndex + 1}</b>
                      <span>{rich(item, link)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <ul key={blockIndex}>
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>
                      <ItemIcon size={17} aria-hidden="true" />
                      <span>{rich(item, link)}</span>
                    </li>
                  ))}
                </ul>
              )
            )}
          </section>
        );
      })}
    </>
  );
}
