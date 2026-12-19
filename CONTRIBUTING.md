# Contributing to `@lyeve-labs/client-graphql`

## Quick start

```bash
git clone https://github.com/lyeve-labs/client-graphql.git
cd client-graphql
pnpm install
pnpm test         # verify everything works
```

You'll need:

- **Node 26.12.1**, the version `mise.toml` pins and CI runs
- **pnpm 11.25.0** (the `packageManager` field pins it)

pnpm is the only package manager for working on this repository. The published
package still supports Node 24 or newer, installed with any package manager.

## Repository layout

```
src/
  client.ts          # GraphQLClient and createGraphQLClient
  index.ts           # public API
scripts/             # version and dist checks that pnpm build runs
tests/               # vitest test suite
```

## Coding conventions

- TypeScript everywhere. No plain `.js` files.
- One export entry point via `src/index.ts`. Don't deep-import internals.
- Tests live in `tests/`, named `*.test.ts`.
- Run `pnpm format` before committing. `pnpm format:check` fails on
  unformatted files.

## Verifying changes

Before pushing:

```bash
pnpm check          # type-check
pnpm test           # vitest
pnpm format:check   # prettier
pnpm build          # ensure tsup + publint pass
```

Pull requests run no hosted checks, so run all four before you push. A
maintainer runs them again before merging.

## Branches

Two permanent branches, and both take merge commits only:

- **`dev`** is integration and always deployable to staging. Every change starts
  here: branch off `dev`, open a PR back into `dev`.
- **`main`** is production and carries the release tags.

A pull request lands as a merge commit, never as a squash or a rebase merge.

Branch names are `<type>/<slug>`, where type is one of `feat` `fix` `hotfix`
`chore` `docs` `refactor` `perf` `test` `ci`. Rebase onto `dev` rather than
merging `dev` into your branch. Only a hotfix branches off `main`, and it must
be merged back into `dev` afterward.

One logical change per branch.

## Commits

We use Conventional Commits:

- `feat: add X method`
- `fix: handle null response in Y`
- `chore: bump dependencies`
- `docs: update README example`

One logical change per commit. Tidy a noisy branch into clean commits before
you ask for review.

## Releases

Maintainers cut releases. The version in `package.json` and its `CHANGELOG.md`
section change in the same commit, and `pnpm build` fails while the two
disagree. The release reaches `main` through a pull request, the commit is
tagged `v<version>`, and the package is published to npm from that tag by
hand.

## Questions

Open an issue with the bug report or feature request form. Report a security
problem to security@lyeve.com instead, as [`SECURITY.md`](SECURITY.md) says.
