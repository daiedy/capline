# capline

An agentic delivery pipeline for SAP CAP and Fiori projects, packaged as a Claude Code plugin.

**Status: extraction in progress. The plugin is not installable yet.** This repository holds the pipeline files as they run in their source project, laid out as a plugin. The steps that make them work from a plugin are listed below.

## What the pipeline does

- A feature goes from a wish to merged code through fixed phases: plan, backend, UI, verification in a browser, review, documentation. A gate closes each phase.
- Each phase belongs to a role agent: architect, UX designer, backend and UI developers, testers, UI verifier, reviewer, documentation keeper.
- Hooks check instead of trusting: linters after every edit, protected files, the documentation the framework's MCP servers must be asked for, a green test run before a session ends.
- The project documents itself: a registry generated from the model and the manifests, a business-rules wiki with a link graph and lookup commands, a pattern catalogue with one approved way per task, the cost of every feature.

The plugin is tied to this stack on purpose. It is meant to attach to an existing CAP project and take over the patterns that project already has, or to start a new project from its defaults.

## Where it comes from

The pipeline grew inside [daiedy/Test_CAP](https://github.com/daiedy/Test_CAP), a small CAP and Fiori Elements application used as its testbed. This repository starts with a fresh history from commit `ea7ed81` of that repository (pull request 72, CI green). The earlier history, the application and the records of the features built with the pipeline stay there.

## Layout

| Path | Content |
|---|---|
| `.claude-plugin/marketplace.json` | The marketplace with one plugin |
| `plugins/capline/` | The plugin |
| `plugins/capline/agents/`, `skills/` | 11 role agents and 13 skills |
| `plugins/capline/scripts/` | Hook scripts, their libraries and the command line tools (wiki, registry, metrics, backlog) |
| `plugins/capline/templates/` | Reference files for new code and for the feature documents |
| `plugins/capline/rules/` | Path rules. A plugin cannot load them; the install command will copy them into a project |
| `plugins/capline/project/` | What a project needs beside the plugin, as it is in the source project: the hook wiring (`settings.json`) and the MCP servers (`mcp.json`) |
| `test/` | The tests of the scripts and hooks |
| `docs/decisions/` | The decision records of the pipeline |
| `docs/extraction/` | The record of the extraction: the audit of every rule, the sorting of the knowledge, the trial plugin |
| `docs/metrics/` | Definitions of the cost and time metrics |

## Extraction steps

| Step | State |
|---|---|
| 1. Audit of every rule statement: stack fact, fact under a condition, choice of the source project, application detail | Done, `docs/extraction/AUDIT.md` |
| 2. Sorting of the decision records and the pattern catalogue | Done at the level of whole records, `docs/extraction/KNOWLEDGE.md` |
| 3. Trial plugin for the points the Claude Code documentation leaves open | Done, `docs/extraction/SPIKE.md` |
| 4. The pipeline files name no application | Done in the source project, `docs/decisions/ADR-0033-application-neutral-pipeline.md` |
| 5. This repository | Done: the import |
| 6. Adapt the code to life in a plugin | Not started |
| 7. Install command that reads a project and writes its configuration | Not started |
| 8. Proof on other CAP projects | Not started |
| 9. Switch the source project to the plugin | Not started |
| 10. Manuals | Not started |

## What does not work yet

- **Hooks are not wired.** The scripts find the project root from their own location, which inside a plugin is the plugin folder. There is no `hooks/hooks.json` until they read `CLAUDE_PROJECT_DIR`.
- **Skills and agents call `node scripts/...`** relative to the project, and the agents' tool lists name the MCP servers of the source project.
- **The tests do not run here.** There is no `package.json`; `test/api-docs.test.js` and `test/wiki.test.js` need a sample CAP project; `test/project-config.test.js` checks the names of the source project.
- **The pattern catalogue is not here.** It still carries the examples of the source application and is separated from them first.

## Decisions taken

- The first version keeps the defaults of the source project and opens three switches: the languages of the texts, the test command, the tracker of the backlog. Where a project differs in another way, the pipeline says so instead of checking nothing.
- A project's CI gets the pipeline scripts by checking out this repository at a tag.
- The repository is private during the extraction and public from the first working version.

## Licence

None yet. Apache-2.0 is planned for the first public version, once the rights to publish are confirmed.
