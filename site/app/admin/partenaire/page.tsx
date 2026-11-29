import type { Metadata } from "next";
import AdminPartnerDoc from "../../components/AdminPartnerDoc";

export const metadata: Metadata = {
  title: "Document partenaire — Carrières RDC",
  robots: { index: false, follow: false },
};

// /admin/partenaire?id=4&doc=bilan|proposition|facture : document imprimable, réservé à l'administrateur connecté.
export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { id, doc } = await searchParams;
  const kind = doc === "proposition" || doc === "facture" ? doc : "bilan";
  return <AdminPartnerDoc id={typeof id === "string" && /^\d+$/.test(id) ? id : ""} initialDoc={kind} />;
}
