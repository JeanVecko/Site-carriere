import type { Metadata } from "next";
import Link from "@/app/components/Link";
import {
  BadgeCheck,
  CalendarCheck,
  CircleCheck,
  ClipboardPen,
  Clock,
  FileText,
  Handshake,
  Globe,
  Inbox,
  Mail,
  Megaphone,
  MessagesSquare,
  Phone,
  Search,
} from "lucide-react";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import { SOCIAL_NETWORKS } from "../components/SocialLinks";
import { CONTACT_EMAIL, CONTACT_PHONE } from "../lib/api";
import { fetchPublicStats } from "../lib/server";
import PublicStats from "../components/PublicStats";
import RecruiterRequestForm from "../components/RecruiterRequestForm";

export const metadata: Metadata = {
  title: "Recruteurs et partenaires — Carrières RDC",
  description:
    "Publiez vos offres d’emploi et appels d’offres en RDC : mise en ligne en moins de 24 h, relais sur Facebook, WhatsApp et TikTok, bilan des candidatures.",
  alternates: { canonical: "/recruteurs" },
};

const PHONE_DIGITS = CONTACT_PHONE.replace(/\D/g, "");
const WHATSAPP_HREF = `https://wa.me/${PHONE_DIGITS}?text=${encodeURIComponent(
  "Bonjour Carrières RDC, je souhaite publier une offre sur votre plateforme."
)}`;
const MAIL_HREF = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Publication d’une offre sur Carrières RDC")}`;
const WHATSAPP_PATH = SOCIAL_NETWORKS.find((network) => network.name === "WhatsApp")?.path || "";

const BENEFITS = [
  { icon: Globe, title: "Une page dédiée", text: "Votre offre a sa propre page sur www.carrieresrdc.com, référencée sur Google." },
  { icon: Megaphone, title: "Un relais sur nos réseaux", text: "Diffusion sur TikTok, Facebook et notre chaîne WhatsApp." },
  { icon: FileText, title: "Une présentation soignée", text: "Poste, profil recherché et conditions de candidature présentés clairement." },
  { icon: Inbox, title: "Les candidatures chez vous", text: "Envoyées directement à votre e-mail, votre WhatsApp ou votre plateforme de recrutement." },
];

const STEPS = [
  { icon: Mail, title: "Envoyez votre avis", text: "Votre avis de recrutement en PDF ou Word, par e-mail ou par WhatsApp." },
  { icon: Search, title: "Nous le vérifions", text: "Nous nous assurons qu’il est complet et que la manière de postuler est claire." },
  { icon: MessagesSquare, title: "Nous convenons ensemble", text: "Des canaux de diffusion et, s’il y a lieu, des conditions de publication." },
  { icon: CalendarCheck, title: "Nous le publions", text: "En moins de 24 h après réception d’un dossier complet." },
];

function WhatsAppIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d={WHATSAPP_PATH} />
    </svg>
  );
}

export const revalidate = 3600;

