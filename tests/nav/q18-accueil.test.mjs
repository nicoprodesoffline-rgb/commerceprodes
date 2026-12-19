import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Q18-006 : l'entrée de la gamme dans le menu dit « La gamme PRO-INTENS® », même adresse, même condition", () => {
  assert.match(read("app/layout.tsx"), /own_range === true\)\) shopEntries\.push\(\{ href: "\/gamme-pro-intens", label: "La gamme PRO-INTENS®" \}\)/);
});

test("Q18-009 : le nombre de références est un peu plus grand et plus lisible que les mentions d'avant (12 px grisés)", () => {
  const rule = read("components/home/home.css").match(/\.mag-home \.services-facts \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /font-size: 15px;/);
  assert.match(rule, /font-weight: 620;/);
  assert.match(rule, /color: var\(--h-ink\);/);
});
