# @openelement/url-pattern-list

[中文](./README.zh.md)

Match a URL against several `URLPattern` objects and get the first match in registration order. Read captured parameters from the result, or retrieve a value you registered with the pattern, such as a route name or request handler.

## Quick start

```sh
npm install @openelement/url-pattern-list
```

The package is ESM, includes TypeScript declarations and has no runtime dependencies. Use the native `URLPattern` constructor or import it from `urlpattern-polyfill/urlpattern` after installing `urlpattern-polyfill`.

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const routes = new URLPatternList();
routes.addPattern(new URLPattern({pathname: '/users/new'}), 'create-user');
routes.addPattern(new URLPattern({pathname: '/users/:id'}), 'show-user');

const base = 'https://example.org';
const hit = routes.match('/users/42', base);
console.log(hit?.value, hit?.result.pathname.groups.id); // show-user 42
console.log(routes.match('/users/new', base)?.value); // create-user
console.log(routes.match('/posts', base)); // null
```

Both rules match `/users/new`. The literal wins because it was registered first. Reverse the two registrations and the parameter rule wins with `id` equal to `'new'`. To see all matches for this URL, call `explain()` on the same list.

```js
const report = routes.explain('/users/new', base);
console.log(report.matches.map((entry) => entry.value)); // ['create-user', 'show-user']
console.log(report.winner.index, report.reason); // 0 'first-registered-match'
```

If you only need the matched pattern and its captures, pass the patterns directly to the constructor.

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const user = new URLPattern({pathname: '/users/:id'});
const list = new URLPatternList([user]);
const result = list.exec({pathname: '/users/42'});
console.log(result?.pattern === user, result?.pathname.groups.id); // true 42
```

## API

| Call                            | Result                                                                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new URLPatternList()`          | An empty list. In TypeScript, use `new URLPatternList<T>()` for values of type `T`.                                                                                                    |
| `new URLPatternList(patterns)`  | A list built from a nonempty iterable, in order. An empty iterable or a repeated pattern object throws `TypeError`. Values default to `undefined`.                                     |
| `addPattern(pattern, value)`    | Appends a registration. The value can be any JavaScript value.                                                                                                                         |
| `test(input?, baseURL?)`        | A boolean indicating whether any pattern matches.                                                                                                                                      |
| `exec(input?, baseURL?)`        | The full `URLPattern` result plus the original winning `pattern`, or `null`.                                                                                                           |
| `match(url, baseURL?)`          | `{result, value}` for the first match, or `null`. Accepts a URL string or a `URL` object. An invalid URL throws `TypeError`.                                                           |
| `explain(input?, baseURL?)`     | `{matches, winner, reason}`. Each match contains its zero-based `index`, `pattern` and `value`. On a miss, `matches` is empty, `winner` is `null` and `reason` is `'no-match'`.        |
| `candidateCount(url, baseURL?)` | An upper bound on the number of rules `match()` may check. Includes all dynamic rules.                                                                                                 |
| `matchPathname(pathname)`       | `{pattern, value, params}` for the first match in a table whose patterns constrain only the pathname, or `null`. No URL is constructed. Throws `TypeError` otherwise.                  |
| `matchExactLiteral(pathname)`   | `{pattern, value, params}` for an exact literal pathname answered in O(1), or `null` when the ordered `matchPathname()` must decide. Throws `TypeError` for a non-pathname-only table. |

`matchPathname()` is the pathname-only form of `match()`: every registered pattern must leave `protocol`, `username`, `password`, `hostname`, `port`, `search` and `hash` as wildcards, so the pathname alone decides the winner. It returns the winning `pattern`, its `value` and the raw `params` groups, and it throws instead of ignoring a host or query constraint.

`matchExactLiteral()` is the constant-time form for route tables whose exact literal paths are registered before any parameter, wildcard or host-constrained pattern: a `Map` lookup answers the winner without merging candidate lists or calling `exec()`. When an earlier non-literal pattern could win by registration order, or the pathname is not an exact literal, it returns `null` so the caller falls back to `matchPathname()` — never a wrong winner. A non-pathname-only table throws for the same reason as `matchPathname()`.

`test()`, `exec()` and `explain()` accept absolute strings, relative strings with a base URL, or component dictionaries such as `{pathname: '/users/42'}`. For a dictionary, put `baseURL` in the dictionary. Omitting the input uses `{}`. The sequence constructor, `test()` and `exec()` follow the [URLPatternList proposal](https://github.com/whatwg/urlpattern/pull/166).

## How matching works

Exact paths use a `Map`; `matchExactLiteral()` answers one directly when registration order makes it authoritative. For HTTP(S) URL strings, a compact prefix tree narrows the candidates for simple parameter paths such as `/users/:id/posts`. Wildcards and custom expressions can require a scan. The original patterns check the complete URL, so a hostname or query constraint can change which rule wins.

To run the tests and benchmarks from a checkout, use `npm ci`, then `npm test` or `npm run benchmark`.

## License

openElement maintains this fork of Justin Fagnani’s [url-pattern-list 0.5.0](https://github.com/justinfagnani/url-pattern-list/tree/4911e649cc11860c7da90c9d0d9b05626c5cbb83). [MIT license](./LICENSE) · [Changelog](./CHANGELOG.md)
