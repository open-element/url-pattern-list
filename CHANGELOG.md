# Changelog

## 0.6.7 (2026-12-09)

- Add `matchExactLiteral()`: answer an exact literal pathname in O(1) without merging candidate lists or calling `exec()`, returning `null` whenever an earlier non-literal registration could win by order (callers fall back to `matchPathname()`). This lets a router keep one literal classifier instead of duplicating the library's fast path; a non-pathname-only table throws like `matchPathname()`.

## 0.6.6 (2026-12-07)

- Add `matchPathname()`: match a pathname against a table whose patterns constrain only the pathname, without constructing or normalizing a URL. Literal and simple parameter segments match directly; every other pattern receives `{pathname}` as its `exec()` input. A table with host/search/hash constraints throws instead of ignoring them.
- Fix simple parameter matching under `ignoreCase`: a fast comparison that misses now falls back to the pattern's `exec()` instead of reporting no match.

## 0.6.5 (2026-12-07)

- Reconstruct literal pathname matches directly instead of calling the pattern's `exec()`: a static lookup is ~6.7× faster on the 100-route micro-benchmark, with the same complete result and registration order. Patterns with non-pathname components, operators, escaped/percent spellings or a case mismatch still go through `exec()`.

## 0.6.4 (2026-12-03)

- Add standalone English and Chinese guides for matching, captures and route priority.
- Ship the TypeScript sources referenced by source maps and trim historical reports from the npm package.

## 0.6.3 (2026-12-03)

- Construct a list from an ordered sequence of patterns. Use `test()` to check for a match and `exec()` to get the full result and the winning pattern.
- Inspect overlapping rules with `explain()`, including their registration order and the winner.
- Index simple HTTP(S) parameter routes in a compact radix tree. Static routes continue to use a Map.

## 0.6.2 (2026-12-02)

- Store fixed paths in a Map keyed by the full pathname to reduce memory use for static route tables.

## 0.6.1 (2026-12-02)

- Build the JavaScript entry point and TypeScript declarations before packing.
- Include self-contained result types for browser TypeScript consumers.

## 0.6.0

- First release under `@openelement/url-pattern-list`, based on Justin Fagnani’s [url-pattern-list 0.5.0](https://github.com/justinfagnani/url-pattern-list/tree/4911e649cc11860c7da90c9d0d9b05626c5cbb83).
- Honor registration order across literal and dynamic patterns, including patterns that match empty URL components.
- Accept native and polyfilled patterns through the structural `ListPattern` interface.
- Add `candidateCount()` as a diagnostic upper bound. Remove upstream’s tree node exports, `_treeRoot` and `./visualizer.js`. Use `explain()` in 0.6.3 or later to inspect which rules matched.
