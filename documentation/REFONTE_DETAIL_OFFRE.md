# Mission 02 : page de détail des offres d'emploi

Date : 26 décembre 2026. Validé puis mis en ligne le même jour.

Page concernée : `/offre/<adresse-de-l-offre>`. Le site est en Next.js / React avec une API Node (pas de PHP).

## 1. Fichiers

| Fichier (dans `site/app/`) | État | Rôle |
| --- | --- | --- |
| `components/PublicationPage.tsx` | modifié | Page de détail. Elle sert aussi aux annonces et aux appels d'offres : les changements ne s'appliquent que si la publication est une offre d'emploi. |
| `components/OfferDescription.tsx` | modifié | Description. Nouvelle option `job`, utilisée seulement par la fiche d'une offre. |
| `components/ShareButtons.tsx` | modifié | Partage. Nouvelle option `linkedin`, utilisée seulement par la fiche d'une offre. |
| `components/CopyText.tsx` | créé | Bouton « Copier » de l'e-mail ou du téléphone du recruteur. |
| `lib/similar.ts` | créé | Choix des offres similaires. |
| `fiche-emploi.css` | créé | Styles de la fiche, tous limités à la classe `.fe`. |

Aucune dépendance ajoutée. API, base de données, requêtes SQL et formulaire de candidature : non modifiés.

Sauvegarde des trois fichiers d'origine : `Site carriere/sauvegardes/detail-offre-avant-2026-12-26/`.

## 2. Changements

- **En-tête** : date de publication ajoutée, bouton « Postuler à cette offre », fil d'Ariane sur une seule ligne au téléphone. Le contrat « Autre » n'est plus affiché.
- **L'offre en bref** : placée en haut de page (elle était tout en bas au téléphone). Employeur, lieu, contrat, salaire, nombre de postes, publication, date limite. Une information absente est masquée.
- **Description** : texte inchangé. Les titres en MAJUSCULES s'affichent en écriture normale ; les adresses web et e-mail sont cliquables.
- **Postuler** : coordonnée du recruteur identifiée (site, e-mail ou téléphone), bouton « Copier », date limite, lien vers les consignes. Offre expirée : message clair et lien vers les offres similaires.
- **Employeur** : lien vers son site s'il est renseigné. Le nom, blanc sur fond clair, est redevenu lisible.
- **Partage** : LinkedIn ajouté à WhatsApp, Facebook et « Copier le lien ».
- **Offres similaires** : d'abord le même métier, puis la même ville et le même contrat. Quatre au maximum, jamais d'offre expirée, bloc masqué s'il n'y a rien.
- **Mise en page** : cartes alignées, marges sur téléphone et petit ordinateur, barre « Postuler » sombre en mode sombre.
- **Google (JobPosting)** : nombre de postes ajouté s'il est écrit dans le titre, logo ajouté si l'entreprise en a un.

## 3. Fonctionnalités conservées

Adresses des pages, liens de candidature, formulaire sur le site et ses champs, statistiques de vues et de candidatures, sauvegarde ♡, documents, source, signalement, avertissement contre les frais, mode sombre, titre, description et adresse canonique pour Google.

## 4. Tests

Les cas rares (logo, formulaire, champs vides) ont été testés avec une fausse API locale et des offres fictives. Aucune donnée réelle n'a été modifiée.

| Test | Résultat |
| --- | --- |
| Offre complète, avec logo, sans logo | OK |
| Informations absentes | OK, lignes masquées |
| Lien Postuler : site, e-mail, téléphone, WhatsApp | OK, identique au site en ligne sur 12 offres |
| Titre, description, canonique, données Google | OK, identiques au site en ligne sur 12 offres (hors ajouts ci-dessus) |
| Formulaire de candidature sur le site | OK sur la fausse API : candidature fictive envoyée, message de confirmation affiché |
| WhatsApp, Facebook, LinkedIn | OK, adresses de partage correctes (aucune publication réelle faite) |
| Copier le lien, copier l'e-mail | OK |
| Offres similaires, et bloc masqué s'il n'y en a pas | OK |
| Offre expirée | OK, plus de bouton Postuler |
| Code malveillant dans une annonce | OK, affiché comme du texte |
| Largeurs 390, 768, 1024, 1366, 1920 | OK, pas de défilement horizontal |
| Accueil, listes, 3 appels d'offres, 3 conseils | OK, contenu identique au site en ligne |
| Annonce (offre fictive) | OK, identique avant et après |
| Erreurs JavaScript | Aucune |
| Liens | 4 offres vérifiées : aucun lien cassé. Un lien de source (mediacongo.net) refuse les robots (403) ; à ouvrir à la main pour confirmer |
| TypeScript, ESLint, compilation complète | OK |

## 5. Points restants

- La base n'a pas de champ pour le **secteur**, l'**expérience**, le **niveau d'études** ni le **nombre de postes**. Rien n'est inventé : l'expérience et les études restent lisibles dans « Profil recherché », le secteur vient de la fiche de l'entreprise, le nombre de postes du titre.
- Aucune offre en ligne n'est encore reliée à une fiche d'entreprise : le logo et le bloc « Employeur » n'ont été vus qu'avec des données fictives.
- À 320 px de large, l'en-tête du site dépasse de 9 px. Ce défaut existe déjà en ligne ; l'en-tête ne devait pas être modifié.
- Tests faits dans Edge avec des tailles d'écran simulées, pas sur un vrai iPhone ou Android.

## 6. Revenir en arrière

Remettre les trois fichiers de la sauvegarde dans `site/app/components/`, puis supprimer `CopyText.tsx`, `similar.ts` et `fiche-emploi.css`.
