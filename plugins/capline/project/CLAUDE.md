## Pipeline: capline

This project is built with the capline pipeline for SAP CAP and Fiori. The block is short by design: invariants and pointers. Details live in `docs/`, per-file-type rules in `.claude/rules/` (loaded automatically), workflows in the skills of the `capline` plugin. `capline init` wrote this block and rewrites it on an update; the project's own instructions go outside it.

### Documentation map

| Question | File |
|---|---|
| Where we are, open debt | `docs/STATE.md` |
| How it is built and why | `docs/architecture/ARCHITECTURE.md` |
| How to name things, where things live, style | `docs/architecture/CONVENTIONS.md` |
| The single way to solve a typical task | `docs/architecture/PATTERNS.md` |
| Versions and tools | `docs/architecture/STACK.md` |
| How to test | `docs/architecture/TESTING.md` |
| What already exists in the code, and the names of the services and applications (generated) | `docs/registry/*.md` |
| Business rules in plain language | `docs/wiki/`, `capline wiki for-path <file>` |
| Why it was decided this way | `docs/decisions/ADR-*.md` |
| What is planned and in which order | the backlog, `/capline:backlog` |
| Feature specifications (while in work; `SUMMARY.md` after) | `docs/features/<name>/` |
| Lessons learned, typical mistakes | `docs/LESSONS.md` |
| What changed | `docs/CHANGELOG.md` |
| Reference files for new code and for the feature documents | `templates/` |
| The switches of the pipeline for this project | `.claude/pipeline.json` |

### Invariants

1. **MCP-first.** Before creating or changing any SAP artifact, query the relevant MCP server. If MCP contradicts your knowledge, MCP is right. The routing table is section 3 of the `project-protocol` skill, which every subagent preloads. Version questions are not MCP: `cds version`, `npm view`.
2. **Specification before code.** A wish enters the backlog through `/capline:backlog`. A code change starts with `docs/features/<name>/PLAN.md` approved by the user. Orchestrator: `/capline:feature`, plan only: `/capline:spec`.
3. **Registry before implementation.** Before a new function, handler, fragment, type: `docs/registry/` and `search_model`. A duplicate of something existing is a blocking review error.
4. **One task, one way.** The way is taken from `PATTERNS.md`. No row means an ADR is needed, not a second way.
5. **Annotation layers.** Semantics (`@title`, `@mandatory`, `@assert.*`, `@readonly`) and presentation (`@UI.*`, `@Common.ValueList`, `@Common.Text`) live where `CONVENTIONS.md` puts them; no annotations in `db/`.
6. **Declarative before imperative.** A handler is written when an annotation is not enough.
7. **Texts through i18n.** Every language of the project in the same change. No user-facing strings in code.
8. **Gates, not trust.** Hooks run linters after edits, and tests and the documentation check before finishing. "Tests pass" without fresh output is not accepted. A gate is switched off only in `.claude/pipeline.json`, by the user.
9. **Documentation in the same change.** `capline registry`, a line in `docs/CHANGELOG.md`, an up-to-date `docs/STATE.md` in its template shape.
10. **English in the files the pipeline reads.** Code comments, commit messages, `docs/`, feature specs, ADRs and agent reports. Chat replies and the session briefing follow `PIPELINE_LANG`, unset: the user's language.

### Commands

```bash
capline registry                 # regenerate docs/registry, the API documents and the wiki indexes
capline check-docs               # are the generated documents fresh
capline wiki for-path <file>     # the business rules to read before editing a file
capline wiki audit               # stale rule pages, fields and messages without a rule page
capline backlog list             # the backlog queue
capline metrics feature <name>   # cost, time and rework of a feature
capline init                     # write or update the pipeline files of this project
```

The project's own commands (start, test, lint) are the scripts of its `package.json`.

### Which skill for which request

The main agent does not write code itself. Map the request to a skill first; skills delegate to the role agents of the plugin. Skills marked "user" run only when the user types the command: when a request needs one, say so and wait instead of starting the work.

| User asks for | Skill | Who starts it |
|---|---|---|
| Record a wish, see the queue, change a priority or a blocker | `/capline:backlog` | user |
| A new feature, screen, action, model change | `/capline:feature <description or #N>` | user |
| Only a plan or estimate | `/capline:spec <description or #N>` | user |
| A simple new entity without logic | `/capline:add-entity <Name and fields>` | user |
| Code review of current changes | `/capline:review` | user |
| "Is everything green", before a commit | `/capline:test-all` | user or Claude |
| Run or show the app | `/capline:run-app [full\|proxy\|mock]` | user or Claude |
| Registry or docs stale, after code changes | `/capline:gen-docs` | user or Claude |
| What is new upstream | `/capline:upstream-check` | user, Claude or schedule |
| Something broke after a dependency bump | `/capline:debug-after-upgrade` | user or Claude |
| Major CAP upgrade | `/capline:upgrade-cds <major>` | user |
| End of a session, what to improve | `/capline:retro` | user or Claude |
| Set the pipeline up in the project, or update its files | `/capline:init` | user |
| A question about the code or the project | no skill: read `docs/STATE.md`, `docs/registry/`, `docs/architecture/` | Claude |

Direct delegation without a skill is allowed only for read-only work: `architect` to research a question, `reviewer` to review, `ui-verifier` to check the running app. Writing to `db/`, `srv/`, `app/`, `test/` always goes through `/capline:feature` or `/capline:add-entity`.

### Do not do without an explicit user request

- Edit `.claude/**`, `.mcp.json`, lock files, deployment descriptors (`mta.yaml`, `xs-security.json`, `ui5-deploy.yaml`), `docs/registry/**`.
- Bump versions of `@sap/cds`, `@sap/cds-dk` or the MCP servers.
- Create a Fiori application or `manifest.json` by hand.
- Commit and push. Commits are made by the `/capline:feature` orchestrator per phase or by the user.
- Create, edit or close backlog items outside `/capline:backlog`, `/capline:spec` and `/capline:feature`.
