# @openelement/url-pattern-list

[中文指南](./README.zh.md)

Match a URL against an ordered collection of `URLPattern` objects. Use it when
several routes can match the same URL and you need the first matching route,
its captured parameters, or an application value such as a handler. The ESM
package includes TypeScript declarations and has zero runtime dependencies.
It works independently of the openElement framework.

## Installation

```sh
npm install @openelement/url-pattern-list@0.6.3
```

In an environment with native `URLPattern`, this example runs as an ES module.
On a runtime without that constructor, install `urlpattern-polyfill` and
import `{URLPattern}` from `'urlpattern-polyfill/urlpattern'` in the same module.

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const routes = new URLPatternList();
routes.addPattern(new URLPattern({pathname: '/users/new'}), 'create-user');
routes.addPattern(new URLPattern({pathname: '/users/:id'}), 'show-user');

const base = 'https://example.org';
console.log(routes.match('/users/new', base)?.value); // 'create-user'
const match = routes.match('/users/42', base);
console.log(match?.value, match?.result.pathname.groups.id); // 'show-user', '42'
console.log(routes.match('/posts', base)); // null
```

Both patterns match `/users/new`. Register the literal first to make that URL
open the create-user route. Registering the parameter first would select
`show-user` with `id` equal to `'new'`.

## Proposal API

Version 0.6.3 adds the sequence constructor, `test()` and `exec()`
from the [WHATWG URLPatternList proposal](https://github.com/whatwg/urlpattern/pull/166).

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const profile = new URLPattern({pathname: '/users/:id'});
const routes = new URLPatternList([profile]);
const base = 'https://example.org';

console.log(routes.test({pathname: '/users/42'})); // true
const result = routes.exec('/users/42', base);
console.log(result?.pattern === profile); // true
console.log(result?.pathname.groups.id); // '42'
console.log(result?.inputs); // ['/users/42', 'https://example.org']
```

## API reference

| Available in | Call                            | Behavior                                                                                                                                                                                                                         |
| ------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.6.2, 0.6.3 | `new URLPatternList<T>()`       | Creates an empty list. In TypeScript, `T` is the type of the value registered with each pattern.                                                                                                                                 |
| 0.6.2, 0.6.3 | `addPattern(pattern, value)`    | Appends a pattern and its associated value. Earlier registrations take priority.                                                                                                                                                 |
| 0.6.2, 0.6.3 | `match(url, baseURL?)`          | Returns `{result, value}` for the first match, or `null`. Accepts a string or `URL` and normalizes it before matching. A relative string needs a base URL. Invalid URLs throw `TypeError`.                                       |
| 0.6.2, 0.6.3 | `candidateCount(url, baseURL?)` | Returns an upper bound on how many patterns `match()` may check. Matching can stop at the first success.                                                                                                                         |
| 0.6.3        | `new URLPatternList(patterns)`  | Copies a nonempty iterable in registration order. An empty iterable or a repeated reference to the same pattern throws `TypeError`. Distinct objects with equivalent rules are allowed. These entries have `undefined` metadata. |
| 0.6.3        | `test(input?, baseURL?)`        | Returns a boolean. Uses a pattern's `test()` when available and falls back to `exec()` for exec-only patterns.                                                                                                                   |
| 0.6.3        | `exec(input?, baseURL?)`        | Returns the full match with the original winning `pattern` object, or `null`. Captures are available on the matched URL components.                                                                                              |
| 0.6.3        | `explain(input?, baseURL?)`     | Lists all matching registrations and identifies the first as the winner. Accepts the same inputs as `exec()`.                                                                                                                    |

`test()` and `exec()` accept an absolute URL string, a relative string with a
base URL, or a component dictionary such as `{hostname, pathname}`. Omitting
the input uses an empty dictionary. A relative string and its base remain
observable in `exec().inputs`. For a dictionary with a base, supply its
`baseURL` member.

Patterns can come from the native constructor or the polyfill. A custom
`ListPattern` supplies a stable `pathname` and `exec()` with URLPattern
semantics. If it also supplies `test()`, the boolean must agree with
`exec() !== null`.

## Performance and diagnostics

Canonical literal paths use a Map. Version 0.6.3 also indexes simple
parameter routes such as `/users/:id/posts` in a compact radix tree for HTTP(S)
URL strings. Wildcards, optional segments and custom expressions stay in
registration order alongside the selected candidates. Dictionary queries
consider all registrations. Each pattern decides its own complete match.
`candidateCount()` gives an upper bound that includes every dynamic rule.
The [benchmark notes](./BENCHMARKS.md) include the workload and measurement
method used for the historical 0.6.0 results.

### Explain an overlapping match

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const routes = new URLPatternList();
routes.addPattern(new URLPattern({pathname: '/users/:id'}), 'profile');
routes.addPattern(new URLPattern({pathname: '/users/new'}), 'create');
const report = routes.explain('/users/new', 'https://example.org');

console.log(report.matches.map((m) => m.value)); // ['profile', 'create']
console.log(report.winner?.index, report.reason); // 0, 'first-registered-match'
```

Each entry contains its zero-based registration index, the original pattern
object and its metadata value. Here both rules match and the parameter rule
was registered first. Moving the literal rule first selects `create`.
With no matches, `matches` is empty, `winner` is `null` and `reason` is
`'no-match'`. This diagnostic continues calling candidate patterns' `exec()`
past the first match, so later custom patterns can also run or throw.

## Upstream and license

openElement maintains this package as an independent fork of
`url-pattern-list@0.5.0`. Upstream's visualizer displayed the internal
prefix tree. Consumers migrating code that inspects that tree can consult
the [migration notes](./DIVERGENCE.md). Release history, attribution and
license terms are in the [changelog](./CHANGELOG.md),
[provenance record](./PROVENANCE.md) and [MIT license](./LICENSE).
