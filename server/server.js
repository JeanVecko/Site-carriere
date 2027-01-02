import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { neonConfig, Pool } from '@neondatabase/serverless';
import ws from 'ws';
import { registerActivityRoutes } from './activity.js';
import { migrateReferrals, registerReferralRoutes } from './referrals.js';
import { EDUCATION_LEVELS, cleanCriteria, extractPdfText, scoreApplication, suggestCriteria } from './matching.js';

neonConfig.webSocketConstructor = ws;
const app = express();
// Filet de sécurité : une route asynchrone qui échoue (ex. erreur de base de données) renvoie une erreur 500
// au lieu d'arrêter tout le serveur. Express 4 ne transmet pas seul ces erreurs au gestionnaire d'erreurs.
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const original = app[method].bind(app);
  app[method] = (path, ...handlers) => {
    if (handlers.length === 0) return original(path); // app.get('réglage')
    return original(path, ...handlers.map((handler) => (typeof handler === 'function' && handler.length < 4
      ? (request, response, next) => {
        try {
          const result = handler(request, response, next);
          if (result && typeof result.then === 'function') result.catch(next);
        } catch (error) { next(error); }
      }
      : handler)));
  };
}
const port = Number(process.env.PORT || 10000);
const jwtSecret = process.env.JWT_SECRET;
const databaseUrl = process.env.DATABASE_URL;
const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const adminPasswordHashPromise = bcrypt.hash(process.env.ADMIN_PASSWORD || '', 12);

if (!databaseUrl || !jwtSecret || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
  console.error('Missing DATABASE_URL, JWT_SECRET, ADMIN_EMAIL or ADMIN_PASSWORD.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: databaseUrl,
});
// Neon peut couper une connexion inactive (mise en veille, maintenance). Sans cet écouteur, l'erreur arrêterait
// tout le serveur ; la connexion perdue est simplement remplacée à la requête suivante.
pool.on('error', (error) => console.error('Connexion à la base perdue :', error.message));

// La base (Neon) s'endort après 5 minutes sans requête et le temps où elle est éveillée est facturé.
// La mise à jour du schéma n'est donc plus lancée au démarrage du serveur, mais avant la première requête
// qui a vraiment besoin de la base : un réveil du serveur pour un simple compteur de vues ne la réveille pas.
const originalQuery = pool.query.bind(pool);
let schemaPromise = null;
function initializeDatabase() {
  schemaPromise ||= migrateDatabase().catch((error) => {
    schemaPromise = null; // nouvel essai à la requête suivante
    throw error;
  });
  return schemaPromise;
}
const lazyQuery = async (...args) => {
  await initializeDatabase();
  return originalQuery(...args);
};
pool.query = lazyQuery;
// Requêtes de la migration elle-même (sans attendre) ; suit un éventuel remplacement de pool.query (tests).
function rawQuery(...args) {
  return pool.query === lazyQuery ? originalQuery(...args) : pool.query(...args);
}

app.use(cors({ origin: true }));
app.use(express.json({ limit: '30mb' }));
// L'admin et les recruteurs voient toujours des chiffres à jour : les compteurs en attente sont écrits d'abord.
app.use(['/api/admin', '/api/recruiter'], (_request, _response, next) => {
  flushCounters().then(() => next(), () => next());
});

// Mode administrateur seul : inscriptions, espaces candidat/recruteur et invitations sont fermés.
// Seul l'administrateur publie ; le public consulte les annonces et peut envoyer un message de contact.
const closedAccountRoutes = /^\/api\/(auth\/(register|verify-email|password-reset)|me$|my\/|invitations\/)/;
app.use((request, response, next) => {
  if (closedAccountRoutes.test(request.path)) {
    return response.status(410).json({ error: 'Les comptes utilisateurs sont désactivés : seul l’administrateur publie sur ce site.' });
  }
  next();
});


async function migrateDatabase() {
  await rawQuery(`
    CREATE TABLE IF NOT EXISTS organizations (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      invite_code TEXT NOT NULL UNIQUE,
      plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
      plan_status TEXT NOT NULL DEFAULT 'active' CHECK (plan_status IN ('active', 'past_due', 'canceled')),
      plan_limits JSONB NOT NULL DEFAULT '{"activeJobs": 3, "members": 2}'::jsonb,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('candidat', 'recruteur')),
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      organization_id BIGINT REFERENCES organizations(id) ON DELETE SET NULL,
      organization_role TEXT NOT NULL DEFAULT 'member' CHECK (organization_role IN ('owner', 'member')),
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
      email_verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS announcements (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Offre d’emploi', 'Annonce', 'Appel d’offre')),
      company TEXT NOT NULL,
      location TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      media JSONB NOT NULL DEFAULT '[]'::jsonb,
      owner_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS survey_definitions (
      id TEXT PRIMARY KEY,
      definition JSONB NOT NULL,
      is_open BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS survey_responses (
      id BIGSERIAL PRIMARY KEY,
      survey TEXT NOT NULL,
      answers JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS applications (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      cover_letter TEXT NOT NULL DEFAULT '',
      cv_data_url TEXT,
      cv_name TEXT,
      status TEXT NOT NULL DEFAULT 'En attente' CHECK (status IN ('En attente', 'Examinée', 'Acceptée', 'Refusée')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS auth_tokens (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('email_verification', 'password_reset')),
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS organization_invitations (
      id BIGSERIAL PRIMARY KEY,
      organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      invited_email TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      accepted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS direct_messages (
      id BIGSERIAL PRIMARY KEY,
      sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      announcement_id BIGINT REFERENCES announcements(id) ON DELETE SET NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS media JSONB NOT NULL DEFAULT '[]'::jsonb");
  await rawQuery('ALTER TABLE applications ADD COLUMN IF NOT EXISTS cv_data_url TEXT');
  // Réponse de l'administrateur à un message de contact (envoyée par e-mail depuis le panneau admin).
  await rawQuery('ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply TEXT');
  await rawQuery('ALTER TABLE messages ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ');
  await rawQuery('ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ');
  // Alertes emploi par e-mail : une alerte par adresse, active seulement après confirmation (lien envoyé par e-mail).
  await rawQuery(`
    CREATE TABLE IF NOT EXISTS alert_subscriptions (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      contract_type TEXT NOT NULL DEFAULT '',
      keywords TEXT NOT NULL DEFAULT '',
      token TEXT NOT NULL UNIQUE,
      confirmed_at TIMESTAMPTZ,
      last_sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await rawQuery('CREATE UNIQUE INDEX IF NOT EXISTS alert_subscriptions_email_idx ON alert_subscriptions (lower(email))');
  await rawQuery('ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ'); // un seul rappel par adresse
  // Nombre d'e-mails partis par Resend chaque jour (aucune adresse) : « alerte » ou « service » (tout le reste).
  await rawQuery(`
    CREATE TABLE IF NOT EXISTS email_daily_counts (
      day DATE NOT NULL,
      kind TEXT NOT NULL,
      sent INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, kind)
    )
  `);
  await rawQuery('ALTER TABLE applications ADD COLUMN IF NOT EXISTS cv_name TEXT');
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS owner_id BIGINT");
  // Informations normalisées d'une offre (type de contrat, date limite, candidature, source, salaire)
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS contract_type TEXT NOT NULL DEFAULT ''");
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS deadline DATE');
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS apply_contact TEXT NOT NULL DEFAULT ''");
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT ''");
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS salary TEXT NOT NULL DEFAULT ''");
  // Nombre de consultations de chaque offre (affiché dans le panneau admin)
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0');
  // Nombre de clics sur « Postuler » (ou « S’inscrire ») : ouverture du lien, de l’e-mail ou du WhatsApp du recruteur
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS apply_clicks INTEGER NOT NULL DEFAULT 0');
  // Nombre de candidats qui ont sauvegardé l'offre dans leurs favoris (« Mes offres », gardé dans leur navigateur)
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS saves INTEGER NOT NULL DEFAULT 0');
  // Journal anonyme (ni IP ni cookie) des vues et des clics, pour le bilan envoyé aux recruteurs : jour, provenance, canal.
  await rawQuery(`CREATE TABLE IF NOT EXISTS announcement_events (
    id BIGSERIAL PRIMARY KEY,
    announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'direct',
    channel TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS announcement_events_offer_idx ON announcement_events (announcement_id, created_at)');
  // Bilan e-mail envoyé au recruteur le lendemain de la date limite (une seule fois par offre)
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS report_sent_at TIMESTAMPTZ');
  // Offre « à la une » (mise en avant payante) du featured_from au featured_until inclus
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS featured_from DATE');
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS featured_until DATE');
  // Demande de mise à la une envoyée par le recruteur depuis son espace (durée choisie, en attente de paiement)
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS featured_request_days INTEGER');
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS featured_requested_at TIMESTAMPTZ');
  // Organisation vérifiée par l'administrateur (documents contrôlés) : badge « Vérifiée » sur ses offres
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ');
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS verification_note TEXT NOT NULL DEFAULT ''");
  // Signalements d'offres par les visiteurs (argent demandé, fausse offre…), traités depuis l'admin
  await rawQuery(`CREATE TABLE IF NOT EXISTS offer_reports (
    id BIGSERIAL PRIMARY KEY,
    announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS offer_reports_offer_idx ON offer_reports (announcement_id) WHERE resolved_at IS NULL');
  // Statistiques des offres supprimées : le total des consultations et des clics « Postuler » ne baisse plus
  // quand une offre est supprimée (une par une, « Tout supprimer », par le recruteur ou avec son organisation).
  // kind = 'deleted' (rempli par le déclencheur) ou 'adjustment' (correction saisie par l'administrateur).
  await rawQuery(`CREATE TABLE IF NOT EXISTS stats_archive (
    id BIGSERIAL PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'deleted',
    announcement_id BIGINT,
    title TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    organization_id BIGINT,
    views INTEGER NOT NULL DEFAULT 0,
    apply_clicks INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery(`CREATE OR REPLACE FUNCTION archive_announcement_stats() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    IF COALESCE(OLD.views, 0) > 0 OR COALESCE(OLD.apply_clicks, 0) > 0 THEN
      INSERT INTO stats_archive (kind, announcement_id, title, category, organization_id, views, apply_clicks)
      VALUES ('deleted', OLD.id, COALESCE(OLD.title, ''), COALESCE(OLD.category, ''), OLD.organization_id, COALESCE(OLD.views, 0), COALESCE(OLD.apply_clicks, 0));
    END IF;
    RETURN OLD;
  END
  $fn$`);
  // Réglages du site modifiables depuis l'administration (ex. bloc « Carrières RDC en chiffres »).
  await rawQuery(`CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('DROP TRIGGER IF EXISTS announcements_archive_stats ON announcements');
  await rawQuery('CREATE TRIGGER announcements_archive_stats BEFORE DELETE ON announcements FOR EACH ROW EXECUTE FUNCTION archive_announcement_stats()');
  // Offres préparées par les recruteurs dans leur espace : jamais publiées sans la validation de l'administrateur.
  await rawQuery(`CREATE TABLE IF NOT EXISTS offer_submissions (
    id BIGSERIAL PRIMARY KEY,
    organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id BIGINT,
    submitter_email TEXT NOT NULL DEFAULT '',
    data JSONB NOT NULL,
    media JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending',
    reject_reason TEXT NOT NULL DEFAULT '',
    announcement_id BIGINT REFERENCES announcements(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS offer_submissions_status_idx ON offer_submissions (status, created_at)');
  // Fin de vie d'une offre : rappel au recruteur 3 jours avant la date limite, poste déclaré pourvu (offre retirée).
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS expiry_reminder_sent_at TIMESTAMPTZ');
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS filled_at TIMESTAMPTZ');
  // Demandes de prolongation des recruteurs : appliquées seulement après validation par l'administrateur.
  await rawQuery(`CREATE TABLE IF NOT EXISTS offer_extension_requests (
    id BIGSERIAL PRIMARY KEY,
    announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    submitter_email TEXT NOT NULL DEFAULT '',
    days INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reject_reason TEXT NOT NULL DEFAULT '',
    new_deadline DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ
  )`);
  await rawQuery("CREATE UNIQUE INDEX IF NOT EXISTS offer_extension_pending_idx ON offer_extension_requests (announcement_id) WHERE status = 'pending'");
  // Page publique de l'entreprise (/entreprises/[slug]) : fiche publiée, et modifications du recruteur en attente.
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile JSONB');
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo TEXT');
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile_updated_at TIMESTAMPTZ');
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile_draft JSONB');
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile_draft_logo TEXT');
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile_draft_at TIMESTAMPTZ');
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS profile_draft_email TEXT NOT NULL DEFAULT ''");
  // Adresse lisible des offres (/offre/comptable-senior) ; un chiffre n'est ajouté qu'en cas de titre identique.
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS slug TEXT');
  await rawQuery('CREATE UNIQUE INDEX IF NOT EXISTS announcements_slug_idx ON announcements (slug)');
  const unslugged = await rawQuery('SELECT id, title FROM announcements WHERE slug IS NULL ORDER BY id');
  for (const row of unslugged.rows) {
    await rawQuery('UPDATE announcements SET slug = $2 WHERE id = $1', [row.id, await uniqueOfferSlug(row.title, row.id, rawQuery)]);
  }
  // Conseils carrière : articles écrits et publiés par l'administrateur (/conseils).
  await rawQuery(`CREATE TABLE IF NOT EXISTS articles (
    id BIGSERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    cover TEXT,
    cover_version TEXT,
    reading_minutes INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft',
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS articles_published_idx ON articles (status, published_at DESC)');
  // Suivi des partenaires (admin seulement) : étape commerciale, contact, convention, relances et notes datées.
  await rawQuery(`CREATE TABLE IF NOT EXISTS partners (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    organization_id BIGINT REFERENCES organizations(id) ON DELETE SET NULL,
    stage TEXT NOT NULL DEFAULT 'prospect',
    contact_name TEXT NOT NULL DEFAULT '',
    contact_role TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    next_action TEXT NOT NULL DEFAULT '',
    next_action_on DATE,
    formula TEXT NOT NULL DEFAULT '',
    amount NUMERIC(12, 2),
    currency TEXT NOT NULL DEFAULT 'USD',
    billing TEXT NOT NULL DEFAULT 'annuel',
    starts_on DATE,
    ends_on DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery(`CREATE TABLE IF NOT EXISTS partner_notes (
    id BIGSERIAL PRIMARY KEY,
    partner_id BIGINT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS partner_notes_partner_idx ON partner_notes (partner_id, created_at DESC)');
  // Calendrier des publications sur les réseaux (admin seulement) : ce qui est prévu chaque jour et où c'est publié.
  await rawQuery(`CREATE TABLE IF NOT EXISTS social_posts (
    id BIGSERIAL PRIMARY KEY,
    day DATE NOT NULL,
    kind TEXT NOT NULL DEFAULT 'autre',
    title TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT '',
    announcement_id BIGINT REFERENCES announcements(id) ON DELETE SET NULL,
    channels JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS social_posts_day_idx ON social_posts (day)');
  await rawQuery('CREATE INDEX IF NOT EXISTS social_posts_offer_idx ON social_posts (announcement_id)');
  await rawQuery("ALTER TABLE announcements ADD COLUMN IF NOT EXISTS organization_id BIGINT REFERENCES organizations(id) ON DELETE CASCADE");
  await rawQuery("ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_id BIGINT REFERENCES organizations(id) ON DELETE SET NULL");
  await rawQuery("ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_role TEXT NOT NULL DEFAULT 'member'");
  await rawQuery("ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active'");
  await rawQuery("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ");
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free'");
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_status TEXT NOT NULL DEFAULT 'active'");
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_limits JSONB NOT NULL DEFAULT '{\"activeJobs\": 3, \"members\": 2}'::jsonb");
  await rawQuery("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active'");
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_reports BOOLEAN NOT NULL DEFAULT TRUE');
  await rawQuery(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_organization_role_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_organization_role_check
          CHECK (organization_role IN ('owner', 'member'));
      END IF;
    END
    $$;
  `);
  // Index pour le cloisonnement multi-tenant
  await rawQuery('CREATE INDEX IF NOT EXISTS idx_announcements_org ON announcements(organization_id)');
  await rawQuery('CREATE INDEX IF NOT EXISTS idx_users_org ON users(organization_id)');
  // Candidatures reçues sur le site pour les offres des entreprises partenaires (option activée par l'administrateur).
  // Le CV est chiffré : seul l'espace recruteur de l'entreprise peut le lire ; l'admin ne voit que des chiffres.
  await rawQuery('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS applications_enabled BOOLEAN NOT NULL DEFAULT FALSE');
  await rawQuery(`CREATE TABLE IF NOT EXISTS job_applications (
    id BIGSERIAL PRIMARY KEY,
    announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'candidat',
    full_name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    recommendation TEXT NOT NULL DEFAULT '',
    cv_name TEXT NOT NULL DEFAULT '',
    cv_size INTEGER NOT NULL DEFAULT 0,
    cv BYTEA,
    consent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'nouvelle',
    recruiter_note TEXT NOT NULL DEFAULT '',
    seen_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS job_applications_org_idx ON job_applications (organization_id, created_at DESC)');
  await rawQuery('CREATE INDEX IF NOT EXISTS job_applications_offer_idx ON job_applications (announcement_id)');
  await rawQuery('CREATE UNIQUE INDEX IF NOT EXISTS job_applications_unique_idx ON job_applications (announcement_id, lower(email)) WHERE email <> \'\'');
  // Tri automatique : critères de l'offre (choisis par le recruteur, sinon proposés d'après le texte de l'offre),
  // texte du CV (chiffré comme le CV), réponses du formulaire et score obtenu.
  await rawQuery('ALTER TABLE announcements ADD COLUMN IF NOT EXISTS match_criteria JSONB');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS cv_text BYTEA');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS text_extracted BOOLEAN NOT NULL DEFAULT FALSE');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS education_level INTEGER');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS experience_years INTEGER');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS match_score INTEGER');
  await rawQuery('ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS match_details JSONB');
  // Messages envoyés aux candidats depuis l'espace recruteur (type et date seulement, pas le texte).
  await rawQuery(`CREATE TABLE IF NOT EXISTS application_messages (
    id BIGSERIAL PRIMARY KEY,
    application_id BIGINT NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
    organization_id BIGINT NOT NULL,
    kind TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await rawQuery('CREATE INDEX IF NOT EXISTS application_messages_app_idx ON application_messages (application_id, created_at DESC)');
  await rawQuery('CREATE INDEX IF NOT EXISTS application_messages_org_idx ON application_messages (organization_id, created_at DESC)');
  await migrateReferrals(rawQuery);
  // Les publications de démonstration ne sont plus insérées automatiquement : une base vide reste vide
  // (sinon elles réapparaîtraient à chaque redémarrage de l'API après leur suppression).
}

function requireAdmin(request, response, next) {
  const token = request.headers.authorization?.replace('Bearer ', '');
  if (!token) return response.status(401).json({ error: 'Authentification requise.' });
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.role !== 'admin' || payload.email?.toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase()) {
      return response.status(403).json({ error: 'Accès superadmin requis.' });
    }
    request.admin = payload;
    next();
  } catch {
    response.status(401).json({ error: 'Session administrateur invalide.' });
  }
}

app.get('/api/admin/overview', requireAdmin, async (_request, response) => {
  const [users, organizations, invitations] = await Promise.all([
    pool.query(
      `SELECT u.id, u.email, u.role, u.organization_role, u.account_status, u.email_verified_at, u.created_at,
              o.name AS organization_name
       FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
       ORDER BY u.created_at DESC`
    ),
    pool.query(
            `SELECT o.id, o.name, o.slug, o.plan, o.plan_status, o.account_status, o.created_at,
              owner.email AS owner_email, COUNT(u.id)::int AS member_count
             FROM organizations o
             LEFT JOIN users u ON u.organization_id = o.id
             LEFT JOIN users owner ON owner.organization_id = o.id AND owner.organization_role = 'owner'
             GROUP BY o.id, owner.email ORDER BY o.created_at DESC`
    ),
    pool.query(
      `SELECT i.id, i.invited_email, i.expires_at, i.accepted_at, i.created_at,
              o.name AS organization_name
       FROM organization_invitations i JOIN organizations o ON o.id = i.organization_id
       ORDER BY i.created_at DESC`
    ),
  ]);
  response.json({ users: users.rows, organizations: organizations.rows, invitations: invitations.rows });
});

app.patch('/api/admin/users/:id/status', requireAdmin, async (request, response) => {
  const status = clean(request.body.status);
  if (!['active', 'suspended'].includes(status)) return response.status(400).json({ error: 'Statut de compte invalide.' });
  const result = await pool.query(
    'UPDATE users SET account_status = $1 WHERE id = $2 RETURNING id, email, account_status',
    [status, request.params.id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Utilisateur introuvable.' });
  response.json(result.rows[0]);
});

app.delete('/api/admin/users/:id', requireAdmin, async (request, response) => {
  const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [request.params.id]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Utilisateur introuvable.' });
  response.status(204).end();
});

app.patch('/api/admin/organizations/:id/status', requireAdmin, async (request, response) => {
  const status = clean(request.body.status);
  if (!['active', 'suspended'].includes(status)) return response.status(400).json({ error: 'Statut de société invalide.' });
  const result = await pool.query(
    'UPDATE organizations SET account_status = $1 WHERE id = $2 RETURNING id, name, account_status',
    [status, request.params.id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Société introuvable.' });
  response.json(result.rows[0]);
});

app.post('/api/admin/organizations/:id/payment-reminder', requireAdmin, async (request, response) => {
  const result = await pool.query(
    `SELECT o.name, owner.email AS owner_email
     FROM organizations o LEFT JOIN users owner
       ON owner.organization_id = o.id AND owner.organization_role = 'owner'
     WHERE o.id = $1`,
    [request.params.id]
  );
  const organization = result.rows[0];
  if (!organization) return response.status(404).json({ error: 'Société introuvable.' });
  if (!organization.owner_email) return response.status(409).json({ error: 'Aucun propriétaire avec une adresse e-mail.' });
  await sendTransactionalEmail({
    to: organization.owner_email,
    subject: `Rappel de paiement - ${organization.name}`,
    text: `Bonjour,\n\nNous vous rappelons que le paiement de l’abonnement de ${organization.name} est attendu. Veuillez contacter l’administration pour régulariser l’accès à votre espace.\n\nCarrières RDC`,
  });
  response.json({ message: 'Rappel de paiement envoyé.', email: organization.owner_email });
});

function clean(value) { return typeof value === 'string' ? value.trim() : ''; }
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
async function createAuthToken(userId, kind, lifetimeMs, token = crypto.randomBytes(32).toString('hex')) {
  await pool.query(
    'INSERT INTO auth_tokens (user_id, token_hash, kind, expires_at) VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL \'1 millisecond\'))',
    [userId, hashToken(token), kind, lifetimeMs]
  );
  return token;
}
// Envoi d'e-mails : SMTP (Gmail) si configuré, sinon ou en cas d'échec Resend (API web, non bloquée par les
// hébergeurs qui ferment les ports SMTP, comme les services gratuits de Render). Lève une erreur détaillée.
function emailConfiguration() {
  const smtpUser = process.env.EMAIL_FROM_ADDRESS || process.env.GMAIL_USER;
  const smtpPassword = process.env.EMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASSWORD;
  return {
    smtp: smtpUser && smtpPassword ? { user: smtpUser, password: smtpPassword } : null,
    resend: process.env.RESEND_API_KEY ? { apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM || 'Carrières RDC <onboarding@resend.dev>' } : null,
  };
}

async function sendWithSmtp({ user, password }, { to, subject, text, html, replyTo, headers }) {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || 'true') === 'true',
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: { user, pass: password },
  });
  await transporter.sendMail({
    from: `${process.env.EMAIL_FROM_NAME || 'Carrières RDC'} <${user}>`,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(headers ? { headers } : {}),
  });
}

async function sendWithResend({ apiKey, from }, { to, subject, text, html, replyTo, headers }) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}), ...(replyTo ? { reply_to: replyTo } : {}), ...(headers ? { headers } : {}) }),
  });
  if (!result.ok) {
    const detail = await result.text().catch(() => '');
    const error = new Error(`Resend a refusé l’envoi (${result.status}) ${detail.slice(0, 200)}`);
    error.quotaExceeded = result.status === 429 && /quota/i.test(detail);
    throw error;
  }
}

// Brevo : service réservé aux alertes emploi (offre gratuite : 300 e-mails par jour). Actif seulement si BREVO_API_KEY
// est défini ; l'expéditeur est celui de Resend (EMAIL_FROM), dont le domaine doit aussi être validé chez Brevo.
const BREVO_DAILY_LIMIT = Number(process.env.BREVO_DAILY_LIMIT || 290);
function brevoConfiguration() {
  const sender = String(process.env.BREVO_FROM || process.env.EMAIL_FROM || '').match(/^\s*(?:"?([^"<]*?)"?\s*<)?([^\s<>]+@[^\s<>]+?)>?\s*$/);
  if (!process.env.BREVO_API_KEY || !sender || sender[2].endsWith('@resend.dev')) return null;
  return { apiKey: process.env.BREVO_API_KEY, sender: { name: sender[1] || 'Carrières RDC', email: sender[2] } };
}

async function sendWithBrevo({ apiKey, sender }, { to, subject, text, html, replyTo, headers }) {
  const result = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, htmlContent: html, ...(replyTo ? { replyTo: { email: replyTo } } : {}), ...(headers ? { headers } : {}) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!result.ok) {
    const detail = await result.text().catch(() => '');
    const error = new Error(`Brevo a refusé l’envoi (${result.status}) ${detail.slice(0, 200)}`);
    error.status = result.status;
    throw error;
  }
}

// Mailjet : deuxième service réservé aux alertes emploi (offre gratuite : 200 e-mails par jour), utilisé quand Brevo a
// atteint sa limite du jour. Actif seulement si MAILJET_API_KEY et MAILJET_SECRET_KEY sont définis ; l'expéditeur est
// celui de Brevo, sauf MAILJET_FROM, et son domaine doit aussi être validé chez Mailjet.
const MAILJET_DAILY_LIMIT = Number(process.env.MAILJET_DAILY_LIMIT || 190);
function mailjetConfiguration() {
  const sender = String(process.env.MAILJET_FROM || process.env.BREVO_FROM || '').match(/^\s*(?:"?([^"<]*?)"?\s*<)?([^\s<>]+@[^\s<>]+?)>?\s*$/);
  if (!process.env.MAILJET_API_KEY || !process.env.MAILJET_SECRET_KEY || !sender) return null;
  return {
    credentials: Buffer.from(`${process.env.MAILJET_API_KEY.trim()}:${process.env.MAILJET_SECRET_KEY.trim()}`).toString('base64'),
    sender: { name: sender[1] || 'Carrières RDC', email: sender[2] },
  };
}

async function sendWithMailjet({ credentials, sender }, { to, subject, text, html, replyTo, headers }) {
  const result = await fetch('https://api.mailjet.com/v3.1/send', {
    method: 'POST',
    headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Messages: [{
        From: { Email: sender.email, Name: sender.name },
        To: [{ Email: to }],
        Subject: subject,
        TextPart: text,
        HTMLPart: html,
        TrackOpens: 'disabled', // pas de suivi des abonnés : les liens restent ceux du site
        TrackClicks: 'disabled',
        ...(replyTo ? { ReplyTo: { Email: replyTo } } : {}),
        ...(headers ? { Headers: headers } : {}),
      }],
    }),
    signal: AbortSignal.timeout(15000),
  });
  const detail = await result.text().catch(() => '');
  // Mailjet donne aussi un état par message : une erreur peut s'y trouver même avec une réponse 200.
  if (!result.ok || /"Status"\s*:\s*"error"/i.test(detail)) {
    const error = new Error(`Mailjet a refusé l’envoi (${result.status}) ${detail.slice(0, 300)}`);
    error.status = result.ok ? 400 : result.status;
    throw error;
  }
}

// Offre gratuite de Resend : 100 e-mails par jour, partagés entre les alertes et tout le reste. Une réserve est gardée
// pour les e-mails de service (mot de passe, confirmations, candidatures, recruteurs) ; les alertes prennent ce qui reste.
const EMAIL_DAILY_QUOTA = Number(process.env.EMAIL_DAILY_QUOTA || 100);
const EMAIL_SERVICE_RESERVE = Number(process.env.EMAIL_SERVICE_RESERVE || 30);
const EMAIL_DAY_SQL = "(NOW() AT TIME ZONE 'UTC')::date";

async function countEmail(kind) {
  await pool.query(
    `INSERT INTO email_daily_counts (day, kind, sent) VALUES (${EMAIL_DAY_SQL}, $1, 1)
     ON CONFLICT (day, kind) DO UPDATE SET sent = email_daily_counts.sent + 1`,
    [kind]
  ).catch((error) => console.error('E-mail non compté :', error.message)); // le comptage ne bloque jamais un envoi
}

async function emailsSentToday() {
  const rows = (await pool.query(`SELECT kind, sent FROM email_daily_counts WHERE day = ${EMAIL_DAY_SQL}`)).rows;
  const sent = (kind) => Number(rows.find((row) => row.kind === kind)?.sent || 0);
  return { alerts: sent('alerte'), service: sent('service'), brevo: sent('alerte-brevo'), mailjet: sent('alerte-mailjet') };
}

// Nombre d'alertes encore possibles aujourd'hui, sans toucher à la réserve.
function alertBudget({ alerts, service }) {
  const shared = EMAIL_DAILY_QUOTA - alerts - Math.max(service, EMAIL_SERVICE_RESERVE);
  return Math.max(0, Math.min(ALERT_DAILY_LIMIT - alerts, shared));
}

