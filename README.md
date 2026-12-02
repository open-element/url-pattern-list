# @openelement/url-pattern-list

Efficiently match URL paths against a collection of URL patterns using a
fixed pathname-literal index with conservative fallback.

> **Fork note:** this is the OpenElement-maintained fork of
> [justinfagnani/url-pattern-list](https://github.com/justinfagnani/url-pattern-list)
> v0.5.0. See [PROVENANCE.md](./PROVENANCE.md) for sources and license, and
> [DIVERGENCE.md](./DIVERGENCE.md) for what differs and why.

## Overview

`url-pattern-list` is a JavaScript library that provides an efficient way to
match URLs against multiple
[URLPattern](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern)
instances. Instead of testing every pattern linearly, `URLPatternList`
indexes patterns whose pathname is a canonical literal in a Map keyed by the whole
pathname, keeps all other patterns in a conservative list, and merges both by
registration order at match time — so only patterns that can possibly match
are exec'd.

`URLPatternList` has exactly the same matching semantics as scanning a
linear list of patterns, and is differentially tested against such a linear
oracle for both native and polyfill URLPattern constructors. The first
pattern (in the order patterns were added to the list) whose complete
`exec()` matches a URL is returned as the match.

The sequence constructor, `test()`, and `exec()` follow the current
[WHATWG URLPatternList proposal](https://github.com/whatwg/urlpattern/pull/166).
Applications can also register patterns with metadata using `addPattern()`
and retrieve that metadata with `match()`.

## Installation

```sh
npm i @openelement/url-pattern-list
```

## Quick Start

```typescript
import {URLPatternList} from '@openelement/url-pattern-list';

const detail = new URLPattern({pathname: '/api/users/:id'});
const index = new URLPattern({pathname: '/api/users'});
const routes = new URLPatternList([detail, index]);

const result = routes.exec('/api/users/123', 'https://example.com');
if (result?.pattern === detail) {
  console.log(result.pathname.groups.id); // '123'
}
routes.test({pathname: '/api/users'}); // true
```

## Performance

Lookup cost is driven by the number of candidate patterns exec'd, not the
number of patterns registered: static-heavy workloads exec a handful of
candidates at any scale, while workloads dominated by non-literal patterns
(regex, groups, wildcards) degrade gracefully to linear scan. Benchmarks
cover construction, hit, miss and memory against a linear oracle and
upstream v0.5.0; see [BENCHMARKS.md](./BENCHMARKS.md) for numbers and
methodology.

To run the benchmark on your machine:

```sh
npm i --prefix .tmp-upstream url-pattern-list@0.5.0 # optional comparison
npm run benchmark
```

## API Reference

### URLPatternList&lt;T&gt;

The main class for managing and matching URL patterns.

```ts
import {URLPatternList} from '@openelement/url-pattern-list';
```

#### Constructor

`new URLPatternList(patterns)` takes a nonempty iterable of URLPattern
objects in registration order. An empty iterable or a repeated reference to
the same pattern throws a `TypeError`. Distinct patterns with equivalent
rules are allowed. The list copies the sequence during construction.

The zero-argument constructor creates an empty list for incremental
registration with `addPattern()`. Patterns supplied to the sequence
constructor have `undefined` metadata when queried with `match()`.

#### Methods

##### `addPattern(pattern: ListPattern, value: T): void`

Add a URL pattern to the collection with an associated value. `ListPattern`
is any object with a `pathname` getter and the `exec()` method of the
URLPattern interface — native `URLPattern` and `urlpattern-polyfill`
instances both work.

```typescript
const list = new URLPatternList<RouteHandler>();
list.addPattern(new URLPattern({pathname: '/users/:id'}), handleUserDetail);
```

##### `test(input?: URLPatternInput, baseURL?: string): boolean`

Returns whether any registered pattern matches. It accepts the same arguments
as `exec()`, including an omitted input, which defaults to an empty dictionary.
When a pattern provides `test()`, the list uses it for boolean queries. A custom
pattern can supply only `exec()`, or implement both with equivalent matching rules.

##### `exec(input?: URLPatternInput, baseURL?: string): URLPatternListResult | null`

Use the [URLPatternList proposal's result shape](https://github.com/whatwg/urlpattern/pull/166)
to get the full match and the original registered pattern object. The list
preserves a relative string and its base URL and reads the members of a
URLPattern component dictionary once per query. The first matching
registration wins. Calling `exec()` uses an empty dictionary.

```typescript
const detail = new URLPattern({pathname: '/users/:id'});
const routes = new URLPatternList([detail]);

const result = routes.exec('/users/42', 'https://example.com');
if (result) {
  console.log(result.pattern === detail); // true
  console.log(result.pathname.groups.id); // '42'
  console.log(result.inputs); // ['/users/42', 'https://example.com']
}
```

Use `match()` when the caller needs the associated metadata value and URL
normalization described below.

##### `match(url: string | URL, baseUrl?: string): URLPatternListMatch<T> | null`

Match a URL against all patterns, returning the first match found. Relative
string input requires `baseUrl`; invalid input throws a `TypeError`, even
for an empty list.

```typescript
const match = list.match('/users/123', 'https://example.com');
if (match) {
  // match.result contains the URLPatternResult
  // match.value contains your associated value
}
```

##### `candidateCount(url: string | URL, baseUrl?: string): number`

Diagnostic upper bound on how many patterns `match()` would exec for the
given input. Not part of the matching semantics.

### Types

#### URLPatternListMatch&lt;T&gt;

```typescript
interface URLPatternListMatch<T> {
  result: URLPatternResult; // Standard URLPattern match result
  value: T; // Your associated value
}
```

## Browser Support

This library works with any
[URLPattern](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern)
implementation you supply — native:

- Chrome 95+
- Firefox 142+ (Preview support)
- Safari 26.0+ (Preview support)

— or the [URLPattern
polyfill](https://github.com/kenchris/urlpattern-polyfill) (patterns built
from either constructor can be mixed in one list).

## Visualizer

The upstream visualizer was removed in 0.6.0 because it rendered the
internals of the removed per-component prefix tree. See
[DIVERGENCE.md](./DIVERGENCE.md).

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License. See [LICENSE](LICENSE) file for details.

## Related

- [URLPattern on
  MDN](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern)
- [URLPattern Specification](https://urlpattern.spec.whatwg.org/)
- [URLPattern Polyfill](https://github.com/kenchris/urlpattern-polyfill)
