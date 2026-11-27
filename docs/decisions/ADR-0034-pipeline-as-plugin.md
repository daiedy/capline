# ADR-0034: The pipeline runs as a plugin: two roots, one command, switches in the project

Date: 2026-11-27. Status: accepted (user, 2026-11-25, step 6 of the extraction).
<!-- On acceptance replace the whole Status sentence with the accepted form; never append to the proposed one. -->

## Context
The pipeline files were written to live inside the project they serve: a script found the project two levels above itself, a prompt said `node scripts/wiki.mjs`, the hooks were wired in the project's `.claude/settings.json`, and a team that did not want a gate edited the script. In a Claude Code plugin none of this holds. The files live in the plugin folder, which is replaced on every update; the project is somewhere else; a project can enable or disable a plugin as a whole, never one of its hooks. A trial plugin (`docs/extraction/SPIKE.md`) showed what Claude Code gives a plugin to work with.

## Decision
1. **Two roots.** `repoRoot()` answers the project: `CLAUDE_PROJECT_DIR` when Claude Code runs the script, else the top of the git checkout around the working directory. `pluginRoot()` answers the plugin folder, for the plugin's own files only: the text bundles, the price table, the scripts it starts. No script derives the project from its own location.
2. **Hooks.** `hooks/hooks.json` wires every hook as `node "${CLAUDE_PLUGIN_ROOT}/scripts/hooks/<name>.mjs"`.
3. **Agents.** Claude Code names a plugin agent `capline:<type>`. `agentRole()` strips the plugin for the role tables (briefs, phases); the records keep the name as given. `agentMaxTurns()` reads the agents of the plugin under both names and the project's own agents in `.claude/agents`, which win for a bare type.
4. **One command.** `bin/capline` starts every script: `capline wiki`, `backlog`, `registry`, `api-docs`, `gen-wiki`, `check-docs`, `metrics`, `brief`, `check-feature`, `prune-feature`, `watch-releases`. Claude Code puts the folder on the PATH of its Bash tool; a terminal or a CI job calls it by path. Prompts, rules, skills and the messages of the scripts name the command, never a script path or an npm script of the project.
5. **The CAP runtime is the project's.** `gen-registry.mjs` and `wiki.mjs` load `@sap/cds` through `projectRequire(root)`. The plugin has no dependency to install.
6. **Switches belong to the project.** `.claude/pipeline.json` (ADR-0033) gains: `gates` (every hook by its name, the parts of the Stop gate, every file check), `test` (command and time limit, or `false`), `languages` (the bundles kept in step), `tracker` (`github` or `none`), `protected` (`add`, `remove`). Every key has a default and a value of the wrong kind falls back to it: a mistake never switches a gate off. The file sits under `.claude/**`, which is protected, so an agent cannot switch its own gates.
7. **No silent gap.** Where a project has a shape the checks do not cover (CAP Java, TypeScript under `srv/`, no test command, a CAP runtime that is not installed, a mistake in the configuration), SessionStart says so by name.
8. **Lessons have two destinations.** `/retro` puts a lesson about the project into the project's files and files a lesson about the stack or the pipeline as an issue in the plugin repository.
9. **Tests.** The hook tests run the scripts from the plugin folder with a sandbox named as the project. The tests that need a real application use a pinned checkout of the source project, daiedy/Test_CAP (`npm run sample`).

## Alternatives
| Option | Why rejected |
|---|---|
| The install command copies the scripts into each project | Every project would hold a copy that ages, and an update of the plugin would not reach it |
| `${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs` in prompts and rules | The variable is replaced in skill text only; a rule copied into a project and a CI job have no such variable |
| A plugin option (`userConfig`) for the switches | An option is personal and per user; a gate is a decision of the project and is shared through git |
| The switches as a key of the project's `settings.json` | Claude Code owns that file and its keys |
| A check of the registry on every project | A project without a CAP model, or before its first generation, has nothing to compare; the gate applies where `docs/registry` exists |
| A sample application written for the tests | The source project is a real application with a registry, a wiki and API documents; a written sample would test less |

## Consequences
- The plugin loads and works in a project without copying a script: a headless session on an empty project ran SessionStart from the plugin and wrote `.pipeline/` into the project; `capline` was found by the Bash tool.
- The defaults are still those of the source project: `npm test`, `test/`, JavaScript, GitHub. They are named in the configuration now, and the differences are said at session start. The statements in the prompts that assume them (`docs/extraction/AUDIT.md`, group D) are not rewritten yet.
- The list of protected paths no longer names the pipeline's own scripts. The self-protection of the pipeline is the plugin folder being outside the project.
- `skills/retro/SKILL.md` grew from 4,017 to 4,449 bytes for decision 8; the ceilings of 32 other files went down to their sizes (`test/prompt-budget.json`).
- Open: which folder is the project in a `claude --worktree` session; the `SubagentHandback` matcher from a plugin hook (not exercised by a headless session); Windows, where `bin/capline` needs a `.cmd` beside it; an install command that writes `CLAUDE.md`, the rules, the configuration and the CI workflow into a project.
- Found on the way, not changed: the Stop gate compares the list of changed code files with the list of its last pass, not their content, so a second edit of the same files after a green gate does not run it again.

## Sources
- `docs/extraction/SPIKE.md`, `docs/extraction/AUDIT.md` (findings 1 to 5).
- `docs/decisions/ADR-0033-application-neutral-pipeline.md`.