// Version HTML des e-mails : liens lisibles (« Se désabonner ») au lieu d’adresses complètes avec jeton.
function escapeEmailHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function emailLayoutHtml(bodyHtml, footerHtml) {
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:0;background:#eef2f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2a44;">
<tr><td style="background:#092d63;padding:18px 24px;font-size:22px;font-weight:bold;color:#ffffff;">Carrières <span style="color:#f5b800;">RDC</span></td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.55;">${bodyHtml}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e3e8f0;font-size:12px;line-height:1.5;color:#6b7890;">${footerHtml}</td></tr>
</table></td></tr></table></body></html>`;
}

// Version HTML simple d'un e-mail écrit en texte (Brevo demande une version HTML) : paragraphes et liens cliquables.
function textEmailHtml(text) {
  const paragraphs = String(text || '').split(/\n{2,}/).map((paragraph) => `<p>${escapeEmailHtml(paragraph)
    .replace(/https?:\/\/[^\s<]+/g, (link) => `<a href="${link}" style="color:#0b5cd5;">${link}</a>`)
    .replace(/\n/g, '<br>')}</p>`);
  return emailLayoutHtml(paragraphs.join(''), 'Carrières RDC');
}

// Quota du jour de Resend atteint : l'e-mail de service (confirmation, mot de passe, message…) part par Brevo, puis Mailjet.
async function sendWithBackupServices(message) {
  const services = alertServices(await emailsSentToday());
  const { delivered, refusal } = await sendWithAlertServices(services, { ...message, html: message.html || textEmailHtml(message.text) }, {});
  if (!delivered) throw refusal || new Error('aucun service de secours disponible aujourd’hui');
}

async function sendTransactionalEmail(message) {
  const { smtp, resend } = emailConfiguration();
  const errors = [];
  let quotaExceeded = false;
  if (smtp) {
    try {
      return await sendWithSmtp(smtp, message);
    } catch (error) {
      errors.push(`SMTP (${smtp.user}) : ${error.code || ''} ${error.message}`.trim());
    }
  }
  if (resend) {
    try {
      await sendWithResend(resend, message);
      await countEmail(message.kind || 'service');
      return;
    } catch (error) {
      errors.push(`Resend : ${error.message}`);
      quotaExceeded = Boolean(error.quotaExceeded);
    }
    // Les alertes emploi sont déjà passées par Brevo et Mailjet avant Resend : pas de second essai pour elles.
    if (quotaExceeded && message.kind !== 'alerte') {
      try {
        return await sendWithBackupServices(message);
      } catch (error) {
        errors.push(`Secours : ${error.message}`);
      }
    }
  }
  if (!smtp && !resend) {
    if (process.env.NODE_ENV !== 'production') return console.info(`[email preview] ${message.to}\n${message.text}`);
    throw new Error('Aucun envoi d’e-mail n’est configuré sur le serveur (ni SMTP, ni Resend).');
  }
  throw Object.assign(new Error(errors.join(' | ')), { quotaExceeded });
}
function requireOrganizationOwner(request, response, next) {
  if (request.user.organization_role !== 'owner') {
    return response.status(403).json({ error: 'Action réservée au propriétaire de l’organisation.' });
  }
  next();
}
function slugify(value) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
// Adresse lisible d'un titre, jusqu'à 75 caractères, coupée entre deux mots.
function titleSlug(title) {
  const full = String(title || '').replace(/&[a-z0-9#]+;/gi, ' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return full.length > 75 ? full.slice(0, 75).replace(/-[^-]*$/, '') : full;
}
// Adresse unique d'une offre : le titre seul, puis « -2 », « -3 »… si une autre offre porte déjà ce titre.
// Une adresse qui commencerait par un nombre est précédée de « offre- » : les anciens liens (/offre/79-titre) restent sans ambiguïté.
async function uniqueOfferSlug(title, id = 0, query = (...args) => pool.query(...args)) {
  let base = titleSlug(title) || 'offre';
  if (/^\d/.test(base)) base = `offre-${base}`;
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? base : `${base.slice(0, 70)}-${i}`;
    const clash = await query('SELECT 1 FROM announcements WHERE slug = $1 AND id <> $2', [slug, id]);
    if (!clash.rows[0]) return slug;
  }
  return `${base.slice(0, 60)}-${id}`;
}
async function assignOfferSlug(id, title) {
  await pool.query('UPDATE announcements SET slug = $2 WHERE id = $1', [id, await uniqueOfferSlug(title, id)]);
}
async function findOrCreateOrganization({ name, code }) {
  if (code) {
    const existing = await pool.query('SELECT id, name FROM organizations WHERE invite_code = $1', [clean(code).toUpperCase()]);
    if (!existing.rows[0]) throw new Error('Code d’organisation invalide.');
    return existing.rows[0];
  }
  const orgName = clean(name).slice(0, 120);
  if (!orgName) throw new Error('Nom d’entreprise requis.');
  let slug = slugify(orgName) || 'entreprise';
  const clash = await pool.query('SELECT id FROM organizations WHERE slug = $1', [slug]);
  if (clash.rows[0]) slug = `${slug}-${Date.now().toString(36)}`;
  const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const created = await pool.query(
    'INSERT INTO organizations (name, slug, invite_code) VALUES ($1, $2, $3) RETURNING id, name, invite_code',
    [orgName, slug, inviteCode]
  );
  return created.rows[0];
}
function cleanMedia(media) {
  if (!Array.isArray(media)) return null;
  const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
  const files = media.map((file) => ({
    name: clean(file?.name).slice(0, 120),
    type: clean(file?.type),
    dataUrl: typeof file?.dataUrl === 'string' ? file.dataUrl : ''
  }));
  const totalLength = files.reduce((total, file) => total + file.dataUrl.length, 0);
  if (totalLength > 28_000_000) return null;
  if (files.some((file) => !file.name || !supportedTypes.has(file.type) || !file.dataUrl.startsWith(`data:${file.type};base64,`))) return null;
  return files;
}
function validateAnnouncement(body) {
  const values = [clean(body.title), clean(body.category), clean(body.company), clean(body.location), clean(body.description)];
  return values.every(Boolean) && ['Offre d’emploi', 'Annonce', 'Appel d’offre'].includes(values[1]) ? values : null;
}

const CONTRACT_TYPES = ['CDI', 'CDD', 'Stage', 'Consultance', 'Temps partiel', 'Intérim', 'Bénévolat', 'Autre'];
// Pour une annonce, le champ « type » décrit la nature de l'annonce (formation, événement…), pas un contrat.
const ANNOUNCE_TYPES = ['Formation', 'Séminaire / Conférence', 'Événement', 'Bourse d’études', 'Concours', 'Avis / Communiqué', 'Autre'];

// Valide une publication de l'admin. Renvoie { values } ou { error } avec un message précis.
function validateAnnouncementWithMedia(body) {
  const title = clean(body.title);
  const category = clean(body.category);
  const company = clean(body.company);
  const location = clean(body.location);
  const description = clean(body.description);
  const contractType = clean(body.contract_type);
  const deadline = clean(body.deadline);
  const applyContact = clean(body.apply_contact);
  const sourceUrl = clean(body.source_url);
  const salary = clean(body.salary).slice(0, 120);
  const media = cleanMedia(body.media || []);

  if (!title || !company || !location) return { error: 'Le titre, l’organisation et la localisation sont obligatoires.' };
  if (!['Offre d’emploi', 'Annonce', 'Appel d’offre'].includes(category)) return { error: 'Catégorie invalide.' };
  if (description.length < 30) return { error: 'Ajoutez un résumé en texte d’au moins 30 caractères (missions, profil…), même si une image est jointe.' };
  if (category === 'Offre d’emploi' && !CONTRACT_TYPES.includes(contractType)) return { error: 'Choisissez le type de contrat.' };
  if (contractType && !(category === 'Annonce' ? ANNOUNCE_TYPES : CONTRACT_TYPES).includes(contractType)) return { error: category === 'Annonce' ? 'Type d’annonce invalide.' : 'Type de contrat invalide.' };
  if (category !== 'Annonce' && !applyContact) return { error: 'Indiquez comment postuler ou soumissionner (e-mail, lien ou adresse).' };
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline)))) return { error: 'Date limite invalide.' };
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) return { error: 'Le lien source doit commencer par http:// ou https://.' };
  if (!media) return { error: 'Fichiers joints invalides ou trop volumineux.' };
  return { values: [title, category, company, location, description, media, contractType, deadline || null, applyContact, sourceUrl, salary] };
}

app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
app.get('/', (_request, response) => response.json({ name: 'Carrieres RDC API', status: 'ok', health: '/api/health' }));

app.post('/api/auth/login', async (request, response) => {
  const email = clean(request.body.email).toLowerCase();
  const password = request.body.password || '';
  if (!email || !password) return response.status(400).json({ error: 'Veuillez renseigner votre email et votre mot de passe.' });

  // Le compte superadmin doit être prioritaire, même si son adresse existe aussi dans users.
  const validAdminEmail = email === process.env.ADMIN_EMAIL.toLowerCase();
  const validAdminPassword = validAdminEmail && await bcrypt.compare(password, await adminPasswordHashPromise);
  if (validAdminPassword) {
    return response.json({
      token: jwt.sign({ email, role: 'admin' }, jwtSecret, { expiresIn: '8h' }),
      role: 'admin',
      email,
    });
  }

  // Site en mode administrateur seul : aucun autre compte ne peut se connecter.
  return response.status(401).json({ error: 'Identifiants incorrects.' });
});

async function requireUser(request, response, next) {
  const token = request.headers.authorization?.replace('Bearer ', '');
  if (!token) return response.status(401).json({ error: 'Authentification requise.' });
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.role !== 'candidat' && payload.role !== 'recruteur') return response.status(403).json({ error: 'Compte utilisateur requis.' });
    const result = await pool.query(
      `SELECT u.id, u.email, u.role, u.organization_id, u.organization_role, u.account_status,
          o.account_status AS organization_status
       FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = $1`,
      [payload.id]
    );
    const user = result.rows[0];
    if (!user || user.role !== payload.role) return response.status(401).json({ error: 'Compte utilisateur invalide.' });
    if (user.account_status !== 'active') return response.status(403).json({ error: 'Ce compte est suspendu. Contactez le support.' });
    if (user.organization_status !== 'active') return response.status(403).json({ error: 'L’accès de cette société est suspendu pour paiement en attente.' });
    request.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      organization_id: user.organization_id,
      organization_role: user.organization_role,
    };
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return response.status(401).json({ error: 'Session expirée ou invalide.' });
    response.status(500).json({ error: 'Impossible de vérifier le compte utilisateur.' });
  }
}

app.post('/api/auth/register', async (request, response) => {
  const role = clean(request.body.role);
  const email = clean(request.body.email).toLowerCase();
  const password = request.body.password || '';
  if (!['candidat', 'recruteur'].includes(role)) return response.status(400).json({ error: 'Type de compte invalide.' });
  if (!email.includes('@') || password.length < 6) return response.status(400).json({ error: 'Email ou mot de passe invalide (6 caractères minimum).' });

  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows[0]) return response.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });

  const hash = await bcrypt.hash(password, 10);
  const data = typeof request.body.data === 'object' && request.body.data !== null ? request.body.data : {};

  // Multi-tenant : le recruteur crée son entreprise OU rejoint celle de son équipe via un code d'invitation
  let organizationId = null;
  let organization = null;
  let organizationRole = 'member';
  if (role === 'recruteur') {
    try {
      organization = await findOrCreateOrganization({
        name: request.body.organizationName || request.body.data?.companyName,
        code: request.body.organizationCode,
      });
    } catch (error) {
      return response.status(400).json({ error: error instanceof Error ? error.message : 'Organisation invalide.' });
    }
    organizationId = organization.id;
    organizationRole = clean(request.body.organizationCode) ? 'member' : 'owner';
    data.companyName = data.companyName || organization.name;
  }

  const result = await pool.query(
    'INSERT INTO users (role, email, password_hash, data, organization_id, organization_role) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, role, email, created_at',
    [role, email, hash, JSON.stringify(data), organizationId, organizationRole]
  );
  const user = result.rows[0];
  const verificationToken = await createAuthToken(user.id, 'email_verification', 24 * 60 * 60 * 1000);
  const apiPublicUrl = process.env.API_PUBLIC_URL || `http://localhost:${port}`;
  const verificationUrl = `${apiPublicUrl.replace(/\/$/, '')}/api/auth/verify-email?token=${verificationToken}`;
  response.status(201).json({
    user: { ...user, organization_id: organizationId, organization },
    token: jwt.sign({ id: user.id, email: user.email, role: user.role, organization_id: organizationId, organization_role: organizationRole }, jwtSecret, { expiresIn: '7d' }),
    emailVerificationPending: true,
  });

  sendTransactionalEmail({
      to: email,
      subject: 'Vérifiez votre adresse e-mail - Carrières RDC',
      text: `Confirmez votre adresse e-mail en ouvrant ce lien : ${verificationUrl}`,
  }).catch((error) => console.error('Unable to send verification email:', error));
});

app.get('/api/auth/verify-email', async (request, response) => {
  const token = clean(request.query.token);
  if (!token) return response.status(400).json({ error: 'Jeton de vérification manquant.' });
  const result = await pool.query(
    `SELECT t.id, t.user_id FROM auth_tokens t
     WHERE t.token_hash = $1 AND t.kind = 'email_verification'
       AND t.used_at IS NULL AND t.expires_at > NOW()`,
    [hashToken(token)]
  );
  if (!result.rows[0]) return response.status(400).json({ error: 'Lien de vérification invalide ou expiré.' });
  await pool.query('UPDATE users SET email_verified_at = NOW() WHERE id = $1', [result.rows[0].user_id]);
  await pool.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1', [result.rows[0].id]);
  response.json({ message: 'Adresse e-mail vérifiée.' });
});

app.post('/api/auth/password-reset/request', async (request, response) => {
  const email = clean(request.body.email).toLowerCase();
  const genericResponse = { message: 'Si cette adresse correspond à un compte, un lien de réinitialisation sera envoyé.' };
  if (!email) return response.json(genericResponse);
  const result = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (!result.rows[0]) return response.json(genericResponse);
  try {
    const resetToken = await createAuthToken(result.rows[0].id, 'password_reset', 60 * 60 * 1000);
    const resetUrl = `${frontendUrl}/connexion?reset_token=${resetToken}`;
    await sendTransactionalEmail({
      to: email,
      subject: 'Réinitialisation de votre mot de passe - Carrières RDC',
      text: `Réinitialisez votre mot de passe en ouvrant ce lien : ${resetUrl}`,
    });
  } catch (error) {
    console.error('Unable to send password reset email:', error);
  }
  response.json(genericResponse);
});

app.post('/api/auth/password-reset/confirm', async (request, response) => {
  const token = clean(request.body.token);
  const password = request.body.password || '';
  if (!token || password.length < 6) return response.status(400).json({ error: 'Jeton ou mot de passe invalide.' });
  const result = await pool.query(
    `SELECT t.id, t.user_id FROM auth_tokens t
     WHERE t.token_hash = $1 AND t.kind = 'password_reset'
       AND t.used_at IS NULL AND t.expires_at > NOW()`,
    [hashToken(token)]
  );
  if (!result.rows[0]) return response.status(400).json({ error: 'Lien de réinitialisation invalide ou expiré.' });
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, result.rows[0].user_id]);
  await pool.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1', [result.rows[0].id]);
  response.json({ message: 'Mot de passe modifié. Vous pouvez vous connecter.' });
});

app.get('/api/me', requireUser, async (request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.role, u.email, u.data, u.created_at, u.organization_id, o.name AS organization_name, o.invite_code
     FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
     WHERE u.id = $1`,
    [request.user.id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Compte introuvable.' });
  response.json(result.rows[0]);
});

app.patch('/api/me', requireUser, async (request, response) => {
  const patch = typeof request.body.data === 'object' && request.body.data !== null ? request.body.data : null;
  if (!patch) return response.status(400).json({ error: 'Données de profil invalides.' });

  // Limites de taille pour les fichiers encodés en base64 (photo, CV)
  const totalSize = Object.values(patch).reduce((total, value) => total + (typeof value === 'string' ? value.length : 0), 0);
  if (totalSize > 8_000_000) return response.status(413).json({ error: 'Fichiers trop volumineux (photo max 2 Mo, CV max 4 Mo).' });

  const current = await pool.query('SELECT data FROM users WHERE id = $1', [request.user.id]);
  if (!current.rows[0]) return response.status(404).json({ error: 'Compte introuvable.' });

  const merged = { ...current.rows[0].data, ...patch };
  const result = await pool.query(
    'UPDATE users SET data = $1 WHERE id = $2 RETURNING id, role, email, data, created_at',
    [JSON.stringify(merged), request.user.id]
  );
  response.json(result.rows[0]);
});

app.get('/api/my/organization', requireUser, async (request, response) => {
  if (request.user.role !== 'recruteur' || !request.user.organization_id) {
    return response.status(403).json({ error: 'Organisation recruteur requise.' });
  }
  const organization = await pool.query(
    'SELECT id, name, slug, invite_code, plan, plan_status, plan_limits, created_at FROM organizations WHERE id = $1',
    [request.user.organization_id]
  );
  if (!organization.rows[0]) return response.status(404).json({ error: 'Organisation introuvable.' });
  const members = await pool.query(
    `SELECT id, email, organization_role, created_at
     FROM users WHERE organization_id = $1 ORDER BY created_at ASC`,
    [request.user.organization_id]
  );
  response.json({ organization: organization.rows[0], members: members.rows });
});

app.post('/api/my/organization/invitations', requireUser, requireOrganizationOwner, async (request, response) => {
  if (request.user.role !== 'recruteur' || !request.user.organization_id) {
    return response.status(403).json({ error: 'Organisation recruteur requise.' });
  }
  const invitedEmail = clean(request.body.email).toLowerCase();
  if (!invitedEmail || !invitedEmail.includes('@')) {
    return response.status(400).json({ error: 'Adresse e-mail invalide.' });
  }
  const organization = await pool.query('SELECT name FROM organizations WHERE id = $1', [request.user.organization_id]);
  if (!organization.rows[0]) return response.status(404).json({ error: 'Organisation introuvable.' });
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO organization_invitations (organization_id, invited_email, token_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')`,
    [request.user.organization_id, invitedEmail, hashToken(token)]
  );
  const invitationUrl = `${frontendUrl}/invitation?token=${token}`;
  try {
    await sendTransactionalEmail({
      to: invitedEmail,
      subject: `Invitation à rejoindre ${organization.rows[0].name}`,
      text: `Vous êtes invité à rejoindre ${organization.rows[0].name} sur Carrières RDC. Ouvrez ce lien pour accepter l’invitation : ${invitationUrl}`,
    });
  } catch (error) {
    await pool.query('DELETE FROM organization_invitations WHERE token_hash = $1', [hashToken(token)]);
    return response.status(502).json({ error: 'L’invitation n’a pas pu être envoyée.' });
  }
  response.status(201).json({ message: 'Invitation envoyée.' });
});

app.post('/api/invitations/accept', async (request, response) => {
  const token = clean(request.body.token);
  const password = request.body.password || '';
  const data = typeof request.body.data === 'object' && request.body.data !== null ? request.body.data : {};
  if (!token) return response.status(400).json({ error: 'Lien d’invitation invalide.' });
  const invitation = await pool.query(
    `SELECT i.id, i.invited_email, i.organization_id, o.name AS organization_name
     FROM organization_invitations i JOIN organizations o ON o.id = i.organization_id
     WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > NOW()`,
    [hashToken(token)]
  );
  if (!invitation.rows[0]) return response.status(400).json({ error: 'Invitation invalide ou expirée.' });
  const invite = invitation.rows[0];
  let user;
  const existing = await pool.query('SELECT id, role, email FROM users WHERE email = $1', [invite.invited_email]);
  if (existing.rows[0]) {
    if (existing.rows[0].role !== 'recruteur') return response.status(409).json({ error: 'Cette adresse appartient déjà à un compte candidat.' });
    if (request.body.password) {
      const validPassword = await bcrypt.compare(password, (await pool.query('SELECT password_hash FROM users WHERE id = $1', [existing.rows[0].id])).rows[0].password_hash);
      if (!validPassword) return response.status(401).json({ error: 'Mot de passe incorrect.' });
    }
    const updated = await pool.query(
      `UPDATE users SET organization_id = $1, organization_role = 'member'
       WHERE id = $2 RETURNING id, role, email, organization_id, organization_role`,
      [invite.organization_id, existing.rows[0].id]
    );
    user = updated.rows[0];
  } else {
    if (password.length < 6) return response.status(400).json({ error: 'Un mot de passe de 6 caractères minimum est requis.' });
    const passwordHash = await bcrypt.hash(password, 12);
    const created = await pool.query(
      `INSERT INTO users (role, email, password_hash, data, organization_id, organization_role)
       VALUES ('recruteur', $1, $2, $3, $4, 'member')
       RETURNING id, role, email, organization_id, organization_role`,
      [invite.invited_email, passwordHash, JSON.stringify(data), invite.organization_id]
    );
    user = created.rows[0];
  }
  await pool.query('UPDATE organization_invitations SET accepted_at = NOW() WHERE id = $1', [invite.id]);
  response.json({
    message: `Vous avez rejoint ${invite.organization_name}.`,
    token: jwt.sign({ id: user.id, email: user.email, role: user.role, organization_id: user.organization_id, organization_role: user.organization_role }, jwtSecret, { expiresIn: '7d' }),
    role: user.role,
    email: user.email,
  });
});

app.post('/api/my/organization/invite-code', requireUser, requireOrganizationOwner, async (request, response) => {
  if (request.user.role !== 'recruteur' || !request.user.organization_id) {
    return response.status(403).json({ error: 'Organisation recruteur requise.' });
  }
  const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const result = await pool.query(
    'UPDATE organizations SET invite_code = $1 WHERE id = $2 RETURNING invite_code',
    [inviteCode, request.user.organization_id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Organisation introuvable.' });
  response.json(result.rows[0]);
});

app.delete('/api/my/organization/members/:id', requireUser, requireOrganizationOwner, async (request, response) => {
  if (request.user.role !== 'recruteur' || !request.user.organization_id) {
    return response.status(403).json({ error: 'Organisation recruteur requise.' });
  }
  const result = await pool.query(
    `UPDATE users SET organization_id = NULL, organization_role = 'member'
     WHERE id = $1 AND organization_id = $2 AND role = 'recruteur' AND organization_role = 'member'
     RETURNING id`,
    [request.params.id, request.user.organization_id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Membre introuvable ou non amovible.' });
  response.status(204).end();
});

// Visibilité publique : une offre reste en ligne jusqu'à la fin de sa date limite, puis encore 24 h
// (affichée « Expirée »). Ensuite elle n'est plus visible que par l'administrateur.
// Heure de référence : Kinshasa. Fin de visibilité = (date limite + 2 jours) à 00:00.
const PUBLIC_UNTIL_SQL = "((deadline + 2)::timestamp AT TIME ZONE 'Africa/Kinshasa')";
// Offre « à la une » aujourd'hui (heure de Kinshasa) : affichée en tête des listes, avec un badge.
const FEATURED_SQL = "(featured_until IS NOT NULL AND featured_until >= (NOW() AT TIME ZONE 'Africa/Kinshasa')::date)";
const FEATURED_LIMIT = 3;
// Tarifs de la mise à la une (paiement hors du site : Mobile Money ou virement).
const FEATURED_PLANS = { 7: 10, 14: 18, 30: 30 };
// Visible : pas déclarée pourvue, et date limite non dépassée depuis plus de 2 jours.
const PUBLICLY_VISIBLE_SQL = `(filled_at IS NULL AND (deadline IS NULL OR NOW() < ${PUBLIC_UNTIL_SQL}))`;
// Une publication a une vignette si au moins une image est jointe.
// Empreinte des pièces jointes : change dès qu'une image est remplacée, pour que les navigateurs ne gardent
// pas l'ancienne version en cache (elle est ajoutée à l'adresse de l'image : …/cover?v=…).
const MEDIA_VERSION_SQL = "left(md5(media::text), 10)";
const HAS_COVER_SQL = "EXISTS (SELECT 1 FROM jsonb_array_elements(media) AS m WHERE m->>'type' LIKE 'image/%')";

// Pièce jointe d'une publication (image ou PDF), servie comme un vrai fichier mis en cache par le navigateur,
// au lieu d'être intégrée en base64 dans la page (pages bien plus légères).
app.get('/api/announcements/:id/media/:index', async (request, response) => {
  const { id, index } = request.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(index)) return response.status(404).end();
  const result = await pool.query(
    `SELECT media->$2::int AS file FROM announcements WHERE id = $1 AND ${PUBLICLY_VISIBLE_SQL}`,
    [id, index]
  );
  const file = result.rows[0]?.file;
  const match = file && /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(file.dataUrl || '');
  if (!match) return response.status(404).end();
  const safeName = String(file.name || 'document').replace(/[^\w.\-() ]+/g, '_').slice(0, 100);
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'public, max-age=86400');
  response.set('Content-Disposition', `${match[1] === 'application/pdf' ? 'attachment' : 'inline'}; filename="${safeName}"`);
  response.send(Buffer.from(match[2], 'base64'));
});

// Vignette d'une publication : première image jointe, renvoyée comme un vrai fichier image
// (mise en cache par le navigateur) pour ne pas alourdir les listes.
app.get('/api/announcements/:id/cover', async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).end();
  const result = await pool.query(
    `SELECT m->>'type' AS type, m->>'dataUrl' AS data_url
     FROM announcements, jsonb_array_elements(media) AS m
     WHERE id = $1 AND ${PUBLICLY_VISIBLE_SQL} AND m->>'type' LIKE 'image/%'
     LIMIT 1`,
    [request.params.id]
  );
  const cover = result.rows[0];
  const match = cover && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(cover.data_url || '');
  if (!match) return response.status(404).end();
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'public, max-age=86400');
  response.send(Buffer.from(match[2], 'base64'));
});

app.get('/api/announcements', async (request, response) => {
  const category = clean(request.query.category);
  const values = category ? [category] : [];
  const result = await pool.query(`SELECT id, slug, title, category, company, location, description, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline, apply_contact, source_url, salary, created_at, jsonb_array_length(media) AS media_count, ${HAS_COVER_SQL} AS has_cover, ${MEDIA_VERSION_SQL} AS media_version, ${FEATURED_SQL} AS featured, to_char(featured_until, 'YYYY-MM-DD') AS featured_until, COALESCE((SELECT org.verified_at IS NOT NULL FROM organizations org WHERE org.id = announcements.organization_id), FALSE) AS verified, (SELECT org.slug FROM organizations org WHERE org.id = announcements.organization_id AND org.profile IS NOT NULL AND org.account_status = 'active') AS company_slug, COALESCE((SELECT org.applications_enabled AND org.account_status = 'active' FROM organizations org WHERE org.id = announcements.organization_id), FALSE) AS on_site_apply FROM announcements WHERE ${PUBLICLY_VISIBLE_SQL} ${category ? 'AND category = $1' : ''} ORDER BY ${FEATURED_SQL} DESC, created_at DESC`, values);
  response.json(result.rows);
});

