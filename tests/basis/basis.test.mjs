// Friction 14 — la règle du regroupement de la base fiscale (fonction pure) : node --test tests/basis/*.test.mjs (Node 22, types retirés à l'import).
import { test } from "node:test";
import assert from "node:assert/strict";
import { basisNoticeText, totalBasisLabel, uniformBasis } from "../../components/site/format.ts";

test("toutes les lignes « non précisée » : regroupées, dites une fois", () => {
  assert.deepEqual(uniformBasis(["UNQUALIFIED", "UNQUALIFIED", "UNQUALIFIED"]), { uniform: true, basis: "UNQUALIFIED" });
  assert.deepEqual(uniformBasis(["UNQUALIFIED"]), { uniform: true, basis: "UNQUALIFIED" });
});

test("jamais de regroupement pour une base qualifiée, inconnue, mêlée ou absente : chaque ligne garde la sienne", () => {
  for (const bases of [["HT", "HT"], ["HT"], [null], [undefined], [""], ["UNQUALIFIED", "HT"], ["UNQUALIFIED", null], ["UNQUALIFIED", "TTC"], []]) {
    assert.deepEqual(uniformBasis(bases), { uniform: false }, JSON.stringify(bases));
  }
});

// Réalignés le 13/12/2026 sur d5449845 (1/11, « plain price labels », issue #74), qui a rendu volontairement vides la formule neutre et la
// mention d'une base non déclarée (tests/nav/basis.test.mjs suivi dans ce commit, celui-ci oublié). La règle gardée : une base n'est
// jamais affirmée si la publication ne la déclare pas, et « HT » n'est jamais dit sur un total qui mêle des lignes d'autres bases.
test("le bandeau ne commente pas une base non déclarée : ni texte, ni HT, ni TTC (d5449845)", () => {
  const text = basisNoticeText();
  assert.equal(text, "");
  assert.doesNotMatch(text, /HT|TTC/);
});

test("la base d'un TOTAL : « HT » seulement si toutes les lignes chiffrées sont HT ; sinon rien, jamais une base affirmée à tort (d5449845)", () => {
  assert.equal(totalBasisLabel(["HT", "HT"]), "HT");
  assert.equal(totalBasisLabel(["HT"]), "HT");
  for (const bases of [[], [null], [undefined, ""], ["UNQUALIFIED", "UNQUALIFIED"], ["TTC"], ["HT", "UNQUALIFIED"], ["UNQUALIFIED", "HT"], ["HT", null], ["HT", "TTC"], ["UNQUALIFIED", null], ["HT", "UNQUALIFIED", "TTC"]]) {
    assert.equal(totalBasisLabel(bases), "", JSON.stringify(bases));
  }
});
