# @openelement/url-pattern-list

[English](./README.md)

当一个 URL 可能命中多条规则时，用这个库按注册顺序选出第一条，并取出路径参数或业务值。它可以直接用于浏览器导航、HTTP 路由或其他使用 URL 的程序。包提供 ESM 和 TypeScript 声明，运行时依赖为零。调用方提供原生或 polyfill 的 `URLPattern` 对象。

## 安装

```sh
npm install @openelement/url-pattern-list@0.6.3
```

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const routes = new URLPatternList();
routes.addPattern(new URLPattern({pathname: '/users/new'}), 'create-user');
routes.addPattern(new URLPattern({pathname: '/users/:id'}), 'show-user');

const base = 'https://example.org';
console.log(routes.match('/users/new', base)?.value); // 'create-user'
const match = routes.match('/users/42', base);
console.log(match?.result.pathname.groups.id); // '42'
console.log(routes.match('/posts', base)); // null
```

`/users/new` 同时符合两条规则。如果把 `/users/:id` 放在第一条，它就会以 `id = 'new'` 胜出。路由优先级由注册顺序决定。`match()` 接受字符串或 `URL` 对象，传相对路径时需要给出基准 URL。返回的 `value` 可以是路由名、处理函数或其他业务对象。

环境没有原生 `URLPattern` 时，可安装 `urlpattern-polyfill`，在示例中加入 `import {URLPattern} from 'urlpattern-polyfill/urlpattern'`。

## 提案接口

0.6.3 提供序列构造器、布尔查询 `test()` 和完整查询 `exec()`。[WHATWG 提案](https://github.com/whatwg/urlpattern/pull/166)

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const profile = new URLPattern({pathname: '/users/:id'});
const routes = new URLPatternList([profile]);
console.log(routes.test({pathname: '/users/42'})); // true
const hit = routes.exec('/users/42', 'https://example.org');
console.log(hit?.pattern === profile, hit?.pathname.groups.id); // true, '42'
```

只需要判断能否匹配时用 `test()`。需要知道哪条 pattern 胜出、读取捕获组或原始输入时用 `exec()`。需要取回注册时关联的业务值时用 `match()`。完整签名、构造器校验和字典输入见 [API 参考](./README.md#api-reference)。

## 排查重叠路由

`explain()` 接受与 `exec()` 相同的输入。下面两条规则都匹配 `/users/new`，参数规则先注册，所以选中 `profile`。

```js
import {URLPatternList} from '@openelement/url-pattern-list';

const routes = new URLPatternList();
routes.addPattern(new URLPattern({pathname: '/users/:id'}), 'profile');
routes.addPattern(new URLPattern({pathname: '/users/new'}), 'create');
const report = routes.explain('/users/new', 'https://example.org');

console.log(report.matches.map((m) => m.value)); // ['profile', 'create']
console.log(report.winner?.index, report.reason); // 0, 'first-registered-match'
```

每条命中记录含从 0 开始的注册序号、原始 pattern 对象和业务值。没有命中时，`matches` 是空数组，`winner` 为 `null`，`reason` 为 `'no-match'`。诊断会继续执行胜者之后的候选规则，自定义 pattern 抛出的异常也会传给调用方。

要知道一次查询最多会检查几条规则，可以调用 `candidateCount(url, baseURL)`。固定路径用 Map 按完整 pathname 查表。0.6.3 对 HTTP(S) URL 还会用紧凑前缀树筛选形如 `/users/:id/posts` 的参数路由。通配符、可选段和自定义正则继续参与匹配，字典输入会考虑全部规则。最终按注册顺序选中第一条完整命中。候选上限包含所有动态规则。

上游 0.5.0 的 visualizer 能把旧前缀树打印成文本、输出结构化节点或统计树深。树节点类供旧匹配器和调试工具遍历固定片段、参数、通配符及正则分支。迁移涉及这些接口的代码时，请参考[上游差异](./DIVERGENCE.md)。来源和许可证见[来源记录](./PROVENANCE.md)和 [MIT 许可证](./LICENSE)。
