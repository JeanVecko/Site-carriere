import type { ReactNode } from "react";
import { BadgeCheck, ChevronRight, CircleCheck, FileText, Gift, Info } from "lucide-react";
import { type SectionKind, structureDescription } from "../lib/structure";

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

// Texte avec passages en gras écrits **ainsi**.
function rich(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => (/^\*\*[^*]+\*\*$/.test(part) ? <strong key={index}>{part.slice(2, -2)}</strong> : part.replace(/\*\*/g, "")));
}

// Description d'une offre présentée en cartes : présentation, responsabilités, profil, documents…
// `asCards` : chaque section dans sa propre carte (fiche publique) ; sinon un seul bloc (aperçu des formulaires).
export default function OfferDescription({ text, defaultTitle, asCards = true }: { text: string; defaultTitle?: string; asCards?: boolean }) {
  const sections = structureDescription(text, defaultTitle);
  return (
    <>
      {sections.map((section, index) => {
        const TitleIcon = TITLE_ICON[section.kind];
        const ItemIcon = ITEM_ICON[section.kind];
        return (
          <section key={index} className={`${asCards ? "pub-offer-card " : ""}pub-desc pub-desc-${section.kind}`}>
            <h2>
              {TitleIcon && <TitleIcon size={18} aria-hidden="true" />}
              {section.title}
            </h2>
            {section.blocks.map((block, blockIndex) =>
              block.type === "p" ? (
                <p key={blockIndex}>{rich(block.text)}</p>
              ) : block.type === "sub" ? (
                <h3 key={blockIndex}>{block.text}</h3>
              ) : block.ordered ? (
                <ol key={blockIndex}>
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>
                      <b className="pub-desc-num" aria-hidden="true">{itemIndex + 1}</b>
                      <span>{rich(item)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <ul key={blockIndex}>
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>
                      <ItemIcon size={17} aria-hidden="true" />
                      <span>{rich(item)}</span>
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
