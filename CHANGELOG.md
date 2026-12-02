# Changelog

## 0.6.3 (2026-12-03)

- Index simple HTTP(S) parameter routes in a compact radix tree alongside the static pathname Map.
- Inspect overlapping routes with `explain()`, which reports matching registrations and the winning rule.
- Construct an ordered list from a nonempty sequence of patterns.
- Use `test()` for boolean queries and `exec()` for the full result and original
  winning pattern. The metadata API remains available on the same class.
- Add a Chinese guide and include consumer documentation in the npm tarball.

## 0.6.2 (2026-12-02)

- Index canonical pathnames by full key in a Map to reduce the memory used by
  static route tables while preserving registration order.

## 0.6.1 (2026-12-02)

- Build the JavaScript entry point and TypeScript declarations before packing.
- Restore missing compiled tests and fail test discovery on an empty suite.
- Provide self-contained result types for browser TypeScript consumers.
- Compare native and polyfill results independently of property order.
- Supply the required base URL in the quick-start example.

## 0.6.0

First OpenElement fork release, based on upstream
[justinfagnani/url-pattern-list](https://github.com/justinfagnani/url-pattern-list)
v0.5.0 (commit `4911e649cc11860c7da90c9d0d9b05626c5cbb83`). See
`PROVENANCE.md` and `DIVERGENCE.md`.

- **Changed matching internals**: patterns with a canonical pathname literal
  (restricted ASCII alphabet) are indexed in a fixed prefix tree; all other
  patterns stay in a conservative list; candidates are merged by
  registration order and the first complete `exec()` match wins. This fixes
  two divergences from ordered-linear semantics present in upstream 0.5.0
  (see `docs/upstream-issues.md`): first-match shadowing by zero-consumption
  children, and patterns on empty URL components never being matched.
- **Added**: `ListPattern` interface — `addPattern()` now accepts any
  pattern object with a `pathname` getter and `exec()`, so both native
  `URLPattern` and `urlpattern-polyfill` instances work.
- **Added**: `candidateCount()` diagnostic.
- **Removed**: the component pattern parser (`lib/parse-pattern`), the
  per-component prefix tree node classes and `_treeRoot` (internal but
  exported in 0.5.0), and the visualizer (`./visualizer.js` export,
  `visualizer.md`), which rendered the removed tree internals.
- **Package**: renamed to `@openelement/url-pattern-list`. Version 0.6.0
  is a minor bump of the fork's 0.x line for the internal matching-semantics
  change and removed internal exports.

## 0.5.0 and earlier

See upstream history:
<https://github.com/justinfagnani/url-pattern-list/releases>
