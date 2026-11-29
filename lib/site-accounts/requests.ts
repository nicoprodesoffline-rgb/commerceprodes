import type { Pool } from "pg";
import { accountsEnabled, type Env } from "./config";

/** Cercle C, PR 3 : « Mes demandes » est fermé sauf `SITE_ACCOUNT_REQUESTS_ENABLED=1`, et seulement si les comptes sont ouverts. */
export const accountRequestsEnabled = (env: Env = process.env): boolean => accountsEnabled(env) && env.SITE_ACCOUNT_REQUESTS_ENABLED === "1";

const REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
export const validRequestRef = (ref: string): boolean => REF.test(ref);
export type RequestKind = "quote_request" | "order";
export type Transmission = "recue" | "transmise";
export type RequestSummary = { ref: string; kind: RequestKind; number: string; created_at_utc: string; transmission: Transmission; total_ttc: string | null; document: boolean };
export type RequestLine = { label: string | null; quantity: number; unit_ht: string | null; total_ht: string | null };
export type RequestDetail = RequestSummary & { lines: RequestLine[]; total_ht: string | null; total_tva: string | null; delivery: string | null };

/**
 * Rattache au compte les demandes non effacées dont le contact porte son e-mail confirmé. L'e-mail se relit dans le compte,
 * en SQL : jamais une adresse donnée par l'appelant. Une demande ne se rattache qu'à un compte (clé primaire) ; refaire le
 * geste ne change rien, et un second compte ne la reprend jamais. Un compte non confirmé ne rattache rien, même appelé
 * directement. Seules les demandes numérotées du cercle 5 s'affichent.
 */
export async function linkRequests(pool: Pool, userId: string): Promise<void> {
  await pool.query(
    `INSERT INTO site_account_request (user_id, kind, request_ref)
       WITH account AS (SELECT id, lower(email) AS email FROM site_account_user WHERE id = $1 AND "emailVerified")
       SELECT account.id, 'quote_request', quote_ref FROM site_quote_request JOIN account ON lower(contact ->> 'email') = account.email
        WHERE coordinates_erased_at IS NULL AND number IS NOT NULL
       UNION ALL
       SELECT account.id, 'order', order_ref FROM site_order JOIN account ON lower(contact ->> 'email') = account.email
        WHERE coordinates_erased_at IS NULL AND number IS NOT NULL
     ON CONFLICT (kind, request_ref) DO NOTHING`,
    [userId],
  );
}

// Toute lecture passe par le rattachement au compte de la session : une demande d'un autre compte et une demande inconnue
// donnent la même réponse vide.
const OWNED = `
  SELECT 'quote_request'::text AS kind, q.quote_ref AS ref, q.number, q.created_at_utc, q.acked_at IS NOT NULL AS acked,
         q.document_pdf IS NOT NULL AS has_document, q.amounts, q.delivery, q.created_at
    FROM site_account_request a JOIN site_quote_request q ON a.kind = 'quote_request' AND q.quote_ref = a.request_ref
   WHERE a.user_id = $1 AND q.coordinates_erased_at IS NULL
  UNION ALL
  SELECT 'order', o.order_ref, o.number, o.created_at_utc, o.acked_at IS NOT NULL, o.document_pdf IS NOT NULL, o.amounts, o.delivery, o.created_at
    FROM site_account_request a JOIN site_order o ON a.kind = 'order' AND o.order_ref = a.request_ref
   WHERE a.user_id = $1 AND o.coordinates_erased_at IS NULL`;

type Row = { kind: RequestKind; ref: string; number: string; created_at_utc: string; acked: boolean; has_document: boolean; amounts: Record<string, unknown> | null; delivery: Record<string, unknown> | null };
const money = (v: unknown): string | null => (typeof v === "string" && /^(0|[1-9][0-9]{0,8})\.[0-9]{2}$/.test(v) ? v : null);
function summary(r: Row): RequestSummary {
  // Le PDF ne se montre qu'une fois la demande transmise, comme sur le lien privé de suivi.
  return { ref: r.ref, kind: r.kind, number: r.number, created_at_utc: r.created_at_utc, transmission: r.acked ? "transmise" : "recue",
    total_ttc: money(r.amounts?.["total_ttc"]), document: r.acked && r.has_document };
}

export async function listRequests(pool: Pool, userId: string): Promise<RequestSummary[]> {
  const { rows } = await pool.query<Row>(`SELECT * FROM (${OWNED}) owned ORDER BY created_at DESC, ref LIMIT 200`, [userId]);
  return rows.map(summary);
}

export async function readRequest(pool: Pool, userId: string, ref: string): Promise<RequestDetail | null> {
  if (!validRequestRef(ref)) return null;
  const { rows } = await pool.query<Row>(`SELECT * FROM (${OWNED}) owned WHERE ref = $2`, [userId, ref]);
  const row = rows[0];
  if (!row) return null;
  const lines = row.kind === "quote_request"
    ? await pool.query<{ label: string | null; quantity: number; unit_ht: string | null; total_ht: string | null }>(
      `SELECT l.item_label AS label, l.quantity, l.unit_amount AS unit_ht, l.line_total_ht AS total_ht
         FROM site_quote_line l JOIN site_quote_request q ON q.id = l.quote_id WHERE q.quote_ref = $1 ORDER BY l.line_no`, [ref])
    : await pool.query<{ label: string | null; quantity: number; unit_ht: string | null; total_ht: string | null }>(
      `SELECT l.item_label AS label, l.quantity, l.unit_amount AS unit_ht, l.line_total AS total_ht
         FROM site_order_line l JOIN site_order o ON o.id = l.order_id WHERE o.order_ref = $1 ORDER BY l.line_no`, [ref]);
  const label = row.delivery?.["label"];
  return { ...summary(row), lines: lines.rows.map((l) => ({ label: l.label, quantity: l.quantity, unit_ht: money(l.unit_ht), total_ht: money(l.total_ht) })),
    total_ht: money(row.amounts?.["total_ht"]), total_tva: money(row.amounts?.["total_tva"]), delivery: typeof label === "string" ? label : null };
}

/** Le PDF déposé par la Factory, seulement pour une demande transmise et rattachée à ce compte. */
export async function readDocument(pool: Pool, userId: string, ref: string): Promise<{ number: string; pdf: Buffer } | null> {
  if (!validRequestRef(ref)) return null;
  const { rows } = await pool.query<{ number: string; pdf: Buffer | null }>(
    `SELECT q.number, q.document_pdf AS pdf FROM site_account_request a JOIN site_quote_request q ON a.kind = 'quote_request' AND q.quote_ref = a.request_ref
      WHERE a.user_id = $1 AND a.request_ref = $2 AND q.coordinates_erased_at IS NULL AND q.acked_at IS NOT NULL
     UNION ALL
     SELECT o.number, o.document_pdf FROM site_account_request a JOIN site_order o ON a.kind = 'order' AND o.order_ref = a.request_ref
      WHERE a.user_id = $1 AND a.request_ref = $2 AND o.coordinates_erased_at IS NULL AND o.acked_at IS NOT NULL`,
    [userId, ref],
  );
  const row = rows[0];
  return row?.pdf ? { number: row.number, pdf: row.pdf } : null;
}
