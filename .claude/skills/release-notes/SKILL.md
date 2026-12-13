---
name: release-notes
description: Write the release notes of a Colwerk release after `bun run release` and put them on the draft GitHub release. Use when asked for release notes, a release message, release text or changelog of a new version.
---

# Release notes

`bun run release` bumps the version, pushes `Release v<version>` to main and starts `.github/workflows/release.yml`,
which creates a draft release `v<version>` with GitHub's generated notes. This skill replaces those notes. The body of
the published release is also the changelog on colwerk.app (`website/src/releases.ts`), so write it for users.

## Steps

1. Version: `version` in `package.json` → tag `v<version>`.
2. Base: the latest **published** release, not the latest tag (versions can be skipped):
   `gh release list --exclude-drafts --limit 1 --json tagName -q '.[0].tagName'`.
3. Collect what changed in `<base>..HEAD`:
   - `git log --format='%h %s%n%b' <base>..HEAD` (skip the `Release v…` commits).
   - PR descriptions of merged PRs: `gh pr view <number> --json title,body` for each `(#123)` in the subjects.
   - `git diff <base>..HEAD -- website/src/content/docs/docs/` (English docs): the most precise source for UI labels
     and behaviour. Check details in the code when docs and commits disagree.
4. Read the body of the previous release for tone and depth: `gh release view <base> --json body -q .body`.
5. Write the notes (format below) to a file in the scratchpad.
6. Check the draft: `gh release view v<version> --json isDraft,name`.
   - Draft exists → `gh release edit v<version> --notes-file <file>`. Never publish it or change its draft state.
   - Workflow still running or failed (`gh run list --workflow release.yml --limit 1`) → leave the draft alone, give
     the file path and the command above to the user.
7. Show the notes to the user and report whether the draft was updated.

## Format

```markdown
<One paragraph: the main points of the release in plain sentences, most important first.>

## ✨ Features

- **<Feature name>**: <What the user can do now and where to find it (menu, setting, dialog).>
  - <Details, limits, engine differences; a table if engines differ.>

## 🐛 Bug Fixes

- **<Area>**: <What works correctly now, described as the new behaviour.>

## 🔧 Refactoring

- **<Area>**: <Internal changes users may notice: performance, security, packaging, release pipeline.>

## ⚠️ Upgrade notes

- **<Area>**: <What behaves differently than before and what to do.>

**Full Changelog**: https://github.com/dennishendricks/colwerk/compare/<base>...v<version>
```

- Leave out sections that have no entries. Purely internal changes without any effect for users (moving files, tests,
  code structure) are left out entirely; if the release has nothing else, a short paragraph says so.
- English only. UI labels in bold exactly as in `i18n/locales/en.json`, menu paths as **Settings → CSV → …**, SQL,
  identifiers and MCP tool names in backticks.
- Factual, no marketing words, no exclamation marks, no attribution lines.
