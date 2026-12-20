// V5 lot PRODUIT, 02 UX-C13 — comparateur par configuration : emplacements (familles et copies), limite globale de 4, retraits sans effet de bord.
// Fenêtre simulée, aucune page ; familles inventées.
import { test } from "node:test";
import assert from "node:assert/strict";

function installWindow() {
  const data = new Map();
  globalThis.window = {
    localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
  };
  globalThis.Event = class { constructor(type) { this.type = type; } };
}
const load = async (tag) => import(`../../components/site/local-list.ts?${tag}`);
const ids = (slots) => slots.map((s) => s.id);

test("UX-C13 : une copie est un emplacement de plus ; la limite de 4 compte familles ET copies, sans retrait silencieux", async () => {
  installWindow();
  const { KEYS, toggleInList, copyCompareSlot, compareSlots } = await load("limite");
  const list = () => JSON.parse(window.localStorage.getItem(KEYS.compare) ?? "[]");
  toggleInList(KEYS.compare, "banc-rivage");
  toggleInList(KEYS.compare, "table-concorde");
  assert.equal(copyCompareSlot("banc-rivage", { key: "PI-900101", qty: "5" }), true);
  assert.deepEqual(ids(compareSlots(list())), ["banc-rivage", "table-concorde", "banc-rivage~1"]);
  toggleInList(KEYS.compare, "kiosque-estuaire");
  assert.equal(toggleInList(KEYS.compare, "corbeille-halte"), "max", "4 emplacements pris : 5e famille refusée");
  assert.equal(copyCompareSlot("table-concorde"), false, "ni une 5e configuration");
  assert.equal(copyCompareSlot("inconnue"), false, "une copie n'existe que pour une famille comparée");
  assert.deepEqual(list(), ["banc-rivage", "table-concorde", "kiosque-estuaire"]);
});

test("UX-C13 : chaque emplacement garde SA configuration ; changer l'une laisse l'autre intacte ; la copie part de la configuration donnée", async () => {
  installWindow();
  const { KEYS, toggleInList, copyCompareSlot, setCompareConfig, compareConfigs, removeCompareSlot } = await load("configs");
  toggleInList(KEYS.compare, "banc-rivage");
  setCompareConfig("banc-rivage", { key: "PI-900101", qty: "5" });
  copyCompareSlot("banc-rivage", compareConfigs()["banc-rivage"]);
  assert.deepEqual(compareConfigs()["banc-rivage~1"], { key: "PI-900101", qty: "5" }, "la copie part de la configuration de l'emplacement copié");
  const before = compareConfigs();
  setCompareConfig("banc-rivage~1", { key: "PI-900102", qty: "10" });
  assert.notEqual(compareConfigs(), before, "référence nouvelle : les abonnés se mettent à jour");
  assert.deepEqual(compareConfigs()["banc-rivage"], { key: "PI-900101", qty: "5" }, "modifier la 2e colonne laisse la 1re intacte (oracle 02)");
  assert.deepEqual(compareConfigs()["banc-rivage~1"], { key: "PI-900102", qty: "10" });
  removeCompareSlot("banc-rivage");
  assert.deepEqual(compareConfigs(), { "banc-rivage": { key: "PI-900102", qty: "10" } }, "l'emplacement repris garde la configuration de la copie");
});

test("UX-C13 : retirer une copie ne retire pas la famille ; retirer l'emplacement de base le fait reprendre par la copie ; retirer la famille oublie ses copies", async () => {
  installWindow();
  const { KEYS, toggleInList, copyCompareSlot, removeCompareSlot, compareSlots, clearList } = await load("retraits");
  const list = () => JSON.parse(window.localStorage.getItem(KEYS.compare) ?? "[]");
  toggleInList(KEYS.compare, "banc-rivage");
  toggleInList(KEYS.compare, "table-concorde");
  copyCompareSlot("banc-rivage");
  copyCompareSlot("banc-rivage");
  removeCompareSlot("banc-rivage~2");
  assert.deepEqual(ids(compareSlots(list())), ["banc-rivage", "table-concorde", "banc-rivage~1"]);
  removeCompareSlot("banc-rivage");
  assert.deepEqual(list(), ["banc-rivage", "table-concorde"], "la famille reste comparée…");
  assert.deepEqual(ids(compareSlots(list())), ["banc-rivage", "table-concorde"], "… dans l'emplacement repris par sa copie");
  copyCompareSlot("table-concorde");
  toggleInList(KEYS.compare, "table-concorde");
  assert.deepEqual(ids(compareSlots(list())), ["banc-rivage"], "la famille retirée (cœur, bouton Comparer) emporte ses copies");
  copyCompareSlot("banc-rivage");
  clearList(KEYS.compare);
  toggleInList(KEYS.compare, "banc-rivage");
  assert.deepEqual(ids(compareSlots(list())), ["banc-rivage"], "« Vider » oublie aussi les copies");
});
