import type { Metadata } from "next";
import SiteHeader from "../../components/SiteHeader";
import SiteFooter from "../../components/SiteFooter";
import { RecruiterActivate } from "../../components/RecruiterSpace";
import { SHARE_IMAGES } from "../../lib/server";

export const metadata: Metadata = {
  title: "Activer mon espace recruteur — Carrières RDC",
  robots: { index: false, follow: false },
  openGraph: { title: "Votre espace recruteur — Carrières RDC", description: "Activez votre espace pour suivre vos offres.", siteName: "Carrières RDC", locale: "fr_CD", type: "website", images: SHARE_IMAGES },
  referrer: "no-referrer", // le lien d'accès ne doit pas être transmis aux sites ouverts depuis cette page
};

// /invitation/K7MP-4RTX-9WQH-2NDV : lien d'accès court envoyé au recruteur. Les anciens liens
// (/espace-recruteur/activer?token=…) restent valables jusqu'à leur expiration.
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    <>
      <SiteHeader />
      <main>
        <section className="pub-list-hero">
          <div className="pub-container">
            <h1>Bienvenue dans votre espace recruteur</h1>
            <p>Dernière étape : choisissez le mot de passe de votre espace.</p>
          </div>
        </section>
        <RecruiterActivate token={code.length === 16 ? code : ""} />
      </main>
      <SiteFooter />
    </>
  );
}
