// Activité du site (tableau de bord admin) ou des seules offres d'une entreprise (espace recruteur) : consultations d'offres et clics « Postuler » dans le temps.
// Lit seulement le journal anonyme announcement_events ; heures et jours de Kinshasa (UTC+1, sans heure d'été).
const KINSHASA_MS = 60 * 60 * 1000;
const PERIODS = {
  '24h': { count: 24, unit: 'hour', format: 'YYYY-MM-DD"T"HH24', length: 13 },
  '7d': { count: 7, unit: 'day', format: 'YYYY-MM-DD', length: 10 },
  '30d': { count: 30, unit: 'day', format: 'YYYY-MM-DD', length: 10 },
  '12m': { count: 12, unit: 'month', format: 'YYYY-MM', length: 7 },
};

// Tranches de la période, de la plus ancienne à celle en cours : « 2026-12-26T14 », « 2026-12-26 » ou « 2026-12 ».
export function activityBuckets(period, now = Date.now()) {
  const { count, unit, length } = PERIODS[period];
  const local = new Date(now + KINSHASA_MS);
  return Array.from({ length: count }, (_, index) => {
    const back = count - 1 - index;
    const [y, m, d, h] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), local.getUTCHours()];
    const time = unit === 'month' ? Date.UTC(y, m - back, 1) : unit === 'day' ? Date.UTC(y, m, d - back) : Date.UTC(y, m, d, h - back);
    return new Date(time).toISOString().slice(0, length);
  });
}

const startOf = (bucket) => new Date(Date.parse(`${bucket.length === 7 ? `${bucket}-01T00` : bucket.length === 10 ? `${bucket}T00` : bucket}:00:00Z`) - KINSHASA_MS);

export async function siteActivity(pool, period, now = Date.now(), organizationId = null) {
  const { format, length } = PERIODS[period];
  const buckets = activityBuckets(period, now);
  const [rows, first] = await Promise.all([
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'Africa/Kinshasa', $2) AS at,
              COUNT(*) FILTER (WHERE kind = 'view')::int AS views, COUNT(*) FILTER (WHERE kind = 'apply')::int AS applies
       FROM announcement_events
       WHERE created_at >= $1 AND ($3::bigint IS NULL OR announcement_id IN (SELECT id FROM announcements WHERE organization_id = $3::bigint))
       GROUP BY 1`,
      [startOf(buckets[0]), format, organizationId]
    ),
    pool.query('SELECT MIN(created_at) AS since FROM announcement_events'),
  ]);
  const byBucket = new Map(rows.rows.map((row) => [row.at, row]));
  const since = first.rows[0]?.since ? new Date(first.rows[0].since) : null;
  const sinceBucket = since ? new Date(since.getTime() + KINSHASA_MS).toISOString().slice(0, length) : null;
  return {
    period,
    since: since ? since.toISOString() : null,
    // Avant le début de la mesure : null (« pas mesuré »), jamais 0.
    points: buckets.map((at) =>
      !sinceBucket || at < sinceBucket
        ? { at, views: null, applies: null }
        : { at, views: byBucket.get(at)?.views || 0, applies: byBucket.get(at)?.applies || 0 }
    ),
  };
}

export function registerActivityRoutes(app, { pool, requireAdmin, requireRecruiter, flushCounters }) {
  const answer = (organizationOf) => (request, response, next) => {
    const period = Object.hasOwn(PERIODS, String(request.query.period)) ? String(request.query.period) : '30d';
    flushCounters()
      .catch(() => {})
      .then(() => siteActivity(pool, period, Date.now(), organizationOf(request)))
      .then((body) => response.json(body))
      .catch(next);
  };
  app.get('/api/admin/stats/activity', requireAdmin, answer(() => null));
  // L'entreprise vient du compte connecté, jamais de l'adresse : un recruteur ne voit que ses offres.
  app.get('/api/recruiter/stats/activity', requireRecruiter, answer((request) => request.user.organization_id));
}
