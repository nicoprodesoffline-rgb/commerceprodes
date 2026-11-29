export type Env = Record<string, string | undefined>;
export const accountsEnabled = (env: Env = process.env): boolean => env.SITE_ACCOUNTS_ENABLED === "1";
export const LINK_SECONDS = 15 * 60;
export function accountConfig(env: Env = process.env) {
  const secret = env.SITE_ACCOUNTS_SECRET;
  const origin = new URL(env.SITE_PUBLIC_ORIGIN || "https://configuration-absente.example.invalid");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (!secret || secret.length < 32 || !env.SITE_PUBLIC_ORIGIN || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/" || (origin.protocol !== "https:" && !(local && origin.protocol === "http:"))) throw new Error("SITE_ACCOUNTS_CONFIG_INVALID");
  return { secret, origin: origin.origin, secure: !local || origin.protocol === "https:" };
}
export type Registration = { name: string; email: string; password: string; phone: string; customerType: string };
export const validEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);
export function registration(body: Record<string, unknown>): Registration | null {
  const { name, email, password, phone, customerType } = body;
  if (typeof name !== "string" || !name.trim() || name.length > 120 || /[\x00-\x1f\x7f]/.test(name) || !validEmail(email) || typeof password !== "string" || password.length < 15 || password.length > 128 || typeof phone !== "string" || !/^[+0-9 ().-]{6,30}$/.test(phone) || phone.replace(/\D/g, "").length < 6 || typeof customerType !== "string" || !["collectivite", "particulier", "entreprise", "autres"].includes(customerType)) return null;
  return { name: name.trim(), email: email.trim().toLowerCase(), password, phone, customerType };
}
