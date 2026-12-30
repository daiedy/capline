# Pipeline plugin extraction

Working record of the extraction of the agentic pipeline out of daiedy/Test_CAP (issue 65 there, `pipeline-plugin-repo`) into this repository. The issue is done by hand, without the pipeline's own `/spec` and `/feature`; this folder holds what its first steps produced. The paths inside the documents are those of the source project at the time of the audit.

| File | Step of the issue | Content |
|---|---|---|
| `AUDIT.md` | 1 | Every rule statement classified: stack fact, fact under a condition, project choice, application detail, pipeline mechanic. Figures, themes, findings, limits |
| `audit/*.md` | 1 | The ledgers: one row per statement with the reason |
| `KNOWLEDGE.md` | 2 | Where each ADR and each pattern row goes |
| `SPIKE.md` | 3 | What a trial plugin showed about the points the documentation leaves open |
| `PROOF.md` | 8 | The run on three public CAP projects: what fired falsely, what was false or silent, what was corrected, what stays |

## Status on 2026-12-10

| Step | State |
|---|---|
| 1. Semantic audit | Done, with the limits named in `AUDIT.md` |
| 2. Sort the knowledge | Done at the level of whole ADRs and pattern rows; the rewrite of the rows is part of step 4 |
| 3. Trial plugin | Done; three points left open in `SPIKE.md` |
| 4. Remove the application names | Done in the source project (ADR-0033) |
| 5. Create the repository | Done on 2026-11-20: this repository, private, a fresh history from `ea7ed81` of the source project |
| 6. Adapt the code to life in a plugin | Done on 2026-11-27 (ADR-0034): two roots, `hooks/hooks.json`, agent roles, the `capline` command, switches in `.claude/pipeline.json`, the CAP runtime from the project, tests on a pinned sample project |
| 7. Install command | Done on 2026-12-10 (ADR-0035): `capline init` with its record `.claude/capline.lock.json`, the skill `/capline:init`; checked on a fresh CAP project and on the source project without its own copy of the pipeline |
| 8. Proof on other projects | Done on 2026-12-10 (`PROOF.md`, ADR-0036): `cap-js/incidents-app`, `SAP-samples/cap-sflight`, the `bookshop` package of `SAP-samples/cloud-cap-samples`; live `/capline:init` on the first |
| 9. Switch the source project | Done on its branch on 2026-12-30: the project's own copy of the pipeline is removed, the plugin is enabled at the tag `capline--v0.1.0`, the agent memory folders are `capline-<role>`, CI calls the command from a checkout of this repository. The switch showed that the reference files were never delivered to a project and that one rule described the source project's folders; both corrected in 0.1.0 (`CHANGELOG.md`, ADR-0035 amendment) |
| 10. Manuals | Done on 2026-12-30 in the source project: the README section "How the pipeline works", `docs/images/pipeline-flow.svg` and the two manual pages; a manual in this repository is not written |

Decided with the user on 2026-11-20: the first version keeps this project's defaults and opens three switches (languages, test command, tracker), with a warning where a project differs; CI gets the pipeline scripts by a checkout of the plugin repository at a tag (`AUDIT.md`, finding 1).

Left by step 4 for the later steps:

- The 289 choices of this project that carry no name stay as they are until the switches of step 6.
- `test/api-docs.test.js` and `test/wiki.test.js` run against this application; the plugin repository needs a sample CAP project for them.
- `CLAUDE.md`, `docs/architecture/` and the examples of `PATTERNS.md` are the project's own files and still name the application; the base catalogue is separated from them when the knowledge is rewritten.
