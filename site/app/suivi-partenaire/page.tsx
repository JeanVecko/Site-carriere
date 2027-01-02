import type { Metadata } from "next";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import PartnerDashboard from "../components/PartnerDashboard";

export const metadata: Metadata = {
  title: "Suivi partenaire — Carrières RDC",
  robots: { index: false, follow: false },
};

export default function PartnerTrackingPage() {
  return (
    <>
      <SiteHeader />
      <PartnerDashboard />
      <SiteFooter />
    </>
  );
}
