---
name: retro
description: Retrospective at the end of a session or feature: what the agents did wrong or non-obviously, and where each lesson must live so that it acts automatically (test, hook, rule, pattern, agent prompt). Keeps docs/LESSONS.md short. Use when the user says "retro", "sum up the session", "what to improve in the pipeline" (Russian: «ретро», «подведи итоги сессии», «что улучшить в конвейере»).
allowed-tools: Read, Grep, Glob, Edit, Write, Bash(git *), Bash(node *), Bash(npm *)
---

# Retrospective and lesson triage

`docs/LESSONS.md` is an inbox, not an archive. A lesson stays there only until it is turned into something that acts without anyone reading it. The Stop hook warns when more than 10 entries are still marked `Pending`.

## 1. Collect the facts

`git log --oneline -20`, `git diff --stat HEAD~5`, the agents' reports of this session, red checks, repeated rounds, hook blocks, entries in `docs/LESSONS.md` marked `Pending`. MCP audit: `.pipeline/mcp-audit-*.jsonl` (ADR-0014), count `justification` and `skipped-unjustified` records per `agentType`; a repeated justified skip becomes an exception in `MCP_RULES` (`scripts/lib/mcp-audit.mjs`), an unjustified one a stricter check or a prompt line. Session metrics: `capline metrics session --json` (gate blocks by reason, rework launches).

## 2. Name the cause of each failure

Knowledge (documentation or MCP was insufficient), rules (a rule was missing or unclear), tools (hook, script, template), task (unclear plan). Skip retrospective narration: what worked goes to the feature SUMMARY, not to LESSONS.

## 3. Assign a destination to every lesson

First decide whose lesson it is. A lesson about this project (its model, its code, its habits) lands in the project's own files, the rows below. A lesson about the stack or about the pipeline itself (a hook, a check, an agent prompt, a skill, a rule or a pattern every CAP project would want) is not edited here: the plugin's files are replaced on every update. File it for the plugin, section 4.

| The lesson is about | Destination | Result |
|---|---|---|
| Something a machine can check (a file shape, a command, a version) | a test in `test/`, or a switch or a path in `.claude/pipeline.json` | the check runs on every test run or edit |
| How to do things in files of one type | `.claude/rules/<type>.md` or a row in `docs/architecture/PATTERNS.md` | loaded automatically when such a file is touched |
| A step of one role's procedure in this project | one imperative line in a project rule `.claude/rules/<type>.md` or in `CLAUDE.md`, without a date or a story (the story stays in CHANGELOG; a pointer `(CHANGELOG YYYY-MM-DD)` is allowed) | every role reads it |
| A decision between alternatives | ADR in `docs/decisions/` and a PATTERNS row | the choice is fixed |
| Waiting for an upstream fix | stays in LESSONS with `Pending upstream` and the package/version to watch | `upstream-check` reports when it changes |
| History only | `docs/CHANGELOG.md` or the feature SUMMARY | removed from LESSONS |

## 4. Apply the transfers

Edit the destination. `.claude/**` is protected: apply with `PIPELINE_ALLOW_PROTECTED=1` only when the user asked for the retro, otherwise show the diff and wait. A lesson for the plugin becomes an issue in the plugin's repository (`repository` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`): what happened, the evidence (the report, the log path, the red check), the destination you would choose. Show the text to the user before `gh issue create --repo <repository>`; the entry stays in LESSONS as `Pending plugin #N`. Then review `.claude/agent-memory/<role>/`: every topic names the ADR or mechanism it depends on; delete a topic whose ADR is superseded, together with its index line.

## 5. Rewrite LESSONS

Remove every transferred entry. For each remaining entry write one line: date, title, status `Pending <destination>`, `Pending plugin #N` or `Pending upstream <package>`, and the reason it is not transferred yet. The file holds only such one-line entries; its shape is the limit, not a line count (ADR-0018).

## 6. Update STATE

Open debt and next step in `docs/STATE.md`; a line in `docs/CHANGELOG.md` under `pipeline` listing what was transferred where.

Summary for the user: how many lessons were transferred and where, what remains pending, and one action that saves the most time next time.
