/**
 * Cercle 3 (3.26, B14) — POST /api/site/content/preview : l'aperçu d'une page en brouillon (docs/contracts/c0_site_v2.md §4.5). Même porte et même clé de publication que les contenus ;
 * `evaluatePreview` (c0v2/ts/src/content.ts) décide. Un aperçu accepté est GARDÉ sous un jeton tiré par le SITE ; il n'est jamais activé, ne touche aucun contenu servi, et n'a pas d'accusé.
 */
import { evaluateFamilyPdfPreview, evaluateFamilyPreview, evaluatePreview, FAMILY_PDF_CONTRACT_VERSION, FAMILY_PREVIEW_CONTRACT_VERSION, PREVIEW_MAX_BYTES } from "../../c0v2/ts/src/content";
import { isHex64 } from "../../c0/ts/src/formats";
import { SCOPE_PUBLISH, keyHasScope } from "../../c0/ts/src/signing";
import { isObject, parseBytes, type Json } from "../../c0/ts/src/jsonc";
import { getActiveGeneration } from "../site-db/generation";
import { savePreview } from "./preview-store";
import { HEADER_KEY_ID, HEADER_SIGNATURE, serverNowUtc, type HeaderSource, type ReceiverDeps, type ReceiverResponse } from "./receiver";
import { utf8 } from "../../c0/ts/src/jsonc";

export const MAX_PREVIEW_BYTES = PREVIEW_MAX_BYTES;
/** §4.6 : au-delà de 1 Mio, un aperçu de famille est refusé au transport, avant l'évaluateur (`PREVIEW_MAX_BYTES` est le plafond des deux évaluateurs). */
const anyVersionOf = (version: string): string => version.replace(/v\d+$/, "");
/** Les deux documents d'un produit non créé : la page (§4.6) et la fiche PDF (§4.7), chacun avec son évaluateur et son adresse. */
const FAMILY_KINDS = [
  { prefix: anyVersionOf(FAMILY_PREVIEW_CONTRACT_VERSION), evaluate: evaluateFamilyPreview, suffix: "" },
  { prefix: anyVersionOf(FAMILY_PDF_CONTRACT_VERSION), evaluate: evaluateFamilyPdfPreview, suffix: "/pdf" },
] as const;

function json(status: number, value: unknown): ReceiverResponse {
  return { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, body: utf8(JSON.stringify(value)) };
}

export async function storePreview(deps: ReceiverDeps, body: Uint8Array, headers: HeaderSource): Promise<ReceiverResponse> {
  const keyId = headers.get(HEADER_KEY_ID);
  const signature = headers.get(HEADER_SIGNATURE);
  if (!keyHasScope(deps.config.keyring, keyId, SCOPE_PUBLISH) || !isHex64(signature)) {
    return json(401, { accepted: false, outcome: "REJECTED", operation: "PREVIEW", error_codes: ["SIGNATURE_INVALID"], stage: "transport_gate" });
  }
  const family = familyDocument(body);
  if (family !== null) return storeFamilyPreview(deps, body, family, keyId as string, signature as string);
  const active = await getActiveGeneration(deps.pool);
  const catalogue: Json = active !== null && active.snapshot !== null ? (active.snapshot as unknown as Json) : { categories: [], families: [], media_refs: [] };
  const now = (deps.now ?? serverNowUtc)();
  const result = evaluatePreview(body, { key_id: keyId as string, signature: signature as string }, catalogue, now, deps.config.keyring);
  if (!result.accepted) {
    return json(result.error_codes[0] === "SIGNATURE_INVALID" ? 401 : 422, { accepted: false, outcome: result.outcome, operation: "PREVIEW", error_codes: result.error_codes, stage: result.stage, detail: result.detail });
  }
  const id = await savePreview(deps.pool, body, result.expires_at_utc as string);
  return json(200, { accepted: true, outcome: "PREVIEW_STORED", path: `/apercu/${id}`, expires_at_utc: result.expires_at_utc });
}

type FamilyRoute = { doc: Record<string, unknown>; kind: (typeof FAMILY_KINDS)[number] };

/** Le document lu seulement pour l'aiguiller (« un produit non créé », toute version) et connaître ses images ; l'évaluateur juge ensuite les octets. */
function familyDocument(body: Uint8Array): FamilyRoute | null {
  let parsed: Json;
  try {
    parsed = parseBytes(body, body.length);
  } catch {
    return null; // illisible : l'évaluateur d'aperçu de page répond PAYLOAD_MALFORMED, comme avant
  }
  if (!isObject(parsed)) return null;
  const version = parsed["contract_version"];
  const kind = typeof version === "string" ? FAMILY_KINDS.find((k) => version.startsWith(k.prefix)) : undefined;
  return kind ? { doc: parsed as Record<string, unknown>, kind } : null;
}

/** Q18-062 (§4.6) et Q18-012 (§4.7) : même route, même porte, même table ; les images citées doivent déjà être chez le SITE (même empreinte et même taille). */
async function storeFamilyPreview(deps: ReceiverDeps, body: Uint8Array, { doc, kind }: FamilyRoute, keyId: string, signature: string): Promise<ReceiverResponse> {
  if (body.length > PREVIEW_MAX_BYTES) return json(413, { accepted: false, outcome: "REJECTED", operation: "PREVIEW", error_codes: ["BODY_TOO_LARGE"], stage: "transport_gate" });
  const media = Array.isArray(doc["media"]) ? (doc["media"] as unknown[]) : [];
  const cited = media.flatMap((m) => (typeof m === "object" && m !== null && isHex64((m as { sha256?: unknown }).sha256 as string) ? [(m as { sha256: string }).sha256] : []));
  const { rows } = cited.length === 0 ? { rows: [] } : await deps.pool.query("SELECT sha256, size FROM site_media WHERE sha256 = ANY($1::char(64)[])", [cited]);
  const held = rows.map((r: { sha256: string; size: string | number }) => ({ sha256: r.sha256, size: Number(r.size) }));
  const now = (deps.now ?? serverNowUtc)();
  const result = kind.evaluate(body, { key_id: keyId, signature }, held, now, deps.config.keyring);
  if (!result.accepted) {
    return json(result.error_codes[0] === "SIGNATURE_INVALID" ? 401 : 422, { accepted: false, outcome: result.outcome, operation: "PREVIEW", error_codes: result.error_codes, stage: result.stage, detail: result.detail });
  }
  const id = await savePreview(deps.pool, body, result.expires_at_utc as string);
  return json(200, { accepted: true, outcome: "PREVIEW_STORED", path: `/apercu/${id}${kind.suffix}`, expires_at_utc: result.expires_at_utc });
}
