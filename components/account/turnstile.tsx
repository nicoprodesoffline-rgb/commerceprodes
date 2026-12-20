"use client";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
declare global { interface Window { turnstile?: { render: (el: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void } } }
export function Turnstile({ siteKey, action, nonce, onToken }: { siteKey: string; action: "signup" | "reset" | "quote" | "contact"; nonce?: string; onToken: (token: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ready || !el.current || !window.turnstile) return;
    const widget = window.turnstile.render(el.current, { sitekey: siteKey, action, callback: onToken, "expired-callback": () => onToken(""), "error-callback": () => { onToken(""); setFailed(true); }, language: "fr", size: "flexible" });
    return () => window.turnstile?.remove(widget);
  }, [ready, siteKey, action, onToken]);
  if (!siteKey) return null;
  return <div><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" nonce={nonce} onReady={() => setReady(true)} onError={() => setFailed(true)} /><div ref={el} />{failed && <p role="alert" className="text-sm text-signal">Le défi est indisponible. Réessayez dans un instant en rechargeant la page.</p>}</div>;
}