app.get('/api/my/recommended-offers', requireUser, async (request, response) => {
  if (request.user.role !== 'candidat') return response.status(403).json({ error: 'Réservé aux comptes candidats.' });
  const profileResult = await pool.query('SELECT data FROM users WHERE id = $1', [request.user.id]);
  const profile = profileResult.rows[0]?.data || {};
  const result = await pool.query(
    `SELECT id, slug, title, category, company, location, description, media, created_at
     FROM announcements WHERE category = 'Offre d’emploi' ORDER BY created_at DESC`
  );
  const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const stopWords = new Set(['avec', 'pour', 'dans', 'une', 'des', 'les', 'sur', 'poste', 'profil', 'recherche', 'mission', 'offre']);
  const terms = (value) => normalize(value).split(/[^a-z0-9]+/).filter((term) => term.length > 3 && !stopWords.has(term));
  const profileText = normalize([profile.metier, profile.bio, profile.ville, profile.fonction].join(' '));
  const offers = result.rows.map((offer) => {
    const offerTerms = terms(`${offer.title} ${offer.description} ${offer.location}`);
    const matchedTerms = [...new Set(offerTerms.filter((term) => profileText.includes(term)))];
    const score = Math.min(100, Math.round((matchedTerms.length / Math.max(1, new Set(offerTerms).size)) * 100));
    return { ...offer, match_score: score, matched_terms: matchedTerms };
  }).sort((a, b) => b.match_score - a.match_score || new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  response.json(offers);
});

app.get('/api/announcements/:id', async (request, response) => {
  // /api/announcements/79, /api/announcements/comptable-senior ou ancien format /api/announcements/79-comptable-senior.
  const key = clean(request.params.id).toLowerCase();
  if (!/^[a-z0-9-]{1,120}$/.test(key)) return response.status(404).json({ error: 'Annonce introuvable.' });
  let where = 'id = $1';
  let value = key;
  if (!/^\d+$/.test(key)) {
    const bySlug = (await pool.query('SELECT id FROM announcements WHERE slug = $1', [key])).rows[0];
    const legacy = /^(\d+)-/.exec(key);
    if (bySlug) value = bySlug.id;
    else if (legacy) value = legacy[1];
    else return response.status(404).json({ error: 'Annonce introuvable.' });
  }
  const result = await pool.query(`SELECT id, slug, title, category, company, location, description, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline, apply_contact, source_url, salary, created_at, COALESCE((SELECT jsonb_agg(m - 'dataUrl') FROM jsonb_array_elements(media) AS m), '[]'::jsonb) AS media, ${MEDIA_VERSION_SQL} AS media_version, ${FEATURED_SQL} AS featured, to_char(featured_until, 'YYYY-MM-DD') AS featured_until, COALESCE((SELECT org.verified_at IS NOT NULL FROM organizations org WHERE org.id = announcements.organization_id), FALSE) AS verified, (SELECT org.slug FROM organizations org WHERE org.id = announcements.organization_id AND org.profile IS NOT NULL AND org.account_status = 'active') AS company_slug, COALESCE((SELECT org.applications_enabled AND org.account_status = 'active' FROM organizations org WHERE org.id = announcements.organization_id), FALSE) AS on_site_apply FROM announcements WHERE ${where} AND ${PUBLICLY_VISIBLE_SQL}`, [value]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Annonce introuvable.' });
  response.json(result.rows[0]);
});

app.get('/api/admin/announcements', requireAdmin, async (_request, response) => {
  const result = await pool.query(
    `SELECT a.id, a.slug, a.title, a.category, a.company, a.location, a.description, a.contract_type,
            to_char(a.deadline, 'YYYY-MM-DD') AS deadline, a.apply_contact, a.source_url, a.salary,
            jsonb_array_length(a.media) AS media_count, a.views, a.apply_clicks, a.saves, a.created_at, a.report_sent_at,
            ${FEATURED_SQL} AS featured, to_char(a.featured_from, 'YYYY-MM-DD') AS featured_from, to_char(a.featured_until, 'YYYY-MM-DD') AS featured_until,
            a.featured_request_days, a.featured_requested_at, (o.verified_at IS NOT NULL) AS verified, a.filled_at,
            (SELECT x.days FROM offer_extension_requests x WHERE x.announcement_id = a.id AND x.status = 'pending' LIMIT 1) AS extension_request_days,
            (SELECT COUNT(*) FROM offer_reports r WHERE r.announcement_id = a.id AND r.resolved_at IS NULL)::int AS open_reports,
            ((a.deadline + 2)::timestamp AT TIME ZONE 'Africa/Kinshasa') AS public_until,
            (a.filled_at IS NOT NULL OR NOT (a.deadline IS NULL OR NOW() < ((a.deadline + 2)::timestamp AT TIME ZONE 'Africa/Kinshasa'))) AS hidden,
            u.email AS author_email, a.organization_id, o.name AS organization_name
     FROM announcements a
     LEFT JOIN users u ON u.id = a.owner_id
     LEFT JOIN organizations o ON o.id = a.organization_id
     ORDER BY a.created_at DESC`
  );
  response.json(result.rows);
});

app.post('/api/announcements', requireAdmin, async (request, response) => {
  const { values, error } = validateAnnouncementWithMedia(request.body);
  if (error) return response.status(400).json({ error });
  const result = await pool.query(
    `INSERT INTO announcements (title, category, company, location, description, media, contract_type, deadline, apply_contact, source_url, salary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    // Les pièces jointes sont envoyées en JSON : une liste JavaScript brute serait mal convertie par le pilote.
    [...values.slice(0, 5), JSON.stringify(values[5]), ...values.slice(6)]
  );
  await assignOfferSlug(result.rows[0].id, values[0]);
  response.status(201).json(result.rows[0]);
});

// Modification complète d'une offre par l'administrateur (mêmes règles que la publication).
// Sans nouveaux fichiers (keep_media = true), les pièces jointes existantes sont conservées ; vues et date de publication aussi.
app.put('/api/announcements/:id', requireAdmin, async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Annonce introuvable.' });
  const existing = await pool.query('SELECT media, title, views FROM announcements WHERE id = $1', [request.params.id]);
  if (!existing.rows[0]) return response.status(404).json({ error: 'Annonce introuvable.' });
  const body = request.body.keep_media ? { ...request.body, media: existing.rows[0].media } : request.body;
  const { values, error } = validateAnnouncementWithMedia(body);
  if (error) return response.status(400).json({ error });
  await pool.query(
    `UPDATE announcements SET title = $2, category = $3, company = $4, location = $5, description = $6, media = $7,
       contract_type = $8, deadline = $9, apply_contact = $10, source_url = $11, salary = $12
     WHERE id = $1`,
    [request.params.id, ...values.slice(0, 5), JSON.stringify(values[5]), ...values.slice(6)]
  );
  if (values[0] !== existing.rows[0].title && !Number(existing.rows[0].views)) await assignOfferSlug(request.params.id, values[0]);
  response.json({ id: request.params.id });
  // Texte de l'offre modifié : les critères proposés changent, les scores des candidatures sont recalculés.
  rescoreOffer(request.params.id).catch((rescoreError) => console.error('Scores non recalculés :', rescoreError.message));
});

// Prolongation (ou modification) de la date limite d'une offre par l'administrateur.
// La nouvelle date doit être aujourd'hui ou plus tard (heure de Kinshasa) ; l'offre redevient visible.
app.patch('/api/announcements/:id/deadline', requireAdmin, async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Annonce introuvable.' });
  const deadline = clean(request.body.deadline);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) {
    return response.status(400).json({ error: 'Date invalide.' });
  }
  const result = await pool.query(
    `UPDATE announcements SET deadline = $2::date, expiry_reminder_sent_at = NULL
     WHERE id = $1 AND $2::date >= (NOW() AT TIME ZONE 'Africa/Kinshasa')::date
     RETURNING id, to_char(deadline, 'YYYY-MM-DD') AS deadline`,
    [request.params.id, deadline]
  );
  if (!result.rows[0]) {
    const exists = await pool.query('SELECT 1 FROM announcements WHERE id = $1', [request.params.id]);
    if (!exists.rows[0]) return response.status(404).json({ error: 'Annonce introuvable.' });
    return response.status(400).json({ error: 'La nouvelle date doit être aujourd’hui ou plus tard.' });
  }
  response.json(result.rows[0]);
});

// Compteurs de vues et de clics « Postuler » : appelés par la page d'une offre. Un même visiteur (adresse IP,
// gardée seulement en mémoire) n'est compté qu'une fois par offre et par période de 30 minutes ; les robots sont ignorés.
const recentHits = new Map();
const HIT_WINDOW_MS = 30 * 60 * 1000;
const BOT_PATTERN = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|preview|curl|wget|python|headless/i;
const EVENT_SOURCES = ['direct', 'site', 'facebook', 'whatsapp', 'google', 'linkedin', 'tiktok', 'email', 'autre'];
const APPLY_CHANNELS = ['web', 'email', 'whatsapp', 'phone', 'site'];

function isFreshHit(request, id, kind) {
  if (BOT_PATTERN.test(request.get('user-agent') || '')) return false;
  const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
  const key = `${kind}:${ip}:${id}`;
  const now = Date.now();
  if (now - (recentHits.get(key) || 0) < HIT_WINDOW_MS) return false;
  recentHits.set(key, now);
  if (recentHits.size > 50000) {
    for (const [entry, time] of recentHits) if (now - time >= HIT_WINDOW_MS) recentHits.delete(entry);
  }
  return true;
}

// Vues, clics « Postuler » et sauvegardes sont gardés en mémoire puis écrits ensemble dans la base toutes les
// 30 minutes, avant toute lecture par l'admin ou un recruteur, et à l'arrêt du serveur : chaque visite ne réveille
// plus la base. Le journal garde l'heure réelle de chaque événement (bilan jour par jour).
const COUNTER_FLUSH_MS = 30 * 60 * 1000;
const COUNTER_LIMIT = 5000; // au-delà, écriture immédiate (protège la mémoire)
let pendingCounts = new Map(); // id -> { views, applies, saves }
let pendingEvents = [];
let flushing = null;

function bumpCounter(id, field, delta) {
  const entry = pendingCounts.get(id) || { views: 0, applies: 0, saves: 0 };
  entry[field] += delta;
  pendingCounts.set(id, entry);
  if (pendingCounts.size + pendingEvents.length > COUNTER_LIMIT) flushCounters().catch(() => {});
}

async function writeCounters(counts, events) {
  if (counts.size) {
    const ids = [...counts.keys()];
    const rows = ids.map((id) => counts.get(id));
    await pool.query(
      `UPDATE announcements a SET views = a.views + c.views, apply_clicks = a.apply_clicks + c.applies,
              saves = GREATEST(a.saves + c.saves, 0)
       FROM unnest($1::bigint[], $2::int[], $3::int[], $4::int[]) AS c(id, views, applies, saves)
       WHERE a.id = c.id`,
      [ids, rows.map((row) => row.views), rows.map((row) => row.applies), rows.map((row) => row.saves)]
    );
  }
  if (events.length) {
    await pool.query(
      `INSERT INTO announcement_events (announcement_id, kind, source, channel, created_at)
       SELECT e.id, e.kind, e.source, e.channel, e.at
       FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::timestamptz[]) AS e(id, kind, source, channel, at)
       WHERE EXISTS (SELECT 1 FROM announcements a WHERE a.id = e.id)`,
      [events.map((e) => e.id), events.map((e) => e.kind), events.map((e) => e.source), events.map((e) => e.channel), events.map((e) => e.at)]
    );
  }
}

// Écrit les compteurs en attente (sans rien faire, donc sans réveiller la base, s'il n'y en a pas).
async function flushCounters() {
  if (flushing) await flushing.catch(() => {});
  if (!pendingCounts.size && !pendingEvents.length) return;
  const counts = pendingCounts;
  const events = pendingEvents;
  pendingCounts = new Map();
  pendingEvents = [];
  flushing = writeCounters(counts, events).catch((error) => {
    // Échec (base indisponible) : les compteurs sont remis en attente pour le prochain essai.
    for (const [id, entry] of counts) {
      const current = pendingCounts.get(id) || { views: 0, applies: 0, saves: 0 };
      pendingCounts.set(id, { views: current.views + entry.views, applies: current.applies + entry.applies, saves: current.saves + entry.saves });
    }
    pendingEvents = events.concat(pendingEvents);
    throw error;
  });
  try {
    await flushing;
  } finally {
    flushing = null;
  }
}

async function recordHit(request, response, kind) {
  const id = request.params.id;
  if (!/^\d+$/.test(id)) return response.status(404).end();
  if (!isFreshHit(request, id, kind)) return response.status(204).end();
  // Provenance et canal passés dans l'adresse (?source=facebook&channel=email) : requête simple, sans pré-vol CORS.
  const source = EVENT_SOURCES.includes(request.query.source) ? request.query.source : 'direct';
  const channel = kind === 'apply' && APPLY_CHANNELS.includes(request.query.channel) ? request.query.channel : '';
  bumpCounter(id, kind === 'apply' ? 'applies' : 'views', 1);
  pendingEvents.push({ id, kind, source, channel, at: new Date().toISOString() });
  response.status(204).end();
}

app.post('/api/announcements/:id/view', (request, response) => recordHit(request, response, 'view'));
app.post('/api/announcements/:id/apply', (request, response) => recordHit(request, response, 'apply'));

// Favoris des candidats : la liste reste dans leur navigateur, l'API ne tient qu'un compteur anonyme par offre.
// Un même visiteur (adresse IP, en mémoire seulement) ne fait bouger le compteur que lorsqu'il change d'avis.
const lastSaveAction = new Map();
app.post('/api/announcements/:id/save', async (request, response, next) => { try {
  const id = request.params.id;
  if (!/^\d+$/.test(id)) return response.status(404).end();
  if (BOT_PATTERN.test(request.get('user-agent') || '')) return response.status(204).end();
  const action = request.query.action === 'remove' ? 'remove' : 'add';
  const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
  const key = `${ip}:${id}`;
  if (lastSaveAction.get(key) === action) return response.status(204).end();
  lastSaveAction.set(key, action);
  if (lastSaveAction.size > 50000) lastSaveAction.clear();
  bumpCounter(id, 'saves', action === 'add' ? 1 : -1);
  response.status(204).end();
} catch (error) { next(error); } });

// Bilan d'une offre pour le recruteur : totaux, détail par jour, provenance des visiteurs et canal de candidature.
// Avec organizationId, l'offre doit appartenir à cette société (espace recruteur) ; sinon renvoie null.
async function offerReport(id, organizationId = null) {
  await flushCounters().catch(() => {});
  if (!/^\d+$/.test(String(id))) return null;
  const offer = await pool.query(
    `SELECT id, slug, title, category, company, location, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline,
            created_at, views, apply_clicks, saves, to_char(featured_from, 'YYYY-MM-DD') AS featured_from,
            to_char(featured_until, 'YYYY-MM-DD') AS featured_until FROM announcements
     WHERE id = $1 AND ($2::bigint IS NULL OR organization_id = $2::bigint)`,
    [id, organizationId]
  );
  if (!offer.rows[0]) return null;
  const [days, sources, channels, first] = await Promise.all([
    pool.query(
      `SELECT to_char((created_at AT TIME ZONE 'Africa/Kinshasa')::date, 'YYYY-MM-DD') AS day,
              COUNT(*) FILTER (WHERE kind = 'view')::int AS views, COUNT(*) FILTER (WHERE kind = 'apply')::int AS applies
       FROM announcement_events WHERE announcement_id = $1 GROUP BY 1 ORDER BY 1`,
      [id]
    ),
    pool.query(
      `SELECT source, COUNT(*) FILTER (WHERE kind = 'view')::int AS views, COUNT(*) FILTER (WHERE kind = 'apply')::int AS applies
       FROM announcement_events WHERE announcement_id = $1 GROUP BY source ORDER BY 2 DESC, 3 DESC`,
      [id]
    ),
    pool.query(
      `SELECT channel, COUNT(*)::int AS applies FROM announcement_events
       WHERE announcement_id = $1 AND kind = 'apply' GROUP BY channel ORDER BY 2 DESC`,
      [id]
    ),
    pool.query('SELECT MIN(created_at) AS since FROM announcement_events WHERE announcement_id = $1', [id]),
  ]);
  return {
    offer: offer.rows[0],
    days: days.rows,
    sources: sources.rows,
    channels: channels.rows,
    tracked_since: first.rows[0]?.since || null,
  };
}

app.get('/api/admin/announcements/:id/report', requireAdmin, async (request, response) => {
  const report = await offerReport(request.params.id);
  if (!report) return response.status(404).json({ error: 'Offre introuvable.' });
  response.json(report);
});

/* ===================== Espace recruteur (sur invitation) =====================
   Seul l'administrateur crée un accès : une société (organizations) et son contact (users, rôle recruteur).
   Le recruteur reçoit un lien d'activation (copié sur WhatsApp ou envoyé par e-mail), choisit son mot de passe,
   puis consulte les statistiques des offres que l'administrateur a rattachées à sa société. Il ne publie pas
   lui-même : il propose une offre, qui arrive dans les messages de l'administrateur. */

const ACCESS_LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const safe = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);

// Lien d'accès à usage unique (7 jours). Les anciens liens non utilisés de ce compte sont annulés.
// Code d'invitation court et lisible : 16 caractères au hasard (environ 79 bits), sans ceux qui se confondent (0/O, 1/I/L).
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function createInviteCode() {
  return Array.from({ length: 16 }, () => INVITE_ALPHABET[crypto.randomInt(INVITE_ALPHABET.length)]).join('');
}

async function createAccessLink(userId) {
  await pool.query("UPDATE auth_tokens SET used_at = NOW() WHERE user_id = $1 AND kind = 'password_reset' AND used_at IS NULL", [userId]);
  const code = await createAuthToken(userId, 'password_reset', ACCESS_LINK_LIFETIME_MS, createInviteCode());
  return `${frontendUrl}/invitation/${code.match(/.{4}/g).join('-')}`;
}

async function sendAccessLinkEmail({ email, organization, contact, link, first }) {
  const intro = first
    ? `Nous avons ouvert un espace recruteur pour ${organization} sur Carrières RDC. Vous y suivrez les consultations de vos offres, les clics sur « Postuler » et la provenance des visiteurs, et vous pourrez nous proposer de nouvelles offres.`
    : `Voici un nouveau lien pour accéder à l’espace recruteur de ${organization} et choisir votre mot de passe.`;
  await sendTransactionalEmail({
    to: email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: first ? `Votre espace recruteur Carrières RDC — ${organization}` : 'Votre nouveau lien d’accès Carrières RDC',
    text: `Bonjour${contact ? ` ${contact}` : ''},\n\n${intro}\n\nChoisissez votre mot de passe en ouvrant ce lien (valable 7 jours, utilisable une seule fois) :\n${link}\n\nEnsuite, connectez-vous sur ${frontendUrl}/espace-recruteur avec l’adresse ${email}.\n\n—\nL’équipe Carrières RDC\n${frontendUrl}`,
    html: emailLayoutHtml(
      `<p>Bonjour${contact ? ` ${escapeEmailHtml(contact)}` : ''},</p><p>${escapeEmailHtml(intro)}</p><p style="text-align:center;margin:22px 0;"><a href="${link}" style="display:inline-block;background:#f5b800;color:#092d63;font-weight:bold;padding:12px 22px;border-radius:24px;text-decoration:none;">${first ? 'Activer mon espace' : 'Choisir mon mot de passe'}</a></p><p>Ce lien est valable 7 jours et ne sert qu’une fois. Ensuite, connectez-vous sur <a href="${frontendUrl}/espace-recruteur">votre espace recruteur</a> avec l’adresse ${escapeEmailHtml(email)}.</p>`,
      'L’équipe Carrières RDC'
    ),
  });
}

const RECRUITER_LIST_SQL = `
  SELECT o.id, o.name, o.slug, o.account_status, o.auto_reports, o.verified_at, o.verification_note, o.created_at,
         (o.profile IS NOT NULL) AS has_profile, (o.profile_draft IS NOT NULL) AS profile_pending,
         u.id AS user_id, u.email, COALESCE(u.data->>'contact', '') AS contact, u.email_verified_at AS activated_at,
         NULLIF(u.data->>'last_login_at', '') AS last_login_at,
         COALESCE(s.offers, 0)::int AS offers, COALESCE(s.views, 0)::int AS views, COALESCE(s.applies, 0)::int AS applies,
         o.applications_enabled,
         (SELECT COUNT(*) FROM job_applications j WHERE j.organization_id = o.id)::int AS applications,
         (SELECT COUNT(*) FROM job_applications j WHERE j.organization_id = o.id AND j.source = 'carrieres')::int AS recommended
  FROM organizations o
  LEFT JOIN LATERAL (
    SELECT * FROM users WHERE organization_id = o.id AND role = 'recruteur' ORDER BY (organization_role = 'owner') DESC, id LIMIT 1
  ) u ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS offers, SUM(views) AS views, SUM(apply_clicks) AS applies FROM announcements WHERE organization_id = o.id
  ) s ON TRUE`;

app.get('/api/admin/recruiters', requireAdmin, safe(async (_request, response) => {
  const result = await pool.query(`${RECRUITER_LIST_SQL} ORDER BY lower(o.name)`);
  response.json(result.rows);
}));

// Ouverture d'un accès : société + contact, et un lien d'activation renvoyé à l'administrateur.
app.post('/api/admin/recruiters', requireAdmin, safe(async (request, response) => {
  const organization = clean(request.body.organization).slice(0, 120);
  const email = clean(request.body.email).toLowerCase().slice(0, 160);
  const contact = clean(request.body.contact).slice(0, 120);
  if (!organization) return response.status(400).json({ error: 'Indiquez le nom de la société ou de l’organisation.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response.status(400).json({ error: 'Adresse e-mail invalide.' });
  if (email === process.env.ADMIN_EMAIL.toLowerCase()) return response.status(400).json({ error: 'Cette adresse est celle de l’administrateur.' });
  const taken = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', [email]);
  if (taken.rows[0]) return response.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });

  const org = await findOrCreateOrganization({ name: organization });
  // Candidatures sur le site actives dès l'ouverture de l'espace (l'administrateur peut les couper).
  await pool.query('UPDATE organizations SET applications_enabled = TRUE WHERE id = $1', [org.id]);
  // Mot de passe inutilisable tant que le recruteur n'a pas choisi le sien avec le lien d'activation.
  const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  const user = await pool.query(
    `INSERT INTO users (role, email, password_hash, data, organization_id, organization_role)
     VALUES ('recruteur', $1, $2, $3, $4, 'owner') RETURNING id`,
    [email, unusable, JSON.stringify({ contact }), org.id]
  );
  const link = await createAccessLink(user.rows[0].id);
  let emailError = '';
  if (request.body.send_email) {
    await sendAccessLinkEmail({ email, organization: org.name, contact, link, first: true }).catch((error) => { emailError = error.message; });
  }
  const created = await pool.query(`${RECRUITER_LIST_SQL} WHERE o.id = $1`, [org.id]);
  response.status(201).json({ recruiter: created.rows[0], link, emailed: Boolean(request.body.send_email) && !emailError, email_error: emailError });
}));

async function recruiterOrganization(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return (await pool.query(`${RECRUITER_LIST_SQL} WHERE o.id = $1`, [id])).rows[0] || null;
}

// Nouveau lien d'accès (premier lien expiré ou mot de passe oublié) ; l'ancien lien cesse de fonctionner.
app.post('/api/admin/recruiters/:id/link', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter?.user_id) return response.status(404).json({ error: 'Recruteur introuvable.' });
  const link = await createAccessLink(recruiter.user_id);
  let emailError = '';
  if (request.body?.send_email) {
    await sendAccessLinkEmail({ email: recruiter.email, organization: recruiter.name, contact: recruiter.contact, link, first: !recruiter.activated_at })
      .catch((error) => { emailError = error.message; });
  }
  response.json({ link, emailed: Boolean(request.body?.send_email) && !emailError, email_error: emailError });
}));

app.patch('/api/admin/recruiters/:id/status', requireAdmin, safe(async (request, response) => {
  const status = clean(request.body.status);
  if (!['active', 'suspended'].includes(status)) return response.status(400).json({ error: 'Statut invalide.' });
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  await pool.query('UPDATE organizations SET account_status = $1 WHERE id = $2', [status, recruiter.id]);
  response.json(await recruiterOrganization(recruiter.id));
}));

// Suppression de l'accès : les offres restent publiées, simplement détachées de la société.
app.delete('/api/admin/recruiters/:id', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  await pool.query('UPDATE announcements SET organization_id = NULL WHERE organization_id = $1', [recruiter.id]);
  await pool.query('DELETE FROM users WHERE organization_id = $1', [recruiter.id]);
  await pool.query('DELETE FROM organizations WHERE id = $1', [recruiter.id]);
  response.status(204).end();
}));

// Rattache une offre à l'espace d'un recruteur (ou la détache avec organization_id = null).
app.patch('/api/admin/announcements/:id/recruiter', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Annonce introuvable.' });
  const value = request.body.organization_id;
  const organizationId = value === null || value === '' || value === undefined ? null : String(value);
  if (organizationId !== null) {
    if (!/^\d+$/.test(organizationId) || !(await pool.query('SELECT 1 FROM organizations WHERE id = $1', [organizationId])).rows[0]) {
      return response.status(400).json({ error: 'Recruteur introuvable.' });
    }
  }
  const result = await pool.query(
    `UPDATE announcements a SET organization_id = $2 WHERE a.id = $1
     RETURNING a.id, a.organization_id, (SELECT name FROM organizations WHERE id = $2) AS organization_name`,
    [request.params.id, organizationId]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Annonce introuvable.' });
  response.json(result.rows[0]);
}));

/* ===================== Bilan envoyé par e-mail au recruteur =====================
   Automatique le lendemain de la date limite d'une offre rattachée à un espace recruteur (tâche du matin, avec
   les alertes), ou à la demande depuis l'admin. Un seul envoi automatique par offre (report_sent_at). */

const REPORT_SOURCE_LABELS = {
  direct: 'Accès direct / applications', site: 'Navigation sur Carrières RDC', facebook: 'Facebook', whatsapp: 'WhatsApp',
  google: 'Google', linkedin: 'LinkedIn', tiktok: 'TikTok', email: 'Alertes et messageries e-mail', autre: 'Autres sites',
};
const REPORT_CHANNEL_LABELS = { site: 'Candidature sur Carrières RDC', web: 'Lien de candidature', email: 'E-mail', whatsapp: 'WhatsApp', phone: 'Appel téléphonique', '': 'Non précisé' };
const frNumber = (value) => Number(value || 0).toLocaleString('fr-FR');
const frDate = (value) => new Date(`${String(value).slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Destinataire du bilan : le contact de la société à laquelle l'offre est rattachée.
async function reportRecipient(offerId) {
  const result = await pool.query(
    `SELECT o.id AS organization_id, o.name AS organization, o.account_status, o.auto_reports,
            u.email, COALESCE(u.data->>'contact', '') AS contact
     FROM announcements a JOIN organizations o ON o.id = a.organization_id
     LEFT JOIN LATERAL (
       SELECT * FROM users WHERE organization_id = o.id AND role = 'recruteur' ORDER BY (organization_role = 'owner') DESC, id LIMIT 1
     ) u ON TRUE
     WHERE a.id = $1`,
    [offerId]
  );
  return result.rows[0] || null;
}

function reportEmailText({ report, recipient, final }) {
  const { offer } = report;
  const views = Number(offer.views || 0);
  const applies = Number(offer.apply_clicks || 0);
  const saves = Number(offer.saves || 0);
  const rate = views ? `${Math.round((applies / views) * 100)} %` : '—';
  const sources = report.sources.filter((row) => row.views > 0).slice(0, 4)
    .map((row) => `${REPORT_SOURCE_LABELS[row.source] || row.source} ${frNumber(row.views)}`).join(', ');
  const channels = report.channels.slice(0, 4).map((row) => `${REPORT_CHANNEL_LABELS[row.channel] || row.channel} ${frNumber(row.applies)}`).join(', ');
  const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Kinshasa' });
  const intro = final && offer.deadline
    ? `Votre offre « ${offer.title} » est arrivée à sa date limite le ${frDate(offer.deadline)}. Voici son bilan de diffusion sur Carrières RDC :`
    : `Voici le point sur la diffusion de votre offre « ${offer.title} » sur Carrières RDC, au ${today} :`;
  return [
    `Bonjour${recipient.contact ? ` ${recipient.contact}` : ''},`,
    '',
    intro,
    '',
    `• ${frNumber(views)} consultation${views > 1 ? 's' : ''} de l’offre`,
    `• ${frNumber(applies)} clic${applies > 1 ? 's' : ''} sur « Postuler »${views ? ` (${rate} des visiteurs)` : ''}`,
    saves ? `• ${frNumber(saves)} candidat${saves > 1 ? 's l’ont' : ' l’a'} sauvegardée dans ses offres favorites` : null,
    sources ? `• Provenance des visiteurs : ${sources}` : null,
    channels ? `• Contact des candidats : ${channels}` : null,
    '',
    'Bilan complet, jour par jour (imprimable en PDF) :',
    `${frontendUrl}/espace-recruteur/bilan?id=${offer.id}`,
    `(connectez-vous avec l’adresse ${recipient.email})`,
    '',
    final
      ? `Le poste n’est pas encore pourvu ? Republiez cette offre en un clic (nous la relisons avant publication) :\n${frontendUrl}/espace-recruteur?republier=${offer.id}`
      : `Votre espace recruteur : ${frontendUrl}/espace-recruteur`,
    offer.featured_from ? null : '',
    offer.featured_from ? null : `Pour plus de visibilité, mettez votre offre « à la une » : en tête des listes, avec un badge doré et en premier dans nos alertes e-mail. À partir de 10 $ pour 7 jours, à demander depuis votre espace.`,
    '',
    'Un clic sur « Postuler » correspond à l’ouverture du lien, de l’e-mail, du WhatsApp ou du numéro de candidature de l’offre. Chiffres anonymes, robots exclus.',
    '',
    '—',
    'L’équipe Carrières RDC',
    frontendUrl,
  ].filter((line) => line !== null).join('\n');
}

async function sendOfferReportEmail(offerId, { final }) {
  const recipient = await reportRecipient(offerId);
  if (!recipient) throw Object.assign(new Error('Cette offre n’est rattachée à aucun espace recruteur.'), { status: 400 });
  if (!recipient.email) throw Object.assign(new Error('Ce recruteur n’a pas d’adresse e-mail.'), { status: 400 });
  if (recipient.account_status !== 'active') throw Object.assign(new Error('L’accès de ce recruteur est suspendu.'), { status: 400 });
  const report = await offerReport(offerId);
  if (!report) throw Object.assign(new Error('Offre introuvable.'), { status: 404 });
  await sendTransactionalEmail({
    to: recipient.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `${final ? 'Bilan' : 'Point'} de votre offre « ${report.offer.title} » — Carrières RDC`.slice(0, 180),
    text: reportEmailText({ report, recipient, final }),
  });
  if (final) await pool.query('UPDATE announcements SET report_sent_at = NOW() WHERE id = $1', [offerId]);
  return { to: recipient.email };
}

// Le site (Vercel) garde ses pages en cache : on lui demande de les rafraîchir quand une offre est retirée
// ou prolongée sans passer par l'admin (même secret que la tâche planifiée du matin).
async function refreshPublicSite() {
  const secret = process.env.ALERTS_SECRET;
  if (!secret || process.env.NODE_ENV === 'test') return;
  await fetch(`${frontendUrl}/api/revalidate`, { method: 'POST', headers: { 'x-alerts-secret': secret } }).catch(() => {});
}

const EXTENSION_DAYS = [7, 14, 30];
const TODAY_KINSHASA_SQL = "(NOW() AT TIME ZONE 'Africa/Kinshasa')::date";

function expiryReminderText({ offer, recipient, daysLeft }) {
  const views = Number(offer.views || 0);
  const applies = Number(offer.apply_clicks || 0);
  const saves = Number(offer.saves || 0);
  const when = daysLeft <= 0 ? 'aujourd’hui' : daysLeft === 1 ? 'demain' : `dans ${daysLeft} jours`;
  return [
    `Bonjour${recipient.contact ? ` ${recipient.contact}` : ''},`,
    '',
    `Votre offre « ${offer.title} » arrive à sa date limite ${when} (${frDate(offer.deadline)}). Elle sera ensuite retirée du site.`,
    '',
    'Jusqu’ici :',
    `• ${frNumber(views)} consultation${views > 1 ? 's' : ''}`,
    `• ${frNumber(applies)} clic${applies > 1 ? 's' : ''} sur « Postuler »`,
    saves ? `• ${frNumber(saves)} candidat${saves > 1 ? 's l’ont' : ' l’a'} sauvegardée pour postuler plus tard` : null,
    '',
    'Vous recrutez encore ? Demandez une prolongation de 7, 14 ou 30 jours depuis votre espace.',
    'Le poste est pourvu ? Indiquez-le en un clic : l’offre est retirée et les candidats ne postulent plus pour rien.',
    `${frontendUrl}/espace-recruteur`,
    `(connectez-vous avec l’adresse ${recipient.email})`,
    '',
    'Merci de votre confiance,',
    'L’équipe Carrières RDC',
  ].filter((line) => line !== null).join('\n');
}

// Rappels du matin : offres d'un espace recruteur actif dont la date limite tombe dans les 3 prochains jours.
async function sendExpiryReminders() {
  const due = await pool.query(
    `SELECT a.id, a.title, to_char(a.deadline, 'YYYY-MM-DD') AS deadline, a.views, a.apply_clicks, a.saves,
            (a.deadline - ${TODAY_KINSHASA_SQL}) AS days_left
     FROM announcements a JOIN organizations o ON o.id = a.organization_id
     WHERE a.expiry_reminder_sent_at IS NULL AND a.filled_at IS NULL AND a.deadline IS NOT NULL AND o.account_status = 'active'
       AND a.deadline BETWEEN ${TODAY_KINSHASA_SQL} AND ${TODAY_KINSHASA_SQL} + 3
       AND NOT EXISTS (SELECT 1 FROM offer_extension_requests x WHERE x.announcement_id = a.id AND x.status = 'pending')
     ORDER BY a.deadline LIMIT 50`
  );
  const run = { reminders_due: due.rows.length, reminders_sent: 0, reminders_failed: 0 };
  for (const offer of due.rows) {
    try {
      const recipient = await reportRecipient(offer.id);
      if (!recipient?.email || recipient.account_status !== 'active') continue;
      await sendTransactionalEmail({
        to: recipient.email,
        replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
        subject: `Votre offre « ${offer.title} » expire bientôt — prolonger ou clôturer ?`.slice(0, 180),
        text: expiryReminderText({ offer, recipient, daysLeft: Number(offer.days_left) }),
      });
      await pool.query('UPDATE announcements SET expiry_reminder_sent_at = NOW() WHERE id = $1', [offer.id]);
      run.reminders_sent += 1;
    } catch (error) {
      run.reminders_failed += 1;
      console.error(`Rappel de l’offre ${offer.id} non envoyé :`, error.message);
    }
  }
  return run;
}

// Offre du recruteur connecté (ou null), avec son état.
async function recruiterOffer(request) {
  if (!/^\d+$/.test(request.params.id)) return null;
  const result = await pool.query(
    `SELECT id, slug, title, category, company, location, description, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline,
            apply_contact, salary, filled_at, ${PUBLICLY_VISIBLE_SQL} AS visible
     FROM announcements WHERE id = $1 AND organization_id = $2`,
    [request.params.id, request.user.organization_id]
  );
  return result.rows[0] || null;
}

// Détails d'une ancienne offre, pour la republier (formulaire « Préparer une offre » prérempli).
app.get('/api/recruiter/offers/:id/details', requireRecruiter, safe(async (request, response) => {
  const offer = await recruiterOffer(request);
  if (!offer) return response.status(404).json({ error: 'Offre introuvable.' });
  const { visible, filled_at: _filled, ...fields } = offer;
  response.json(fields);
}));

// Demande de prolongation : 7, 14 ou 30 jours, validée par l'administrateur.
app.post('/api/recruiter/offers/:id/extension', requireRecruiter, safe(async (request, response) => {
  const offer = await recruiterOffer(request);
  if (!offer) return response.status(404).json({ error: 'Offre introuvable.' });
  const days = Number(request.body.days);
  if (!EXTENSION_DAYS.includes(days)) return response.status(400).json({ error: 'Choisissez une prolongation de 7, 14 ou 30 jours.' });
  if (offer.filled_at) return response.status(409).json({ error: 'Cette offre est indiquée comme pourvue.' });
  if (!offer.deadline) return response.status(409).json({ error: 'Cette offre n’a pas de date limite.' });
  const created = await pool.query(
    `INSERT INTO offer_extension_requests (announcement_id, organization_id, submitter_email, days)
     VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id`,
    [offer.id, request.user.organization_id, request.user.email, days]
  );
  if (!created.rows[0]) return response.status(409).json({ error: 'Une demande de prolongation est déjà en attente pour cette offre.' });
  response.status(201).json({ id: created.rows[0].id, days });
  const organization = (await pool.query('SELECT name FROM organizations WHERE id = $1', [request.user.organization_id])).rows[0]?.name || 'Recruteur';
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    replyTo: request.user.email,
    subject: `Prolongation à valider : ${offer.title} (${days} jours)`.slice(0, 180),
    text: `${organization} (${request.user.email}) demande de prolonger son offre « ${offer.title} » de ${days} jours (date limite actuelle : ${frDate(offer.deadline)}).\n\nÀ valider depuis ${frontendUrl}/admin#a-valider`,
  }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
}));

// Poste pourvu : l'offre est retirée tout de suite (aucune validation nécessaire, elle ne fait que disparaître).
app.post('/api/recruiter/offers/:id/filled', requireRecruiter, safe(async (request, response) => {
  const offer = await recruiterOffer(request);
  if (!offer) return response.status(404).json({ error: 'Offre introuvable.' });
  await pool.query('UPDATE announcements SET filled_at = COALESCE(filled_at, NOW()) WHERE id = $1', [offer.id]);
  await pool.query("UPDATE offer_extension_requests SET status = 'cancelled', decided_at = NOW() WHERE announcement_id = $1 AND status = 'pending'", [offer.id]);
  response.json({ ok: true });
  refreshPublicSite();
}));

// Administrateur : demandes en attente, puis celles traitées ces 30 derniers jours.
app.get('/api/admin/extensions', requireAdmin, safe(async (_request, response) => {
  const result = await pool.query(
    `SELECT x.id, x.announcement_id, x.days, x.status, x.reject_reason, x.submitter_email, x.created_at, x.decided_at,
            to_char(x.new_deadline, 'YYYY-MM-DD') AS new_deadline, a.title, a.company, a.views, a.apply_clicks,
            to_char(a.deadline, 'YYYY-MM-DD') AS deadline, o.name AS organization_name, (o.verified_at IS NOT NULL) AS verified
     FROM offer_extension_requests x JOIN announcements a ON a.id = x.announcement_id JOIN organizations o ON o.id = x.organization_id
     WHERE x.status = 'pending' OR (x.status IN ('approved', 'rejected') AND x.decided_at > NOW() - INTERVAL '30 days')
     ORDER BY (x.status = 'pending') DESC, x.created_at DESC LIMIT 200`
  );
  response.json(result.rows);
}));

// Validation : la nouvelle date part de la date limite actuelle (ou d'aujourd'hui si elle est déjà passée).
app.post('/api/admin/extensions/:id/approve', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Demande introuvable.' });
  const claimed = await pool.query(
    `UPDATE offer_extension_requests SET status = 'approved', decided_at = NOW() WHERE id = $1 AND status = 'pending' RETURNING *`,
    [request.params.id]
  );
  const extension = claimed.rows[0];
  if (!extension) return response.status(409).json({ error: 'Demande introuvable ou déjà traitée.' });
  const updated = await pool.query(
    `UPDATE announcements SET deadline = GREATEST(COALESCE(deadline, ${TODAY_KINSHASA_SQL}), ${TODAY_KINSHASA_SQL}) + $2::int,
            expiry_reminder_sent_at = NULL, report_sent_at = NULL
     WHERE id = $1 RETURNING title, to_char(deadline, 'YYYY-MM-DD') AS deadline`,
    [extension.announcement_id, extension.days]
  );
  const offer = updated.rows[0];
  await pool.query('UPDATE offer_extension_requests SET new_deadline = $2 WHERE id = $1', [extension.id, offer.deadline]);
  response.json({ ok: true, deadline: offer.deadline });
  sendTransactionalEmail({
    to: extension.submitter_email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Votre offre est prolongée : ${offer.title}`.slice(0, 180),
    text: `Bonjour,\n\nVotre offre « ${offer.title} » est prolongée de ${extension.days} jours. Nouvelle date limite : ${frDate(offer.deadline)}.\n${frontendUrl}/offre/${extension.announcement_id}\n\nPour plus de visibilité pendant cette période, vous pouvez aussi la mettre « à la une » depuis votre espace : ${frontendUrl}/espace-recruteur\n\nL’équipe Carrières RDC`,
  }).catch((error) => console.error('E-mail au recruteur non envoyé :', error.message));
}));

// Administrateur : remettre en ligne une offre déclarée pourvue par erreur.
app.patch('/api/admin/announcements/:id/filled', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const filled = Boolean(request.body.filled);
  const result = await pool.query(
    `UPDATE announcements SET filled_at = ${filled ? 'COALESCE(filled_at, NOW())' : 'NULL'} WHERE id = $1 RETURNING filled_at`,
    [request.params.id]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Offre introuvable.' });
  response.json({ filled_at: result.rows[0].filled_at });
}));

app.post('/api/admin/extensions/:id/reject', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Demande introuvable.' });
  const reason = clean(request.body.reason).slice(0, 1000);
  if (reason.length < 5) return response.status(400).json({ error: 'Indiquez le motif du refus (il est envoyé au recruteur).' });
  const result = await pool.query(
    `UPDATE offer_extension_requests x SET status = 'rejected', reject_reason = $2, decided_at = NOW()
     FROM announcements a WHERE x.id = $1 AND x.status = 'pending' AND a.id = x.announcement_id RETURNING x.submitter_email, a.title`,
    [request.params.id, reason]
  );
  const row = result.rows[0];
  if (!row) return response.status(409).json({ error: 'Demande introuvable ou déjà traitée.' });
  response.json({ ok: true });
  sendTransactionalEmail({
    to: row.submitter_email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Prolongation non accordée : ${row.title}`.slice(0, 180),
    text: `Bonjour,\n\nNous ne pouvons pas prolonger votre offre « ${row.title} » :\n\n${reason}\n\nPour toute question, répondez simplement à cet e-mail.\nL’équipe Carrières RDC`,
  }).catch((error) => console.error('E-mail au recruteur non envoyé :', error.message));
}));

// Bilans dus : date limite passée (heure de Kinshasa) depuis 7 jours au plus, pas encore envoyés, recruteur actif.
async function sendDueOfferReports() {
  const due = await pool.query(
    `SELECT a.id FROM announcements a JOIN organizations o ON o.id = a.organization_id
     WHERE a.report_sent_at IS NULL AND a.deadline IS NOT NULL AND o.account_status = 'active' AND o.auto_reports
       AND a.deadline < (NOW() AT TIME ZONE 'Africa/Kinshasa')::date
       AND a.deadline >= (NOW() AT TIME ZONE 'Africa/Kinshasa')::date - 7
     ORDER BY a.deadline LIMIT 50`
  );
  const run = { reports_due: due.rows.length, reports_sent: 0, reports_failed: 0 };
  for (const { id } of due.rows) {
    try {
      await sendOfferReportEmail(id, { final: true });
      run.reports_sent += 1;
    } catch (error) {
      run.reports_failed += 1;
      console.error(`Bilan de l’offre ${id} non envoyé :`, error.message);
    }
  }
  return run;
}

app.post('/api/admin/announcements/:id/send-report', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  try {
    const sent = await sendOfferReportEmail(request.params.id, { final: Boolean(request.body?.final) });
    response.json({ ok: true, ...sent });
  } catch (error) {
    response.status(error.status || 502).json({ error: error.status ? error.message : `E-mail non envoyé : ${error.message}` });
  }
}));

