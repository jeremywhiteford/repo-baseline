# Contributing

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for pull request titles:

```text
<type>[optional scope][!]: <description>
```

Choose a lowercase type: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, or `revert`.

```text
feat(auth): add a login page
fix: correct the total on the invoice
feat(api)!: remove the v1 endpoints
```

Use `!` for a breaking change, and explain the change in the PR body.

The Conventional Commits check runs when you open, edit, reopen, or update a PR. The repo uses squash merge, and GitHub uses the PR title as the commit title. Keep that title when you merge. The commits on your branch do not need the format.

Check a title on your computer:

```sh
node .github/scripts/check-conventional-title.mjs 'feat(auth): add a login page'
```

GitHub deletes the PR branch after the merge.

## Branch rules

The default branch accepts changes only through a PR. Direct pushes, force pushes, and branch deletion are blocked. You must resolve all review conversations before you merge.

## Link an issue

Put the issue in the PR body. If the PR template has a place for the issue, put it there. The repo uses the PR body as the squash commit message, so the link also goes into the history. Use the form that your tracker reads.

If the team tracks work in a different tracker, such as Jira or Linear, put the issue key or the link:

```text
ABC-123
https://example.atlassian.net/browse/ABC-123
```

You can also put the key in the scope of the PR title, for example `fix(ABC-123): correct the total`.

If the team tracks work in GitHub issues, put a keyword and the issue number:

```text
Closes #6
Closes owner/repo#6
Refs #6
```

- `Closes #6` closes issue 6 when the PR merges into the default branch. `Fixes` and `Resolves` do the same thing.
- `Closes owner/repo#6` closes an issue in a different repo.
- `Refs #6` links the issue and keeps it open. Use it when the PR does only part of the work.

Give each issue its own keyword, for example `Closes #6, closes #7`.

If the PR has no issue, leave the issue out. Remove an empty issue heading if the PR template has one.
