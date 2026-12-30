# ADR-0035: The install command writes the project's files and keeps a record of them

Date: 2026-12-10. Status: accepted (user, 2026-12-10, step 7 of the extraction).
<!-- On acceptance replace the whole Status sentence with the accepted form; never append to the proposed one. -->

## Context
A plugin delivers agents, skills, hooks and a command. It cannot deliver what a project owns and the pipeline needs there: the `CLAUDE.md` instructions, the path rules under `.claude/rules/` (Claude Code reads them from the project only), the MCP servers, the project settings, the configuration, and the documents the pipeline maintains. Without them the plugin loads into a project and has nothing to work with. Two things make writing them delicate. A project that already exists has its own `CLAUDE.md`, servers, settings and documents, which must not be overwritten. And the files under `.claude/` are protected: the Stop gate blocks a session that leaves a changed protected file behind, whoever wrote it.

## Decision
1. **A command, not a prompt.** `capline init` (`scripts/init.mjs`) writes the files, the same way on every run. The skill `/capline:init` runs it and does the part that needs judgment afterwards.
2. **What it writes.** The path rules as copies under their own names (prompts refer to rules by name); the block of `CLAUDE.md` between `<!-- capline:start -->` and `<!-- capline:end -->`, the rest of the file being the project's; the MCP servers and the read denials, merged into `.mcp.json` and `.claude/settings.json` without touching an entry the project has; the first `.claude/pipeline.json`; `docs/STATE.md`, `CHANGELOG.md`, `LESSONS.md`, the five architecture documents, the ADR template and the wiki entry pages, each only when the project has no such file; the `.gitignore` lines of the pipeline's own state; and the registry, when the project has a model and its CAP runtime installed.
3. **The first configuration says only what the project shows.** The languages that have a bundle beside the base one, and `tracker: none` when the `origin` remote is not on GitHub. Nothing else is guessed; where the defaults fit, no file is written.
4. **A record decides ownership.** `.claude/capline.lock.json` holds the plugin version and the hash of every file the command wrote. A later run updates a file only while its hash is the recorded one; a file the project changed, or wrote itself under the same name, is kept and reported, and `--force` is the only way over it. `--dry-run` prints the plan and writes nothing.
5. **The record is the sanction of the gates.** For the git-based gates a file of the record that still has its recorded hash is not a protected write, like a generated file (ADR-0017): sanctioned by its content, not by the route that wrote it. The edit guards are unchanged: an agent still cannot edit these files, and a change made after the set-up is a protected write again.
6. **A project that has code is read, not corrected.** The skill then delegates to the architect: the architecture, the stack, the conventions, the tests, and one pattern row per recurring task the code already solves, each `proposed` until the user confirms it. Where the code solves a task in two ways, the user chooses and the choice becomes an ADR.
7. **Session start says where a project stands.** No record: the pipeline is not set up. A record of another plugin version: run `capline init`.
8. **Hooks find Node.js themselves.** `hooks/hooks.json` starts every hook through `bin/capline-hook`, which adds the usual install locations behind the PATH of the session; a desktop session may come without `node`.
9. **Commands carry the plugin's name.** The skills are typed `/capline:<skill>`; the prompt marker of the metrics records the skill alone.

## Amendment: the reference files are written into the project (step 9 of the extraction, 2026-12-30; proposed, waits for the user's review of the step)
Decision 2 listed what the command writes and left out `templates/`. The prompts, the rules and the hook messages name `templates/<file>` as a path of the project, 26 times, and the source project was the only one that had the folder: there the agents found their reference files, anywhere else they would have been sent to a file that does not exist.

10. **The reference files are copies the project owns, like the path rules.** `capline init` writes every file of the plugin's `templates/` under the same path of the project and records it. A later run updates a file that is still as recorded and keeps one the project changed: a project adapts a reference file to its own conventions, and that adaptation is the point of having the copy.

| Option | Why rejected |
|---|---|
| The prompts name the plugin's folder (`${CLAUDE_PLUGIN_ROOT}/templates`) | The variable is replaced in skill text only (ADR-0034): a rule copied into a project and a hook message have none. The path it stands for differs per machine and version, and a project could not adapt a file |
| The agent asks a command for a template (`capline template <name>`) | One more call in every task that writes a new file, and still no place for the project's adaptation |
| Leave the folder to the project | Every project but the source one starts with 26 pointers to nothing |

Consequence: 16 more files in a project and in its record; a changed plugin template reaches a project only while the project has not touched its copy, which `capline init` reports as "kept".
| Option | Why rejected |
|---|---|
| The skill writes the files itself | Different on every run, slow, and every write under `.claude/` meets the edit guard |
| A stamp inside each copied file | A line of noise in every rule the model reads, and JSON files cannot carry one |
| The user sets `PIPELINE_ALLOW_PROTECTED=1` for the set-up | The first experience of the pipeline would be switching its protection off |
| Rules as plugin skills with `paths:` | A skill is offered, not loaded: the rule would not be in context when the file is touched |
| A complete first configuration with every key | It would freeze today's defaults in every project and hide what the project itself decided |
| Overwrite and let git show the difference | A project that already has a `CLAUDE.md` or its own rule would lose it on the first run |

## Consequences
- Checked on two projects built for the purpose. A fresh CAP project: every file created, the registry generated, `capline check-docs` and `capline wiki audit` clean, the Stop gate passes on the uncommitted set-up. The source project without its own copy of the pipeline: rules added, the block appended to its `CLAUDE.md`, its configuration, servers, settings and documents kept, its 174 application tests green, session start and the Stop gate working from the plugin.
- The pattern catalogue of a set-up project starts without rows. The base catalogue of the stack is not shipped yet, so a new project meets an ADR at its first task of each kind.
- Step 3 of the skill, the reading of an existing project by the architect, is written and not yet run on a real project.
- Not written by the command: the enabling of the `ui5` and `cap-developer` plugins and of this plugin for a team (`enabledPlugins`, `extraKnownMarketplaces`), a CI workflow, the backlog labels. The report names them as the next steps.
- The directory of claude.ai refuses a plugin with a `bin/` folder (`claude plugin validate`); the plugin is distributed through its own marketplace, where the folder is what puts `capline` on the PATH.
- Five skills grew by the plugin's name in their commands and one skill is new; the sizes are recorded again (`test/prompt-budget.json`, CHANGELOG).

## Sources
- `docs/decisions/ADR-0033-application-neutral-pipeline.md`, `ADR-0034-pipeline-as-plugin.md`, `ADR-0017-generated-files-gate.md`.
- `test/init.test.js`.
