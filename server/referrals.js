// Recruteurs amenés par un partenaire (ex. Nations Hub) : demande d'inscription, paiements saisis par l'administrateur
// et commission due au partenaire. Aucun paiement n'est fait par le site : l'administrateur saisit ce qui a été reçu.
import { createHash, randomBytes } from 'node:crypto';

// Partenaires autorisés : valeur de ?utm_source=… dans le lien de suivi.
export const REFERRAL_PARTNERS = { nationshub: 'Nations Hub' };
export const ATTRIBUTION_DAYS = 30;
export const MAX_SUBSCRIPTION_MONTHS = 12;
const DAY_MS = 24 * 60 * 60 * 1000;
const PLANS = ['publication', 'abonnement'];

// Taux de l'accord : 20 % pour la première publication payée ; 20, 15, 12 puis 8 % pour un abonnement (12 mois au plus).
export function commissionRate(kind, month = 1) {
  if (kind === 'publication') return 20;
  if (month < 1 || month > MAX_SUBSCRIPTION_MONTHS) return 0;
  return [20, 15, 12][month - 1] ?? 8;
}

// Montants calculés en centimes pour éviter les erreurs d'arrondi.
export const toCents = (value) => {
  const text = String(value ?? '').trim().replace(',', '.');
  if (text === '') return 0;
  return /^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : NaN;
};
export function commissionCents({ amount, taxes = 0, fees = 0, refunded = 0, rate }) {
  const net = Math.max(0, amount - taxes - fees - refunded);
  return Math.round((net * rate) / 100);
}
// Répartit un paiement d'avance sur plusieurs mois sans perdre un centime.
export function splitCents(total, parts) {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < total - base * parts ? 1 : 0));
}

// Nom comparable : sans accents, ponctuation ni forme juridique (« ACME S.A.R.L. » = « Acme »).
export function employerKey(name) {
  const words = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\./g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const short = words.filter((word) => !['sarl', 'sarlu', 'sa', 'sas', 'sasu', 'sprl', 'ltd', 'limited', 'inc', 'llc', 'ets', 'etablissements'].includes(word));
  return (short.length ? short : words).join(' ');
}