app.patch('/api/admin/recruiters/:id/auto-reports', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  await pool.query('UPDATE organizations SET auto_reports = $2 WHERE id = $1', [recruiter.id, Boolean(request.body?.enabled)]);
  response.json(await recruiterOrganization(recruiter.id));
}));

// Mise « à la une » d'une offre par l'administrateur (après paiement du recruteur, hors du site), jusqu'à une date
// incluse ; until = null la retire de la une. Au-delà de FEATURED_LIMIT offres en même temps, un avertissement est renvoyé.
app.patch('/api/admin/announcements/:id/featured', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const until = request.body?.until ? clean(request.body.until) : null;
  if (until && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until)))) return response.status(400).json({ error: 'Date invalide.' });
  const result = await pool.query(
    until
      ? `UPDATE announcements SET featured_until = $2::date, featured_request_days = NULL, featured_requested_at = NULL,
           featured_from = CASE WHEN ${FEATURED_SQL} THEN featured_from ELSE (NOW() AT TIME ZONE 'Africa/Kinshasa')::date END
         WHERE id = $1 AND $2::date >= (NOW() AT TIME ZONE 'Africa/Kinshasa')::date
         RETURNING id, to_char(featured_from, 'YYYY-MM-DD') AS featured_from, to_char(featured_until, 'YYYY-MM-DD') AS featured_until`
      : `UPDATE announcements SET featured_until = NULL, featured_from = NULL WHERE id = $1
         RETURNING id, featured_from, featured_until`,
    until ? [request.params.id, until] : [request.params.id]
  );
  if (!result.rows[0]) {
    const exists = await pool.query('SELECT 1 FROM announcements WHERE id = $1', [request.params.id]);
    if (!exists.rows[0]) return response.status(404).json({ error: 'Offre introuvable.' });
    return response.status(400).json({ error: 'La date de fin doit être aujourd’hui ou plus tard.' });
  }
  const active = (await pool.query(`SELECT COUNT(*)::int AS count FROM announcements WHERE ${FEATURED_SQL} AND ${PUBLICLY_VISIBLE_SQL}`)).rows[0].count;
  response.json({
    ...result.rows[0],
    featured: Boolean(until),
    active_featured: active,
    warning: active > FEATURED_LIMIT ? `${active} offres sont à la une en même temps : au-delà de ${FEATURED_LIMIT}, la mise en avant perd de sa valeur.` : '',
  });
}));

// Demande de mise à la une par le recruteur : enregistrée sur l'offre, envoyée dans les messages de l'administrateur
// (avec une alerte e-mail) et confirmée au recruteur. L'administrateur active la une après réception du paiement.
app.post('/api/recruiter/offers/:id/featured-request', requireRecruiter, safe(async (request, response) => {
  const days = Number(request.body?.days);
  const price = FEATURED_PLANS[days];
  if (!price) return response.status(400).json({ error: 'Durée invalide : 7, 14 ou 30 jours.' });
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const offer = (await pool.query(
    `SELECT id, title, ${FEATURED_SQL} AS featured, featured_request_days FROM announcements
     WHERE id = $1 AND organization_id = $2 AND ${PUBLICLY_VISIBLE_SQL}
       AND (deadline IS NULL OR deadline >= (NOW() AT TIME ZONE 'Africa/Kinshasa')::date)`,
    [request.params.id, request.user.organization_id]
  )).rows[0];
  if (!offer) return response.status(404).json({ error: 'Offre introuvable ou déjà expirée.' });
  if (offer.featured) return response.status(409).json({ error: 'Cette offre est déjà à la une.' });
  await pool.query('UPDATE announcements SET featured_request_days = $2, featured_requested_at = NOW() WHERE id = $1', [offer.id, days]);
  const organization = (await pool.query('SELECT name FROM organizations WHERE id = $1', [request.user.organization_id])).rows[0]?.name || 'Recruteur';
  const label = `${days} jours (${price} $)`;
  await pool.query(
    'INSERT INTO messages (name, email, subject, message) VALUES ($1, $2, $3, $4)',
    [`${organization} (espace recruteur)`, request.user.email, `Demande « à la une » : ${offer.title} — ${label}`.slice(0, 180),
      `${organization} demande la mise à la une de l’offre « ${offer.title} » pendant ${label}.\n\nAprès réception du paiement, activez la une avec l’étoile de cette offre dans « Offres publiées ».`]
  );
  response.json({ ok: true, featured_request_days: days, featured_requested_at: new Date().toISOString() });
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    replyTo: request.user.email,
    subject: `Demande « à la une » : ${offer.title} — ${label}`.slice(0, 180),
    text: `${organization} (${request.user.email}) demande la mise à la une de l’offre « ${offer.title} » pendant ${label}.\n\nRépondez à cet e-mail pour lui indiquer le paiement, puis activez la une depuis ${frontendUrl}/admin#offres.`,
  }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
  sendTransactionalEmail({
    to: request.user.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Votre demande « à la une » — ${offer.title}`.slice(0, 180),
    text: `Bonjour,\n\nNous avons bien reçu votre demande de mise à la une de l’offre « ${offer.title} » pendant ${label}.\n\nNous vous contactons très vite pour le paiement (Mobile Money ou virement). Dès réception, votre offre passe en tête des listes de Carrières RDC, avec un badge doré, et en premier dans nos alertes e-mail.\n\nVous pouvez répondre directement à cet e-mail pour toute question.\n\n—\nL’équipe Carrières RDC\n${frontendUrl}`,
  }).catch((error) => console.error('Confirmation e-mail non envoyée :', error.message));
}));

// Vérification d'une organisation par l'administrateur (documents contrôlés) : badge « Vérifiée » sur ses offres.
app.patch('/api/admin/recruiters/:id/verification', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  const verified = Boolean(request.body?.verified);
  const note = clean(request.body?.note).slice(0, 500);
  await pool.query(
    'UPDATE organizations SET verified_at = CASE WHEN $2 THEN COALESCE(verified_at, NOW()) ELSE NULL END, verification_note = $3 WHERE id = $1',
    [recruiter.id, verified, verified ? note : '']
  );
  response.json(await recruiterOrganization(recruiter.id));
}));

// Signalement d'une offre par un visiteur : enregistré, envoyé dans les messages de l'admin avec une alerte e-mail.
// 5 signalements par adresse IP et par heure au plus, un seul par offre (adresse IP gardée seulement en mémoire).
const REPORT_REASONS = {
  argent: 'On m’a demandé de l’argent',
  fausse: 'Offre fausse ou trompeuse',
  contact: 'Coordonnées qui ne fonctionnent pas',
  expiree: 'Offre déjà pourvue ou expirée',
  autre: 'Autre problème',
};
const recentReports = new Map();
app.post('/api/announcements/:id/flag', safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const reason = clean(request.body?.reason);
  if (!REPORT_REASONS[reason]) return response.status(400).json({ error: 'Choisissez le motif du signalement.' });
  const details = clean(request.body?.details).slice(0, 1500);
  const contact = clean(request.body?.contact).slice(0, 160);
  if (BOT_PATTERN.test(request.get('user-agent') || '')) return response.status(204).end();
  const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const entry = recentReports.get(ip) || { times: [], offers: new Set() };
  entry.times = entry.times.filter((time) => now - time < 3600_000);
  if (entry.offers.has(request.params.id)) return response.json({ ok: true, duplicate: true });
  if (entry.times.length >= 5) return response.status(429).json({ error: 'Trop de signalements envoyés. Réessayez plus tard.' });
  const offer = (await pool.query('SELECT id, title, company FROM announcements WHERE id = $1', [request.params.id])).rows[0];
  if (!offer) return response.status(404).json({ error: 'Offre introuvable.' });
  entry.times.push(now);
  entry.offers.add(request.params.id);
  recentReports.set(ip, entry);
  if (recentReports.size > 20000) recentReports.clear();
  await pool.query('INSERT INTO offer_reports (announcement_id, reason, details, contact) VALUES ($1, $2, $3, $4)', [offer.id, reason, details, contact]);
  const label = REPORT_REASONS[reason];
  const text = `Signalement de l’offre « ${offer.title} » (${offer.company}) : ${label}.${details ? `\n\n« ${details} »` : ''}${contact ? `\n\nContact du visiteur : ${contact}` : ''}\n\nOffre : ${frontendUrl}/offre/${offer.id}\nÀ vérifier depuis ${frontendUrl}/admin#offres`;
  await pool.query(
    'INSERT INTO messages (name, email, subject, message) VALUES ($1, $2, $3, $4)',
    ['Signalement d’un visiteur', /@/.test(contact) ? contact : 'signalement@carrieresrdc.com', `Signalement : ${offer.title} — ${label}`.slice(0, 180), text]
  );
  response.status(201).json({ ok: true });
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    ...(/@/.test(contact) ? { replyTo: contact } : {}),
    subject: `⚠ Offre signalée : ${offer.title} — ${label}`.slice(0, 180),
    text,
  }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
}));

// Signalements d'une offre traités par l'administrateur.
app.patch('/api/admin/announcements/:id/reports/resolve', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const result = await pool.query('UPDATE offer_reports SET resolved_at = NOW() WHERE announcement_id = $1 AND resolved_at IS NULL', [request.params.id]);
  response.json({ ok: true, resolved: result.rowCount || 0 });
}));

// Tentatives de connexion échouées, gardées en mémoire : 8 essais par adresse et par quart d'heure.
const failedLogins = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
function tooManyLogins(key) {
  const entry = failedLogins.get(key);
  if (!entry || Date.now() - entry.since > LOGIN_WINDOW_MS) return false;
  return entry.count >= 8;
}
function noteFailedLogin(key) {
  const entry = failedLogins.get(key);
  if (!entry || Date.now() - entry.since > LOGIN_WINDOW_MS) failedLogins.set(key, { count: 1, since: Date.now() });
  else entry.count += 1;
  if (failedLogins.size > 10000) failedLogins.clear();
}

function recruiterSession(user) {
  return {
    token: jwt.sign({ id: user.id, email: user.email, role: 'recruteur', organization_id: user.organization_id }, jwtSecret, { expiresIn: '30d' }),
    email: user.email,
  };
}
async function noteLogin(userId) {
  await pool.query(`UPDATE users SET data = data || jsonb_build_object('last_login_at', NOW()::text) WHERE id = $1`, [userId]);
}

const PASSWORD_RULE = 'Le mot de passe doit contenir au moins 8 caractères.';

// Activation (ou nouveau mot de passe) avec le lien envoyé par l'administrateur.
app.post('/api/recruiter/activate', safe(async (request, response) => {
  const token = clean(request.body.token);
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  if (password.length < 8 || password.length > 200) return response.status(400).json({ error: PASSWORD_RULE });
  const found = await pool.query(
    `SELECT t.id AS token_id, u.id, u.email, u.organization_id, u.account_status, o.account_status AS organization_status
     FROM auth_tokens t JOIN users u ON u.id = t.user_id LEFT JOIN organizations o ON o.id = u.organization_id
     WHERE t.token_hash = $1 AND t.kind = 'password_reset' AND t.used_at IS NULL AND t.expires_at > NOW() AND u.role = 'recruteur'`,
    [hashToken(token)]
  );
  const user = found.rows[0];
  if (!token || !user) return response.status(400).json({ error: 'Ce lien n’est plus valable (déjà utilisé ou expiré). Demandez un nouveau lien à Carrières RDC.' });
  if (user.account_status !== 'active' || user.organization_status !== 'active') return response.status(403).json({ error: 'Cet accès est suspendu. Contactez Carrières RDC.' });
  await pool.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1', [user.token_id]);
  await pool.query('UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1', [user.id, await bcrypt.hash(password, 12)]);
  await noteLogin(user.id);
  response.json(recruiterSession(user));
}));

app.post('/api/recruiter/login', safe(async (request, response) => {
  const email = clean(request.body.email).toLowerCase();
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  if (!email || !password) return response.status(400).json({ error: 'Renseignez votre e-mail et votre mot de passe.' });
  if (tooManyLogins(email)) return response.status(429).json({ error: 'Trop de tentatives. Réessayez dans un quart d’heure.' });
  const found = await pool.query(
    `SELECT u.id, u.email, u.password_hash, u.organization_id, u.account_status, u.email_verified_at, o.account_status AS organization_status
     FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE lower(u.email) = $1 AND u.role = 'recruteur'`,
    [email]
  );
  const user = found.rows[0];
  if (!user || !user.email_verified_at || !(await bcrypt.compare(password, user.password_hash))) {
    noteFailedLogin(email);
    return response.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });
  }
  if (user.account_status !== 'active' || user.organization_status !== 'active') return response.status(403).json({ error: 'Cet accès est suspendu. Contactez Carrières RDC.' });
  failedLogins.delete(email);
  await noteLogin(user.id);
  response.json(recruiterSession(user));
}));

function requireRecruiter(request, response, next) {
  requireUser(request, response, () => {
    if (request.user.role !== 'recruteur' || !request.user.organization_id) return response.status(403).json({ error: 'Espace réservé aux recruteurs.' });
    next();
  });
}

// Tableau de bord du recruteur : sa société et les offres rattachées, avec leurs statistiques.
app.get('/api/recruiter/me', requireRecruiter, safe(async (request, response) => {
  const [organization, offers] = await Promise.all([
    pool.query(`SELECT o.name, o.applications_enabled, COALESCE(u.data->>'contact', '') AS contact FROM organizations o JOIN users u ON u.id = $2 WHERE o.id = $1`, [request.user.organization_id, request.user.id]),
    pool.query(
      `SELECT id, slug, title, category, company, location, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline, created_at,
              views, apply_clicks, saves, ${FEATURED_SQL} AS featured, to_char(featured_until, 'YYYY-MM-DD') AS featured_until,
              (SELECT COUNT(*) FROM job_applications j WHERE j.announcement_id = announcements.id)::int AS applications,
              (SELECT COUNT(*) FROM job_applications j WHERE j.announcement_id = announcements.id AND j.seen_at IS NULL)::int AS applications_new,
              featured_request_days, featured_requested_at, filled_at,
              (SELECT x.days FROM offer_extension_requests x WHERE x.announcement_id = announcements.id AND x.status = 'pending' LIMIT 1) AS extension_request_days,
              (filled_at IS NOT NULL OR NOT (deadline IS NULL OR NOW() < ((deadline + 2)::timestamp AT TIME ZONE 'Africa/Kinshasa'))) AS hidden
       FROM announcements WHERE organization_id = $1 ORDER BY created_at DESC`,
      [request.user.organization_id]
    ),
  ]);
  response.json({
    email: request.user.email,
    organization: organization.rows[0]?.name || '',
    contact: organization.rows[0]?.contact || '',
    applications_enabled: Boolean(organization.rows[0]?.applications_enabled),
    offers: offers.rows,
  });
}));

app.get('/api/recruiter/offers/:id/report', requireRecruiter, safe(async (request, response) => {
  const report = await offerReport(request.params.id, request.user.organization_id);
  if (!report) return response.status(404).json({ error: 'Offre introuvable dans votre espace.' });
  response.json(report);
}));

app.post('/api/recruiter/password', requireRecruiter, safe(async (request, response) => {
  const current = typeof request.body.current === 'string' ? request.body.current : '';
  const next = typeof request.body.password === 'string' ? request.body.password : '';
  if (next.length < 8 || next.length > 200) return response.status(400).json({ error: PASSWORD_RULE });
  const row = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [request.user.id])).rows[0];
  if (!row || !(await bcrypt.compare(current, row.password_hash))) return response.status(400).json({ error: 'Mot de passe actuel incorrect.' });
  await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [request.user.id, await bcrypt.hash(next, 12)]);
  response.json({ ok: true });
}));

// Proposition d'offre : arrive dans les messages de l'administrateur, qui la vérifie et la publie.
app.post('/api/recruiter/proposals', requireRecruiter, safe(async (request, response) => {
  const title = clean(request.body.title).slice(0, 160);
  const details = clean(request.body.details).slice(0, 8000);
  if (!title || details.length < 20) return response.status(400).json({ error: 'Indiquez l’intitulé du poste et quelques détails (au moins 20 caractères).' });
  const organization = (await pool.query('SELECT name FROM organizations WHERE id = $1', [request.user.organization_id])).rows[0]?.name || 'Recruteur';
  const subject = `Offre proposée : ${title}`.slice(0, 180);
  const result = await pool.query(
    'INSERT INTO messages (name, email, subject, message) VALUES ($1, $2, $3, $4) RETURNING id, created_at',
    [`${organization} (espace recruteur)`, request.user.email, subject, details]
  );
  response.status(201).json(result.rows[0]);
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    replyTo: request.user.email,
    subject: `Nouvelle offre proposée par ${organization} : ${title}`.slice(0, 180),
    text: `${organization} (${request.user.email}) propose une offre depuis son espace recruteur.\n\nIntitulé : ${title}\n\n${details}\n\n—\nÀ vérifier et publier depuis ${frontendUrl}/admin`,
  }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
}));

/* ===== Offres proposées par les recruteurs (validation obligatoire par l'administrateur) ===== */

const SUBMISSION_FIELDS = ['title', 'category', 'company', 'location', 'description', 'contract_type', 'deadline', 'apply_contact', 'salary'];
const SUBMISSION_PENDING_LIMIT = 15;
const SUBMISSION_LIST_SQL = `SELECT s.id, s.organization_id, o.name AS organization_name, (o.verified_at IS NOT NULL) AS verified,
    s.submitter_email, s.data, s.status, s.reject_reason, s.announcement_id, s.created_at, s.decided_at,
    COALESCE((SELECT jsonb_agg(m - 'dataUrl') FROM jsonb_array_elements(s.media) AS m), '[]'::jsonb) AS media
  FROM offer_submissions s JOIN organizations o ON o.id = s.organization_id`;

// Mise en forme commune : champs de l'offre à plat, pièces jointes sans leur contenu.
function submissionRow(row) {
  const { data, ...rest } = row;
  return { ...rest, ...Object.fromEntries(SUBMISSION_FIELDS.map((key) => [key, data?.[key] ?? (key === 'deadline' ? null : '')])), media_count: (row.media || []).length };
}

async function notifySubmitter(submission, subject, text) {
  if (!submission.submitter_email) return;
  await sendTransactionalEmail({ to: submission.submitter_email, replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL, subject, text });
}

// Le recruteur prépare une offre : mêmes règles que la publication de l'administrateur. L'employeur est toujours
// le nom de son organisation (on ne peut pas publier au nom d'une autre société).
app.post('/api/recruiter/submissions', requireRecruiter, safe(async (request, response) => {
  const organization = (await pool.query('SELECT name FROM organizations WHERE id = $1', [request.user.organization_id])).rows[0];
  if (!organization) return response.status(403).json({ error: 'Espace recruteur introuvable.' });
  const pendingCount = Number((await pool.query("SELECT COUNT(*) FROM offer_submissions WHERE organization_id = $1 AND status = 'pending'", [request.user.organization_id])).rows[0].count);
  if (pendingCount >= SUBMISSION_PENDING_LIMIT) return response.status(429).json({ error: `Vous avez déjà ${pendingCount} offres en attente de validation. Merci de patienter.` });
  const { values, error } = validateAnnouncementWithMedia({ ...request.body, company: organization.name, source_url: '' });
  if (error) return response.status(400).json({ error });
  const [title, category, company, location, description, media, contractType, deadline, applyContact, , salary] = values;
  const data = { title, category, company, location, description, contract_type: contractType, deadline, apply_contact: applyContact, salary };
  const created = await pool.query(
    'INSERT INTO offer_submissions (organization_id, user_id, submitter_email, data, media) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at',
    [request.user.organization_id, request.user.id, request.user.email, JSON.stringify(data), JSON.stringify(media)]
  );
  response.status(201).json(created.rows[0]);
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    replyTo: request.user.email,
    subject: `Offre à valider : ${title} (${organization.name})`.slice(0, 180),
    text: `${organization.name} (${request.user.email}) a préparé une offre depuis son espace recruteur.\n\n${category} : ${title}\nLieu : ${location}${contractType ? `\nContrat : ${contractType}` : ''}${deadline ? `\nDate limite : ${frDate(deadline)}` : ''}${media.length ? `\nPièces jointes : ${media.length}` : ''}\n\nElle n'est pas publiée : vérifiez-la puis publiez-la ou refusez-la depuis ${frontendUrl}/admin#a-valider`,
  }).catch((mailError) => console.error('Alerte e-mail non envoyée :', mailError.message));
}));

app.get('/api/recruiter/submissions', requireRecruiter, safe(async (request, response) => {
  const result = await pool.query(`${SUBMISSION_LIST_SQL} WHERE s.organization_id = $1 ORDER BY s.created_at DESC LIMIT 50`, [request.user.organization_id]);
  response.json(result.rows.map(submissionRow));
}));

// Retrait d'une proposition encore en attente.
app.delete('/api/recruiter/submissions/:id', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Proposition introuvable.' });
  const result = await pool.query("DELETE FROM offer_submissions WHERE id = $1 AND organization_id = $2 AND status = 'pending' RETURNING id", [request.params.id, request.user.organization_id]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Proposition introuvable ou déjà traitée.' });
  response.status(204).end();
}));

/* ===== Candidatures sur le site (offres des entreprises partenaires) =====
   Le candidat postule sans compte (nom, contacts, CV en PDF, accord pour la transmission). La candidature va
   directement dans l'espace recruteur de l'entreprise, qui la traite seule. Carrières RDC ne voit pas les CV des
   candidats : aucune route d'administration ne renvoie le CV ni les coordonnées, et le fichier est chiffré en base.
   Carrières RDC peut en plus recommander un candidat de son réseau (badge « Recommandé par Carrières RDC »). */

const APPLICATION_STATUSES = ['nouvelle', 'preselectionnee', 'entretien', 'retenue', 'non_retenue'];
const CV_MAX_BYTES = 2 * 1024 * 1024;
const APPLICATION_RETENTION_DAYS = 180;
// Clé de chiffrement des CV, dérivée du secret du serveur (ou d'une clé dédiée). Attention : si ce secret change,
// les CV déjà reçus ne peuvent plus être lus.
const cvKey = crypto.createHash('sha256').update(`cv-v1:${process.env.CV_ENCRYPTION_KEY || jwtSecret}`).digest();

function encryptCv(buffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cvKey, iv);
  const data = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
