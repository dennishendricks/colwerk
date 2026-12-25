# Contributing

Thanks for helping with Colwerk. Bug reports and pull requests are welcome; for larger changes, please open an issue
first, so we can agree on the approach before you write the code. Security issues go through [SECURITY.md](SECURITY.md),
not public issues.

## Setup

Requirements: Bun 1.4+, Docker (optional, for the test databases). For the desktop app also Rust (stable) and, on
Linux, Tauri's system packages (`libwebkit2gtk-4.1-dev libxdo-dev libssl-dev librsvg2-dev`).

```sh
bun install            # install dependencies
bun run hooks          # pre-commit hook: formats staged files with bun fmt
docker compose up -d   # test databases (Postgres, MariaDB, MSSQL, ClickHouse, Iceberg REST)
bun run dev            # dev server; prints the URL including the session token (--desktop: in the Tauri shell)
```

The [README](README.md#development) lists all commands and describes the architecture.

## Before you open a pull request

```sh
bun fmt --check        # formatting (settings in .editorconfig and bunfig.toml)
bun run lint
bun run typecheck
bun run test           # driver contract tests, API end-to-end test, SQL splitter tests
```

For changes in `src-tauri/` also run `cargo fmt --check` and `cargo clippy -- -D warnings` there. CI runs the same
checks.

Tests against Postgres, MariaDB, MSSQL, ClickHouse and the Iceberg REST catalog are skipped when their container is not
reachable, so start them with `docker compose up -d` when you touch a driver. A change to the SQL splitter
(`core/sql/split.ts`) or to a dialect's `split` rules needs tests for the dialect cases it affects: a wrong split runs
the wrong statements.

## Engines

Each database engine is a folder `engines/<name>/`:

| File                      | Contents                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `index.ts`                | Manifest: label, ports, logins, SQL dialect, capabilities, connection dialog (`form`)                 |
| `driver.ts`               | The `Driver`; loaded on first use, server only                                                        |
| `dialect.ts`              | The SQL dialect (`core/engine/dialect.ts`): splitter rules, literals, types, upserts, plans; optional |
| `editor.ts`               | CodeMirror dialect, formatter language, built-in functions; app only; optional                        |
| `locales/{en,de}.json`    | UI strings of the engine, merged into `i18n/locales` at build time                                    |
| `compose.yml`, `init.sql` | Test database, included by `docker-compose.yml`                                                       |

A new engine is listed in `engines/index.ts`, `engines/drivers.ts` and, with a dialect of its own, `engines/editor.ts`;
the compiler points out a missing entry. It is added to the contract test in `tests/drivers.test.ts`. `connect()` must
open exactly one connection (no pool), and `cancel()` must work concurrently with `execute()`. Values follow the
unified type model: `BIGINT`/`DECIMAL` as strings, timestamps as ISO 8601, binary as `0x` hex.

## New dependencies

Before adding a package, check in this order:

1. Does Bun, `node:` or a Web API already do it? Then use that.
2. Which transitive packages does it bring along (`npm view <name> dependencies`, or the diff of `bun.lock` after a trial
   install)? Prefer the one with fewer.
3. Does it have install scripts (`npm view <name> scripts`, `bun pm untrusted`)? They are blocked
   (`trustedDependencies` is empty); the package must work without them.
4. Who maintains it, and is it still maintained (`npm view <name> maintainers time.modified`)?

Say in the pull request why the package is needed. Versions younger than 7 days are not installed
(`minimumReleaseAge` in `bunfig.toml`), and the Audit workflow checks the lockfiles for known vulnerabilities.

## Commits and branches

- Branch from `main`: `feature/<topic>`, `fix/<topic>`, `refactor/<topic>`, `chore/<topic>` or `docs/<topic>`.
- Keep one topic per pull request, split into commits that each make sense on their own.
- Commit messages are English, in the imperative ("Add …", "Fix …"), with a short subject line.

## Releases

Maintainers release from a clean `main` that matches `origin/main`:

1. `bun run release` bumps the version in package.json, pushes the commit to main and starts the release workflow
   there (needs the GitHub CLI `gh`).
2. The release workflow builds and tests every target, including the test databases, the compiled server and a
   browser smoke test, and creates a **draft** release with the packages, their checksums and build provenance
   attestations. If it fails, fix main and start it again with `gh workflow run release.yml`: the version stays, and
   no tag needs moving.
3. Check the draft and publish it on GitHub by hand; publishing creates the tag `v<version>`. Only a published release
   is visible to the update check in the app.

## License

By contributing, you agree that your contributions are licensed under the [MIT license](LICENSE).
