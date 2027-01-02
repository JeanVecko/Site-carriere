// Passage de secours : certains réseaux mobiles n'arrivent pas à joindre l'adresse de l'API (onrender.com).
// Dans ce cas, les envois publics ci-dessous repassent par le site (/api/relais/…), qui les transmet à l'API.
// Liste fermée : ni administration, ni espace recruteur, ni connexion.
const RELAYED: [method: string, path: RegExp][] = [
  ["POST", /^\/alerts(\/(confirm|unsubscribe))?$/],
  ["POST", /^\/messages$/],
  ["POST", /^\/recruiter-requests$/],
  ["POST", /^\/partner\/overview$/],
  ["POST", /^\/announcements\/\d+\/(flag|applications)$/],
  ["GET", /^\/surveys\/[a-z0-9-]+$/],
  ["POST", /^\/surveys\/[a-z0-9-]+$/],
];

export function canRelay(method: string, path: string): boolean {
  const pathname = path.split("?")[0];
  return RELAYED.some(([allowed, pattern]) => allowed === method.toUpperCase() && pattern.test(pathname));
}