function decryptCv(stored) {
  const raw = Buffer.from(stored);
  const decipher = crypto.createDecipheriv('aes-256-gcm', cvKey, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}

// CV envoyé par le formulaire : { name, dataUrl } en PDF de 2 Mo au plus. Renvoie { cv } ou { error }.
function readCv(value, required) {
  if (!value || !value.dataUrl) return required ? { error: 'Joignez votre CV en PDF.' } : { cv: null };
  const match = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(String(value.dataUrl));
  if (!match) return { error: 'Le CV doit être un fichier PDF.' };
  const buffer = Buffer.from(match[1], 'base64');
  if (buffer.length > CV_MAX_BYTES) return { error: 'Le CV dépasse 2 Mo. Enregistrez-le en PDF plus léger.' };
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return { error: 'Le fichier joint n’est pas un PDF valide.' };
  const name = (clean(value.name) || 'CV.pdf').replace(/[^\w.\-() àâäéèêëîïôöùûüçÀÂÉÈÊÎÔÛÇ]+/g, '_').slice(0, 120);
  return { cv: { name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, buffer } };
}

// Champs communs d'une candidature (candidat ou recommandation). Renvoie { values } ou { error }.
function readApplicant(body) {
  const fullName = clean(body.full_name).replace(/\s+/g, ' ').slice(0, 120);
  const email = clean(body.email).toLowerCase().slice(0, 160);
  const phone = clean(body.phone).replace(/[^\d+ ]/g, '').slice(0, 30);
  if (fullName.length < 3) return { error: 'Indiquez le nom complet.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Adresse e-mail invalide.' };
  if (phone && phone.replace(/\D/g, '').length < 9) return { error: 'Numéro de téléphone invalide.' };
  if (body.consent !== true) return { error: 'L’accord pour transmettre le CV à l’entreprise est obligatoire.' };
  // Niveau d'études et années d'expérience déclarés (servent au tri automatique).
  const education = body.education_level === undefined || body.education_level === '' || body.education_level === null ? null : Number(body.education_level);
  if (education !== null && !EDUCATION_LEVELS.some((level) => level.value === education)) return { error: 'Niveau d’études invalide.' };
  const experience = body.experience_years === undefined || body.experience_years === '' || body.experience_years === null ? null : Number(body.experience_years);
  if (experience !== null && !(Number.isInteger(experience) && experience >= 0 && experience <= 40)) return { error: 'Indiquez vos années d’expérience (de 0 à 40).' };
  return { values: { fullName, email, phone, education, experience } };
}

// Critères de tri d'une offre : ceux du recruteur, sinon ceux proposés d'après le texte de l'offre.
const offerCriteria = (offer) => (Array.isArray(offer.match_criteria) && offer.match_criteria.length ? offer.match_criteria : suggestCriteria(offer));

// Texte d'un CV en PDF (vide s'il s'agit d'un scan ou si la lecture échoue : le score est alors « non calculable »).
async function cvTextOf(buffer) {
  try {
    return await extractPdfText(buffer);
  } catch (error) {
    console.error('Texte du CV illisible :', error.message);
    return '';
  }
}

// Score et détail d'une candidature, prêts à enregistrer.
function matchColumns(offer, text, education, experience) {
  const { score, details } = scoreApplication({ criteria: offerCriteria(offer), title: offer.title, cvText: text, answers: { education: education ?? undefined, experience: experience ?? undefined } });
  return { score, details: JSON.stringify(details) };
}

// Recalcule les scores d'une offre (critères modifiés par le recruteur).
async function rescoreOffer(offerId) {
  const offer = (await pool.query('SELECT id, title, description, match_criteria FROM announcements WHERE id = $1', [offerId])).rows[0];
  if (!offer) return;
  const rows = (await pool.query('SELECT id, cv_text, education_level, experience_years FROM job_applications WHERE announcement_id = $1 AND text_extracted', [offerId])).rows;
  for (const row of rows) {
    let text = '';
    try { text = row.cv_text ? decryptCv(row.cv_text).toString('utf8') : ''; } catch { text = ''; }
    const match = matchColumns(offer, text, row.education_level, row.experience_years);
    await pool.query('UPDATE job_applications SET match_score = $2, match_details = $3 WHERE id = $1', [row.id, match.score, match.details]);
  }
}

// Candidatures reçues avant le tri automatique : texte lu et score calculé à l'ouverture de l'espace (10 à la fois).
async function scorePendingApplications(organizationId) {
  const rows = (await pool.query(
    `SELECT j.id, j.cv, j.education_level, j.experience_years, a.id AS offer_id, a.title, a.description, a.match_criteria
     FROM job_applications j JOIN announcements a ON a.id = j.announcement_id
     WHERE j.organization_id = $1 AND NOT j.text_extracted AND j.cv IS NOT NULL ORDER BY j.created_at DESC LIMIT 10`,
    [organizationId]
  )).rows;
  for (const row of rows) {
    let text = '';
    try { text = await cvTextOf(decryptCv(row.cv)); } catch { text = ''; }
    const match = matchColumns(row, text, row.education_level, row.experience_years);
    await pool.query('UPDATE job_applications SET cv_text = $2, text_extracted = TRUE, match_score = $3, match_details = $4 WHERE id = $1',
      [row.id, text ? encryptCv(Buffer.from(text, 'utf8')) : null, match.score, match.details]);
  }
}

// Offre ouverte aux candidatures sur le site : offre d'emploi en ligne, date limite non dépassée, entreprise partenaire active.
async function applicableOffer(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const result = await pool.query(
    `SELECT a.id, a.title, a.description, a.match_criteria, a.organization_id, o.name AS organization
     FROM announcements a JOIN organizations o ON o.id = a.organization_id
     WHERE a.id = $1 AND a.category = 'Offre d’emploi' AND a.filled_at IS NULL
       AND (a.deadline IS NULL OR a.deadline >= ${TODAY_KINSHASA_SQL})
       AND o.applications_enabled AND o.account_status = 'active'`,
    [id]
  );
  return result.rows[0] || null;
}

// Adresse du recruteur principal de l'entreprise (avis de nouvelle candidature).
async function organizationContact(organizationId) {
  const result = await pool.query(
    `SELECT email, COALESCE(data->>'contact', '') AS contact FROM users
     WHERE organization_id = $1 AND role = 'recruteur' AND account_status = 'active' AND email_verified_at IS NOT NULL
     ORDER BY (organization_role = 'owner') DESC, id LIMIT 1`,
    [organizationId]
  );
  return result.rows[0] || null;
}

async function notifyNewApplication(offer, applicantName, recommended) {
  const recipient = await organizationContact(offer.organization_id);
  if (!recipient) return;
  await sendTransactionalEmail({
    to: recipient.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `${recommended ? 'Candidat recommandé' : 'Nouvelle candidature'} : ${offer.title}`.slice(0, 180),
    text: [
      `Bonjour${recipient.contact ? ` ${recipient.contact}` : ''},`,
      '',
      recommended
        ? `Carrières RDC vous recommande ${applicantName} pour votre offre « ${offer.title} ».`
        : `${applicantName} a postulé à votre offre « ${offer.title} » sur Carrières RDC.`,
      '',
      'Consultez la candidature et le CV dans votre espace recruteur :',
      `${frontendUrl}/espace-recruteur#candidatures`,
      `(connectez-vous avec l’adresse ${recipient.email})`,
      '',
      'L’équipe Carrières RDC',
    ].join('\n'),
  }).catch((error) => console.error('Avis de candidature non envoyé :', error.message));
}

// Limite par adresse IP (en mémoire) : 6 candidatures par heure, contre les envois automatiques.
const applicationHits = new Map();
function tooManyApplications(request) {
  const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const recent = (applicationHits.get(ip) || []).filter((at) => now - at < 60 * 60 * 1000);
  if (recent.length >= 6) return true;
  recent.push(now);
  applicationHits.set(ip, recent);
  if (applicationHits.size > 20000) applicationHits.clear();
  return false;
}

// Candidature d'un visiteur, sans compte.
app.post('/api/announcements/:id/applications', safe(async (request, response) => {
  if (clean(request.body.website)) return response.status(201).json({ ok: true }); // champ piège rempli par les robots
  const offer = await applicableOffer(request.params.id);
  if (!offer) return response.status(404).json({ error: 'Cette offre n’accepte pas de candidature sur le site (ou elle est clôturée).' });
  const { values, error } = readApplicant(request.body);
  if (error) return response.status(400).json({ error });
  if (!values.email) return response.status(400).json({ error: 'Indiquez votre adresse e-mail.' });
  if (!values.phone) return response.status(400).json({ error: 'Indiquez votre numéro de téléphone.' });
  if (values.education === null) return response.status(400).json({ error: 'Indiquez votre niveau d’études.' });
  if (values.experience === null) return response.status(400).json({ error: 'Indiquez vos années d’expérience.' });
  const { cv, error: cvError } = readCv(request.body.cv, true);
  if (cvError) return response.status(400).json({ error: cvError });
  const message = clean(request.body.message).slice(0, 2000);
  if (tooManyApplications(request)) return response.status(429).json({ error: 'Trop de candidatures envoyées depuis cette connexion. Réessayez dans une heure.' });
  const text = await cvTextOf(cv.buffer);
  const match = matchColumns(offer, text, values.education, values.experience);
  const created = await pool.query(
    `INSERT INTO job_applications (announcement_id, organization_id, source, full_name, email, phone, message, cv_name, cv_size, cv,
       cv_text, text_extracted, education_level, experience_years, match_score, match_details)
     VALUES ($1, $2, 'candidat', $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, $12, $13, $14)
     ON CONFLICT DO NOTHING RETURNING id`,
    [offer.id, offer.organization_id, values.fullName, values.email, values.phone, message, cv.name, cv.buffer.length, encryptCv(cv.buffer),
      text ? encryptCv(Buffer.from(text, 'utf8')) : null, values.education, values.experience, match.score, match.details]
  );
  if (!created.rows[0]) return response.status(409).json({ error: 'Vous avez déjà postulé à cette offre avec cette adresse e-mail.' });
  // Compté comme un clic « Postuler » (canal « Candidature sur Carrières RDC ») dans les statistiques et le bilan.
  bumpCounter(String(offer.id), 'applies', 1);
  pendingEvents.push({ id: String(offer.id), kind: 'apply', source: EVENT_SOURCES.includes(request.query.source) ? request.query.source : 'site', channel: 'site', at: new Date().toISOString() });
  response.status(201).json({ ok: true });
  void notifyNewApplication(offer, values.fullName, false);
  sendTransactionalEmail({
    to: values.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Candidature envoyée : ${offer.title}`.slice(0, 180),
    text: `Bonjour ${values.fullName},\n\nVotre candidature au poste « ${offer.title} » a bien été transmise à ${offer.organization}. C’est l’entreprise qui étudie les candidatures et qui contacte les candidats retenus.\n\nCarrières RDC ne vous demandera jamais d’argent pour un recrutement.\n\nBonne chance !\nL’équipe Carrières RDC\n${frontendUrl}`,
  }).catch((mailError) => console.error('Confirmation de candidature non envoyée :', mailError.message));
}));

const RECRUITER_APPLICATION_COLUMNS = `j.id, j.announcement_id, a.title AS offer_title, j.source, j.full_name, j.email, j.phone, j.message,
  j.recommendation, j.cv_name, j.cv_size, (j.cv IS NOT NULL) AS has_cv, j.status, j.recruiter_note, j.seen_at, j.updated_at, j.created_at,
  j.education_level, j.experience_years, j.match_score, j.match_details, j.text_extracted,
  (SELECT m.kind FROM application_messages m WHERE m.application_id = j.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_kind,
  (SELECT MAX(m.created_at) FROM application_messages m WHERE m.application_id = j.id) AS last_message_at`;

// Espace recruteur : candidatures reçues (toutes ses offres, ou une seule avec ?offer=12).
app.get('/api/recruiter/applications', requireRecruiter, safe(async (request, response) => {
  const offerId = /^\d+$/.test(String(request.query.offer || '')) ? String(request.query.offer) : null;
  await scorePendingApplications(request.user.organization_id);
  const result = await pool.query(
    `SELECT ${RECRUITER_APPLICATION_COLUMNS}
     FROM job_applications j JOIN announcements a ON a.id = j.announcement_id
     WHERE j.organization_id = $1 ${offerId ? 'AND j.announcement_id = $2' : ''}
     ORDER BY j.created_at DESC LIMIT 1000`,
    offerId ? [request.user.organization_id, offerId] : [request.user.organization_id]
  );
  response.json(result.rows);
}));

// CV d'une candidature, réservé à l'entreprise destinataire. La candidature est marquée comme vue.
app.get('/api/recruiter/applications/:id/cv', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Candidature introuvable.' });
  const result = await pool.query(
    'UPDATE job_applications SET seen_at = COALESCE(seen_at, NOW()) WHERE id = $1 AND organization_id = $2 RETURNING cv, cv_name',
    [request.params.id, request.user.organization_id]
  );
  const row = result.rows[0];
  if (!row?.cv) return response.status(404).json({ error: 'CV introuvable.' });
  let pdf;
  try {
    pdf = decryptCv(row.cv);
  } catch {
    return response.status(500).json({ error: 'Ce CV ne peut pas être ouvert. Contactez Carrières RDC.' });
  }
  response.set('Content-Type', 'application/pdf');
  response.set('Cache-Control', 'private, no-store');
  response.set('Content-Disposition', `attachment; filename="${encodeURIComponent(row.cv_name || 'CV.pdf')}"`);
  response.send(pdf);
}));

// Statut, note interne ou « vue » d'une candidature.
app.patch('/api/recruiter/applications/:id', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Candidature introuvable.' });
  const status = request.body.status === undefined ? null : clean(request.body.status);
  if (status !== null && !APPLICATION_STATUSES.includes(status)) return response.status(400).json({ error: 'Statut invalide.' });
  const note = typeof request.body.note === 'string' ? request.body.note.trim().slice(0, 2000) : null;
  const result = await pool.query(
    `UPDATE job_applications j SET status = COALESCE($3, j.status), recruiter_note = COALESCE($4, j.recruiter_note),
            seen_at = COALESCE(j.seen_at, NOW()), updated_at = CASE WHEN $3::text IS NULL AND $4::text IS NULL THEN j.updated_at ELSE NOW() END
     FROM announcements a
     WHERE j.id = $1 AND j.organization_id = $2 AND a.id = j.announcement_id
     RETURNING ${RECRUITER_APPLICATION_COLUMNS}`,
    [request.params.id, request.user.organization_id, status, note]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Candidature introuvable.' });
  response.json(result.rows[0]);
}));

// Message au candidat (modèle relu par le recruteur) : envoyé par e-mail, la réponse du candidat va au recruteur.
// Le statut de la candidature suit le type de message.
const MESSAGE_STATUS = { preselection: 'preselectionnee', entretien: 'entretien', retenue: 'retenue', refus: 'non_retenue', autre: null };
const MESSAGES_PER_APPLICATION = 10;
const MESSAGES_PER_DAY = 100;
app.post('/api/recruiter/applications/:id/message', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Candidature introuvable.' });
  const kind = clean(request.body?.kind);
  if (!Object.hasOwn(MESSAGE_STATUS, kind)) return response.status(400).json({ error: 'Type de message invalide.' });
  const subject = clean(request.body?.subject).replace(/\s+/g, ' ').slice(0, 160);
  const text = typeof request.body?.text === 'string' ? request.body.text.replace(/\r\n/g, '\n').trim() : '';
  if (subject.length < 3) return response.status(400).json({ error: 'Indiquez l’objet du message.' });
  if (text.length < 20) return response.status(400).json({ error: 'Le message est trop court.' });
  if (text.length > 4000) return response.status(400).json({ error: 'Le message est trop long (4 000 caractères au maximum).' });
  const application = (await pool.query(
    `SELECT j.id, j.email, o.name AS organization,
            (SELECT COUNT(*) FROM application_messages m WHERE m.application_id = j.id)::int AS sent,
            (SELECT COUNT(*) FROM application_messages m WHERE m.organization_id = j.organization_id AND m.created_at > NOW() - INTERVAL '24 hours')::int AS sent_today
     FROM job_applications j JOIN organizations o ON o.id = j.organization_id
     WHERE j.id = $1 AND j.organization_id = $2`,
    [request.params.id, request.user.organization_id]
  )).rows[0];
  if (!application) return response.status(404).json({ error: 'Candidature introuvable.' });
  if (!application.email) return response.status(400).json({ error: 'Ce candidat n’a pas d’adresse e-mail : contactez-le par téléphone ou WhatsApp.' });
  if (application.sent >= MESSAGES_PER_APPLICATION) return response.status(429).json({ error: 'Limite de messages atteinte pour ce candidat. Écrivez-lui directement par e-mail.' });
  if (application.sent_today >= MESSAGES_PER_DAY) return response.status(429).json({ error: 'Limite de messages atteinte pour aujourd’hui. Réessayez demain.' });
  try {
    await sendTransactionalEmail({
      to: application.email,
      replyTo: request.user.email,
      subject,
      text: `${text}\n\n—\nMessage de ${application.organization}, envoyé par Carrières RDC. Répondez à cet e-mail pour écrire à l’entreprise.\nNe payez jamais pour obtenir un emploi ou un entretien. En cas de demande d’argent, prévenez-nous : ${frontendUrl}/#contact`,
    });
  } catch (mailError) {
    console.error('Message au candidat non envoyé :', mailError.message);
    return response.status(502).json({ error: 'Le message n’est pas parti. Réessayez dans un instant.' });
  }
  await pool.query('INSERT INTO application_messages (application_id, organization_id, kind) VALUES ($1, $2, $3)', [application.id, request.user.organization_id, kind]);
  const result = await pool.query(
    `UPDATE job_applications j SET status = COALESCE($3, j.status), seen_at = COALESCE(j.seen_at, NOW()), updated_at = NOW()
     FROM announcements a WHERE j.id = $1 AND j.organization_id = $2 AND a.id = j.announcement_id
     RETURNING ${RECRUITER_APPLICATION_COLUMNS}`,
    [application.id, request.user.organization_id, MESSAGE_STATUS[kind]]
  );
  response.json(result.rows[0]);
}));

// Critères de tri d'une offre : ceux enregistrés par le recruteur, sinon ceux proposés d'après le texte de l'offre.
app.get('/api/recruiter/offers/:id/criteria', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  const offer = (await pool.query('SELECT id, title, description, match_criteria FROM announcements WHERE id = $1 AND organization_id = $2', [request.params.id, request.user.organization_id])).rows[0];
  if (!offer) return response.status(404).json({ error: 'Offre introuvable.' });
  response.json({ criteria: offerCriteria(offer), custom: Array.isArray(offer.match_criteria) && offer.match_criteria.length > 0, education_levels: EDUCATION_LEVELS });
}));

// Le recruteur modifie ses critères (ou revient aux critères proposés avec { reset: true }) : les scores sont recalculés.
app.put('/api/recruiter/offers/:id/criteria', requireRecruiter, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Offre introuvable.' });
  let saved = null;
  if (!request.body?.reset) {
    const { criteria, error } = cleanCriteria(request.body?.criteria);
    if (error) return response.status(400).json({ error });
    saved = JSON.stringify(criteria);
  }
  const updated = await pool.query('UPDATE announcements SET match_criteria = $3 WHERE id = $1 AND organization_id = $2 RETURNING id, title, description, match_criteria',
    [request.params.id, request.user.organization_id, saved]);
  if (!updated.rows[0]) return response.status(404).json({ error: 'Offre introuvable.' });
  await rescoreOffer(updated.rows[0].id);
  response.json({ criteria: offerCriteria(updated.rows[0]), custom: saved !== null, education_levels: EDUCATION_LEVELS });
}));

// Administrateur : active ou coupe les candidatures sur le site pour une entreprise partenaire.
app.patch('/api/admin/recruiters/:id/applications', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  await pool.query('UPDATE organizations SET applications_enabled = $2 WHERE id = $1', [recruiter.id, Boolean(request.body?.enabled)]);
  response.json(await recruiterOrganization(recruiter.id));
  refreshPublicSite();
}));

// Administrateur : offres d'une entreprise et nombre de candidatures (chiffres seulement), avec la liste des
// candidats que Carrières RDC a recommandés et leur avancement. Jamais les candidatures reçues elles-mêmes.
app.get('/api/admin/recruiters/:id/applications', requireAdmin, safe(async (request, response) => {
  const recruiter = await recruiterOrganization(request.params.id);
  if (!recruiter) return response.status(404).json({ error: 'Recruteur introuvable.' });
  const [offers, recommended] = await Promise.all([
    pool.query(
      `SELECT a.id, a.title, to_char(a.deadline, 'YYYY-MM-DD') AS deadline,
              (a.filled_at IS NULL AND a.category = 'Offre d’emploi' AND (a.deadline IS NULL OR a.deadline >= ${TODAY_KINSHASA_SQL})) AS open,
              COUNT(j.id)::int AS applications, COUNT(j.id) FILTER (WHERE j.source = 'carrieres')::int AS recommended
       FROM announcements a LEFT JOIN job_applications j ON j.announcement_id = a.id
       WHERE a.organization_id = $1 GROUP BY a.id ORDER BY a.created_at DESC`,
      [recruiter.id]
    ),
    pool.query(
      `SELECT j.id, j.announcement_id, a.title AS offer_title, j.full_name, j.status, (j.seen_at IS NOT NULL) AS seen, j.created_at
       FROM job_applications j JOIN announcements a ON a.id = j.announcement_id
       WHERE j.organization_id = $1 AND j.source = 'carrieres' ORDER BY j.created_at DESC`,
      [recruiter.id]
    ),
  ]);
  response.json({ offers: offers.rows, recommended: recommended.rows });
}));

// Administrateur : recommande un candidat de son réseau pour une offre (avec son accord).
app.post('/api/admin/announcements/:id/recommendations', requireAdmin, safe(async (request, response) => {
  const offer = await applicableOffer(request.params.id);
  if (!offer) return response.status(404).json({ error: 'Offre introuvable, clôturée, ou candidatures sur le site non activées pour cette entreprise.' });
  const { values, error } = readApplicant(request.body);
  if (error) return response.status(400).json({ error });
  if (!values.email && !values.phone) return response.status(400).json({ error: 'Indiquez au moins un e-mail ou un téléphone du candidat.' });
  const recommendation = clean(request.body.recommendation).slice(0, 2000);
  if (recommendation.length < 20) return response.status(400).json({ error: 'Expliquez en quelques mots pourquoi vous recommandez ce candidat (20 caractères au moins).' });
  const { cv, error: cvError } = readCv(request.body.cv, true);
  if (cvError) return response.status(400).json({ error: cvError });
  const text = await cvTextOf(cv.buffer);
  const match = matchColumns(offer, text, values.education, values.experience);
  const created = await pool.query(
    `INSERT INTO job_applications (announcement_id, organization_id, source, full_name, email, phone, recommendation, cv_name, cv_size, cv,
       cv_text, text_extracted, education_level, experience_years, match_score, match_details)
     VALUES ($1, $2, 'carrieres', $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, $12, $13, $14)
     ON CONFLICT DO NOTHING RETURNING id, created_at`,
    [offer.id, offer.organization_id, values.fullName, values.email, values.phone, recommendation, cv.name, cv.buffer.length, encryptCv(cv.buffer),
      text ? encryptCv(Buffer.from(text, 'utf8')) : null, values.education, values.experience, match.score, match.details]
  );
  if (!created.rows[0]) return response.status(409).json({ error: 'Ce candidat (même e-mail) est déjà dans les candidatures de cette offre.' });
  response.status(201).json(created.rows[0]);
  void notifyNewApplication(offer, values.fullName, true);
}));

// Tâche du matin : les candidatures sont effacées 6 mois après leur envoi (CV compris).
async function purgeOldApplications() {
  const result = await pool.query(`DELETE FROM job_applications WHERE created_at < NOW() - INTERVAL '${APPLICATION_RETENTION_DAYS} days'`);
  return { applications_purged: result.rowCount || 0 };
}

// Administrateur : propositions en attente, puis celles traitées ces 30 derniers jours.
app.get('/api/admin/submissions', requireAdmin, safe(async (_request, response) => {
  const result = await pool.query(
    `${SUBMISSION_LIST_SQL} WHERE s.status = 'pending' OR s.decided_at > NOW() - INTERVAL '30 days'
     ORDER BY (s.status = 'pending') DESC, CASE WHEN s.status = 'pending' THEN s.created_at END ASC, s.decided_at DESC LIMIT 200`
  );
  response.json(result.rows.map(submissionRow));
}));

// Pièce jointe d'une proposition, pour la vérifier avant publication.
app.get('/api/admin/submissions/:id/media/:index', requireAdmin, safe(async (request, response) => {
  const { id, index } = request.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(index)) return response.status(404).end();
  const file = (await pool.query('SELECT media->$2::int AS file FROM offer_submissions WHERE id = $1', [id, index])).rows[0]?.file;
  const match = file && /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(file.dataUrl || '');
  if (!match) return response.status(404).end();
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'private, no-store');
  response.send(Buffer.from(match[2], 'base64'));
}));

// Publication par l'administrateur, après relecture (le formulaire peut avoir été corrigé).
// Sans nouveaux fichiers (keep_media), les pièces jointes du recruteur sont reprises.
app.post('/api/admin/submissions/:id/publish', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Proposition introuvable.' });
  const submission = (await pool.query('SELECT * FROM offer_submissions WHERE id = $1', [request.params.id])).rows[0];
  if (!submission) return response.status(404).json({ error: 'Proposition introuvable.' });
  if (submission.status !== 'pending') return response.status(409).json({ error: 'Cette proposition a déjà été traitée.' });
  const body = request.body.keep_media ? { ...request.body, media: submission.media } : request.body;
  const { values, error } = validateAnnouncementWithMedia(body);
  if (error) return response.status(400).json({ error });
  // Réservée d'abord (évite une double publication si l'on clique deux fois).
  const claimed = await pool.query("UPDATE offer_submissions SET status = 'publishing' WHERE id = $1 AND status = 'pending' RETURNING id", [submission.id]);
  if (!claimed.rows[0]) return response.status(409).json({ error: 'Cette proposition a déjà été traitée.' });
  let created;
  try {
    created = await pool.query(
      `INSERT INTO announcements (title, category, company, location, description, media, contract_type, deadline, apply_contact, source_url, salary, organization_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [...values.slice(0, 5), JSON.stringify(values[5]), ...values.slice(6), submission.organization_id]
    );
  } catch (insertError) {
    await pool.query("UPDATE offer_submissions SET status = 'pending' WHERE id = $1", [submission.id]);
    throw insertError;
  }
  const offerId = created.rows[0].id;
  await assignOfferSlug(offerId, values[0]);
  await pool.query("UPDATE offer_submissions SET status = 'published', announcement_id = $2, decided_at = NOW() WHERE id = $1", [submission.id, offerId]);
  response.status(201).json({ id: offerId });
  const title = values[0];
  notifySubmitter(submission, `Votre offre est publiée : ${title}`.slice(0, 180),
    `Bonjour,\n\nVotre offre « ${title} » a été vérifiée et publiée sur Carrières RDC :\n${frontendUrl}/offre/${(await pool.query('SELECT slug FROM announcements WHERE id = $1', [offerId])).rows[0]?.slug || offerId}\n\nPartagez ce lien sur vos réseaux pour toucher plus de candidats. Vous suivez ses consultations et les clics sur « Postuler » depuis votre espace :\n${frontendUrl}/espace-recruteur\n\nMerci de votre confiance,\nL'équipe Carrières RDC`
  ).catch((mailError) => console.error('E-mail au recruteur non envoyé :', mailError.message));
}));

app.post('/api/admin/submissions/:id/reject', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Proposition introuvable.' });
  const reason = clean(request.body.reason).slice(0, 1000);
  if (reason.length < 5) return response.status(400).json({ error: 'Indiquez le motif du refus (il est envoyé au recruteur).' });
  const result = await pool.query(
    "UPDATE offer_submissions SET status = 'rejected', reject_reason = $2, decided_at = NOW() WHERE id = $1 AND status = 'pending' RETURNING *",
    [request.params.id, reason]
  );
  const submission = result.rows[0];
  if (!submission) return response.status(409).json({ error: 'Proposition introuvable ou déjà traitée.' });
  response.json({ ok: true });
  notifySubmitter(submission, `Votre offre n'a pas été publiée : ${submission.data.title}`.slice(0, 180),
    `Bonjour,\n\nNous avons relu votre offre « ${submission.data.title} » et ne pouvons pas la publier en l'état :\n\n${reason}\n\nVous pouvez la corriger et nous la proposer de nouveau depuis votre espace :\n${frontendUrl}/espace-recruteur\n\nPour toute question, répondez simplement à cet e-mail.\nL'équipe Carrières RDC`
  ).catch((mailError) => console.error('E-mail au recruteur non envoyé :', mailError.message));
}));

/* ===== Pages entreprises ===== */

const COMPANY_SECTORS = ['Banque et finance', 'ONG et humanitaire', 'Mines et énergie', 'Télécoms et numérique', 'Santé', 'Éducation et formation',
  'Commerce et distribution', 'Industrie et BTP', 'Transport et logistique', 'Agriculture et agroalimentaire', 'Administration et institutions',
  'Hôtellerie et restauration', 'Conseil et services', 'Médias et communication', 'Autre'];
const LOGO_PATTERN = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

// Valide une fiche (recruteur ou administrateur). Renvoie { profile } ou { error }.
function validateCompanyProfile(body) {
  const description = clean(body.description).slice(0, 2000);
  const sector = clean(body.sector);
  const city = clean(body.city).slice(0, 80);
  const website = clean(body.website).slice(0, 200);
  if (description.length < 40) return { error: 'Présentez votre organisation en quelques phrases (au moins 40 caractères).' };
  if (!COMPANY_SECTORS.includes(sector)) return { error: 'Choisissez un secteur d’activité.' };
  if (website && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(website)) return { error: 'Le site web doit commencer par http:// ou https://.' };
  return { profile: { description, sector, city, website } };
}
function validateLogo(value) {
  if (value === undefined || value === null || value === '') return { logo: null };
  if (typeof value !== 'string' || value.length > 700_000 || !LOGO_PATTERN.test(value)) return { error: 'Logo invalide ou trop lourd (image JPG, PNG ou WEBP).' };
  return { logo: value };
}
const logoVersion = (logo) => (logo ? crypto.createHash('sha1').update(logo).digest('hex').slice(0, 10) : null);

// Entreprises visibles : fiche publiée, compte actif, au moins une offre en ligne.
const COMPANY_PUBLIC_SQL = `o.profile IS NOT NULL AND o.account_status = 'active'`;
const OPEN_OFFERS_SQL = `(SELECT COUNT(*)::int FROM announcements WHERE organization_id = o.id AND ${PUBLICLY_VISIBLE_SQL})`;

app.get('/api/companies', safe(async (_request, response) => {
  const result = await pool.query(
    `SELECT o.slug, o.name, o.profile->>'sector' AS sector, o.profile->>'city' AS city, (o.verified_at IS NOT NULL) AS verified,
            o.logo IS NOT NULL AS has_logo, o.logo, ${OPEN_OFFERS_SQL} AS open_offers
     FROM organizations o WHERE ${COMPANY_PUBLIC_SQL} AND ${OPEN_OFFERS_SQL} > 0
     ORDER BY ${OPEN_OFFERS_SQL} DESC, o.name`
  );
  response.json(result.rows.map(({ logo, ...row }) => ({ ...row, logo_version: logoVersion(logo) })));
}));

app.get('/api/companies/:slug', safe(async (request, response) => {
  const company = (await pool.query(
    `SELECT o.id, o.slug, o.name, o.profile, o.logo, (o.verified_at IS NOT NULL) AS verified, o.created_at,
            (SELECT COUNT(*)::int FROM announcements WHERE organization_id = o.id) AS total_offers,
            (SELECT MIN(created_at) FROM announcements WHERE organization_id = o.id) AS first_offer_at
     FROM organizations o WHERE o.slug = $1 AND ${COMPANY_PUBLIC_SQL}`,
    [clean(request.params.slug).toLowerCase()]
  )).rows[0];
  if (!company) return response.status(404).json({ error: 'Entreprise introuvable.' });
  const offers = await pool.query(
    `SELECT id, slug, title, category, company, location, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline, created_at,
            ${FEATURED_SQL} AS featured, TRUE AS verified
     FROM announcements WHERE organization_id = $1 AND ${PUBLICLY_VISIBLE_SQL} ORDER BY ${FEATURED_SQL} DESC, created_at DESC`,
    [company.id]
  );
  const { id: _id, logo, profile, verified, ...rest } = company;
  response.json({ ...rest, ...profile, verified, has_logo: Boolean(logo), logo_version: logoVersion(logo), offers: offers.rows.map((row) => ({ ...row, verified })) });
}));

app.get('/api/companies/:slug/logo', safe(async (request, response) => {
  const row = (await pool.query(`SELECT o.logo FROM organizations o WHERE o.slug = $1 AND ${COMPANY_PUBLIC_SQL}`, [clean(request.params.slug).toLowerCase()])).rows[0];
  const match = row?.logo && LOGO_PATTERN.exec(row.logo);
  if (!match) return response.status(404).end();
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'public, max-age=86400');
  response.send(Buffer.from(match[2], 'base64'));
}));

// Recruteur : sa fiche publiée et ses modifications en attente.
app.get('/api/recruiter/profile', requireRecruiter, safe(async (request, response) => {
  const o = (await pool.query(
    'SELECT slug, name, profile, logo, profile_updated_at, profile_draft, profile_draft_logo, profile_draft_at FROM organizations WHERE id = $1',
    [request.user.organization_id]
  )).rows[0];
  if (!o) return response.status(404).json({ error: 'Organisation introuvable.' });
  response.json({
    slug: o.slug, name: o.name, sectors: COMPANY_SECTORS,
    published: o.profile ? { ...o.profile, logo: o.logo, updated_at: o.profile_updated_at } : null,
    draft: o.profile_draft ? { ...o.profile_draft, logo: o.profile_draft_logo ?? null, submitted_at: o.profile_draft_at } : null,
  });
}));

