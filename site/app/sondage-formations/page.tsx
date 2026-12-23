import type { Metadata } from "next";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import SurveySection from "../components/SurveySection";

export const metadata: Metadata = {
  title: "Sondage : vos besoins en formation — Carrières RDC",
  description:
    "Carrières RDC prépare des formations pratiques à Kinshasa : comptabilité, logistique, vente, Excel, anglais… Dites-nous vos besoins en 3 minutes.",
  alternates: { canonical: "/sondage-formations" },
};

export default function SurveyPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <SurveySection variant="page" />
      </main>
      <SiteFooter />
    </>
  );
}
