# @openelement/url-pattern-list

[English](./README.md)

用一组 `URLPattern` 匹配 URL，按注册顺序取第一个完整命中。你可以读取捕获的路径参数，也可以给每条规则关联路由名、请求处理函数等业务值。

## 快速开始

```sh
npm install @openelement/url-pattern-list
```

包使用 ESM，附带 TypeScript 类型声明，运行时依赖为零。示例使用原生 `URLPattern`。如果运行环境缺少这个构造器，可以安装 `urlpattern-polyfill`，从 `urlpattern-polyfill/urlpattern` 导入 `URLPattern`。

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

两条规则都能匹配 `/users/new`。这里选中 `create-user`，因为它先注册。交换注册顺序就会选中 `show-user`，此时 `id` 是 `'new'`。要看清一次匹配的优先级，可以对上面的路由表调用 `explain()`。

```js
const report = routes.explain('/users/new', base);
console.log(report.matches.map((entry) => entry.value)); // ['create-user', 'show-user']
console.log(report.winner.index, report.reason); // 0 'first-registered-match'
```

只需要命中的规则和捕获值时，可以直接把规则传给构造器。

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const user = new URLPattern({pathname: '/users/:id'});
const list = new URLPatternList([user]);
const result = list.exec({pathname: '/users/42'});
console.log(result?.pattern === user, result?.pathname.groups.id); // true 42
```

## API

| 调用                            | 结果                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new URLPatternList()`          | 创建空表。TypeScript 中可用 `new URLPatternList<T>()` 指定业务值类型。                                                                                                |
| `new URLPatternList(patterns)`  | 按迭代顺序注册一组规则。传入空序列或重复传入同一个规则对象会抛出 `TypeError`。业务值默认为 `undefined`。                                                              |
| `addPattern(pattern, value)`    | 追加一条规则，关联任意 JavaScript 值。                                                                                                                                |
| `test(input?, baseURL?)`        | 返回布尔值，表示是否有规则命中。                                                                                                                                      |
| `exec(input?, baseURL?)`        | 返回完整的 `URLPattern` 匹配结果，另附命中的原始 `pattern` 对象。无匹配时返回 `null`。                                                                                |
| `match(url, baseURL?)`          | 返回第一条命中的 `{result, value}`，无匹配时返回 `null`。接受 URL 字符串或 `URL` 对象，URL 无效时抛出 `TypeError`。                                                   |
| `explain(input?, baseURL?)`     | 返回 `{matches, winner, reason}`。每条命中含从零开始的注册序号 `index`、`pattern` 和 `value`。无匹配时 `matches` 为空，`winner` 为 `null`，`reason` 为 `'no-match'`。 |
| `candidateCount(url, baseURL?)` | 返回 `match()` 可能检查的规则数量上限，其中包含全部动态规则。                                                                                                         |
| `matchPathname(pathname)`       | 在只约束 pathname 的规则表中返回第一条命中的 `{pattern, value, params}`，无匹配时返回 `null`。不会构造 URL；其他情况抛出 `TypeError`。                                |
| `matchExactLiteral(pathname)`   | 对已按顺序注册的精确字面量 pathname 以 O(1) 返回 `{pattern, value, params}`；需要有序 `matchPathname()` 裁决时返回 `null`。非纯 pathname 表抛出 `TypeError`。         |

`matchPathname()` 是 `match()` 的纯 pathname 形式：表中每条规则都必须把 `protocol`、`username`、`password`、`hostname`、`port`、`search`、`hash` 保持为通配符，由 pathname 单独决定胜负。它返回命中的 `pattern`、`value` 和原始 `params`，表里存在主机名或查询约束时抛出异常，而不是忽略它们。

`matchExactLiteral()` 是精确字面量路由表的常数时间形式：当所有精确字面量都注册在任何参数、通配或主机约束规则之前时，一次 `Map` 查找即可返回命中，无需合并候选列表或调用 `exec()`。若更早的非字面量规则可能按注册顺序获胜，或 pathname 不是精确字面量，则返回 `null`，由调用方回退到 `matchPathname()`——绝不返回错误的赢家。非纯 pathname 表与 `matchPathname()` 一样抛出异常。

`test()`、`exec()` 和 `explain()` 接受绝对 URL 字符串、带基准 URL 的相对字符串，也接受 `{pathname: '/users/42'}` 这样的组件字典。字典的基准 URL 放在其 `baseURL` 字段中。省略输入时使用空字典。序列构造器、`test()` 和 `exec()` 对应 [URLPatternList 提案](https://github.com/whatwg/urlpattern/pull/166)。

## 匹配方式

固定路径用 `Map` 查找。对于 HTTP(S) URL 字符串，紧凑前缀树会筛选形如 `/users/:id/posts` 的参数路由。通配符和自定义正则可能需要逐条检查。最终由原始规则匹配完整 URL，因此主机名或查询参数也会影响哪条规则胜出。

在仓库里运行 `npm ci` 后，可用 `npm test` 运行测试，用 `npm run benchmark` 测量性能。

## 许可证

本项目由 openElement 维护，源自 Justin Fagnani 的 [url-pattern-list 0.5.0](https://github.com/justinfagnani/url-pattern-list/tree/4911e649cc11860c7da90c9d0d9b05626c5cbb83)。[MIT 许可证](./LICENSE) · [更新日志](./CHANGELOG.md)
