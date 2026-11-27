# Changelog

What changed in the plugin, newest first. A prompt, rule or skill that grows is named here with its new size (ADR-0018).

## Unreleased

- The pipeline runs as a plugin (ADR-0034). The scripts take the project from `CLAUDE_PROJECT_DIR` and their own files from the plugin folder; `hooks/hooks.json` wires the hooks; `capline` is the one command for every script; a plugin agent (`capline:<type>`) gets the brief, the phase and the turn limit of its role; `@sap/cds` is loaded from the project.
- Project switches in `.claude/pipeline.json`: `gates`, `test`, `languages`, `tracker`, `protected`, beside `wiki.areas`. SessionStart names where a project differs from what the checks cover.
- The protected list no longer names the pipeline's own scripts. The Stop gate checks the registry only where `docs/registry` exists.
- `/retro` has two destinations: the project's files for a lesson about the project, an issue in the plugin repository for a lesson about the stack or the pipeline. `skills/retro/SKILL.md` grew from 4,017 to 4,449 bytes; the recorded sizes of 32 other files went down to their actual sizes.
- Tests: 175 in 17 files, run against the plugin folder and a pinned checkout of the source project.

## 0.0.1

- The pipeline files of daiedy/Test_CAP at `ea7ed81`, laid out as a marketplace with one plugin.
