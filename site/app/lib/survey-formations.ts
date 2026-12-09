// Sondage « Formations Carrières RDC » : besoins de la communauté (métiers, horaires, lieu, prix).
// Partagé par la page publique /sondage-formations et par les résultats dans l'administration.

export const SURVEY_ID = "formations-2026";

export type SurveyQuestion = {
  id: string;
  part: string;
  label: string;
  type: "single" | "multi" | "text";
  options?: string[];
  max?: number; // nombre de cases au maximum (type multi)
  other?: boolean; // ajoute « Autre : … » avec un champ libre
  required?: boolean;
  placeholder?: string;
  hint?: string;
};

export const SURVEY_QUESTIONS: SurveyQuestion[] = [
  {
    id: "age",
    part: "Votre profil",
    label: "Quelle est votre tranche d’âge ?",
    type: "single",
    options: ["Moins de 20 ans", "20 à 25 ans", "26 à 30 ans", "31 à 40 ans", "Plus de 40 ans"],
    required: true,
  },
  {
    id: "etudes",
    part: "Votre profil",
    label: "Quel est votre niveau d’études le plus élevé ?",
    type: "single",
    options: ["Diplôme d’État", "Graduat (Bac+3)", "Licence ou Master", "Formation professionnelle ou technique", "Autre"],
    required: true,
  },
  {
    id: "situation",
    part: "Votre profil",
    label: "Quelle est votre situation actuelle ?",
    type: "single",
    options: ["Je cherche un emploi", "Je travaille, mais je cherche mieux", "Je suis étudiant(e)", "Je travaille à mon compte", "Autre"],
    required: true,
  },
  {
    id: "commune",
    part: "Votre profil",
    label: "Dans quelle commune de Kinshasa habitez-vous ?",
    type: "text",
    placeholder: "Ex. Lemba, Ngaliema, Masina…",
  },
  {
    id: "formations",
    part: "Les formations",
    label: "Quelles formations vous intéressent le plus ?",
    type: "multi",
    max: 3,
    other: true,
    required: true,
    hint: "3 choix au maximum.",
    options: [
      "Comptabilité pratique (logiciel comptable, Excel)",
      "Logistique, magasinage et gestion des stocks",
      "Achats et passation des marchés (procédures des bailleurs)",
      "Vente, commercial et service client",
      "Assistanat administratif et ressources humaines",
      "Suivi-évaluation et collecte de données (Excel, KoboToolbox)",
      "Marketing digital et réseaux sociaux",
      "Hôtellerie et restauration",
      "Installation et maintenance de panneaux solaires",
      "Vente de kits solaires",
      "Électricité ou autre métier technique",
    ],
  },
  {
    id: "electricite",
    part: "Les formations",
    label: "Avez-vous déjà une formation ou une expérience en électricité ?",
    type: "single",
    options: [
      "Oui, un diplôme (électricité, électronique, technique)",
      "Oui, de l’expérience pratique sans diplôme",
      "Non, mais cela m’intéresse",
      "Non",
    ],
  },
  {
    id: "competences",
    part: "Les formations",
    label: "Quelles compétences de base aimeriez-vous renforcer ?",
    type: "multi",
    options: [
      "Excel et bureautique",
      "Anglais professionnel",
      "Rédiger un CV et une lettre de motivation",
      "Réussir un entretien d’embauche",
      "Communication et savoir-être au travail",
    ],
  },
  {
    id: "ordinateur",
    part: "Les formations",
    label: "Quel est votre niveau sur ordinateur ?",
    type: "single",
    options: ["Je ne sais presque pas l’utiliser", "Débutant (Word, Internet)", "Intermédiaire (Excel de base)", "Avancé"],
  },
  {
    id: "moment",
    part: "L’organisation",
    label: "Quel moment vous convient le mieux ?",
    type: "single",
    options: ["En semaine, en journée", "En semaine, en soirée (après 17 h)", "Le samedi", "Peu importe"],
    required: true,
  },
  {
    id: "duree",
    part: "L’organisation",
    label: "Quelle durée vous convient ?",
    type: "single",
    options: ["1 à 2 semaines (intensif)", "3 à 4 semaines", "1 à 2 mois"],
  },
  {
    id: "quartier",
    part: "L’organisation",
    label: "Quel quartier de Kinshasa vous serait le plus facile d’accès ?",
    type: "single",
    other: true,
    options: ["Gombe ou centre-ville", "Lemba, Limete ou Matete", "Ngaliema ou Kintambo", "Masina, Ndjili ou l’Est"],
  },
  {
    id: "prix",
    part: "Le prix",
    label: "Combien seriez-vous prêt(e) à payer pour une formation complète de 3 à 4 semaines, avec certificat ?",
    type: "single",
    options: ["Moins de 20 $", "20 à 50 $", "50 à 100 $", "100 à 200 $", "Plus de 200 $"],
    required: true,
  },
  {
    id: "paiement",
    part: "Le prix",
    label: "Le paiement en plusieurs fois vous aiderait-il ?",
    type: "single",
    options: ["Oui, en 2 fois", "Oui, en 3 fois", "Non, je paierais en une fois"],
  },
  {
    id: "motivation",
    part: "Le prix",
    label: "Qu’est-ce qui vous déciderait à vous inscrire ?",
    type: "multi",
    options: [
      "Un certificat reconnu",
      "Un stage à la fin de la formation",
      "La présentation de mon CV à des recruteurs",
      "Des formateurs qui travaillent dans le métier",
      "Un prix abordable",
    ],
  },
  {
    id: "contact",
    part: "Rester informé",
    label: "Voulez-vous être prévenu(e) à l’ouverture des inscriptions ?",
    type: "text",
    placeholder: "Votre numéro WhatsApp ou votre e-mail (facultatif)",
    hint: "Il servira uniquement à vous informer des formations Carrières RDC.",
  },
];

// Valeur enregistrée pour « Autre : … » : « Autre : <texte> ».
export const OTHER_PREFIX = "Autre : ";

export type SurveyDefinition = {
  title: string;
  intro: string;
  questions: SurveyQuestion[];
  open: boolean;
  custom: boolean; // true : version modifiée par l'administrateur ; false : questions par défaut ci-dessus
  updated_at?: string;
};

export const DEFAULT_SURVEY: SurveyDefinition = {
  title: "Formations Carrières RDC : votre avis compte",
  intro:
    "Nous préparons des formations pratiques à Kinshasa, pour acquérir les compétences que les entreprises demandent. Répondez en 3 minutes : vos réponses nous aideront à choisir les formations, les horaires et les prix.",
  questions: SURVEY_QUESTIONS,
  open: true,
  custom: false,
};

// Réponse de GET /api/surveys/:id : version de l'administrateur, ou questions par défaut.
export function toDefinition(data: Partial<SurveyDefinition> | null | undefined): SurveyDefinition {
  if (!data || !data.custom || !Array.isArray(data.questions) || !data.questions.length) {
    return { ...DEFAULT_SURVEY, open: data?.open ?? true };
  }
  return {
    title: data.title || DEFAULT_SURVEY.title,
    intro: data.intro ?? "",
    questions: data.questions,
    open: data.open ?? true,
    custom: true,
    updated_at: data.updated_at,
  };
}