// Le recruteur propose sa fiche (ou une modification) : publiée seulement après validation de l'administrateur.
app.put('/api/recruiter/profile', requireRecruiter, safe(async (request, response) => {
  const { profile, error } = validateCompanyProfile(request.body);
  if (error) return response.status(400).json({ error });
  const current = (await pool.query('SELECT name, logo, profile_draft, profile_draft_logo FROM organizations WHERE id = $1', [request.user.organization_id])).rows[0];
  // Logo : nouveau fichier, retrait (remove_logo) ou logo actuel conservé (celui déjà envoyé s'il est en attente).
  let logo = current.profile_draft ? current.profile_draft_logo : current.logo;
  if (request.body.remove_logo) logo = null;
  else if (request.body.logo) {
    const checked = validateLogo(request.body.logo);
    if (checked.error) return response.status(400).json({ error: checked.error });
    logo = checked.logo;
  }
  await pool.query(
    'UPDATE organizations SET profile_draft = $2, profile_draft_logo = $3, profile_draft_at = NOW(), profile_draft_email = $4 WHERE id = $1',
    [request.user.organization_id, JSON.stringify(profile), logo, request.user.email]
  );
  response.json({ ok: true });
  sendTransactionalEmail({
    to: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    replyTo: request.user.email,
    subject: `Page entreprise à valider : ${current.name}`.slice(0, 180),
    text: `${current.name} (${request.user.email}) a préparé sa page entreprise.\n\nSecteur : ${profile.sector}${profile.city ? `\nVille : ${profile.city}` : ''}${profile.website ? `\nSite : ${profile.website}` : ''}\n\n${profile.description}\n\nElle n'est pas publiée : vérifiez-la depuis ${frontendUrl}/admin#a-valider`,
  }).catch((mailError) => console.error('Alerte e-mail non envoyée :', mailError.message));
}));

// Administrateur : fiches en attente de validation.
app.get('/api/admin/profiles', requireAdmin, safe(async (_request, response) => {
  const result = await pool.query(
    `SELECT o.id, o.slug, o.name, (o.verified_at IS NOT NULL) AS verified, o.profile AS published, o.profile_draft AS draft,
            o.profile_draft_at AS submitted_at, o.profile_draft_email AS submitter_email,
            (o.profile_draft_logo IS NOT NULL) AS draft_has_logo, (o.profile_draft_logo IS DISTINCT FROM o.logo) AS logo_changed
     FROM organizations o WHERE o.profile_draft IS NOT NULL ORDER BY o.profile_draft_at`
  );
  response.json(result.rows);
}));

app.get('/api/admin/profiles/:id/logo', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).end();
  const column = request.query.draft === '1' ? 'profile_draft_logo' : 'logo';
  const row = (await pool.query(`SELECT ${column} AS logo FROM organizations WHERE id = $1`, [request.params.id])).rows[0];
  const match = row?.logo && LOGO_PATTERN.exec(row.logo);
  if (!match) return response.status(404).end();
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'private, no-store');
  response.send(Buffer.from(match[2], 'base64'));
}));

app.post('/api/admin/profiles/:id/approve', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Organisation introuvable.' });
  const result = await pool.query(
    `UPDATE organizations SET profile = profile_draft, logo = profile_draft_logo, profile_updated_at = NOW(),
            profile_draft = NULL, profile_draft_logo = NULL, profile_draft_at = NULL
     WHERE id = $1 AND profile_draft IS NOT NULL RETURNING slug, name, profile_draft_email AS email`,
    [request.params.id]
  );
  const org = result.rows[0];
  if (!org) return response.status(409).json({ error: 'Aucune fiche en attente pour cette organisation.' });
  response.json({ ok: true, slug: org.slug });
  if (org.email) sendTransactionalEmail({
    to: org.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Votre page entreprise est en ligne : ${org.name}`.slice(0, 180),
    text: `Bonjour,\n\nLa page de ${org.name} est en ligne sur Carrières RDC :\n${frontendUrl}/entreprises/${org.slug}\n\nElle présente votre organisation et toutes vos offres en cours. Partagez ce lien : c'est votre vitrine auprès des candidats.\n\nL'équipe Carrières RDC`,
  }).catch((mailError) => console.error('E-mail au recruteur non envoyé :', mailError.message));
}));

app.post('/api/admin/profiles/:id/reject', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Organisation introuvable.' });
  const reason = clean(request.body.reason).slice(0, 1000);
  if (reason.length < 5) return response.status(400).json({ error: 'Indiquez le motif du refus (il est envoyé au recruteur).' });
  const result = await pool.query(
    `UPDATE organizations SET profile_draft = NULL, profile_draft_logo = NULL, profile_draft_at = NULL
     WHERE id = $1 AND profile_draft IS NOT NULL RETURNING name, profile_draft_email AS email`,
    [request.params.id]
  );
  const org = result.rows[0];
  if (!org) return response.status(409).json({ error: 'Aucune fiche en attente pour cette organisation.' });
  response.json({ ok: true });
  if (org.email) sendTransactionalEmail({
    to: org.email,
    replyTo: process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: `Votre page entreprise n'a pas été publiée : ${org.name}`.slice(0, 180),
    text: `Bonjour,\n\nNous avons relu la page de ${org.name} et ne pouvons pas la publier en l'état :\n\n${reason}\n\nVous pouvez la corriger depuis votre espace : ${frontendUrl}/espace-recruteur\n\nL'équipe Carrières RDC`,
  }).catch((mailError) => console.error('E-mail au recruteur non envoyé :', mailError.message));
}));

// Administrateur : fiche remplie ou corrigée directement (publiée tout de suite), ou page retirée.
app.put('/api/admin/recruiters/:id/profile', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Organisation introuvable.' });
  if (request.body.unpublish) {
    await pool.query('UPDATE organizations SET profile = NULL WHERE id = $1', [request.params.id]);
    return response.json({ ok: true, published: false });
  }
  const { profile, error } = validateCompanyProfile(request.body);
  if (error) return response.status(400).json({ error });
  const current = (await pool.query('SELECT logo FROM organizations WHERE id = $1', [request.params.id])).rows[0];
  if (!current) return response.status(404).json({ error: 'Organisation introuvable.' });
  let logo = current.logo;
  if (request.body.remove_logo) logo = null;
  else if (request.body.logo) {
    const checked = validateLogo(request.body.logo);
    if (checked.error) return response.status(400).json({ error: checked.error });
    logo = checked.logo;
  }
  const result = await pool.query(
    'UPDATE organizations SET profile = $2, logo = $3, profile_updated_at = NOW() WHERE id = $1 RETURNING slug',
    [request.params.id, JSON.stringify(profile), logo]
  );
  response.json({ ok: true, published: true, slug: result.rows[0].slug });
}));

// Administrateur : fiche actuelle d'une organisation (pour la modifier).
app.get('/api/admin/recruiters/:id/profile', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Organisation introuvable.' });
  const o = (await pool.query('SELECT slug, name, profile, logo FROM organizations WHERE id = $1', [request.params.id])).rows[0];
  if (!o) return response.status(404).json({ error: 'Organisation introuvable.' });
  response.json({ slug: o.slug, name: o.name, sectors: COMPANY_SECTORS, published: o.profile ? { ...o.profile, logo: o.logo } : null });
}));

app.delete('/api/announcements/:id', requireAdmin, safe(async (request, response) => {
  // Identifiant invalide : réponse 404 au lieu d'une erreur de base de données (qui arrêtait le serveur).
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Publication introuvable.' });
  // Vues encore en mémoire écrites d'abord : l'archive des statistiques reçoit les chiffres à jour.
  await flushCounters().catch(() => {});
  await pool.query('DELETE FROM announcements WHERE id = $1', [request.params.id]);
  response.status(204).end();
}));

app.post('/api/messages', async (request, response) => {
  const values = [clean(request.body.name), clean(request.body.email), clean(request.body.subject), clean(request.body.message)];
  if (!values.every(Boolean) || !values[1].includes('@')) return response.status(400).json({ error: 'Veuillez remplir correctement tous les champs.' });
  const result = await pool.query('INSERT INTO messages (name, email, subject, message) VALUES ($1, $2, $3, $4) RETURNING id, created_at', values);
  response.status(201).json(result.rows[0]);

  // Alerte e-mail à l'administrateur (sans bloquer la réponse au visiteur). « Répondre » écrit directement au visiteur.
  const alertTo = process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL;
  const [name, email, subject, message] = values;
  sendTransactionalEmail({
    to: alertTo,
    replyTo: email,
    subject: `Nouveau message Carrières RDC : ${subject}`.slice(0, 180),
    text: `Nouveau message reçu via le formulaire de contact du site.\n\nDe : ${name} <${email}>\nSujet : ${subject}\n\n${message}\n\n—\nRépondez directement à cet e-mail pour écrire à ${name}.\nTous les messages : ${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '')}/admin`,
  }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
});

// ============ SONDAGES (ex. besoins en formation de la communauté) ============
// Questions par défaut sur le site (site/app/lib/survey-formations.ts) ; l'administrateur peut les modifier :
// la version enregistrée ici remplace alors celle par défaut. Réponses : contrôle générique (identifiants courts,
// textes et listes de taille limitée). Anti-abus : champ piège, robots ignorés, 3 réponses par heure et par adresse IP.
const SURVEYS = new Set(['formations-2026']);
const recentSurveyAnswers = new Map();

// Nettoie la définition envoyée par l'éditeur de l'administration (null si elle est inutilisable).
function cleanSurveyDefinition(input) {
  if (!input || typeof input !== 'object') return null;
  const text = (value, max) => clean(value).slice(0, max);
  const seen = new Set();
  const questions = (Array.isArray(input.questions) ? input.questions : []).slice(0, 40).map((question) => {
    const type = ['single', 'multi', 'text'].includes(question?.type) ? question.type : 'single';
    const id = text(question?.id, 40).toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(id) || seen.has(id)) return null;
    seen.add(id);
    const label = text(question?.label, 300);
    if (!label) return null;
    const options = type === 'text' ? [] : [...new Set((Array.isArray(question.options) ? question.options : []).map((option) => text(option, 160)).filter(Boolean))].slice(0, 25);
    if (type !== 'text' && options.length < 2) return null;
    const max = type === 'multi' && Number.isInteger(question.max) && question.max > 0 ? Math.min(question.max, 25) : undefined;
    return {
      id, part: text(question.part, 80) || 'Questions', label, type,
      ...(options.length ? { options } : {}),
      ...(max ? { max } : {}),
      ...(type !== 'text' && question.other ? { other: true } : {}),
      ...(question.required ? { required: true } : {}),
      ...(text(question.placeholder, 120) ? { placeholder: text(question.placeholder, 120) } : {}),
      ...(text(question.hint, 200) ? { hint: text(question.hint, 200) } : {}),
    };
  }).filter(Boolean);
  if (!questions.length) return null;
  return { title: text(input.title, 160) || 'Sondage', intro: text(input.intro, 1200), questions };
}

// Sondage tel que le voit le public : version de l'administrateur, ou { custom: false } pour garder les questions par défaut.
app.get('/api/surveys/:survey', safe(async (request, response) => {
  if (!SURVEYS.has(request.params.survey)) return response.status(404).json({ error: 'Sondage introuvable.' });
  const row = (await pool.query('SELECT definition, is_open, updated_at FROM survey_definitions WHERE id = $1', [request.params.survey])).rows[0];
  response.set('Cache-Control', 'no-store');
  response.json(row ? { custom: true, open: row.is_open, updated_at: row.updated_at, ...row.definition } : { custom: false, open: true });
}));

// Enregistrement depuis l'éditeur : définition complète (definition) et/ou ouverture (open). reset: true revient aux questions par défaut.
app.put('/api/admin/surveys/:survey', requireAdmin, safe(async (request, response) => {
  const survey = request.params.survey;
  if (!SURVEYS.has(survey)) return response.status(404).json({ error: 'Sondage introuvable.' });
  if (request.body?.reset) {
    await pool.query('DELETE FROM survey_definitions WHERE id = $1', [survey]);
    return response.json({ custom: false, open: true });
  }
  const current = (await pool.query('SELECT definition, is_open FROM survey_definitions WHERE id = $1', [survey])).rows[0];
  const definition = request.body?.definition !== undefined ? cleanSurveyDefinition(request.body.definition) : current?.definition || cleanSurveyDefinition(request.body?.fallback);
  if (!definition) return response.status(400).json({ error: 'Chaque question doit avoir un intitulé, et au moins deux choix si ce n’est pas une réponse libre.' });
  const open = typeof request.body?.open === 'boolean' ? request.body.open : current ? current.is_open : true;
  const row = (await pool.query(
    `INSERT INTO survey_definitions (id, definition, is_open, updated_at) VALUES ($1, $2, $3, NOW())
     ON CONFLICT (id) DO UPDATE SET definition = $2, is_open = $3, updated_at = NOW() RETURNING definition, is_open, updated_at`,
    [survey, JSON.stringify(definition), open]
  )).rows[0];
  response.json({ custom: true, open: row.is_open, updated_at: row.updated_at, ...row.definition });
}));

app.post('/api/surveys/:survey', safe(async (request, response) => {
  const survey = request.params.survey;
  if (!SURVEYS.has(survey)) return response.status(404).json({ error: 'Sondage introuvable.' });
  const state = (await pool.query('SELECT is_open FROM survey_definitions WHERE id = $1', [survey])).rows[0];
  if (state && !state.is_open) return response.status(403).json({ error: 'Ce sondage est terminé. Merci de votre intérêt !' });
  // Filtre plus étroit que BOT_PATTERN : le sondage est partagé sur WhatsApp et Facebook, dont les navigateurs intégrés ne doivent pas être écartés.
  if (/bot|crawl|spider|slurp|facebookexternalhit|curl|wget|python|headless/i.test(request.get('user-agent') || '') || clean(request.body?.website)) {
    return response.status(204).end();
  }
  const raw = request.body?.answers;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return response.status(400).json({ error: 'Réponses manquantes.' });
  const answers = {};
  for (const [key, value] of Object.entries(raw).slice(0, 40)) {
    if (!/^[a-z0-9_]{1,40}$/.test(key)) continue;
    if (Array.isArray(value)) {
      const items = value.map((item) => clean(item).slice(0, 160)).filter(Boolean).slice(0, 15);
      if (items.length) answers[key] = items;
    } else {
      const text = clean(value).slice(0, 300);
      if (text) answers[key] = text;
    }
  }
  if (Object.keys(answers).length < 3) return response.status(400).json({ error: 'Répondez au moins aux premières questions.' });
  const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const times = (recentSurveyAnswers.get(ip) || []).filter((time) => now - time < 3600_000);
  if (times.length >= 3) return response.status(429).json({ error: 'Vous avez déjà répondu plusieurs fois. Merci !' });
  times.push(now);
  recentSurveyAnswers.set(ip, times);
  if (recentSurveyAnswers.size > 20000) recentSurveyAnswers.clear();
  await pool.query('INSERT INTO survey_responses (survey, answers) VALUES ($1, $2)', [survey, JSON.stringify(answers)]);
  response.status(201).json({ ok: true });
}));

app.get('/api/admin/surveys/:survey', requireAdmin, safe(async (request, response) => {
  const result = await pool.query(
    'SELECT id, answers, created_at FROM survey_responses WHERE survey = $1 ORDER BY created_at DESC LIMIT 20000',
    [request.params.survey]
  );
  response.json(result.rows);
}));

app.delete('/api/admin/surveys/:survey/:id', requireAdmin, safe(async (request, response) => {
  await pool.query('DELETE FROM survey_responses WHERE survey = $1 AND id = $2', [request.params.survey, request.params.id]);
  response.status(204).end();
}));

// Test de l'alerte e-mail depuis le panneau admin : renvoie la cause exacte en cas d'échec.
app.post('/api/admin/test-email', requireAdmin, async (_request, response) => {
  const to = process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL;
  const { smtp, resend } = emailConfiguration();
  const methods = [smtp && `SMTP (${smtp.user})`, resend && 'Resend'].filter(Boolean).join(' puis ') || 'aucune';
  try {
    await sendTransactionalEmail({
      to,
      subject: 'Test de l’alerte e-mail — Carrières RDC',
      text: 'Ceci est un e-mail de test envoyé depuis le panneau d’administration. Si vous le recevez, les alertes des messages de contact fonctionnent.',
    });
    response.json({ ok: true, to, methods });
  } catch (error) {
    response.status(502).json({ error: `Envoi impossible vers ${to} (méthodes : ${methods}). Détail : ${error.message}` });
  }
});

// Essai d'un service d'alertes : un seul e-mail, vers la boîte de l'administrateur, sans repli sur un autre service.
async function testAlertService(response, { label, variables, kind, configuration, send }) {
  const to = process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL;
  if (!configuration) return response.status(409).json({ error: `${label} n’est pas configuré : ajoutez ${variables} dans Render.` });
  const text = `Ceci est un essai de l’envoi des alertes emploi par ${label}. Si vous le recevez, ${label} fonctionne. Répondez à cet e-mail pour vérifier que les réponses arrivent aussi.`;
  try {
    await send(configuration, {
      to,
      replyTo: process.env.CONTACT_REPLY_TO || process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
      subject: `Essai des alertes emploi par ${label} — Carrières RDC`,
      text,
      html: emailLayoutHtml(`<p>${text}</p>`, 'E-mail d’essai envoyé depuis l’administration.'),
    });
    await countEmail(kind);
    response.json({ ok: true, to, from: configuration.sender.email });
  } catch (error) {
    response.status(502).json({ error: `Envoi impossible depuis ${configuration.sender.email}. Détail : ${error.message}` });
  }
}
app.post('/api/admin/test-brevo', requireAdmin, (_request, response) => testAlertService(response, {
  label: 'Brevo', variables: 'BREVO_API_KEY et BREVO_FROM', kind: 'alerte-brevo', configuration: brevoConfiguration(), send: sendWithBrevo,
}));
app.post('/api/admin/test-mailjet', requireAdmin, (_request, response) => testAlertService(response, {
  label: 'Mailjet', variables: 'MAILJET_API_KEY et MAILJET_SECRET_KEY', kind: 'alerte-mailjet', configuration: mailjetConfiguration(), send: sendWithMailjet,
}));

app.get('/api/messages', requireAdmin, async (_request, response) => {
  const result = await pool.query('SELECT id, name, email, subject, message, created_at, reply, replied_at, read_at FROM messages ORDER BY created_at DESC');
  response.json(result.rows);
});

