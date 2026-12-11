# Changelog

What changed in the plugin, newest first. A prompt, rule or skill that grows is named here with its new size (ADR-0018).

## Unreleased

- Proof on three public CAP projects (`docs/extraction/PROOF.md`, ADR-0036). What it changed:
  - A tool runs only from the project's own install, never through `npx`: a project without Prettier or ESLint no longer gets one fetched. An app's linter runs where the app declares it; "not installed" is said only for a declared one.
  - An edited `.cds` file is compiled with the project's CAP runtime, not with the machine's `cds` command.
  - A protected file that was already changed when a session began does not block the Stop gate or a hand-over until it changes again (`lib/session-baseline.mjs`).
  - A project may be one folder of a repository: the gates see its files under their own names, `capline` finds it from any folder below it, and a root without a model names the CAP projects below.
  - The registry, the edit checks, the MCP rules and the hand-over lint read TypeScript handlers; the registry connects an app with a relative service address to its service and no longer calls a Java project's logic declarative.
  - `ui5.yaml`: `ui5.dependencies` is asked for only with UI5 CLI 1 or 2. The environment line compares only versions the project's `STACK.md` states. The first configuration names each language once. The wiki audit names a field once. The release watcher keeps its state in the project.
  - `/capline:init` stops for a restart after the first write; the architect may write under `docs/architecture/` for that one task. `skills/init/SKILL.md` 2,898 to 3,235 bytes, `agents/architect.md` 5,422 to 5,521 bytes.
- `capline init` sets the pipeline up in a project and updates it (ADR-0035): the path rules, the `CLAUDE.md` block, the MCP servers, the read denials, the first configuration, the document skeletons, the registry. `.claude/capline.lock.json` records what it wrote; a file the project changed is kept, and an unchanged recorded file is no protected write for the gates. New skill `/capline:init` (2,898 bytes). Session start says when a project is not set up or was set up by another version.
- The skills are typed with the plugin's name, `/capline:feature`; the prompt marker of the metrics records the skill alone. Five files grew by the prefix: `rules/pipeline-config.md` 6,202 to 6,210 bytes, `skills/backlog` 2,610 to 2,634, `skills/feature` 8,752 to 8,776, `skills/spec` 1,926 to 1,942, `skills/upstream-check` 4,578 to 4,586.
- Hooks start through `bin/capline-hook`, which finds Node.js for a session that has none on its PATH; child commands get the usual install locations behind the PATH, not before it.
- Fix: the Stop gate ran no tests when a changed file changed again after a green pass. It now fingerprints the content of the changed code, not the list of its paths.
- The API documents are generated only where the project has `@cap-js/openapi` installed.
- The pipeline runs as a plugin (ADR-0034). The scripts take the project from `CLAUDE_PROJECT_DIR` and their own files from the plugin folder; `hooks/hooks.json` wires the hooks; `capline` is the one command for every script; a plugin agent (`capline:<type>`) gets the brief, the phase and the turn limit of its role; `@sap/cds` is loaded from the project.
- Project switches in `.claude/pipeline.json`: `gates`, `test`, `languages`, `tracker`, `protected`, beside `wiki.areas`. SessionStart names where a project differs from what the checks cover.
- The protected list no longer names the pipeline's own scripts. The Stop gate checks the registry only where `docs/registry` exists.
- `/retro` has two destinations: the project's files for a lesson about the project, an issue in the plugin repository for a lesson about the stack or the pipeline. `skills/retro/SKILL.md` grew from 4,017 to 4,449 bytes; the recorded sizes of 32 other files went down to their actual sizes.
- Tests: 199 in 19 files, run against the plugin folder and a pinned checkout of the source project.

## 0.0.1

- The pipeline files of daiedy/Test_CAP at `ea7ed81`, laid out as a marketplace with one plugin.