export default async function RecruitersPage() {
  const stats = await fetchPublicStats();
  return (
    <>
      <SiteHeader />
      <main>
        <section className="pub-list-hero">
          <div className="pub-container">
            <nav className="pub-breadcrumb pub-breadcrumb-light" aria-label="Fil d’Ariane">
              <Link href="/">Accueil</Link> <span aria-hidden="true">/</span> <span>Recruteurs</span>
            </nav>
            <h1>Donnez plus de visibilité à vos recrutements</h1>
            <p>
              Entreprises, ONG, institutions publiques et privées, cabinets de recrutement : confiez-nous vos offres
              d’emploi, annonces et appels d’offres. Nous les diffusons sur notre site et nos réseaux pour toucher des
              candidats partout en RDC.
            </p>
            <div className="pub-about-hero-buttons">
              <a className="pub-btn pub-btn-gold" href={WHATSAPP_HREF} target="_blank" rel="noreferrer">
                <WhatsAppIcon /> Publier via WhatsApp
              </a>
              <a className="pub-btn pub-btn-light" href={MAIL_HREF}>
                <Mail size={16} /> Envoyer par e-mail
              </a>
              <a className="pub-btn pub-btn-light" href="#inscription">
                <ClipboardPen size={16} /> Remplir le formulaire
              </a>
            </div>
            <p className="rec-hero-link">
              Déjà partenaire ? <Link href="/espace-recruteur">Accédez à votre espace recruteur</Link> pour suivre les résultats de vos offres.
            </p>
            <ul className="pub-about-badges">
              <li><Clock size={15} aria-hidden="true" /> En ligne en moins de 24 h</li>
              <li><Handshake size={15} aria-hidden="true" /> Faites-nous confiance</li>
              <li><BadgeCheck size={15} aria-hidden="true" /> Sans engagement</li>
            </ul>
          </div>
        </section>

        <div className="pub-container pub-about">
          <PublicStats stats={stats} />

          <section aria-labelledby="benefits-title">
            <h2 className="pub-about-title" id="benefits-title">Ce que nous vous offrons</h2>
            <div className="pub-about-grid pub-about-grid-4">
              {BENEFITS.map(({ icon: Icon, title, text }) => (
                <article key={title} className="pub-about-card">
                  <span className="pub-about-icon" aria-hidden="true"><Icon size={20} /></span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="steps-title">
            <h2 className="pub-about-title" id="steps-title">Comment publier une offre</h2>
            <ol className="pub-about-steps">
              {STEPS.map(({ icon: Icon, title, text }, index) => (
                <li key={title}>
                  <span className="pub-about-step-num" aria-hidden="true">{index + 1}</span>
                  <Icon size={20} aria-hidden="true" className="pub-about-step-icon" />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="pub-alert-card" id="inscription" aria-labelledby="request-title">
            <h2 className="pub-about-title" id="request-title">Inscrire mon entreprise</h2>
            <p className="rreq-intro">
              Présentez-nous votre besoin en quelques lignes. Nous vérifions votre demande, puis nous vous envoyons les
              conditions et la facture avant toute publication.
            </p>
            <RecruiterRequestForm />
          </section>

          <section className="pub-about-offer" aria-labelledby="price-title">
            <span className="pub-about-icon is-gold" aria-hidden="true"><Handshake size={22} /></span>
            <div>
              <h2 id="price-title">Faites-nous confiance</h2>
              <p>
                Entreprises, ONG et institutions confient leurs recrutements à Carrières RDC : chaque offre est{" "}
                <strong>vérifiée, mise en ligne rapidement et relayée sur nos réseaux</strong>, et vous suivez ses résultats.
              </p>
              <p>
                La publication se fait dans le cadre d’une <strong>convention de partenariat</strong>, adaptée à vos besoins et que
                vous êtes libre de signer ou non.
              </p>
              <p className="pub-about-note">
                <CircleCheck size={15} aria-hidden="true" /> Aucun service payant n’est engagé sans votre accord écrit.
              </p>
            </div>
          </section>

          <section className="pub-about-contact" aria-labelledby="contact-title">
            <h2 id="contact-title">Nous contacter</h2>
            <p>Vous souhaitez publier une offre, établir un partenariat ou en savoir plus ? Notre équipe vous répond rapidement.</p>
            <div className="pub-about-grid pub-about-grid-3">
              <a className="pub-about-card is-link pub-about-channel" href={WHATSAPP_HREF} target="_blank" rel="noreferrer">
                <span className="pub-about-icon" aria-hidden="true"><WhatsAppIcon /></span>
                <h3>WhatsApp</h3>
                <p>{CONTACT_PHONE}</p>
              </a>
              <a className="pub-about-card is-link pub-about-channel" href={`tel:+${PHONE_DIGITS}`}>
                <span className="pub-about-icon" aria-hidden="true"><Phone size={20} /></span>
                <h3>Téléphone</h3>
                <p>{CONTACT_PHONE}</p>
              </a>
              <a className="pub-about-card is-link pub-about-channel" href={MAIL_HREF}>
                <span className="pub-about-icon" aria-hidden="true"><Mail size={20} /></span>
                <h3>E-mail</h3>
                <p>{CONTACT_EMAIL}</p>
              </a>
            </div>
          </section>

          <p className="pub-about-signature">
            Carrières RDC ne participe pas à la sélection des candidats : les candidatures sont transmises directement
            aux recruteurs, selon les modalités indiquées dans chaque annonce. <Link href="/a-propos">En savoir plus sur nous</Link>.
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
