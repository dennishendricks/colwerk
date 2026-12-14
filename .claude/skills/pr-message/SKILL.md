---
name: pr-message
description: Write the description of the pull request of the current branch from .github/pull_request_template.md and set it with gh. Use when asked to write, fill in or clean up a PR message, PR description or PR body.
---

# PR message

Fills `.github/pull_request_template.md` for the PR of the current branch and sets it as the PR body. If there is no active PR, display the message in the chat.

## Steps

1. Find the PR: `gh pr view --json number,title,body,labels,baseRefName,url`. If the branch has no PR, stop and
   ask whether to create one (`gh pr create`); do not push or create it unasked.
2. Read what the branch changes against the base branch (usually `main`):
   - `git log --format='%h %s%n%b' origin/<base>..HEAD`
   - `git diff --stat origin/<base>...HEAD`, then the diff of the files that matter for the description.
   - An existing body may hold information (linked issue, context): keep it.
3. Write the body with exactly the sections and checkboxes of the template (read it, do not copy it from here):
   - **What and why**: what changes and why, from the user's point of view where there is one. A few sentences or a
     short list, no file-by-file walkthrough. Name behaviour changes and anything a reviewer should look at. Link the
     issue (`Fixes #123`) if commits or branch name refer to one. Leave out the template's `<!-- -->` hints.
   - **Documentation**: tick exactly one box.
     - Changes under `website/src/content/docs/` in the diff → tick the first box. If the change is user-facing and
       docs are missing (or only one of English/German changed), say so to the user instead of ticking it.
     - No user-facing change (refactoring, tests, build, CI) → tick the second box and add the label:
       `gh pr edit <number> --add-label no_docs`.
4. Write the body to a file in the scratchpad and set it: `gh pr edit <number> --body-file <file>`. Change the title
   only if it does not describe the change; titles are in the imperative ("Add …", "Fix …").
5. Report the PR URL and which documentation box was ticked.

## Style

English, plain and factual. UI labels in bold as the app shows them (**Column statistics**), SQL and identifiers in
backticks. No marketing words, no "This PR …" preamble, no attribution lines (no Claude / Co-Authored-By references).