// Réponse à un message de contact : envoyée par e-mail à l'adresse du visiteur, puis enregistrée.
// Les réponses du visiteur arrivent dans la boîte de Carrières RDC (Reply-To).
app.post('/api/messages/:id/reply', requireAdmin, async (request, response) => {
  const reply = clean(request.body.reply);
  if (reply.length < 2) return response.status(400).json({ error: 'Écrivez votre réponse avant de l’envoyer.' });
  if (reply.length > 5000) return response.status(400).json({ error: 'La réponse est trop longue (5 000 caractères au maximum).' });
  const found = await pool.query('SELECT id, name, email, subject, message, created_at FROM messages WHERE id = $1', [request.params.id]);
  const original = found.rows[0];
  if (!original) return response.status(404).json({ error: 'Message introuvable (il a peut-être été supprimé).' });

  const siteUrl = (process.env.FRONTEND_URL || 'https://www.carrieresrdc.com').replace(/\/$/, '');
  const receivedOn = new Date(original.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Kinshasa' });
  const quoted = original.message.split('\n').map((line) => `> ${line}`).join('\n');
  try {
    await sendTransactionalEmail({
      to: original.email,
      replyTo: process.env.CONTACT_REPLY_TO || process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
      subject: `Re : ${original.subject}`.slice(0, 180),
      text: `${reply}\n\n—\nL’équipe Carrières RDC\n${siteUrl}\n\nVotre message du ${receivedOn} :\n${quoted}`,
    });
  } catch (error) {
    console.error('Réponse non envoyée :', error.message);
    return response.status(502).json({ error: `La réponse n’a pas pu être envoyée à ${original.email}. Détail : ${error.message}` });
  }
  const saved = await pool.query('UPDATE messages SET reply = $1, replied_at = NOW(), read_at = COALESCE(read_at, NOW()) WHERE id = $2 RETURNING id, reply, replied_at', [reply, original.id]);
  response.json(saved.rows[0]);
});

// Message ouvert dans le panneau admin : il n'est plus compté comme « non lu ».
app.patch('/api/messages/:id/read', requireAdmin, async (request, response) => {
  const result = await pool.query('UPDATE messages SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 RETURNING id, read_at', [request.params.id]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Message introuvable.' });
  response.json(result.rows[0]);
});

/* ----- Alertes emploi par e-mail ----- */
// Le visiteur choisit ses critères ; il confirme son adresse par un lien (double validation), puis reçoit au plus
// un e-mail par jour avec les nouvelles publications correspondantes. Chaque e-mail contient un lien de désabonnement.
const ALERT_CATEGORIES = ['', 'Offre d’emploi', 'Annonce', 'Appel d’offre'];
const ALERT_DETAIL_BASES = { 'Offre d’emploi': '/offre', Annonce: '/annonce', 'Appel d’offre': '/appel-offre' };
const ALERT_DAILY_LIMIT = Number(process.env.ALERTS_DAILY_LIMIT || 90); // offre gratuite Resend : 100 e-mails par jour
const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const foldText = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const alertSummary = (alert) =>
  [alert.category === 'Offre d’emploi' ? 'Offres d’emploi' : alert.category === 'Annonce' ? 'Annonces' : alert.category === 'Appel d’offre' ? 'Appels d’offres' : 'Toutes les publications',
    alert.city, alert.contract_type, alert.keywords ? `« ${alert.keywords} »` : ''].filter(Boolean).join(' · ');

app.post('/api/alerts', async (request, response) => {
  const email = clean(request.body.email).toLowerCase().slice(0, 160);
  const category = clean(request.body.category);
  const city = clean(request.body.city).slice(0, 60);
  const contractType = clean(request.body.contract_type);
  const keywords = clean(request.body.keywords).slice(0, 80);
  if (!EMAIL_PATTERN.test(email)) return response.status(400).json({ error: 'Adresse e-mail invalide.' });
  if (!ALERT_CATEGORIES.includes(category)) return response.status(400).json({ error: 'Catégorie invalide.' });
  if (contractType && !CONTRACT_TYPES.includes(contractType)) return response.status(400).json({ error: 'Type de contrat invalide.' });

  const existing = (await pool.query('SELECT id, created_at, confirmed_at FROM alert_subscriptions WHERE lower(email) = $1', [email])).rows[0];
  // Anti-abus : pas plus d’un e-mail de confirmation par adresse toutes les 2 minutes.
  if (existing && !existing.confirmed_at && Date.now() - new Date(existing.created_at).getTime() < 120_000) {
    return response.json({ ok: true, pending: true });
  }
  const token = crypto.randomBytes(24).toString('hex');
  // Toute modification des critères doit être reconfirmée par le propriétaire de l’adresse.
  await pool.query(
    `INSERT INTO alert_subscriptions (email, category, city, contract_type, keywords, token)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT ((lower(email))) DO UPDATE SET category = $2, city = $3, contract_type = $4, keywords = $5, token = $6,
       confirmed_at = NULL, created_at = NOW()`,
    [email, category, city, contractType, keywords, token]
  );
  try {
    await sendAlertConfirmation({ email, category, city, contract_type: contractType, keywords, token });
  } catch (error) {
    console.error('Confirmation d’alerte non envoyée :', error.message);
    // Rien n'est parti : un nouvel essai doit renvoyer l'e-mail tout de suite, sans attendre les 2 minutes.
    await pool.query("UPDATE alert_subscriptions SET created_at = NOW() - INTERVAL '3 minutes' WHERE token = $1", [token])
      .catch((failure) => console.error('Nouvel essai non débloqué :', failure.message));
    return response.status(502).json({ error: 'L’e-mail de confirmation n’a pas pu être envoyé. Réessayez dans quelques minutes.' });
  }
  response.json({ ok: true });
});

// E-mail de confirmation d’une alerte (inscription, ou rappel envoyé depuis l’administration). Le lien n’expire pas.
function sendAlertConfirmation(alert, reminder = false) {
  const link = `${frontendUrl}/alertes/confirmer?token=${alert.token}`;
  const intro = reminder
    ? 'Vous vous êtes inscrit(e) aux alertes de Carrières RDC, mais votre adresse n’est pas encore confirmée. Tant qu’elle ne l’est pas, vous ne recevez aucune offre.\n\nVotre alerte :'
    : 'Vous avez demandé à recevoir les nouvelles publications de Carrières RDC correspondant à :';
  return sendTransactionalEmail({
    to: alert.email,
    subject: `${reminder ? 'Rappel : confirmez' : 'Confirmez'} votre alerte emploi – Carrières RDC`,
    text: `Bonjour,\n\n${intro}\n${alertSummary(alert)}\n\nConfirmez votre adresse en ouvrant ce lien :\n${link}\n\nVous recevrez au plus un e-mail par jour, et vous pourrez vous désabonner en un clic.\nSi vous n’êtes pas à l’origine de cette demande, ignorez simplement cet e-mail.\n\n—\nL’équipe Carrières RDC\n${frontendUrl}`,
  });
}

app.post('/api/alerts/confirm', async (request, response) => {
  const token = clean(request.body.token);
  if (!/^[a-f0-9]{48}$/.test(token)) return response.status(400).json({ error: 'Lien de confirmation invalide.' });
  // last_sent_at = maintenant : le premier e-mail ne contiendra que les publications à venir.
  const result = await pool.query(
    `UPDATE alert_subscriptions SET confirmed_at = COALESCE(confirmed_at, NOW()), last_sent_at = COALESCE(last_sent_at, NOW())
     WHERE token = $1 RETURNING email, category, city, contract_type, keywords`,
    [token]
  );
  const alert = result.rows[0];
  if (!alert) return response.status(404).json({ error: 'Ce lien n’est plus valable. Créez une nouvelle alerte.' });
  response.json({ ok: true, email: alert.email, summary: alertSummary(alert) });
});

app.post('/api/alerts/unsubscribe', async (request, response) => {
  const token = clean(request.body.token);
  if (!/^[a-f0-9]{48}$/.test(token)) return response.status(400).json({ error: 'Lien de désabonnement invalide.' });
  await pool.query('DELETE FROM alert_subscriptions WHERE token = $1', [token]);
  response.json({ ok: true }); // même réponse si l’alerte était déjà supprimée
});

let lastAlertRun = null;
let alertRunInProgress = false;

// Services réservés aux alertes, dans l'ordre d'utilisation ; leur budget passe à 0 s'ils ne répondent plus.
function alertServices(today) {
  return [
    { name: 'brevo', label: 'Brevo', configuration: brevoConfiguration(), send: sendWithBrevo, limit: BREVO_DAILY_LIMIT },
    { name: 'mailjet', label: 'Mailjet', configuration: mailjetConfiguration(), send: sendWithMailjet, limit: MAILJET_DAILY_LIMIT },
  ].filter((service) => service.configuration)
    .map((service) => ({ ...service, budget: Math.max(0, service.limit - today[service.name]), refusals: 0 }));
}

// Essaie chaque service encore disponible. Lève l'erreur si un service ne répond pas (l'e-mail est peut-être parti).
async function sendWithAlertServices(services, message, run) {
  let refusal = null;
  for (const service of services) {
    if (service.budget <= 0) continue;
    try {
      await service.send(service.configuration, message);
    } catch (error) {
      // 400 : souvent une seule adresse refusée ; trois de suite, ou toute autre erreur : le service est mis de côté.
      service.refusals += 1;
      if (error.status !== 400 || service.refusals >= 3) service.budget = 0;
      run[`${service.name}_error`] = error.message;
      console.error(`E-mail refusé par ${service.label}, essai par le service suivant :`, error.message);
      if (!error.status) throw error; // sans réponse, l'e-mail est peut-être parti : pas de second envoi
      refusal = error;
      continue;
    }
    await countEmail(`alerte-${service.name}`);
    service.budget -= 1;
    service.refusals = 0;
    run[service.name] = (run[service.name] || 0) + 1;
    return { delivered: true, refusal: null };
  }
  return { delivered: false, refusal };
}

const ALERT_MAX_ITEMS = 15; // publications détaillées dans un e-mail
const ALERT_OTHER_ITEMS = 4; // places gardées aux appels d’offres et annonces quand il y a beaucoup d’offres d’emploi
const ALERT_REST_PAGES = [
  ['Offre d’emploi', '/offres', 'autre offre d’emploi', 'autres offres d’emploi'],
  ['Appel d’offre', '/appels-offres', 'autre appel d’offres', 'autres appels d’offres'],
  ['Annonce', '/annonces', 'autre annonce', 'autres annonces'],
];

// Choisit les publications détaillées dans l’e-mail : à la une, puis offres d’emploi, puis le reste.
// Celles qui ne tiennent pas sont comptées par catégorie, avec le lien de leur page.
function pickAlertOffers(matches) {
  const featured = matches.filter((offer) => offer.featured);
  const jobs = matches.filter((offer) => !offer.featured && offer.category === 'Offre d’emploi');
  const others = matches.filter((offer) => !offer.featured && offer.category !== 'Offre d’emploi');
  const room = Math.max(0, ALERT_MAX_ITEMS - featured.length);
  const otherCount = Math.min(others.length, Math.max(Math.min(ALERT_OTHER_ITEMS, room), room - jobs.length));
  const shown = [...featured, ...jobs.slice(0, room - otherCount), ...others.slice(0, otherCount)].slice(0, ALERT_MAX_ITEMS);
  const rest = ALERT_REST_PAGES.map(([category, path, one, many]) => {
    const count = matches.filter((offer) => offer.category === category && !shown.includes(offer)).length;
    return { path, count, label: `${count} ${count > 1 ? many : one}` };
  }).filter((group) => group.count > 0);
  return { shown, rest };
}

// Envoie à chaque abonné confirmé les nouvelles publications correspondant à ses critères (au plus 15 détaillées par e-mail).
// Les abonnés sans nouveauté ne reçoivent rien ; au-delà de la limite quotidienne, les envois reprennent le lendemain,
// en commençant par ceux qui attendent depuis le plus longtemps (leur e-mail regroupe alors plusieurs jours).
async function sendAlertDigests() {
  const run = { started_at: new Date().toISOString(), checked: 0, sent: 0, failed: 0, limited: false };
  const today = await emailsSentToday();
  let budget = alertBudget(today); // alertes possibles par Resend
  const services = alertServices(today);
  const subscribers = (await pool.query(
    'SELECT * FROM alert_subscriptions WHERE confirmed_at IS NOT NULL ORDER BY last_sent_at ASC NULLS FIRST LIMIT 2000'
  )).rows;
  for (const alert of subscribers) {
    if (budget <= 0 && services.every((service) => service.budget <= 0)) { run.limited = true; break; }
    run.checked += 1;
    const since = alert.last_sent_at || alert.confirmed_at;
    const offers = (await pool.query(
      `SELECT id, slug, title, category, company, location, description, contract_type, to_char(deadline, 'YYYY-MM-DD') AS deadline,
              ${FEATURED_SQL} AS featured
       FROM announcements
       WHERE created_at > $1 AND (deadline IS NULL OR deadline >= CURRENT_DATE)
         AND ($2 = '' OR category = $2) AND ($3 = '' OR location ILIKE '%' || $3 || '%') AND ($4 = '' OR contract_type = $4)
       ORDER BY ${FEATURED_SQL} DESC, created_at DESC LIMIT 200`,
      [since, alert.category, alert.city, alert.contract_type]
    )).rows;
    const words = foldText(alert.keywords).split(/[\s,;]+/).filter((word) => word.length >= 2);
    const matches = offers
      .filter((offer) => !words.length || words.some((word) => foldText(`${offer.title} ${offer.company} ${offer.description}`).includes(word)));
    if (!matches.length) continue;

    const unsubscribe = `${frontendUrl}/alertes/desabonner?token=${alert.token}`;
    const { shown, rest } = pickAlertOffers(matches);
    const lines = shown.map((offer) => {
      const deadline = offer.deadline ? ` — date limite : ${new Date(`${offer.deadline}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
      return `• ${offer.featured ? '⭐ À LA UNE — ' : ''}${offer.title}\n  ${offer.company}, ${offer.location}${deadline}\n  ${frontendUrl}${ALERT_DETAIL_BASES[offer.category] || '/offre'}/${offer.slug || offer.id}`;
    });
    const count = matches.length;
    const lead = rest.length ? `En voici ${shown.length}` : count > 1 ? 'Les voici' : 'La voici';
    const restText = rest.length ? `Et aussi sur le site :\n${rest.map((group) => `• ${group.label} : ${frontendUrl}${group.path}`).join('\n')}` : '';
    const restHtml = rest.length
      ? `<p style="margin:6px 0 4px;"><strong>Et aussi sur le site :</strong></p>${rest.map((group) => `<p style="margin:4px 0;"><a href="${escapeEmailHtml(`${frontendUrl}${group.path}`)}" style="color:#0b5cd5;">${escapeEmailHtml(group.label)} →</a></p>`).join('')}`
      : '';
    const site = frontendUrl.replace(/^https?:\/\//, '');
    const offersHtml = shown.map((offer) => {
      const url = `${frontendUrl}${ALERT_DETAIL_BASES[offer.category] || '/offre'}/${offer.slug || offer.id}`;
      const deadline = offer.deadline ? `Date limite : ${new Date(`${offer.deadline}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
      return `<tr><td style="padding:12px 14px;border:1px solid #e3e8f0;border-radius:10px;">`
        + (offer.featured ? '<div style="font-size:12px;font-weight:bold;color:#b8860b;">⭐ À LA UNE</div>' : '')
        + `<a href="${escapeEmailHtml(url)}" style="font-size:16px;font-weight:bold;color:#092d63;text-decoration:none;">${escapeEmailHtml(offer.title)}</a>`
        + `<div style="color:#4a5670;">${escapeEmailHtml(offer.company)}, ${escapeEmailHtml(offer.location)}</div>`
        + (deadline ? `<div style="color:#6b7890;font-size:13px;">${escapeEmailHtml(deadline)}</div>` : '')
        + `<div style="margin-top:6px;"><a href="${escapeEmailHtml(url)}" style="color:#0b5cd5;font-size:14px;">Voir l’offre →</a></div></td></tr><tr><td style="height:10px;"></td></tr>`;
    }).join('');
    const html = emailLayoutHtml(
      `<p>Bonjour Madame, Monsieur,</p><p>Nous espérons que vous allez bien.</p>`
      + `<p>Bonne nouvelle : ${count > 1 ? `<strong>${count} nouvelles publications</strong> correspondent` : '<strong>une nouvelle publication</strong> correspond'} à votre alerte (${escapeEmailHtml(alertSummary(alert))}). ${lead} :</p>`
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${offersHtml}</table>`
      + restHtml
      + '<p>Prenez le temps de bien lire chaque annonce et n’attendez pas la date limite pour postuler : les premières candidatures sont souvent les plus remarquées.</p>'
      + `<p style="text-align:center;margin:22px 0;"><a href="${escapeEmailHtml(`${frontendUrl}/offres`)}" style="display:inline-block;background:#f5b800;color:#092d63;font-weight:bold;padding:12px 22px;border-radius:24px;text-decoration:none;">Toutes les offres du moment</a></p>`
      + `<p>Nous vous souhaitons beaucoup de succès dans vos démarches.</p><p>Bien cordialement,<br>L’équipe Carrières RDC<br><a href="${escapeEmailHtml(frontendUrl)}" style="color:#0b5cd5;">${escapeEmailHtml(site)}</a></p>`,
      `Vous recevez cet e-mail car vous avez créé une alerte sur ${escapeEmailHtml(site)}.<br><a href="${escapeEmailHtml(unsubscribe)}" style="color:#6b7890;">Se désabonner</a>`,
    );
    try {
      const message = {
        kind: 'alerte',
        to: alert.email,
        replyTo: process.env.CONTACT_REPLY_TO || process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
        subject: `${count} nouvelle${count > 1 ? 's' : ''} publication${count > 1 ? 's' : ''} pour vous – Carrières RDC`,
        text: [
          'Bonjour Madame, Monsieur,',
          'Nous espérons que vous allez bien.',
          `Bonne nouvelle : ${count > 1 ? `${count} nouvelles publications correspondent` : 'une nouvelle publication correspond'} à votre alerte (${alertSummary(alert)}). ${lead} :`,
          lines.join('\n\n'),
          restText,
          'Prenez le temps de bien lire chaque annonce et n’attendez pas la date limite pour postuler : les premières candidatures sont souvent les plus remarquées.',
          `Toutes les offres du moment : ${frontendUrl}/offres`,
          'Nous vous souhaitons beaucoup de succès dans vos démarches.',
          `Bien cordialement,\nL’équipe Carrières RDC\n${frontendUrl.replace(/^https?:\/\//, '')}`,
          `—\nVous recevez cet e-mail car vous avez créé une alerte sur ${frontendUrl.replace(/^https?:\/\//, '')}.\nSe désabonner : ${unsubscribe}`,
        ].filter(Boolean).join('\n\n'),
        html,
        headers: { 'List-Unsubscribe': `<${unsubscribe}>` },
      };
      const { delivered, refusal } = await sendWithAlertServices(services, message, run);
      if (!delivered) {
        if (budget <= 0) throw refusal;
        await sendTransactionalEmail(message);
        budget -= 1;
      }
      await pool.query('UPDATE alert_subscriptions SET last_sent_at = NOW() WHERE id = $1', [alert.id]);
      run.sent += 1;
    } catch (error) {
      run.failed += 1;
      console.error(`Alerte non envoyée à ${alert.email} :`, error.message);
      if (error.quotaExceeded) { run.limited = true; break; } // quota du jour atteint : inutile d'essayer les suivants
    }
    await new Promise((resolve) => setTimeout(resolve, 600)); // limite de débit de Resend (2 envois par seconde)
  }
  run.finished_at = new Date().toISOString();
  return run;
}

// Déclenché chaque matin par la tâche planifiée du site (secret partagé) ou par l’administrateur.
// Répond tout de suite ; les envois continuent en arrière-plan.
app.post('/api/alerts/digest', (request, response, next) => {
  const secret = process.env.ALERTS_SECRET;
  if (secret && request.get('x-alerts-secret') === secret) return next();
  return requireAdmin(request, response, next);
}, (_request, response) => {
  if (alertRunInProgress) return response.status(202).json({ ok: true, already_running: true });
  if (reminderRunInProgress) return response.status(409).json({ error: 'Des rappels sont en cours d’envoi. Réessayez dans quelques minutes.' });
  alertRunInProgress = true;
  sendAlertDigests()
    .then(async (run) => ({ ...run, ...(await sendDueOfferReports().catch((error) => ({ reports_error: error.message }))) }))
    .then(async (run) => ({ ...run, ...(await sendExpiryReminders().catch((error) => ({ reminders_error: error.message }))) }))
    .then(async (run) => ({ ...run, ...(await purgeOldApplications().catch((error) => ({ purge_error: error.message }))) }))
    .then((run) => { lastAlertRun = run; console.log('Alertes envoyées :', JSON.stringify(run)); })
    .catch((error) => { lastAlertRun = { error: error.message, finished_at: new Date().toISOString() }; console.error('Envoi des alertes interrompu :', error); })
    .finally(() => { alertRunInProgress = false; });
  response.status(202).json({ ok: true, started: true });
});

/* ----- Rappel aux inscrits qui n'ont pas confirmé leur alerte ----- */
// Un seul rappel par adresse, lancé par l'administrateur, par lots, avec les envois que les alertes du matin ont laissés
// chez Brevo et Mailjet (jamais Resend, gardé pour les e-mails de service).
const REMINDER_BATCH = Number(process.env.REMINDER_BATCH || 100);
const REMINDER_FIRST_HOUR_UTC = 7; // 8 h à Kinshasa : les alertes partent à 7 h
let lastReminderRun = null;
let reminderRunInProgress = false;

// Domaine qui ressemble à une grande messagerie mal écrite (« gmail.comc », « icliud.com ») : écrire à ces adresses
// abîmerait la réputation des envois, ou arriverait chez un inconnu.
const MAIL_DOMAINS = ['gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'yahoo.com', 'yahoo.fr', 'ymail.com', 'hotmail.com', 'hotmail.fr', 'outlook.com', 'outlook.fr', 'live.com', 'live.fr', 'mail.com', 'email.com', 'gmx.com', 'gmx.fr', 'aol.com', 'msn.com', 'proton.me', 'protonmail.com'];
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function looksMistyped(email) {
  const domain = String(email).split('@').pop().toLowerCase();
  if (MAIL_DOMAINS.includes(domain)) return false;
  return /gmail|icloud|hotmail|outlook/.test(domain) || ['gmail.com', 'icloud.com', 'yahoo.com', 'hotmail.com', 'outlook.com'].some((known) => editDistance(domain, known) <= 2);
}

async function pendingReminders() {
  const rows = (await pool.query(
    `SELECT id, email, category, city, contract_type, keywords, token, created_at < NOW() - INTERVAL '2 days' AS due
     FROM alert_subscriptions WHERE confirmed_at IS NULL AND reminder_sent_at IS NULL ORDER BY created_at DESC`
  )).rows;
  const valid = rows.filter((row) => !looksMistyped(row.email));
  return { due: valid.filter((row) => row.due), recent: valid.filter((row) => !row.due).length, mistyped: rows.length - valid.length };
}

function reminderMessage(alert) {
  const link = `${frontendUrl}/alertes/confirmer?token=${alert.token}`;
  const remove = `${frontendUrl}/alertes/desabonner?token=${alert.token}`;
  const site = frontendUrl.replace(/^https?:\/\//, '');
  const summary = alertSummary(alert);
  const after = 'Vous recevrez ensuite les nouvelles offres qui correspondent à votre recherche, dans un seul e-mail par jour au maximum. Vous pourrez vous désabonner à tout moment.';
  const last = 'Si vous n’êtes plus intéressé(e), vous n’avez rien à faire : nous ne vous enverrons pas d’autre rappel.';
  const why = `Vous recevez cet e-mail car cette adresse a été inscrite aux alertes de ${site}. Ce n’était pas vous ?`;
  return {
    to: alert.email,
    replyTo: process.env.CONTACT_REPLY_TO || process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
    subject: 'Votre alerte emploi n’est pas encore active – Carrières RDC',
    text: [
      'Bonjour Madame, Monsieur,',
      'Vous avez créé une alerte emploi sur Carrières RDC, mais votre adresse n’est pas encore confirmée. Pour le moment, vous ne recevez donc aucune offre.',
      `Votre alerte : ${summary}`,
      `Un clic suffit pour l’activer :\n${link}`,
      after,
      last,
      `Bien cordialement,\nL’équipe Carrières RDC\n${site}`,
      `—\n${why} Supprimer mon adresse : ${remove}`,
    ].join('\n\n'),
    html: emailLayoutHtml(
      '<p>Bonjour Madame, Monsieur,</p>'
      + '<p>Vous avez créé une alerte emploi sur Carrières RDC, mais votre adresse n’est pas encore confirmée. <strong>Pour le moment, vous ne recevez donc aucune offre.</strong></p>'
      + `<p style="background:#eef2f8;border-radius:10px;padding:12px 14px;">Votre alerte : <strong>${escapeEmailHtml(summary)}</strong></p>`
      + '<p>Un clic suffit pour l’activer :</p>'
      + `<p style="text-align:center;margin:22px 0;"><a href="${escapeEmailHtml(link)}" style="display:inline-block;background:#f5b800;color:#092d63;font-weight:bold;padding:12px 22px;border-radius:24px;text-decoration:none;">Activer mon alerte</a></p>`
      + `<p>${after}</p><p>${last}</p>`
      + `<p>Bien cordialement,<br>L’équipe Carrières RDC<br><a href="${escapeEmailHtml(frontendUrl)}" style="color:#0b5cd5;">${escapeEmailHtml(site)}</a></p>`,
      `${escapeEmailHtml(why)} <a href="${escapeEmailHtml(remove)}" style="color:#6b7890;">Supprimer mon adresse</a>`,
    ),
    headers: { 'List-Unsubscribe': `<${remove}>` },
  };
}

async function sendAlertReminders() {
  const run = { started_at: new Date().toISOString(), sent: 0, failed: 0 };
  const services = alertServices(await emailsSentToday());
  const left = Math.max(0, REMINDER_BATCH - (await remindersSentToday()));
  for (const alert of (await pendingReminders()).due.slice(0, left)) {
    if (services.every((service) => service.budget <= 0)) { run.stopped = true; break; }
    // Noté avant l'envoi : jamais deux rappels à la même personne, même si le serveur s'arrête au milieu.
    const claimed = await pool.query(
      'UPDATE alert_subscriptions SET reminder_sent_at = NOW() WHERE id = $1 AND confirmed_at IS NULL AND reminder_sent_at IS NULL', [alert.id]
    );
    if (!claimed.rowCount) continue; // confirmé ou supprimé entre-temps
    try {
      const { delivered, refusal } = await sendWithAlertServices(services, reminderMessage(alert), run);
      if (delivered) {
        run.sent += 1;
      } else {
        run.failed += 1;
        // Service en panne ou quota atteint : la personne n'a rien reçu, elle reste dans la liste.
        if (refusal?.status !== 400) await pool.query('UPDATE alert_subscriptions SET reminder_sent_at = NULL WHERE id = $1', [alert.id]);
      }
    } catch (error) {
      run.failed += 1;
      console.error('Rappel d’alerte sans réponse du service :', error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  run.finished_at = new Date().toISOString();
  return run;
}

async function remindersSentToday() {
  return (await pool.query(`SELECT COUNT(*)::int AS sent FROM alert_subscriptions WHERE (reminder_sent_at AT TIME ZONE 'UTC')::date = ${EMAIL_DAY_SQL}`)).rows[0].sent;
}

app.post('/api/alerts/reminders', requireAdmin, async (_request, response) => {
  if (alertRunInProgress || reminderRunInProgress) return response.status(409).json({ error: 'Un envoi est déjà en cours. Réessayez dans quelques minutes.' });
  if (new Date().getUTCHours() < REMINDER_FIRST_HOUR_UTC) {
    return response.status(409).json({ error: 'Les rappels partent après les alertes du matin : réessayez à partir de 8 h (heure de Kinshasa).' });
  }
  reminderRunInProgress = true;
  sendAlertReminders()
    .then((run) => { lastReminderRun = run; console.log('Rappels envoyés :', JSON.stringify(run)); })
    .catch((error) => { lastReminderRun = { error: error.message, finished_at: new Date().toISOString() }; console.error('Envoi des rappels interrompu :', error); })
    .finally(() => { reminderRunInProgress = false; });
  response.status(202).json({ ok: true, started: true });
});

/* ----- Signalement des offres à Bing (IndexNow) ----- */
// Bing refuse (429) les envois venant des serveurs partagés de Cloudflare, où tourne le site : le site prépare la liste
// des offres qui ont changé (site/app/lib/indexnow.ts) et l'API la transmet. Même secret que la tâche du matin ;
// seules des adresses du site sont acceptées. La réponse donne le statut de chaque service essayé.
const INDEXNOW_ENDPOINTS = ['https://www.bing.com/indexnow', 'https://api.indexnow.org/indexnow'];
app.post('/api/indexnow', async (request, response) => {
  const secret = process.env.ALERTS_SECRET;
  if (!secret || request.get('x-alerts-secret') !== secret) return response.status(401).json({ error: 'Accès refusé.' });
  const { key, urlList } = request.body || {};
  const ownUrl = (url) => typeof url === 'string' && url.startsWith(`${frontendUrl}/`);
  if (!/^[a-f0-9]{32}$/.test(String(key)) || !Array.isArray(urlList) || !urlList.length || urlList.length > 10000 || !urlList.every(ownUrl)) {
    return response.status(400).json({ error: 'Liste d’adresses invalide.' });
  }
  const body = JSON.stringify({ host: new URL(frontendUrl).host, key, keyLocation: `${frontendUrl}/${key}.txt`, urlList });
  const tried = {};
  for (const endpoint of INDEXNOW_ENDPOINTS) {
    const status = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
      signal: AbortSignal.timeout(10000),
    }).then((sent) => sent.status, () => 0); // 0 : pas de réponse
    tried[new URL(endpoint).host] = status;
    if (status === 200 || status === 202) return response.json({ ok: true, tried });
  }
  response.status(502).json({ ok: false, tried });
});

app.get('/api/alerts/stats', requireAdmin, async (_request, response) => {
  const counts = (await pool.query(
    'SELECT COUNT(*) FILTER (WHERE confirmed_at IS NOT NULL)::int AS confirmed, COUNT(*) FILTER (WHERE confirmed_at IS NULL)::int AS pending FROM alert_subscriptions'
  )).rows[0];
  const today = await emailsSentToday();
  const [waiting, remindersToday] = await Promise.all([pendingReminders(), remindersSentToday()]);
  const servicesLeft = alertServices(today).reduce((total, service) => total + service.budget, 0);
  response.json({
    ...counts,
    reminders: {
      due: waiting.due.length,
      recent: waiting.recent,
      mistyped: waiting.mistyped,
      today: remindersToday,
      next_batch: Math.min(waiting.due.length, Math.max(0, REMINDER_BATCH - remindersToday), servicesLeft),
      running: reminderRunInProgress,
      last_run: lastReminderRun,
    },
    daily_limit: Math.min(ALERT_DAILY_LIMIT, EMAIL_DAILY_QUOTA - EMAIL_SERVICE_RESERVE) + (brevoConfiguration() ? BREVO_DAILY_LIMIT : 0) + (mailjetConfiguration() ? MAILJET_DAILY_LIMIT : 0),
    today: { ...today, quota: EMAIL_DAILY_QUOTA, alerts_left: alertBudget(today), brevo_quota: brevoConfiguration() ? BREVO_DAILY_LIMIT : 0, mailjet_quota: mailjetConfiguration() ? MAILJET_DAILY_LIMIT : 0 },
    running: alertRunInProgress,
    last_run: lastAlertRun,
  });
});

// Liste des abonnés aux alertes (administrateur uniquement). Le jeton de désabonnement n'est jamais renvoyé.
app.get('/api/alerts/subscribers', requireAdmin, async (_request, response) => {
  const result = await pool.query(
    `SELECT id, email, category, city, contract_type, keywords, confirmed_at, last_sent_at, created_at
     FROM alert_subscriptions ORDER BY confirmed_at IS NULL, created_at DESC LIMIT 5000`
  );
  response.json(result.rows);
});

// Rappel de confirmation à un abonné en attente (administrateur), au plus une fois toutes les 10 minutes par adresse.
const alertResendTimes = new Map();
app.post('/api/alerts/subscribers/:id/resend', requireAdmin, async (request, response) => {
  const alert = (await pool.query('SELECT * FROM alert_subscriptions WHERE id = $1', [request.params.id])).rows[0];
  if (!alert) return response.status(404).json({ error: 'Abonné introuvable.' });
  if (alert.confirmed_at) return response.status(409).json({ error: 'Cette adresse est déjà confirmée.' });
  if (Date.now() - (alertResendTimes.get(alert.id) || 0) < 600_000) {
    return response.status(429).json({ error: 'Confirmation déjà renvoyée à cette adresse il y a moins de 10 minutes.' });
  }
  try {
    await sendAlertConfirmation(alert, true);
  } catch (error) {
    console.error('Rappel de confirmation non envoyé :', error.message);
    return response.status(502).json({ error: 'L’e-mail n’a pas pu être envoyé. Réessayez dans quelques minutes.' });
  }
  alertResendTimes.set(alert.id, Date.now());
  await pool.query('UPDATE alert_subscriptions SET reminder_sent_at = NOW() WHERE id = $1', [alert.id]); // pas de rappel groupé en plus
  response.json({ ok: true, email: alert.email });
});

app.delete('/api/messages/:id', requireAdmin, async (request, response) => {
  await pool.query('DELETE FROM messages WHERE id = $1', [request.params.id]);
  response.status(204).end();
});

// ============ OFFRES PUBLIÉES PAR LES RECRUTEURS ============
app.post('/api/my/jobs', requireUser, async (request, response) => {
  if (request.user.role !== 'recruteur') return response.status(403).json({ error: 'Réservé aux comptes recruteurs.' });
  const title = clean(request.body.title);
  const location = clean(request.body.location);
  const description = clean(request.body.description);
  const media = cleanMedia(request.body.media || []);
  if (!title || !location || !media || (!description && media.length === 0)) return response.status(400).json({ error: 'Ajoutez une description ou un document à votre offre.' });
  const me = await pool.query('SELECT data FROM users WHERE id = $1', [request.user.id]);
  const company = clean(me.rows[0]?.data?.companyName) || 'Entreprise vérifiée';
  const result = await pool.query(
    "INSERT INTO announcements (title, category, company, location, description, media, owner_id, organization_id) VALUES ($1, 'Offre d’emploi', $2, $3, $4, $5, $6, $7) RETURNING *",
    [title, company, location, description, JSON.stringify(media), request.user.id, request.user.organization_id || null]
  );
  await assignOfferSlug(result.rows[0].id, title);
  response.status(201).json(result.rows[0]);
});

app.get('/api/my/jobs', requireUser, async (request, response) => {
  if (request.user.role !== 'recruteur') return response.status(403).json({ error: 'Réservé aux comptes recruteurs.' });
  const result = await pool.query(
    'SELECT id, slug, title, category, company, location, description, media, created_at FROM announcements WHERE owner_id = $1 OR organization_id = $2 ORDER BY created_at DESC',
    [request.user.id, request.user.organization_id || 0]
  );
  response.json(result.rows);
});

app.delete('/api/my/jobs/:id', requireUser, requireOrganizationOwner, async (request, response) => {
  await flushCounters().catch(() => {});
  const result = await pool.query(
    'DELETE FROM announcements WHERE id = $1 AND (owner_id = $2 OR organization_id = $3) RETURNING id',
    [request.params.id, request.user.id, request.user.organization_id || 0]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Offre introuvable.' });
  response.status(204).end();
});

// ============ CANDIDATURES (CANDIDATS) ============
app.post('/api/my/applications', requireUser, async (request, response) => {
  if (request.user.role !== 'candidat') return response.status(403).json({ error: 'Réservé aux comptes candidats.' });
  const announcementId = Number(request.body.announcementId);
  const coverLetter = clean(request.body.coverLetter);
  const cvDataUrl = typeof request.body.cvDataUrl === 'string' ? request.body.cvDataUrl : '';
  const cvName = clean(request.body.cvName).slice(0, 180);
  if (!announcementId) return response.status(400).json({ error: 'Offre invalide.' });
  if (cvDataUrl && (!cvDataUrl.startsWith('data:application/pdf;base64,') || cvDataUrl.length > 6 * 1024 * 1024)) {
    return response.status(400).json({ error: 'Le CV doit être un PDF de 4 Mo maximum.' });
  }
  const exists = await pool.query('SELECT id FROM announcements WHERE id = $1', [announcementId]);
  if (!exists.rows[0]) return response.status(404).json({ error: 'Offre introuvable.' });
  const duplicate = await pool.query('SELECT id FROM applications WHERE user_id = $1 AND announcement_id = $2', [request.user.id, announcementId]);
  if (duplicate.rows[0]) return response.status(409).json({ error: 'Vous avez déjà postulé à cette offre.' });
  const profileResult = await pool.query('SELECT data FROM users WHERE id = $1', [request.user.id]);
  const profileCv = profileResult.rows[0]?.data || {};
  const selectedCvDataUrl = cvDataUrl || profileCv.cvDataUrl || null;
  const selectedCvName = cvName || profileCv.cvName || null;
  const result = await pool.query(
    'INSERT INTO applications (user_id, announcement_id, cover_letter, cv_data_url, cv_name) VALUES ($1, $2, $3, $4, $5) RETURNING id, status, created_at',
    [request.user.id, announcementId, coverLetter, selectedCvDataUrl, selectedCvName]
  );
  response.status(201).json(result.rows[0]);
});

app.get('/api/my/applications', requireUser, async (request, response) => {
  if (request.user.role !== 'candidat') return response.status(403).json({ error: 'Réservé aux comptes candidats.' });
  const result = await pool.query(
    `SELECT a.id, a.status, a.cover_letter, a.cv_name, a.created_at, n.id AS announcement_id, n.title, n.company, n.location
     FROM applications a JOIN announcements n ON n.id = a.announcement_id
     WHERE a.user_id = $1 ORDER BY a.created_at DESC`,
    [request.user.id]
  );
  response.json(result.rows);
});

app.delete('/api/my/applications/:id', requireUser, async (request, response) => {
  const result = await pool.query('DELETE FROM applications WHERE id = $1 AND user_id = $2 RETURNING id', [request.params.id, request.user.id]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Candidature introuvable.' });
  response.status(204).end();
});

// ============ MATCHING ET MESSAGERIE PRIVEE ============
app.get('/api/my/matches', requireUser, async (request, response) => {
  if (request.user.role !== 'recruteur') return response.status(403).json({ error: 'Réservé aux comptes recruteurs.' });
  const jobs = await pool.query(
    `SELECT id, title, description FROM announcements
     WHERE (owner_id = $1 OR organization_id = $2) AND category = 'Offre d’emploi'`,
    [request.user.id, request.user.organization_id || 0]
  );
  const candidates = await pool.query(
    `SELECT id, email, data, created_at FROM users
     WHERE role = 'candidat' AND account_status = 'active'
     ORDER BY created_at DESC`
  );
  const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const stopWords = new Set(['avec', 'pour', 'dans', 'une', 'des', 'les', 'sur', 'poste', 'profil', 'recherche', 'mission', 'offre']);
  const terms = (value) => normalize(value).split(/[^a-z0-9]+/).filter((term) => term.length > 3 && !stopWords.has(term));
  const matches = candidates.rows.map((candidate) => {
    const profile = candidate.data || {};
    const profileText = normalize([profile.metier, profile.bio, profile.ville, profile.fonction].join(' '));
    const matchedJobs = jobs.rows.map((job) => {
      const jobTerms = terms(`${job.title} ${job.description}`);
      const matchedTerms = jobTerms.filter((term) => profileText.includes(term));
      return { id: job.id, title: job.title, score: Math.min(100, Math.round((matchedTerms.length / Math.max(1, jobTerms.length)) * 100)), matchedTerms };
    }).filter((job) => job.score > 0).sort((a, b) => b.score - a.score);
    return { id: candidate.id, email: candidate.email, data: profile, created_at: candidate.created_at, matches: matchedJobs, score: matchedJobs[0]?.score || 0 };
  }).filter((candidate) => candidate.matches.length > 0).sort((a, b) => b.score - a.score);
  response.json(matches);
});

app.post('/api/my/messages', requireUser, async (request, response) => {
  const recipientId = Number(request.body.recipientId);
  const announcementId = request.body.announcementId ? Number(request.body.announcementId) : null;
  const subject = clean(request.body.subject).slice(0, 160);
  const body = clean(request.body.body).slice(0, 5000);
  if (!recipientId || !body) return response.status(400).json({ error: 'Destinataire et message obligatoires.' });
  const recipient = await pool.query('SELECT id, role FROM users WHERE id = $1 AND account_status = \'active\'', [recipientId]);
  if (!recipient.rows[0]) return response.status(404).json({ error: 'Candidat introuvable.' });
  if (request.user.role !== 'recruteur' || recipient.rows[0].role !== 'candidat') return response.status(403).json({ error: 'Messagerie recruteur-candidat uniquement.' });
  if (announcementId) {
    const job = await pool.query('SELECT id FROM announcements WHERE id = $1 AND (owner_id = $2 OR organization_id = $3)', [announcementId, request.user.id, request.user.organization_id || 0]);
    if (!job.rows[0]) return response.status(403).json({ error: 'Offre non autorisée.' });
  }
  const result = await pool.query(
    'INSERT INTO direct_messages (sender_id, recipient_id, announcement_id, subject, body) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at',
    [request.user.id, recipientId, announcementId, subject, body]
  );
  response.status(201).json(result.rows[0]);
});

app.get('/api/my/messages', requireUser, async (request, response) => {
  const result = await pool.query(
    `SELECT m.id, m.subject, m.body, m.read_at, m.created_at, m.announcement_id,
            sender.id AS sender_id, sender.email AS sender_email,
            recipient.id AS recipient_id, recipient.email AS recipient_email,
            a.title AS announcement_title
     FROM direct_messages m
     JOIN users sender ON sender.id = m.sender_id
     JOIN users recipient ON recipient.id = m.recipient_id
     LEFT JOIN announcements a ON a.id = m.announcement_id
     WHERE m.sender_id = $1 OR m.recipient_id = $1 ORDER BY m.created_at DESC`,
    [request.user.id]
  );
  response.json(result.rows);
});

app.patch('/api/my/messages/:id/read', requireUser, async (request, response) => {
  const result = await pool.query('UPDATE direct_messages SET read_at = NOW() WHERE id = $1 AND recipient_id = $2 RETURNING id, read_at', [request.params.id, request.user.id]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Message introuvable.' });
  response.json(result.rows[0]);
});

// ============ SUIVI DES CANDIDATURES REÇUES (RECRUTEURS) ============
app.get('/api/my/applications/received', requireUser, async (request, response) => {
  if (request.user.role !== 'recruteur') return response.status(403).json({ error: 'Réservé aux comptes recruteurs.' });
  const result = await pool.query(
    `SELECT ap.id, ap.status, ap.cover_letter, ap.cv_name, ap.cv_data_url, ap.created_at, ap.announcement_id,
            n.title, u.email AS candidat_email, u.data AS candidat_data
     FROM applications ap
     JOIN announcements n ON n.id = ap.announcement_id
     JOIN users u ON u.id = ap.user_id
     WHERE n.owner_id = $1 OR n.organization_id = $2
     ORDER BY ap.created_at DESC`,
    [request.user.id, request.user.organization_id || 0]
  );
  response.json(result.rows);
});

app.patch('/api/my/applications/received/:id', requireUser, requireOrganizationOwner, async (request, response) => {
  if (request.user.role !== 'recruteur') return response.status(403).json({ error: 'Réservé aux comptes recruteurs.' });
  const status = clean(request.body.status);
  if (!['En attente', 'Examinée', 'Acceptée', 'Refusée'].includes(status)) return response.status(400).json({ error: 'Statut invalide.' });
  const result = await pool.query(
    `UPDATE applications ap SET status = $1 FROM announcements n
     WHERE ap.id = $2 AND ap.announcement_id = n.id AND (n.owner_id = $3 OR n.organization_id = $4) RETURNING ap.id, ap.status`,
    [status, request.params.id, request.user.id, request.user.organization_id || 0]
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Candidature introuvable.' });
  response.json(result.rows[0]);
});

/* ===== Conseils carrière (articles) ===== */

const ARTICLE_CATEGORIES = ['CV et lettre de motivation', 'Entretien d’embauche', 'Recherche d’emploi', 'Appels d’offres', 'Droit du travail',
  'Vie professionnelle', 'Conseils aux recruteurs'];
const ARTICLE_LIST_COLUMNS = `slug, title, excerpt, category, cover_version, (cover IS NOT NULL) AS has_cover, reading_minutes, published_at, updated_at`;

// Valide un article envoyé par l'admin. Renvoie { article } ou { error }.
function validateArticle(body) {
  const title = clean(body.title).slice(0, 140);
  const excerpt = clean(body.excerpt).slice(0, 300);
  const category = clean(body.category);
  const content = typeof body.body === 'string' ? body.body.replace(/\r\n/g, '\n').trim().slice(0, 60000) : '';
  if (title.length < 10) return { error: 'Donnez un titre d’au moins 10 caractères.' };
  if (excerpt.length < 40) return { error: 'Écrivez un résumé d’au moins 40 caractères (il apparaît sur Google et dans la liste des conseils).' };
  if (!ARTICLE_CATEGORIES.includes(category)) return { error: 'Choisissez une catégorie.' };
  if (content.length < 200) return { error: 'Le texte de l’article est trop court (au moins 200 caractères).' };
  const words = content.split(/\s+/).filter(Boolean).length;
  return { article: { title, excerpt, category, body: content, reading_minutes: Math.max(1, Math.round(words / 200)) } };
}
// Image de couverture : absente du corps = inchangée, null ou '' = retirée.
function validateCover(value) {
  if (value === undefined) return { keep: true };
  if (value === null || value === '') return { cover: null };
  if (typeof value !== 'string' || value.length > 1_500_000 || !LOGO_PATTERN.test(value)) return { error: 'Image de couverture invalide ou trop lourde (JPG, PNG ou WEBP, 1 Mo au plus).' };
  return { cover: value };
}
async function uniqueArticleSlug(title, exceptId = 0) {
  // Adresse lisible jusqu'à 75 caractères (les titres d'articles sont longs), coupée entre deux mots.
  const full = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const base = (full.length > 75 ? full.slice(0, 75).replace(/-[^-]*$/, '') : full) || 'conseil';
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base.slice(0, 56)}-${i}`;
    const clash = await pool.query('SELECT 1 FROM articles WHERE slug = $1 AND id <> $2', [slug, exceptId]);
    if (!clash.rows[0]) return slug;
  }
  return `${base.slice(0, 50)}-${Date.now().toString(36)}`;
}

app.get('/api/articles', safe(async (request, response) => {
  const limit = Math.min(Math.max(Number(request.query.limit) || 100, 1), 200);
  const result = await pool.query(`SELECT ${ARTICLE_LIST_COLUMNS} FROM articles WHERE status = 'published' ORDER BY published_at DESC LIMIT $1`, [limit]);
  response.json(result.rows);
}));

app.get('/api/articles/:slug', safe(async (request, response) => {
  const article = (await pool.query(
    `SELECT id, ${ARTICLE_LIST_COLUMNS}, body FROM articles WHERE slug = $1 AND status = 'published'`,
    [clean(request.params.slug).toLowerCase()]
  )).rows[0];
  if (!article) return response.status(404).json({ error: 'Article introuvable.' });
  // À lire aussi : même catégorie d'abord, puis les plus récents.
  const related = await pool.query(
    `SELECT ${ARTICLE_LIST_COLUMNS} FROM articles WHERE status = 'published' AND id <> $1
     ORDER BY (category = $2) DESC, published_at DESC LIMIT 3`,
    [article.id, article.category]
  );
  const { id: _id, ...rest } = article;
  response.json({ ...rest, related: related.rows });
}));

app.get('/api/articles/:slug/cover', safe(async (request, response) => {
  const row = (await pool.query("SELECT cover FROM articles WHERE slug = $1 AND status = 'published'", [clean(request.params.slug).toLowerCase()])).rows[0];
  const match = row?.cover && LOGO_PATTERN.exec(row.cover);
  if (!match) return response.status(404).end();
  response.set('Content-Type', match[1]);
  response.set('Cache-Control', 'public, max-age=86400');
  response.send(Buffer.from(match[2], 'base64'));
}));

app.get('/api/admin/articles', requireAdmin, safe(async (_request, response) => {
  const result = await pool.query(
    `SELECT id, status, created_at, ${ARTICLE_LIST_COLUMNS}, LENGTH(body) AS length FROM articles
     ORDER BY (status = 'draft') DESC, COALESCE(published_at, updated_at) DESC`
  );
  response.json({ categories: ARTICLE_CATEGORIES, articles: result.rows });
}));

app.get('/api/admin/articles/:id', requireAdmin, safe(async (request, response) => {
  const article = (await pool.query(`SELECT id, status, cover, body, ${ARTICLE_LIST_COLUMNS} FROM articles WHERE id = $1`, [Number(request.params.id) || 0])).rows[0];
  if (!article) return response.status(404).json({ error: 'Article introuvable.' });
  response.json(article);
}));

app.post('/api/admin/articles', requireAdmin, safe(async (request, response) => {
  const { article, error } = validateArticle(request.body);
  if (error) return response.status(400).json({ error });
  const cover = validateCover(request.body.cover);
  if (cover.error) return response.status(400).json({ error: cover.error });
  const slug = await uniqueArticleSlug(article.title);
  const value = cover.keep ? null : cover.cover;
  const result = await pool.query(
    `INSERT INTO articles (slug, title, excerpt, category, body, reading_minutes, cover, cover_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, slug, status`,
    [slug, article.title, article.excerpt, article.category, article.body, article.reading_minutes, value, logoVersion(value)]
  );
  response.status(201).json(result.rows[0]);
}));

app.put('/api/admin/articles/:id', requireAdmin, safe(async (request, response) => {
  const id = Number(request.params.id) || 0;
  const current = (await pool.query('SELECT id, status, published_at FROM articles WHERE id = $1', [id])).rows[0];
  if (!current) return response.status(404).json({ error: 'Article introuvable.' });
  const { article, error } = validateArticle(request.body);
  if (error) return response.status(400).json({ error });
  const cover = validateCover(request.body.cover);
  if (cover.error) return response.status(400).json({ error: cover.error });
  // L'adresse suit le titre tant que l'article n'a jamais été publié ; ensuite elle ne change plus (liens partagés, Google).
  const slugSql = current.published_at ? 'slug' : '$8::text';
  const params = [article.title, article.excerpt, article.category, article.body, article.reading_minutes, id, cover.keep];
  if (!current.published_at) params.push(await uniqueArticleSlug(article.title, id));
  params.push(cover.keep ? null : cover.cover, cover.keep ? null : logoVersion(cover.cover));
  const n = params.length;
  const result = await pool.query(
    `UPDATE articles SET title = $1, excerpt = $2, category = $3, body = $4, reading_minutes = $5, slug = ${slugSql},
       cover = CASE WHEN $7::boolean THEN cover ELSE $${n - 1}::text END, cover_version = CASE WHEN $7::boolean THEN cover_version ELSE $${n}::text END,
       updated_at = NOW()
     WHERE id = $6 RETURNING id, slug, status`,
    params
  );
  if (current.status === 'published') refreshPublicSite();
  response.json(result.rows[0]);
}));

app.post('/api/admin/articles/:id/publish', requireAdmin, safe(async (request, response) => {
  const published = request.body.published !== false;
  const result = await pool.query(
    `UPDATE articles SET status = $2, published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END, updated_at = NOW()
     WHERE id = $1 RETURNING id, slug, status, published_at`,
    [Number(request.params.id) || 0, published ? 'published' : 'draft']
  );
  if (!result.rows[0]) return response.status(404).json({ error: 'Article introuvable.' });
  refreshPublicSite();
  response.json(result.rows[0]);
}));

app.delete('/api/admin/articles/:id', requireAdmin, safe(async (request, response) => {
  const result = await pool.query('DELETE FROM articles WHERE id = $1 RETURNING status', [Number(request.params.id) || 0]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Article introuvable.' });
  if (result.rows[0].status === 'published') refreshPublicSite();
  response.json({ deleted: true });
}));

/* ===================== Partenaires et conventions (administrateur seulement) =====================
   Rien n'est visible du public et aucun e-mail ne part : c'est le carnet de suivi commercial de l'administrateur. */

const PARTNER_STAGES = ['prospect', 'contacte', 'discussion', 'signe', 'refus'];
const PARTNER_CURRENCIES = ['USD', 'CDF'];
const PARTNER_BILLING = ['mensuel', 'trimestriel', 'semestriel', 'annuel', 'unique'];
const PARTNER_COLUMNS = `p.id, p.name, p.organization_id, p.stage, p.contact_name, p.contact_role, p.phone, p.email, p.next_action,
  to_char(p.next_action_on, 'YYYY-MM-DD') AS next_action_on, p.formula, p.amount::float AS amount, p.currency, p.billing,
  to_char(p.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(p.ends_on, 'YYYY-MM-DD') AS ends_on, p.created_at, p.updated_at,
  o.name AS organization_name`;
// Offres d'un partenaire : celles de la société rattachée, ou publiées sous le même nom d'entreprise.
const PARTNER_OFFERS_WHERE = `((p.organization_id IS NOT NULL AND a.organization_id = p.organization_id)
  OR lower(btrim(a.company)) = lower(btrim(p.name)))`;

const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

function validatePartner(body) {
  const text = (value, max) => clean(value).replace(/\s+/g, ' ').slice(0, max);
  const day = (value) => (isDay(clean(value)) ? clean(value) : null);
  const partner = {
    name: text(body.name, 120),
    organization_id: /^\d+$/.test(String(body.organization_id || '')) ? Number(body.organization_id) : null,
    stage: PARTNER_STAGES.includes(body.stage) ? body.stage : 'prospect',
    contact_name: text(body.contact_name, 120),
    contact_role: text(body.contact_role, 120),
    phone: text(body.phone, 40),
    email: text(body.email, 160).toLowerCase(),
    next_action: text(body.next_action, 200),
    next_action_on: day(body.next_action_on),
    formula: text(body.formula, 120),
    amount: body.amount === '' || body.amount === null || body.amount === undefined ? null : Number(String(body.amount).replace(',', '.')),
    currency: PARTNER_CURRENCIES.includes(body.currency) ? body.currency : 'USD',
    billing: PARTNER_BILLING.includes(body.billing) ? body.billing : 'annuel',
    starts_on: day(body.starts_on),
    ends_on: day(body.ends_on),
  };
  if (!partner.name) return { error: 'Indiquez le nom de l’organisation.' };
  if (partner.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(partner.email)) return { error: 'Adresse e-mail invalide.' };
  if (partner.amount !== null && (!Number.isFinite(partner.amount) || partner.amount < 0 || partner.amount > 10000000)) return { error: 'Montant invalide.' };
  if (partner.starts_on && partner.ends_on && partner.ends_on < partner.starts_on) return { error: 'La fin de la convention doit être après son début.' };
  return { partner };
}

const PARTNER_FIELDS = ['name', 'organization_id', 'stage', 'contact_name', 'contact_role', 'phone', 'email', 'next_action', 'next_action_on', 'formula', 'amount', 'currency', 'billing', 'starts_on', 'ends_on'];

// Une seule fiche par organisation (nom comparé sans tenir compte des majuscules ni des espaces).
async function partnerNameTaken(name, exceptId = 0) {
  const result = await pool.query('SELECT 1 FROM partners WHERE lower(btrim(name)) = lower(btrim($1)) AND id <> $2', [name, exceptId]);
  return Boolean(result.rows[0]);
}

async function partnerById(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return (await pool.query(`SELECT ${PARTNER_COLUMNS} FROM partners p LEFT JOIN organizations o ON o.id = p.organization_id WHERE p.id = $1`, [id])).rows[0] || null;
}

app.get('/api/admin/partners', requireAdmin, safe(async (_request, response) => {
  await flushCounters().catch(() => {});
  const result = await pool.query(
    `SELECT ${PARTNER_COLUMNS}, COALESCE(s.offers, 0)::int AS offers, COALESCE(s.views, 0)::int AS views, COALESCE(s.applies, 0)::int AS applies,
            n.body AS last_note, n.created_at AS last_note_at
     FROM partners p
     LEFT JOIN organizations o ON o.id = p.organization_id
     LEFT JOIN LATERAL (SELECT COUNT(*) AS offers, SUM(a.views) AS views, SUM(a.apply_clicks) AS applies FROM announcements a WHERE ${PARTNER_OFFERS_WHERE}) s ON TRUE
     LEFT JOIN LATERAL (SELECT body, created_at FROM partner_notes WHERE partner_id = p.id ORDER BY created_at DESC, id DESC LIMIT 1) n ON TRUE
     ORDER BY lower(p.name)`
  );
  response.json(result.rows);
}));

app.get('/api/admin/partners/:id', requireAdmin, safe(async (request, response) => {
  const partner = await partnerById(request.params.id);
  if (!partner) return response.status(404).json({ error: 'Partenaire introuvable.' });
  const notes = await pool.query('SELECT id, body, created_at FROM partner_notes WHERE partner_id = $1 ORDER BY created_at DESC, id DESC', [partner.id]);
  response.json({ ...partner, notes: notes.rows });
}));

app.post('/api/admin/partners', requireAdmin, safe(async (request, response) => {
  const { partner, error } = validatePartner(request.body);
  if (error) return response.status(400).json({ error });
  if (await partnerNameTaken(partner.name)) return response.status(409).json({ error: 'Une fiche existe déjà pour cette organisation.' });
  const result = await pool.query(
    `INSERT INTO partners (${PARTNER_FIELDS.join(', ')}) VALUES (${PARTNER_FIELDS.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
    PARTNER_FIELDS.map((field) => partner[field])
  );
  response.status(201).json(await partnerById(result.rows[0].id));
}));

app.put('/api/admin/partners/:id', requireAdmin, safe(async (request, response) => {
  const current = await partnerById(request.params.id);
  if (!current) return response.status(404).json({ error: 'Partenaire introuvable.' });
  const { partner, error } = validatePartner(request.body);
  if (error) return response.status(400).json({ error });
  if (await partnerNameTaken(partner.name, current.id)) return response.status(409).json({ error: 'Une autre fiche porte déjà ce nom.' });
  await pool.query(
    `UPDATE partners SET ${PARTNER_FIELDS.map((field, index) => `${field} = $${index + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
    [current.id, ...PARTNER_FIELDS.map((field) => partner[field])]
  );
  response.json(await partnerById(current.id));
}));

app.delete('/api/admin/partners/:id', requireAdmin, safe(async (request, response) => {
  const result = await pool.query('DELETE FROM partners WHERE id = $1 RETURNING id', [/^\d+$/.test(request.params.id) ? request.params.id : 0]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Partenaire introuvable.' });
  response.json({ deleted: true });
}));

app.post('/api/admin/partners/:id/notes', requireAdmin, safe(async (request, response) => {
  const partner = await partnerById(request.params.id);
  if (!partner) return response.status(404).json({ error: 'Partenaire introuvable.' });
  const body = clean(request.body.body).slice(0, 2000);
  if (!body) return response.status(400).json({ error: 'La note est vide.' });
  const result = await pool.query('INSERT INTO partner_notes (partner_id, body) VALUES ($1, $2) RETURNING id, body, created_at', [partner.id, body]);
  await pool.query('UPDATE partners SET updated_at = NOW() WHERE id = $1', [partner.id]);
  response.status(201).json(result.rows[0]);
}));

app.delete('/api/admin/partners/:id/notes/:noteId', requireAdmin, safe(async (request, response) => {
  const ids = [request.params.id, request.params.noteId];
  if (!ids.every((value) => /^\d+$/.test(value))) return response.status(404).json({ error: 'Note introuvable.' });
  const result = await pool.query('DELETE FROM partner_notes WHERE partner_id = $1 AND id = $2 RETURNING id', ids);
  if (!result.rows[0]) return response.status(404).json({ error: 'Note introuvable.' });
  response.json({ deleted: true });
}));

// Bilan d'un partenaire sur une période : offres publiées, consultations et clics « Postuler » (journal des événements).
app.get('/api/admin/partners/:id/report', requireAdmin, safe(async (request, response) => {
  const partner = await partnerById(request.params.id);
  if (!partner) return response.status(404).json({ error: 'Partenaire introuvable.' });
  await flushCounters().catch(() => {});
  const today = new Date().toISOString().slice(0, 10);
  const to = isDay(clean(request.query.to)) ? clean(request.query.to) : today;
  const defaultFrom = new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  const from = isDay(clean(request.query.from)) && clean(request.query.from) <= to ? clean(request.query.from) : defaultFrom;
  const offers = await pool.query(
    `SELECT a.id, a.slug, a.title, a.location, a.created_at, to_char(a.deadline, 'YYYY-MM-DD') AS deadline,
            COALESCE(e.views, 0)::int AS views, COALESCE(e.applies, 0)::int AS applies
     FROM partners p
     JOIN announcements a ON ${PARTNER_OFFERS_WHERE}
     LEFT JOIN LATERAL (
       SELECT COUNT(*) FILTER (WHERE kind = 'view') AS views, COUNT(*) FILTER (WHERE kind = 'apply') AS applies
       FROM announcement_events
       WHERE announcement_id = a.id AND (created_at AT TIME ZONE 'Africa/Kinshasa')::date BETWEEN $2::date AND $3::date
     ) e ON TRUE
     WHERE p.id = $1
       AND ((a.created_at AT TIME ZONE 'Africa/Kinshasa')::date BETWEEN $2::date AND $3::date OR COALESCE(e.views, 0) + COALESCE(e.applies, 0) > 0)
     ORDER BY a.created_at DESC`,
    [partner.id, from, to]
  );
  const rows = offers.rows;
  const inRange = (row) => {
    const day = new Date(row.created_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' });
    return day >= from && day <= to;
  };
  response.json({
    partner,
    from,
    to,
    totals: {
      published: rows.filter(inRange).length,
      offers: rows.length,
      views: rows.reduce((sum, row) => sum + row.views, 0),
      applies: rows.reduce((sum, row) => sum + row.applies, 0),
    },
    offers: rows,
  });
}));

/* ===================== Calendrier des publications (administrateur seulement) =====================
   Suivi de ce qui est publié sur Facebook, WhatsApp et TikTok. Rien n'est publié automatiquement. */

const SOCIAL_CHANNELS = ['facebook', 'whatsapp', 'tiktok'];
const SOCIAL_KINDS = ['promo', 'voeux', 'offre', 'autre'];
const SOCIAL_COLUMNS = `sp.id, to_char(sp.day, 'YYYY-MM-DD') AS day, sp.kind, sp.title, sp.theme, sp.announcement_id, sp.channels, sp.created_at,
  a.slug AS offer_slug, a.title AS offer_title, a.category AS offer_category`;

function socialChannels(value) {
  const channels = {};
  if (value && typeof value === 'object') {
    for (const channel of SOCIAL_CHANNELS) {
      if (value[channel]) channels[channel] = typeof value[channel] === 'string' && !Number.isNaN(Date.parse(value[channel])) ? value[channel] : new Date().toISOString();
    }
  }
  return channels;
}

async function socialPost(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return (await pool.query(`SELECT ${SOCIAL_COLUMNS} FROM social_posts sp LEFT JOIN announcements a ON a.id = sp.announcement_id WHERE sp.id = $1`, [id])).rows[0] || null;
}

// Publications d'une période (une semaine en général) et liste des offres déjà partagées au moins une fois.
app.get('/api/admin/social', requireAdmin, safe(async (request, response) => {
  const today = new Date().toISOString().slice(0, 10);
  const from = isDay(clean(request.query.from)) ? clean(request.query.from) : today;
  const to = isDay(clean(request.query.to)) && clean(request.query.to) >= from ? clean(request.query.to) : from;
  const [posts, shared] = await Promise.all([
    pool.query(
      `SELECT ${SOCIAL_COLUMNS} FROM social_posts sp LEFT JOIN announcements a ON a.id = sp.announcement_id
       WHERE sp.day BETWEEN $1::date AND $2::date ORDER BY sp.day, sp.created_at, sp.id`,
      [from, to]
    ),
    pool.query("SELECT DISTINCT announcement_id FROM social_posts WHERE announcement_id IS NOT NULL AND channels <> '{}'::jsonb"),
  ]);
  response.json({ from, to, posts: posts.rows, shared_offer_ids: shared.rows.map((row) => String(row.announcement_id)) });
}));

app.post('/api/admin/social', requireAdmin, safe(async (request, response) => {
  const day = clean(request.body.day);
  const title = clean(request.body.title).replace(/\s+/g, ' ').slice(0, 160);
  const kind = SOCIAL_KINDS.includes(request.body.kind) ? request.body.kind : 'autre';
  const theme = clean(request.body.theme).slice(0, 40);
  const announcementId = /^\d+$/.test(String(request.body.announcement_id || '')) ? Number(request.body.announcement_id) : null;
  if (!isDay(day)) return response.status(400).json({ error: 'Date invalide.' });
  if (!title) return response.status(400).json({ error: 'Indiquez ce qui sera publié.' });
  if (announcementId && !(await pool.query('SELECT 1 FROM announcements WHERE id = $1', [announcementId])).rows[0]) {
    return response.status(404).json({ error: 'Offre introuvable.' });
  }
  const result = await pool.query(
    'INSERT INTO social_posts (day, kind, title, theme, announcement_id, channels) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [day, kind, title, theme, announcementId, JSON.stringify(socialChannels(request.body.channels))]
  );
  response.status(201).json(await socialPost(result.rows[0].id));
}));

// Cocher / décocher un réseau, renommer ou déplacer une publication.
app.patch('/api/admin/social/:id', requireAdmin, safe(async (request, response) => {
  const current = await socialPost(request.params.id);
  if (!current) return response.status(404).json({ error: 'Publication introuvable.' });
  const title = request.body.title === undefined ? current.title : clean(request.body.title).replace(/\s+/g, ' ').slice(0, 160);
  const day = request.body.day === undefined ? current.day : clean(request.body.day);
  if (!title) return response.status(400).json({ error: 'Indiquez ce qui sera publié.' });
  if (!isDay(day)) return response.status(400).json({ error: 'Date invalide.' });
  const channels = request.body.channels === undefined ? current.channels : socialChannels(request.body.channels);
  await pool.query('UPDATE social_posts SET title = $2, day = $3, channels = $4, updated_at = NOW() WHERE id = $1', [current.id, title, day, JSON.stringify(channels)]);
  response.json(await socialPost(current.id));
}));

app.delete('/api/admin/social/:id', requireAdmin, safe(async (request, response) => {
  const result = await pool.query('DELETE FROM social_posts WHERE id = $1 RETURNING id', [/^\d+$/.test(request.params.id) ? request.params.id : 0]);
  if (!result.rows[0]) return response.status(404).json({ error: 'Publication introuvable.' });
  response.json({ deleted: true });
}));

// Bilan d'un mois : publications faites par réseau, et visites / clics « Postuler » venus de chaque réseau.
// Statistiques des offres supprimées (et corrections), ajoutées aux totaux du tableau de bord.
async function statsArchiveSummary() {
  const [totals, adjustments] = await Promise.all([
    pool.query(`SELECT COALESCE(SUM(views), 0)::int AS views, COALESCE(SUM(apply_clicks), 0)::int AS applies,
                       COUNT(*) FILTER (WHERE kind = 'deleted')::int AS offers,
                       COALESCE(SUM(views) FILTER (WHERE kind = 'deleted'), 0)::int AS deleted_views,
                       COALESCE(SUM(apply_clicks) FILTER (WHERE kind = 'deleted'), 0)::int AS deleted_applies
                FROM stats_archive`),
    pool.query(`SELECT id, views, apply_clicks AS applies, note, created_at FROM stats_archive WHERE kind = 'adjustment' ORDER BY created_at DESC`),
  ]);
  return { ...totals.rows[0], adjustments: adjustments.rows };
}

app.get('/api/admin/stats/archive', requireAdmin, safe(async (request, response) => {
  response.json(await statsArchiveSummary());
}));

// Correction manuelle (ex. vues d'offres supprimées avant la mise en place de l'archive).
app.post('/api/admin/stats/archive/adjustments', requireAdmin, safe(async (request, response) => {
  const views = Number(request.body.views || 0);
  const applies = Number(request.body.applies || 0);
  const valid = (value) => Number.isInteger(value) && Math.abs(value) <= 1000000;
  if (!valid(views) || !valid(applies) || (views === 0 && applies === 0)) {
    return response.status(400).json({ error: 'Indiquez un nombre entier de consultations ou de clics.' });
  }
  const note = clean(request.body.note).slice(0, 200);
  await pool.query("INSERT INTO stats_archive (kind, views, apply_clicks, note) VALUES ('adjustment', $1, $2, $3)", [views, applies, note]);
  response.status(201).json(await statsArchiveSummary());
}));

app.delete('/api/admin/stats/archive/adjustments/:id', requireAdmin, safe(async (request, response) => {
  if (!/^\d+$/.test(request.params.id)) return response.status(404).json({ error: 'Correction introuvable.' });
  await pool.query("DELETE FROM stats_archive WHERE id = $1 AND kind = 'adjustment'", [request.params.id]);
  response.json(await statsArchiveSummary());
}));

// ============ CARRIÈRES RDC EN CHIFFRES (page Recruteurs) ============
// Masqué par défaut : l'administrateur choisit de l'afficher et quels chiffres montrer. Seuls des totaux sortent.
const PUBLIC_STATS_DEFAULTS = { enabled: false, views: true, applies: true, offers: true, cities: true };
const PUBLIC_STATS_KEYS = ['views', 'applies', 'offers', 'cities'];
async function publicStatsSettings() {
  const row = (await pool.query("SELECT value FROM site_settings WHERE key = 'public_stats'")).rows[0];
  return { ...PUBLIC_STATS_DEFAULTS, ...(row ? row.value : {}) };
}
// Totaux cumulés : offres actuelles + offres supprimées (archive) + corrections ; jamais surestimés.
async function publicStatsValues() {
  await flushCounters().catch(() => {});
  const [current, archive, cities] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS offers, COALESCE(SUM(views), 0)::int AS views, COALESCE(SUM(apply_clicks), 0)::int AS applies FROM announcements'),
    pool.query("SELECT COALESCE(SUM(views), 0)::int AS views, COALESCE(SUM(apply_clicks), 0)::int AS applies, COUNT(*) FILTER (WHERE kind = 'deleted')::int AS offers FROM stats_archive"),
    // Ville = début de la localisation (« Kinshasa · Gombe » → kinshasa) ; « Toute la RDC », « À distance »… ne comptent pas.
    pool.query(`SELECT COUNT(DISTINCT city)::int AS cities FROM (
      SELECT lower(trim(regexp_replace(location, '\\s*[·,(/-].*$', ''))) AS city FROM announcements WHERE location <> ''
    ) c WHERE city <> '' AND city !~ '(rdc|congo|distance|télétravail|teletravail|national|plusieurs)'`),
  ]);
  const c = current.rows[0], a = archive.rows[0];
  return { views: c.views + a.views, applies: c.applies + a.applies, offers: c.offers + a.offers, cities: cities.rows[0].cities };
}
let publicStatsCache = { at: 0, body: null };
app.get('/api/stats/public', safe(async (request, response) => {
  if (Date.now() - publicStatsCache.at > 10 * 60 * 1000 || !publicStatsCache.body) {
    const settings = await publicStatsSettings();
    let body = { enabled: false };
    if (settings.enabled) {
      const values = await publicStatsValues();
      body = { enabled: true };
      for (const key of PUBLIC_STATS_KEYS) if (settings[key]) body[key] = values[key];
    }
    publicStatsCache = { at: Date.now(), body };
  }
  response.set('Cache-Control', 'public, max-age=300');
  response.json(publicStatsCache.body);
}));
app.get('/api/admin/settings/public-stats', requireAdmin, safe(async (request, response) => {
  const [settings, values] = await Promise.all([publicStatsSettings(), publicStatsValues()]);
  response.json({ settings, values });
}));
app.put('/api/admin/settings/public-stats', requireAdmin, safe(async (request, response) => {
  const value = {};
  for (const key of ['enabled', ...PUBLIC_STATS_KEYS]) value[key] = request.body[key] === true;
  await pool.query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ('public_stats', $1, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(value)]
  );
  publicStatsCache = { at: 0, body: null };
  response.json({ settings: value, values: await publicStatsValues() });
}));

registerActivityRoutes(app, { pool, requireAdmin, requireRecruiter, flushCounters });
registerReferralRoutes(app, {
  pool, requireAdmin, isFreshHit, sendEmail: sendTransactionalEmail, siteUrl: frontendUrl,
  adminEmail: () => process.env.CONTACT_ALERT_EMAIL || process.env.ADMIN_EMAIL,
});

app.get('/api/admin/social/stats', requireAdmin, safe(async (request, response) => {
  await flushCounters().catch(() => {});
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(clean(request.query.month)) ? clean(request.query.month) : new Date().toISOString().slice(0, 7);
  const from = `${month}-01`;
  const [posts, visits] = await Promise.all([
    pool.query(
      `SELECT channel, COUNT(*)::int AS posts FROM social_posts, jsonb_object_keys(channels) AS channel
       WHERE day >= $1::date AND day < ($1::date + INTERVAL '1 month') GROUP BY channel`,
      [from]
    ),
    pool.query(
      `SELECT source, COUNT(*) FILTER (WHERE kind = 'view')::int AS views, COUNT(*) FILTER (WHERE kind = 'apply')::int AS applies
       FROM announcement_events
       WHERE source = ANY($2::text[]) AND (created_at AT TIME ZONE 'Africa/Kinshasa') >= $1::date
         AND (created_at AT TIME ZONE 'Africa/Kinshasa') < ($1::date + INTERVAL '1 month')
       GROUP BY source`,
      [from, SOCIAL_CHANNELS]
    ),
  ]);
  const rows = SOCIAL_CHANNELS.map((channel) => {
    const post = posts.rows.find((row) => row.channel === channel);
    const visit = visits.rows.find((row) => row.source === channel);
    return { channel, posts: post?.posts || 0, views: visit?.views || 0, applies: visit?.applies || 0 };
  });
  response.json({ month, channels: rows });
}));

app.use((error, request, response, _next) => {
  console.error('Erreur', request.method, request.path, error?.message);
  response.status(500).json({ error: 'Erreur interne du serveur.' });
});

export { app, pool, initializeDatabase, flushCounters, sendExpiryReminders, purgeOldApplications };

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => console.log(`API listening on port ${port}`));
  setInterval(() => flushCounters().catch((error) => console.error('Compteurs non écrits :', error.message)), COUNTER_FLUSH_MS);
  // Render arrête le serveur (mise en veille, nouveau déploiement) avec SIGTERM : on écrit les compteurs avant.
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      flushCounters().catch((error) => console.error('Compteurs non écrits :', error.message)).finally(() => process.exit(0));
      setTimeout(() => process.exit(0), 20000).unref();
    });
  }
}