export async function migrateReferrals(query) {
  await query(`CREATE TABLE IF NOT EXISTS referral_clicks (
    day DATE NOT NULL,
    source TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, source)
  )`);
  await query(`CREATE TABLE IF NOT EXISTS recruiter_requests (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL DEFAULT '',
    first_click_at TIMESTAMPTZ,
    company TEXT NOT NULL,
    company_key TEXT NOT NULL,
    contact_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    job_title TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT 'publication' CHECK (plan IN ('publication', 'abonnement')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'validated', 'invoiced', 'refused')),
    attributed BOOLEAN NOT NULL DEFAULT FALSE,
    decision_note TEXT NOT NULL DEFAULT '',
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  // Un même employeur ne peut être attribué qu'une fois, quel que soit le nombre de ses demandes.
  await query('CREATE UNIQUE INDEX IF NOT EXISTS recruiter_requests_attributed_idx ON recruiter_requests (company_key) WHERE attributed');
  await query('CREATE INDEX IF NOT EXISTS recruiter_requests_created_idx ON recruiter_requests (created_at DESC)');
  // Montants en centimes de dollar. ON DELETE RESTRICT : une demande payée ne peut pas disparaître avec ses commissions.
  await query(`CREATE TABLE IF NOT EXISTS recruiter_payments (
    id BIGSERIAL PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES recruiter_requests(id) ON DELETE RESTRICT,
    kind TEXT NOT NULL CHECK (kind IN ('publication', 'abonnement')),
    month_index INTEGER,
    amount INTEGER NOT NULL CHECK (amount > 0),
    taxes INTEGER NOT NULL DEFAULT 0 CHECK (taxes >= 0),
    fees INTEGER NOT NULL DEFAULT 0 CHECK (fees >= 0),
    refunded INTEGER NOT NULL DEFAULT 0 CHECK (refunded >= 0 AND refunded <= amount),
    rate INTEGER NOT NULL DEFAULT 0,
    commission INTEGER NOT NULL DEFAULT 0,
    settled INTEGER NOT NULL DEFAULT 0,
    approved_at TIMESTAMPTZ,
    settled_on DATE,
    paid_on DATE NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await query("CREATE UNIQUE INDEX IF NOT EXISTS recruiter_payments_month_idx ON recruiter_payments (request_id, month_index) WHERE kind = 'abonnement' AND refunded < amount");
  await query("CREATE UNIQUE INDEX IF NOT EXISTS recruiter_payments_first_idx ON recruiter_payments (request_id) WHERE kind = 'publication' AND rate > 0 AND refunded < amount");
}

const PAYMENT_COLUMNS = `id, request_id, kind, month_index, amount, taxes, fees, refunded, rate, commission, settled, approved_at,
  to_char(settled_on, 'YYYY-MM-DD') AS settled_on, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, reference, created_at`;

// État de la commission d'un paiement, déduit des montants (jamais saisi à la main).
export function commissionStatus({ rate, commission, settled, approved_at }) {
  if (!rate) return 'aucune';
  if (!commission && !settled) return 'annulee';
  if (commission < settled) return 'a_deduire';
  if (commission === settled) return 'reglee';
  return approved_at ? 'a_regler' : 'calculee';
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' });
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function registerReferralRoutes(app, { pool, requireAdmin, isFreshHit, sendEmail, adminEmail, siteUrl }) {
  const hits = new Map(); // demandes par adresse IP (empreinte), une heure
  const tooMany = (request) => {
    const ip = String(request.get('x-forwarded-for') || request.socket.remoteAddress || '').split(',')[0].trim();
    const key = createHash('sha256').update(ip).digest('hex');
    const now = Date.now();
    for (const [entry, times] of hits) if (now - times.at(-1) > 3600000) hits.delete(entry);
    const recent = (hits.get(key) || []).filter((time) => now - time < 3600000);
    if (recent.length >= 5) return true;
    hits.set(key, [...recent, now]);
    return false;
  };

  // Arrivée par le lien d'un partenaire : compte anonyme par jour (ni adresse IP ni cookie enregistrés).
  app.post('/api/referrals/click', async (request, response) => {
    const source = String(request.query.source || '');
    if (!Object.hasOwn(REFERRAL_PARTNERS, source)) return response.status(404).end();
    if (isFreshHit(request, source, 'referral')) {
      await pool.query(
        'INSERT INTO referral_clicks (day, source, clicks) VALUES ($1, $2, 1) ON CONFLICT (day, source) DO UPDATE SET clicks = referral_clicks.clicks + 1',
        [today(), source]
      );
    }
    response.status(204).end();
  });

  // Demande d'un recruteur : enregistrée, puis vérifiée par l'administrateur. Aucun compte n'est créé, rien n'est publié.
  app.post('/api/recruiter-requests', async (request, response) => {
    const body = request.body || {};
    if (text(body.website, 200)) return response.status(201).json({ ok: true }); // champ piège rempli par un robot
    const values = {
      company: text(body.company, 120), contact_name: text(body.contact_name, 120), email: text(body.email, 160).toLowerCase(),
      phone: text(body.phone, 40), job_title: text(body.job_title, 160), details: typeof body.details === 'string' ? body.details.trim().slice(0, 3000) : '',
      plan: PLANS.includes(body.plan) ? body.plan : 'publication',
    };
    if (!employerKey(values.company) || !values.contact_name || !values.job_title) return response.status(400).json({ error: 'Remplissez le nom de l’entreprise, votre nom et le poste à publier.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return response.status(400).json({ error: 'Adresse e-mail invalide.' });
    if (values.phone.replace(/\D/g, '').length < 8) return response.status(400).json({ error: 'Numéro de téléphone invalide.' });
    if (body.consent !== true) return response.status(400).json({ error: 'Acceptez que Carrières RDC vous contacte pour traiter votre demande.' });
    if (tooMany(request)) return response.status(429).json({ error: 'Trop de demandes envoyées. Réessayez dans une heure.' });

    // La provenance ne compte que pour un partenaire connu et un premier clic de moins de 30 jours.
    const click = Date.parse(body.first_click_at || '');
    const age = Date.now() - click;
    const tracked = Object.hasOwn(REFERRAL_PARTNERS, String(body.source || '')) && age >= -5 * 60 * 1000 && age <= ATTRIBUTION_DAYS * DAY_MS;
    const source = tracked ? body.source : '';
    const key = employerKey(values.company);
    const duplicate = await pool.query(
      "SELECT 1 FROM recruiter_requests WHERE company_key = $1 AND email = $2 AND job_title = $3 AND created_at > NOW() - INTERVAL '1 day'",
      [key, values.email, values.job_title]
    );
    if (duplicate.rows[0]) return response.status(200).json({ ok: true }); // double clic ou renvoi : une seule demande
    await pool.query(
      `INSERT INTO recruiter_requests (source, first_click_at, company, company_key, contact_name, email, phone, job_title, details, plan)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [source, tracked ? new Date(Math.min(click, Date.now())).toISOString() : null, values.company, key, values.contact_name, values.email, values.phone, values.job_title, values.details, values.plan]
    );
    response.status(201).json({ ok: true });

    const plan = values.plan === 'abonnement' ? 'Abonnement mensuel' : 'Une publication';
    sendEmail({
      to: adminEmail(), replyTo: values.email,
      subject: `Demande de recruteur : ${values.company}`.slice(0, 180),
      text: `${values.company} souhaite publier une offre.\n\nContact : ${values.contact_name}\nE-mail : ${values.email}\nTéléphone : ${values.phone}\nPoste : ${values.job_title}\nFormule : ${plan}\nProvenance : ${source ? REFERRAL_PARTNERS[source] : 'site'}\n\n${values.details}\n\n—\nÀ vérifier : ${siteUrl}/admin#demandes`,
    }).catch((error) => console.error('Alerte e-mail non envoyée :', error.message));
    // Texte fixe (rien de ce qui a été saisi) : ce formulaire ne peut pas servir à envoyer un message à un inconnu.
    sendEmail({
      to: values.email, replyTo: adminEmail(),
      subject: 'Votre demande est bien reçue — Carrières RDC',
      text: `Bonjour,\n\nNous avons bien reçu votre demande de publication sur Carrières RDC.\n\nNous vérifions les informations, puis nous vous envoyons les conditions et les moyens de paiement officiels. Ne payez rien avant d'avoir reçu notre facture.\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n\nL'équipe Carrières RDC\n${siteUrl}`,
    }).catch((error) => console.error('Confirmation e-mail non envoyée :', error.message));
  });

  async function requestById(id) {
    if (!/^\d{1,18}$/.test(String(id))) return null;
    return (await listRequests(id))[0] || null;
  }

  // Indices « déjà connu » : aide à la décision, l'administrateur tranche.
  async function listRequests(id = null) {
    const rows = (await pool.query(
      `SELECT r.id, r.source, r.first_click_at, r.company, r.company_key, r.contact_name, r.email, r.phone, r.job_title, r.details, r.plan,
              r.status, r.attributed, r.decision_note, r.decided_at, r.created_at,
              EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = r.email) AS known_email,
              EXISTS (SELECT 1 FROM recruiter_requests x WHERE x.id < r.id AND (x.company_key = r.company_key OR x.email = r.email)) AS known_request
       FROM recruiter_requests r WHERE $1::bigint IS NULL OR r.id = $1::bigint ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 500`,
      [id]
    )).rows;
    if (!rows.length) return [];
    const [names, payments] = await Promise.all([
      pool.query("SELECT name, 'espace' AS kind FROM organizations UNION ALL SELECT name, 'partenaire' FROM partners"),
      pool.query(`SELECT ${PAYMENT_COLUMNS} FROM recruiter_payments WHERE request_id = ANY($1::bigint[]) ORDER BY paid_on, id`, [rows.map((row) => row.id)]),
    ]);
    const known = { espace: new Set(), partenaire: new Set() };
    for (const row of names.rows) known[row.kind].add(employerKey(row.name));
    return rows.map(({ company_key: key, known_email, known_request, ...row }) => ({
      ...row,
      partner_name: REFERRAL_PARTNERS[row.source] || '',
      known: [
        known.espace.has(key) || known_email ? 'A déjà un espace recruteur' : '',
        known.partenaire.has(key) ? 'Figure dans vos partenaires' : '',
        known_request ? 'A déjà envoyé une demande' : '',
      ].filter(Boolean),
      payments: payments.rows.filter((payment) => String(payment.request_id) === String(row.id)).map((payment) => ({ ...payment, status: commissionStatus(payment) })),
    }));
  }

  app.get('/api/admin/recruiter-requests', requireAdmin, async (_request, response) => response.json(await listRequests()));

  // Décision : validée (attribuée ou non au partenaire), facture envoyée ou refusée.
  app.patch('/api/admin/recruiter-requests/:id', requireAdmin, async (request, response) => {
    const current = await requestById(request.params.id);
    if (!current) return response.status(404).json({ error: 'Demande introuvable.' });
    const status = request.body?.status;
    if (!['validated', 'invoiced', 'refused'].includes(status)) return response.status(400).json({ error: 'Décision invalide.' });
    if (status === 'invoiced' && current.status !== 'validated') return response.status(409).json({ error: 'Validez d’abord la demande.' });
    if (status !== 'invoiced' && current.payments.length) return response.status(409).json({ error: 'Un paiement est déjà enregistré : la décision ne peut plus changer.' });
    const note = text(request.body.note, 500);
    if (status === 'refused' && note.length < 3) return response.status(400).json({ error: 'Indiquez le motif du refus.' });
    const attributed = status === 'invoiced' ? current.attributed : status === 'validated' && Boolean(current.source) && request.body.attributed === true;
    if (status === 'validated' && current.source && !attributed && note.length < 3) return response.status(400).json({ error: 'Indiquez pourquoi cet employeur n’est pas attribué au partenaire.' });
    try {
      // La condition sur le statut lu évite qu'une seconde fenêtre écrase une décision plus récente.
      const updated = await pool.query(
        `UPDATE recruiter_requests SET status = $2, attributed = $3, decision_note = CASE WHEN $2 = 'invoiced' THEN decision_note ELSE $4 END, decided_at = NOW()
         WHERE id = $1 AND status = $5 AND ($2 = 'invoiced' OR NOT EXISTS (SELECT 1 FROM recruiter_payments WHERE request_id = $1)) RETURNING id`,
        [current.id, status, attributed, note, current.status]
      );
      if (!updated.rows[0]) return response.status(409).json({ error: 'Cette demande vient de changer. Rechargez la page.' });
    } catch (error) {
      if (error.code === '23505') return response.status(409).json({ error: 'Cet employeur est déjà attribué au partenaire dans une autre demande. Enregistrez ses paiements sur cette première demande.' });
      throw error;
    }
    response.json(await requestById(current.id));
  });

  // Suppression des coordonnées à la demande de l'employeur ; impossible après un paiement (pièce comptable).
  app.delete('/api/admin/recruiter-requests/:id', requireAdmin, async (request, response) => {
    const current = await requestById(request.params.id);
    if (!current) return response.status(404).json({ error: 'Demande introuvable.' });
    const deleted = await pool.query('DELETE FROM recruiter_requests WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM recruiter_payments WHERE request_id = $1) RETURNING id', [current.id]);
    if (!deleted.rows[0]) return response.status(409).json({ error: 'Un paiement est enregistré : cette demande ne peut pas être supprimée.' });
    response.status(204).end();
  });

  // Paiement réellement reçu. months > 1 : abonnement payé d'avance, réparti mois par mois avec le taux de chacun.
  app.post('/api/admin/recruiter-requests/:id/payments', requireAdmin, async (request, response) => {
    const current = await requestById(request.params.id);
    if (!current) return response.status(404).json({ error: 'Demande introuvable.' });
    if (!['validated', 'invoiced'].includes(current.status)) return response.status(409).json({ error: 'Validez la demande avant d’enregistrer un paiement.' });
    const body = request.body || {};
    const kind = PLANS.includes(body.kind) ? body.kind : null;
    const months = kind === 'abonnement' ? Number(body.months || 1) : 1;
    const [amount, taxes, fees] = [toCents(body.amount), toCents(body.taxes), toCents(body.fees)];
    if (!kind) return response.status(400).json({ error: 'Choisissez une publication ou un abonnement.' });
    if (!Number.isInteger(months) || months < 1 || months > 12) return response.status(400).json({ error: 'Nombre de mois invalide (1 à 12).' });
    if (![amount, taxes, fees].every(Number.isFinite) || amount < months) return response.status(400).json({ error: 'Montant invalide.' });
    if (taxes + fees > amount) return response.status(400).json({ error: 'Les taxes et les frais dépassent le montant reçu.' });
    if (!isDay(body.paid_on) || body.paid_on > today()) return response.status(400).json({ error: 'Date de paiement invalide.' });
    const reference = text(body.reference, 120);
    if (!reference) return response.status(400).json({ error: 'Indiquez la référence du paiement.' });
    if (current.payments.some((payment) => payment.reference.toLowerCase() === reference.toLowerCase())) return response.status(409).json({ error: 'Cette référence de paiement est déjà enregistrée.' });

    const active = current.payments.filter((payment) => payment.refunded < payment.amount);
    const taken = new Set(active.filter((payment) => payment.kind === 'abonnement').map((payment) => payment.month_index));
    const indexes = [];
    for (let month = 1; kind === 'abonnement' && indexes.length < months; month++) if (!taken.has(month)) indexes.push(month);
    if (kind === 'publication') indexes.push(null);
    const [amounts, taxParts, feeParts] = [splitCents(amount, months), splitCents(taxes, months), splitCents(fees, months)];
    const rows = indexes.map((month, index) => {
      // Une publication n'est commissionnée que si c'est le tout premier paiement de l'employeur.
      const rate = !current.attributed || (kind === 'publication' && active.length) ? 0 : commissionRate(kind, month ?? 1);
      const parts = { amount: amounts[index], taxes: taxParts[index], fees: feeParts[index], rate };
      return { month, ...parts, commission: commissionCents(parts) };
    });
    const column = (name) => rows.map((row) => row[name]);
    try {
      await pool.query(
        `INSERT INTO recruiter_payments (request_id, kind, month_index, amount, taxes, fees, rate, commission, paid_on, reference)
         SELECT $1, $2, p.month, p.amount, p.taxes, p.fees, p.rate, p.commission, $3::date, $4
         FROM unnest($5::int[], $6::int[], $7::int[], $8::int[], $9::int[], $10::int[]) AS p(month, amount, taxes, fees, rate, commission)`,
        [current.id, kind, body.paid_on, reference, column('month'), column('amount'), column('taxes'), column('fees'), column('rate'), column('commission')]
      );
    } catch (error) {
      if (error.code === '23505') return response.status(409).json({ error: 'Ce paiement vient d’être enregistré. Rechargez la page.' });
      throw error;
    }
    response.status(201).json(await requestById(current.id));
  });

  // Remboursement total ou partiel (montant total remboursé depuis le début). La commission est recalculée ;
  // si elle a déjà été versée, la différence apparaît « à déduire » dans le relevé suivant.
  app.patch('/api/admin/recruiter-payments/:id/refund', requireAdmin, async (request, response) => {
    if (!/^\d{1,18}$/.test(request.params.id)) return response.status(404).json({ error: 'Paiement introuvable.' });
    const payment = (await pool.query(`SELECT ${PAYMENT_COLUMNS} FROM recruiter_payments WHERE id = $1`, [request.params.id])).rows[0];
    if (!payment) return response.status(404).json({ error: 'Paiement introuvable.' });
    const refunded = toCents(request.body?.refunded);
    if (!Number.isFinite(refunded) || refunded <= payment.refunded || refunded > payment.amount) return response.status(400).json({ error: 'Montant remboursé invalide : il ne peut ni baisser ni dépasser le paiement.' });
    await pool.query('UPDATE recruiter_payments SET refunded = $2, commission = $3, approved_at = NULL WHERE id = $1 AND refunded = $4',
      [payment.id, refunded, commissionCents({ ...payment, refunded }), payment.refunded]);
    response.json(await requestById(payment.request_id));
  });

  // Relevé du partenaire : totaux seulement, aucun nom d'employeur.
  async function statement(source, from, to) {
    const [clicks, requests, payments, balance] = await Promise.all([
      pool.query('SELECT COALESCE(SUM(clicks), 0)::int AS n FROM referral_clicks WHERE source = $1 AND day BETWEEN $2::date AND $3::date', [source, from, to]),
      pool.query(
        `SELECT COUNT(*)::int AS received, COUNT(*) FILTER (WHERE attributed)::int AS attributed FROM recruiter_requests
         WHERE source = $1 AND (created_at AT TIME ZONE 'Africa/Kinshasa')::date BETWEEN $2::date AND $3::date`, [source, from, to]),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE p.kind = 'publication')::int AS publications, COUNT(*) FILTER (WHERE p.kind = 'abonnement')::int AS months,
                COALESCE(SUM(p.commission), 0)::int AS commission
         FROM recruiter_payments p JOIN recruiter_requests r ON r.id = p.request_id
         WHERE r.source = $1 AND r.attributed AND p.rate > 0 AND p.refunded < p.amount AND p.paid_on BETWEEN $2::date AND $3::date`, [source, from, to]),
      // Solde : tout ce qui n'est pas encore réglé jusqu'à la fin de la période, reports et déductions compris.
      pool.query(
        `SELECT COALESCE(SUM(p.commission - p.settled), 0)::int AS due, COUNT(*) FILTER (WHERE p.commission <> p.settled AND p.approved_at IS NULL)::int AS to_approve,
                COUNT(*) FILTER (WHERE p.commission <> p.settled)::int AS open, COALESCE(SUM(p.settled), 0)::int AS settled
         FROM recruiter_payments p JOIN recruiter_requests r ON r.id = p.request_id WHERE r.source = $1 AND p.paid_on <= $2::date`, [source, to]),
    ]);
    return { source, partner: REFERRAL_PARTNERS[source], from, to, clicks: clicks.rows[0].n, ...requests.rows[0], ...payments.rows[0], ...balance.rows[0] };
  }
  // Page privée du partenaire : lecture seule, ouverte par un lien secret créé par l'administrateur.
  // Seule l'empreinte du lien est gardée (site_settings) ; en créer un nouveau désactive l'ancien.
  const accessKey = (source) => `partner_access_${source}`;
  const digest = (value) => createHash('sha256').update(String(value)).digest('hex');
  const partnerParam = (value) => (Object.hasOwn(REFERRAL_PARTNERS, String(value || '')) ? String(value) : null);
  const readAccess = async (source) => (await pool.query('SELECT value FROM site_settings WHERE key = $1', [accessKey(source)])).rows[0]?.value || {};
  const saveAccess = (source, value) => pool.query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [accessKey(source), JSON.stringify(value)]);

  app.get('/api/admin/referrals/access/:source', requireAdmin, async (request, response) => {
    const source = partnerParam(request.params.source);
    if (!source) return response.status(404).json({ error: 'Partenaire inconnu.' });
    const access = await readAccess(source);
    response.json({ active: Boolean(access.hash), created_at: access.hash ? access.created_at : null });
  });
  app.post('/api/admin/referrals/access/:source', requireAdmin, async (request, response) => {
    const source = partnerParam(request.params.source);
    if (!source) return response.status(404).json({ error: 'Partenaire inconnu.' });
    const key = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    // names_since : les entreprises inscrites avant l'ouverture de cette page n'ont pas été prévenues, leur nom reste masqué.
    const { names_since: since = now } = await readAccess(source);
    await saveAccess(source, { hash: digest(key), created_at: now, names_since: since });
    response.set('Cache-Control', 'no-store');
    response.status(201).json({ active: true, created_at: now, url: `${siteUrl}/suivi-partenaire#${key}` });
  });
  app.delete('/api/admin/referrals/access/:source', requireAdmin, async (request, response) => {
    const source = partnerParam(request.params.source);
    if (!source) return response.status(404).json({ error: 'Partenaire inconnu.' });
    const { names_since: since } = await readAccess(source);
    await saveAccess(source, since ? { names_since: since } : {});
    response.json({ active: false, created_at: null });
  });

  // Ce que voit le partenaire : nom de l'entreprise, formule, paiements commissionnés et commission.
  // Jamais : contact, e-mail, téléphone, poste, motif de décision ni référence de paiement.
  app.post('/api/partner/overview', async (request, response) => {
    response.set('Cache-Control', 'no-store');
    const key = request.body?.key;
    const row = typeof key === 'string' && /^[\w-]{43}$/.test(key)
      ? (await pool.query("SELECT key, value FROM site_settings WHERE key = ANY($1::text[]) AND value->>'hash' = $2", [Object.keys(REFERRAL_PARTNERS).map(accessKey), digest(key)])).rows[0]
      : null;
    if (!row) return response.status(404).json({ error: 'Ce lien n’est plus valable. Demandez un nouveau lien à Carrières RDC.' });
    const source = Object.keys(REFERRAL_PARTNERS).find((name) => accessKey(name) === row.key);
    const [clicks, requests, payments] = await Promise.all([
      pool.query('SELECT COALESCE(SUM(clicks), 0)::int AS n FROM referral_clicks WHERE source = $1', [source]),
      // Une ligne par entreprise : la demande attribuée d'abord, puis celle à vérifier, puis la plus récente.
      pool.query(
        `SELECT DISTINCT ON (company_key) id, company, plan, status, attributed, created_at, created_at >= $2::timestamptz AS named
         FROM recruiter_requests WHERE source = $1
         ORDER BY company_key, attributed DESC, (status = 'pending') DESC, created_at DESC`, [source, row.value.names_since]),
      pool.query(
        `SELECT p.request_id, p.kind, p.month_index, p.amount, p.taxes, p.fees, p.refunded, p.rate, p.commission, p.settled, p.approved_at,
                to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on
         FROM recruiter_payments p JOIN recruiter_requests r ON r.id = p.request_id
         WHERE r.source = $1 AND r.attributed AND p.rate > 0 ORDER BY p.paid_on, p.id`, [source]),
    ]);
    const sum = (field) => payments.rows.reduce((total, payment) => total + payment[field], 0);
    const companies = requests.rows.sort((a, b) => b.created_at - a.created_at).map((item) => {
      const own = payments.rows.filter((payment) => String(payment.request_id) === String(item.id));
      const paid = own.some((payment) => payment.refunded < payment.amount);
      return {
        name: item.named ? item.company : 'Entreprise inscrite avant l’ouverture de ce suivi',
        plan: item.plan,
        registered_at: item.created_at,
        status: item.attributed ? (paid ? 'paid' : 'validated') : item.status === 'pending' ? 'pending' : 'excluded',
        commission: own.reduce((total, payment) => total + payment.commission, 0),
        payments: own.map((payment) => ({
          kind: payment.kind, month_index: payment.month_index, paid_on: payment.paid_on,
          base: Math.max(0, payment.amount - payment.taxes - payment.fees - payment.refunded),
          rate: payment.rate, commission: payment.commission, status: commissionStatus(payment),
        })),
      };
    });
    response.json({
      partner: REFERRAL_PARTNERS[source], clicks: clicks.rows[0].n, companies,
      commission: sum('commission'), settled: sum('settled'), due: sum('commission') - sum('settled'),
    });
  });

  function period(query) {
    const source = Object.hasOwn(REFERRAL_PARTNERS, String(query?.source || '')) ? query.source : Object.keys(REFERRAL_PARTNERS)[0];
    const to = isDay(query?.to) && query.to <= today() ? query.to : today();
    const from = isDay(query?.from) && query.from <= to ? query.from : `${to.slice(0, 7)}-01`;
    return [source, from, to];
  }

  app.get('/api/admin/referrals/statement', requireAdmin, async (request, response) => response.json(await statement(...period(request.query))));

  // « approve » : relevé accepté par le partenaire. « settle » : argent envoyé par l'administrateur, hors du site.
  app.post('/api/admin/referrals/:action(approve|settle)', requireAdmin, async (request, response) => {
    const [source, from, to] = period(request.body);
    const before = await statement(source, from, to);
    if (!before.open) return response.status(409).json({ error: 'Aucune commission en attente pour cette période.' });
    // Le montant affiché à l'écran doit être celui de la base : évite de valider un relevé qui a changé entre-temps.
    if (Number(request.body?.expected) !== before.due) return response.status(409).json({ error: 'Le solde a changé. Rechargez le relevé.' });
    if (request.params.action === 'approve') {
      await pool.query(
        `UPDATE recruiter_payments p SET approved_at = NOW() FROM recruiter_requests r
         WHERE r.id = p.request_id AND r.source = $1 AND p.paid_on <= $2::date AND p.commission <> p.settled AND p.approved_at IS NULL`, [source, to]);
    } else {
      if (before.to_approve) return response.status(409).json({ error: 'Faites d’abord valider le relevé par le partenaire.' });
      if (before.due < 0) return response.status(409).json({ error: 'Le solde est en votre faveur : il sera déduit du prochain relevé.' });
      await pool.query(
        `UPDATE recruiter_payments p SET settled = p.commission, settled_on = $3::date FROM recruiter_requests r
         WHERE r.id = p.request_id AND r.source = $1 AND p.paid_on <= $2::date AND p.commission <> p.settled AND p.approved_at IS NOT NULL`, [source, to, today()]);
    }
    response.json(await statement(source, from, to));
  });
}
