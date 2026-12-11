---
name: init
description: Sets the capline pipeline up in a project, or updates its files there: the path rules, the CLAUDE.md block, the MCP servers, the settings, the first configuration, the document skeletons and the registry. On a project that already has code it then proposes the conventions and patterns the code follows. Use when the user says "set up the pipeline", "install capline here", "update the pipeline files". Only the user starts it.
argument-hint: (none)
disable-model-invocation: true
---

# Set the pipeline up in this project

A plugin delivers agents, skills, hooks and the `capline` command. It cannot deliver the files a project owns: this skill writes them through `capline init` and then, on an existing project, reads what the project already does.

## 1. Show the plan

Run `capline init --dry-run` and show its output as it is. `create` and `update` are written, `keep` is a file of the project's own and stays untouched. Wait for the user's go-ahead.

## 2. Write

Run `capline init` and show the report. The command is the only writer of the files under `.claude/`: it records what it wrote in `.claude/capline.lock.json`, the gates accept those files while nobody changes them, and a later run updates only what the project left unchanged. Do not edit them afterwards. A rule marked `keep` was changed in the project: show the difference and use `--force` only on the user's word.

## 3. A project that already has code

Only when the registry was generated and `docs/architecture/PATTERNS.md` has no rows yet.

The session that wrote the files for the first time stops here: it started without the pipeline's `CLAUDE.md`, rules and MCP servers (no `mcp__cds-mcp__*` tool is available). Tell the user to restart Claude Code, approve the MCP servers and run `/capline:init` again; it continues from this step.

Delegate to `architect`. This is the one task in which it writes under `docs/architecture/`, and only there; it names one file of the project as evidence for every statement:

- `ARCHITECTURE.md` and `STACK.md` from the code, the registry and `package.json`.
- `CONVENTIONS.md`: the naming, the layout and the style the code shows.
- `TESTING.md`: the test levels, tools and commands the project has.
- `PATTERNS.md`: one row per recurring task the code already solves, with the way the project uses, an example path and `proposed` in the Decision column. Where the code solves one task in two ways, both go under "Open questions" and no row is written.

Show the user the proposed rows and the open questions. A row is the project's way only after the user confirms it; a choice between two ways becomes an ADR. Run `capline wiki audit` and report how many fields and messages have no rule page; the pages are written feature by feature, not now.

## 4. A new project

Nothing to take over. The first `/capline:feature` meets tasks without a row: each one becomes an ADR and a row.

## 5. Hand over

Tell the user what is left to them: review "What this is" in `CLAUDE.md`; name the business areas of the rule ids (`wiki.areas` in `.claude/pipeline.json`); enable the `ui5` and `cap-developer` plugins; `capline backlog setup-labels` when the backlog is on GitHub; commit the new files.
