# Packages (deep modules)

Layout:

```text
src/packages/<name>/
  index.ts        # entry point (public) — add more root entry points if needed
  client.ts       # another entry point (example)
  lib/            # implementation (private)
  tests/          # tests + fixtures (private)
```

Copy `src/packages/example/` when adding a package.

## Rules

- **Entry points only.** Code outside a package imports only that package's root files (its entry points), never files inside its subfolders.
- **No barrels.** Do not re-export a whole subtree from one giant `index.ts`. Expose several small entry points instead; keep implementation in `lib/`.
- **Intra-package freedom.** Files inside the same package import each other freely.
- **Tests use entry points.** Tests under `<pkg>/tests/` import package entry points (and their own `tests/` fixtures), not package internals.

Run boundary checks:

```bash
npm run lint:boundaries
```
