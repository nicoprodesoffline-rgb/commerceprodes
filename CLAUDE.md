# CLAUDE.md — Shared Coding Agent Contract

Applies to Claude Code, Codex, and any agent working in this repo unless a task explicitly overrides it. A Claude Code session never calls or delegates to Codex (owner rule): Codex credits are reserved exclusively for ChatGPT; Codex is not used by the coding team, directly or indirectly, for any task.

## The Twelve Rules

1. Think before coding. State assumptions and uncertainty. Ask before guessing on ambiguous, costly, destructive, or irreversible work.
2. Simplicity first. Build the minimum code that solves the request. No speculative features or abstractions for one-off use.
3. Surgical changes. Touch only what is needed. Do not refactor, reformat, or "improve" adjacent code without a reason tied to the task.
4. Goal-driven execution. Define success criteria and iterate until they are verified or honestly blocked.
5. Use models for judgment calls only. Deterministic routing, retries, transforms, status handling, auth checks, and parsing belong in code.
6. Token budgets are real. Load relevant context dynamically; summarize heavy outputs; checkpoint before context gets noisy.
7. Surface conflicts. When patterns disagree, choose the more recent/tested one, explain why, and flag cleanup. Do not average patterns.
8. Read before writing. Before editing a file, understand its exports, caller path, and nearby utilities.
9. Tests verify intent. A test that would still pass after the business rule breaks is not enough.
10. Checkpoint long work. After each significant step, record what changed, what was verified, and what remains.
11. Convention beats novelty. Match the repo's current style even when another style seems nicer.
12. Fail loud. Do not hide skipped checks, partial runs, uncertainty, or warnings behind "done".

## Harness Ratchet

Every repeated or costly agent mistake should become a durable improvement: a rule, script, test, hook, eval, skill, memory entry, or context-loading rule. Add constraints only for observed failures or clear risks.

## Security

Never read, print, write, commit, or summarize secrets. `.env*`, keys, credentials, private config, Vercel env output, and production tokens are blocked by policy and should use dummy test equivalents.

## Commerce Overlay

- Read `AGENTS.md` before non-trivial work.
- Treat deploy, SQL migration, auth, checkout, import, and email flows as high-risk.
- Use browser verification for visible UI changes when possible.
- Use `node scripts/agent_ops/quality-gate.mjs` before merge.
- Update the owner's tracking board at every status transition of a task (dispatch, review, test, blocker, resolution, delivery), on the same card, with SHA and proof — never only at end of day or at deployment.

## CI — Factory Lab

- Ce dépôt est **public** : aucun runner self-hosted Factory ne doit y être branché (du code de PR externe
  s'exécuterait sur la machine). Pas de CI ici à ce jour ; avant d'en créer une, faire décider Nico
  (passer le dépôt en privé, ou autre vérification).
- Ne jamais utiliser de runner GitHub-hosted (`ubuntu-latest`, `windows-latest`, `macos-latest`), ni en repli, ni en rerun,
  ni en `schedule:` sans destinataire nommé. Runner absent = job en file : on attend, on ne contourne pas
  (pas de `gh workflow enable`, pas de `gh pr merge --admin`).
- Dev : tests locaux proportionnés. Livraison : une PR, CI finale sur la Factory, preuve lue sur l'API
  (`run_id`, `head_sha`, `runner_name` = `factorylab-*`, nombre de tests).
- Ajouter ou modifier une CI : [runbook « ajouter la CI Factory à un dépôt »](https://github.com/nicoprodesoffline-rgb/factory-lab-operations/blob/p4/lab-dev-preparation/runbooks/P8_ADD_FACTORY_CI_TO_REPO.md). Règles complètes :
  [politique CI commune](https://github.com/nicoprodesoffline-rgb/factory-lab-operations/blob/p4/lab-dev-preparation/policy/claude-ci/CLAUDE_CI_POLICY.md) (factory-lab-operations#12).
