# 11. Semantic versions from v1.0.0, and the public interface

Status: Accepted

Date: 2026-12-14

## Context

The install command pins a tag, such as `#v0.4.0`. A user moves to a new tag when they choose. No file says which changes can stop a script or a CI job that runs the command. Before v1.0.0, a minor release can break a run. For example, v0.4.0 added the question before the first write, and a run with no terminal then stopped.

## Decision

From v1.0.0, each release follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). The public interface has these parts:

1. The options and their values, as [Options](../../README.md#options) and `--help` give them.
2. The exit codes. A run exits with 0 when it succeeds, and with 1 when an error occurs or the user does not answer `y` or `yes`.
3. The question before the first write. With no terminal and no `--yes`, a real run stops before any write.
4. The names that the command writes to a repo: the `baseline` ruleset, the `repo-baseline` branch, and the title of the baseline PR.
5. The template paths in `TEMPLATE_SOURCES` in [src/template.mjs](../../src/template.mjs).
6. The rules and settings of a run with no options, as [What it changes](../what-it-changes.md) gives them.
7. The values that a rerun keeps, as [ADR 3](0003-rerun-keeps-your-settings.md) gives them.
8. The minimum Node and `gh` versions in the [README](../../README.md).

A major release is necessary for a change that can stop a script or a CI job that worked before:

- The release removes or renames an option or a value.
- The release changes an exit code.
- A run stops in a case where the earlier release did not stop.
- A run with no options adds a rule, makes a rule stricter, or changes another repo setting.
- A rerun stops keeping a value that the earlier release kept.
- The release changes a name or a template path from the list.
- The release drops a Node or `gh` version that still gets support upstream.

A minor release adds an option, a warning, a note, or a template file that is not a workflow. A new workflow file needs the `workflow` scope, so it is a major change. A minor release can also drop a Node or `gh` version after its upstream support ends.

A patch release fixes a bug, so that the command does what the docs say. A patch release can also change the docs.

The text of the plan and of each log line is not part of the public interface. A minor or a patch release can change it. A script must use the exit code, not the text.

Each major release gives each breaking change in the release notes, with the steps to move to the new release. A PR with a breaking change has `!` in its title, as Conventional Commits requires.

Only the latest release gets fixes.

## Consequences

A stricter default rule waits for the next major release. A user who wants the rule sooner can add it with an option.

A script that reads the plan text can break on a patch release. The exit code and the `--dry-run` boundary are the stable parts.

Node 22 can leave the support range in a minor release after its upstream support ends.

Before v1.0.0, this policy does not apply. A minor release can still break a run.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees) links each behaviour of the public interface to its test.
- The [help test](../../test/help.test.mjs) proves that `--help` describes each option of the usage.
- [RELEASING.md](../../RELEASING.md#release-notes) gives the steps for the release notes.
