import type { Metadata } from "next";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import { CONTACT_EMAIL, CONTACT_PHONE } from "../lib/api";

export const metadata: Metadata = {
  title: "Mentions légales et confidentialité — Carrières RDC",
  description: "Rôle de Carrières RDC, conditions de publication des offres et traitement des données personnelles.",
  alternates: { canonical: "/mentions-legales" },
};

export default function LegalPage() {
  return (
    <>
      <SiteHeader />
      <main className="pub-container">
        <article className="pub-prose-page">
        <h1>Mentions légales et confidentialité</h1>

        <h2>Éditeur du site</h2>
        <p>
          Le site est édité par <strong>Carrières RDC</strong>, République démocratique du Congo.
          <br />
          E-mail : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          <br />
          Téléphone : <a href={`tel:${CONTACT_PHONE.replace(/[^\d+]/g, "")}`}>{CONTACT_PHONE}</a>
        </p>

        <h2>Hébergement</h2>
        <p>
          Le site est hébergé par Cloudflare, Inc. (États-Unis) ; le service de données est hébergé par Render
          Services, Inc. (États-Unis) et la base de données par Neon, Inc. (États-Unis).
        </p>

        <h2>Rôle du site</h2>
        <p>
          Carrières RDC relaie des offres d’emploi, des annonces et des appels d’offres publiés par des
          employeurs et des organisations en République démocratique du Congo. Le site n’est pas l’employeur :
          les candidatures sont adressées directement à l’organisation indiquée dans chaque offre, selon les
          modalités qu’elle précise.
        </p>

        <h2>Fiabilité des offres</h2>
        <ul>
          <li>Chaque offre indique, lorsqu’elle est connue, sa source, sa date de publication et sa date limite.</li>
          <li>Une offre dont la date limite est dépassée est signalée comme expirée.</li>
          <li>
            Pour une offre d’emploi, aucun frais ne doit être demandé à un candidat pour postuler. Si l’on vous
            réclame de l’argent, ne payez pas et signalez l’offre via le formulaire de contact : elle sera vérifiée
            et retirée si nécessaire. Les annonces de prestataires et les appels d’offres peuvent, eux, comporter des
            frais fixés par leur auteur.
          </li>
          <li>Les offres comportant des critères discriminatoires ne sont pas publiées.</li>
        </ul>

        <h2>Données personnelles</h2>
        <p>
          Les candidats n’ont pas besoin de créer un compte. Nous collectons seulement les données que vous
          saisissez vous-même, et nous ne les vendons pas. Vous pouvez demander leur suppression à tout moment
          avec le formulaire de contact.
        </p>
        <p>
          Formulaire de contact : votre nom, votre adresse e-mail, le sujet et votre message servent uniquement à
          vous répondre.
        </p>
        <p>
          Candidature envoyée sur le site : votre nom, vos coordonnées, votre message et votre CV sont transmis à
          l’entreprise qui recrute, avec votre accord. Le CV est chiffré dans notre base de données. La candidature
          est supprimée de notre site après 180 jours.
        </p>
        <p>
          Demande d’inscription d’un recruteur : le nom de l’entreprise, les coordonnées de la personne de contact et le
          poste à publier servent à vérifier la demande, à vous répondre et à établir la facture. Si vous êtes arrivé par
          le lien d’un partenaire (par exemple Nations Hub), nous enregistrons aussi cette provenance. Pour
          vérifier sa commission, ce partenaire voit le nom de votre entreprise, sa date d’inscription, la formule choisie,
          l’état de la demande et les paiements qui lui donnent une commission. Il ne voit ni votre nom, ni votre e-mail, ni
          votre téléphone, ni le poste à publier.
        </p>
        <p>
          Espace recruteur : nous conservons le nom de l’organisation et les coordonnées de la personne de contact
          pour gérer ses offres.
        </p>
        <p>
          Si vous créez une alerte e-mail, nous conservons votre adresse et vos critères (type de publication, ville,
          contrat, mots-clés) uniquement pour vous envoyer les nouvelles publications correspondantes. L’alerte n’est
          active qu’après confirmation de votre adresse. Chaque e-mail contient un lien de désabonnement : un clic
          supprime définitivement votre adresse et vos critères.
        </p>
        <p>
          Nos e-mails sont envoyés par trois prestataires : Resend (États-Unis) et, pour les alertes emploi, Brevo
          et Mailjet (France). Chacun reçoit seulement, pour les e-mails qu’il envoie, votre adresse et le contenu du
          message.
        </p>
        <p>
          La fréquentation du site est mesurée de façon anonyme et sans cookies (nombre de visites et de
          consultations des offres, clics sur « Postuler » et site d’où vient la visite).
        </p>
        <p>
          Quand vous ouvrez la page Recruteurs par le lien d’un partenaire, votre navigateur garde le nom de ce
          partenaire et la date du premier clic. Cette information sert à calculer sa commission. Elle ne nous est
          envoyée avec vos coordonnées que si vous remplissez le formulaire, et n’est plus utilisée après 30 jours. Nous
          comptons aussi, de façon anonyme, le nombre d’arrivées par ce lien. Vous pouvez l’effacer à tout
          moment dans votre navigateur, en supprimant les données de notre site.
        </p>

        <h2>Contact</h2>
        <p>Pour toute question ou demande de retrait d’une offre, utilisez le formulaire de contact en bas de la page d’accueil.</p>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
