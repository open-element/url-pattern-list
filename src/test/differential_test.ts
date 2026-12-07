import {describe as suite, test} from 'node:test';
import * as assert from 'node:assert';
import {
  URLPatternList,
  type ListPattern,
  type URLPatternListMatch,
  type URLPatternInput,
} from '../index.js';
import {URLPattern as URLPatternPolyfill} from 'urlpattern-polyfill/urlpattern';

/**
 * Differential tests: URLPatternList must return the same complete match
 * result and the same value identity as an ordered-linear scan over the same
 * patterns constructed with the same constructor. Each constructor is
 * compared against its own oracle; no cross-constructor equivalence is
 * assumed here.
 */

type PatternConstructor = new (
  init: URLPatternInit,
  options?: {ignoreCase?: boolean},
) => ListPattern;

const globalURLPattern = (globalThis as unknown as {URLPattern?: unknown})
  .URLPattern;
const constructors: ReadonlyArray<readonly [string, PatternConstructor]> = [
  ['polyfill', URLPatternPolyfill as unknown as PatternConstructor],
  ...(globalURLPattern !== undefined
    ? ([['native', globalURLPattern as PatternConstructor]] as ReadonlyArray<
        readonly [string, PatternConstructor]
      >)
    : []),
];

/**
 * The ordered-linear oracle. It mirrors the URLPatternList input contract:
 * one URL normalization boundary (relative strings need baseURL, invalid
 * input throws TypeError), then the first complete exec match in registration
 * order wins.
 */
/**
 * Property order is not part of the URLPattern result contract and differs
 * between native implementations (Node versions enumerate components
 * alphabetically or in creation order). Compare canonicalized JSON, not raw
 * key order.
 */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner).sort(([left], [right]) =>
            left.localeCompare(right),
          ),
        )
      : inner,
  );

const oracle = <T>(
  entries: ReadonlyArray<readonly [ListPattern, T]>,
  input: string | URL,
  baseURL?: string,
): URLPatternListMatch<T> | null => {
  const fullURL = new URL(String(input), baseURL).href;
  for (const [pattern, value] of entries) {
    const result =
      baseURL === undefined
        ? pattern.exec(fullURL)
        : pattern.exec(fullURL, baseURL);
    if (result !== null) {
      return {result, value};
    }
  }
  return null;
};

test('sequence inference preserves the concrete winner type for metadata lookup', () => {
  const route = new URLPatternPolyfill({pathname: '/about'});
  const labels = new Map([[route, 'About']]);
  const result = new URLPatternList([route]).exec({pathname: '/about'});
  assert.ok(result);
  assert.strictEqual(labels.get(result.pattern), 'About');

  // @ts-expect-error Sequence entries have undefined metadata.
  new URLPatternList<string>([route]);
});

test('test uses the boolean hook and exec-only fallback in registration order', () => {
  const args: Array<[URLPatternInput, string?]> = [];
  const calls: string[] = [];
  const first = {
    pathname: '*',
    test(...input: [URLPatternInput, string?]) {
      assert.strictEqual(this, first);
      args.push(input);
      calls.push('test');
      return false;
    },
    exec() {
      throw new Error('unexpected exec');
    },
  };
  const route = new URLPatternPolyfill({pathname: '/x'});
  const fallback = {
    pathname: route.pathname,
    exec(...input: [URLPatternInput, string?]) {
      assert.strictEqual(this, fallback);
      args.push(input);
      calls.push('exec');
      return route.exec(...input);
    },
  };
  const last = {
    pathname: '*',
    test() {
      throw new Error('unexpected candidate');
    },
    exec() {
      return null;
    },
  };
  const list = new URLPatternList([first, fallback, last]);
  for (const input of [
    ['https://example.org/x'],
    ['/x', 'https://example.org'],
  ] as const) {
    assert.strictEqual(list.test(...input), true);
    assert.deepStrictEqual(calls.splice(0), ['test', 'exec']);
    assert.deepStrictEqual(args.splice(0), [input, input]);
  }
  assert.throws(
    () => list.test('https://example.org/missing'),
    /unexpected candidate/,
  );
});

for (const [name, Pattern] of constructors) {
  suite(`URLPatternList ${name}`, () => {
    test('prunes unrelated parameter paths and preserves overlapping registrations', () => {
      const definitions = [
        '/api/:owner/:action',
        '/api/items/:id',
        '/api/items/:id?',
        '/api/invoices/:id',
        '/api/items/:name',
        '/:scope/items/:id',
        '/api/items/new',
        '/api/items/:id/edit',
      ];
      const patterns = definitions.map((pathname) => new Pattern({pathname}));
      const calls: number[] = [];
      const list = new URLPatternList<number>();
      for (const [i, p] of patterns.entries()) {
        list.addPattern(
          {
            pathname: p.pathname,
            exec(input, baseURL) {
              calls.push(i);
              return p.exec(input, baseURL);
            },
          },
          i,
        );
      }
      for (const path of [
        '/api/items/new',
        '/api/items/new/edit',
        '/api/items/',
        '/api/invoices/%2F',
      ]) {
        const url = 'https://example.org' + path;
        const expected = patterns.flatMap((p, i) => (p.exec(url) ? [i] : []));
        calls.length = 0;
        assert.deepStrictEqual(
          list.explain(url).matches.map((m) => m.value),
          expected,
        );
        if (path === '/api/items/new') {
          assert.deepStrictEqual(calls, [0, 1, 2, 4, 5, 6]);
        }
        assert.deepStrictEqual(
          list.match(url),
          oracle(
            patterns.map((p, i) => [p, i] as const),
            url,
          ),
        );
      }
    });

    test('explain reports all matching registrations and their priority', () => {
      const literal = new Pattern({pathname: '/users/new'});
      const dynamic = new Pattern({pathname: '/users/:id'});
      const otherHost = new Pattern({
        hostname: 'other.test',
        pathname: '/users/new',
      });
      for (const order of [
        [literal, dynamic],
        [dynamic, literal],
      ]) {
        const list = new URLPatternList<{label: string}>();
        const patterns = [otherHost, ...order, order[0]];
        const values = patterns.map((_, i) => ({label: String(i)}));
        patterns.forEach((p, i) => list.addPattern(p, values[i]));
        for (const args of [
          ['https://example.org/users/new'],
          ['new', 'https://example.org/users/'],
          [{pathname: '/users/new', hostname: 'example.org'}],
        ] satisfies Array<[URLPatternInput, string?]>) {
          const {matches, winner, reason} = list.explain(...args);
          assert.deepStrictEqual(
            matches.map((m) => m.index),
            [1, 2, 3],
          );
          for (const m of matches) {
            assert.strictEqual(m.pattern, patterns[m.index]);
            assert.strictEqual(m.value, values[m.index]);
          }
          assert.strictEqual(winner, matches[0]);
          assert.strictEqual(winner?.pattern, list.exec(...args)?.pattern);
          assert.strictEqual(reason, 'first-registered-match');
        }
        assert.deepStrictEqual(list.explain({pathname: '/missing'}), {
          matches: [],
          winner: null,
          reason: 'no-match',
        });
      }
    });

    test('explain snapshots dictionary inputs and tracks later additions', () => {
      const list = new URLPatternList();
      assert.deepStrictEqual(list.explain(), {
        matches: [],
        winner: null,
        reason: 'no-match',
      });
      const route = new Pattern({pathname: '/yes'});
      const wildcard = new Pattern({pathname: '*'});
      list.addPattern(route, 'first');
      const initial = list.explain({pathname: '/yes'});
      list.addPattern(wildcard, 'later');
      let reads = 0;
      const report = list.explain({
        get pathname() {
          return ++reads === 1 ? '/yes' : '/no';
        },
      });
      assert.strictEqual(reads, 1);
      assert.deepStrictEqual(
        report.matches.map((m) => m.pattern),
        [route, wildcard],
      );
      assert.strictEqual(initial.matches.length, 1);
      assert.strictEqual(list.explain().winner?.pattern, list.exec()?.pattern);
      assert.throws(
        () => list.explain({pathname: '/'}, 'https://example.org'),
        TypeError,
      );
    });

    test('sequence construction validates entries and preserves order and identity', () => {
      const first = new Pattern({pathname: '/a'});
      const equivalent = new Pattern({pathname: '/a'});
      const patterns = [first, equivalent];
      const list = new URLPatternList(new Set(patterns));
      patterns.reverse();
      assert.strictEqual(list.exec({pathname: '/a'})?.pattern, first);
      assert.strictEqual(
        list.match('https://example.test/a')?.value,
        undefined,
      );
      assert.throws(() => new URLPatternList([]), TypeError);
      assert.throws(() => new URLPatternList([first, first]), TypeError);
      for (const invalid of [
        null,
        undefined,
        {},
        '/a',
        [{}],
        [{pathname: '/a'}],
      ]) {
        assert.throws(
          () => Reflect.construct(URLPatternList, [invalid]),
          TypeError,
        );
      }
      const fallback = new Pattern({pathname: '*'});
      list.addPattern(fallback, 'fallback');
      assert.strictEqual(
        list.match('https://example.test/b')?.value,
        'fallback',
      );
      assert.strictEqual(list.exec({pathname: '/b'})?.pattern, fallback);
    });

    test('exec preserves raw inputs, full results and winner identity', () => {
      const fixed = new Pattern({pathname: '/items/new'});
      const dynamic = new Pattern({pathname: '/items/:id'});
      const host = new Pattern({
        pathname: '/items/new',
        hostname: 'other.test',
      });
      const entries = [host, fixed, dynamic];
      const args: Array<[URLPatternInput, string?]> = [
        ['/items/new', 'https://one.test'],
        ['/items/new'],
        ['https://one.test/items/new?q=1#top'],
        ['https://other.test/items/new'],
        [{pathname: '/items/new'}],
        [{pathname: 'new', baseURL: 'https://one.test/items/'}],
        [{pathname: '/items/42', search: 'q=1'}],
        ['/missing', 'https://one.test'],
        ['http://['],
      ];
      for (const order of [entries, [...entries].reverse()]) {
        const list = new URLPatternList(order);
        for (const input of args) {
          const winner = order.find(
            (pattern) => pattern.exec(...input) !== null,
          );
          const actual = list.exec(...input);
          assert.strictEqual(list.test(...input), winner !== undefined);
          if (winner === undefined) {
            assert.strictEqual(actual, null);
          } else {
            assert.ok(actual);
            const {pattern, ...result} = actual;
            assert.strictEqual(pattern, winner);
            assert.deepStrictEqual(
              structuredClone(result),
              structuredClone(winner.exec(...input)),
            );
          }
        }
      }
    });

    test('reads each input component once before testing candidates', () => {
      const winner = new Pattern({pathname: '/yes'});
      const list = new URLPatternList([
        new Pattern({pathname: '/never'}),
        winner,
      ]);
      for (const method of ['exec', 'test'] as const) {
        let reads = 0;
        const input = {
          get pathname() {
            return ++reads === 1 ? '/yes' : '/no';
          },
        };
        if (method === 'exec') {
          const result = list.exec(input);
          assert.strictEqual(result?.pattern, winner);
          assert.deepStrictEqual(
            result?.inputs,
            winner.exec({pathname: '/yes'})?.inputs,
          );
        } else {
          assert.strictEqual(list.test(input), true);
        }
        assert.strictEqual(reads, 1);
      }
    });

    test('exec handles omitted input, additions, and pattern argument errors', () => {
      const list = new URLPatternList<number>();
      assert.strictEqual(list.exec(), null);
      assert.strictEqual(list.test(), false);
      const pattern = new Pattern({pathname: '*'});
      list.addPattern(pattern, 1);
      const actual = list.exec();
      assert.ok(actual);
      assert.strictEqual(actual.pattern, pattern);
      assert.strictEqual(list.test(), true);
      assert.deepStrictEqual(actual.inputs, pattern.exec({})?.inputs);
      assert.throws(
        () => list.test({pathname: '/'}, 'https://one.test'),
        TypeError,
      );
      assert.throws(
        () => list.exec({pathname: '/'}, 'https://one.test'),
        TypeError,
      );
    });

    test('complete results and identity against ordered oracle', () => {
      const patterns = [
        '/',
        '/static',
        '/:id',
        '/a/:first/:second',
        '/assets/:path*',
        '/x/:id(\\d+)',
        '/a{/:id}?',
        '/a/:id+',
        '/a/:id*',
        '/a/\\:literal',
        '/東京',
        '/x/%2F',
        '/shared/prefix/miss',
        '/shared/prefix/:id',
        '/shared/prefix/hit',
        '*',
        '/:__proto__/:constructor',
        '/a//b',
        '/a/',
        '/a/:x([a-z]+)',
      ].map((pathname) => new Pattern({pathname}));
      patterns.push(
        new Pattern({pathname: '/static', search: '', hash: '', port: ''}),
      );
      patterns.push(
        new Pattern({
          protocol: 'https',
          hostname: ':sub.example.com',
          pathname: '/:id',
          search: 'q=:q',
          hash: ':hash',
        }),
      );
      patterns.push(
        new Pattern({
          hostname: 'localhost',
          port: ':port',
          pathname: '/api/:endpoint',
        }),
      );
      const inputs = [
        '/',
        '/static',
        '/a',
        '/a/b',
        '/a/b/c',
        '/a//b',
        '/a/',
        '/a/:literal',
        '/x/123',
        '/x/abc',
        '/assets',
        '/assets/a/b',
        '/東京',
        '/x/%2F',
        '/x/%252F',
        '/x/%',
        '/shared/prefix/hit',
        '/shared/prefix/no',
        '/missing?q=&q=2#h',
        'https://sub.example.com/a?q=1#h',
        'http://localhost:3000/api/users',
        'http://localhost:8080/api',
      ];
      // Every pair, both orders, including duplicate patterns with distinct
      // values.
      for (const first of patterns) {
        for (const second of patterns) {
          const entries = [
            [first, {}],
            [second, {}],
          ] as const;
          const list = new URLPatternList<unknown>();
          for (const [pattern, value] of entries) {
            list.addPattern(pattern, value);
          }
          for (const input of inputs) {
            const url = new URL(input, 'https://example.com');
            const expected = oracle(entries, input, 'https://example.com');
            const actual = list.match(input, 'https://example.com');
            // JSON comparison of full results: node's deepStrictEqual cannot
            // compare two structurally identical native URLPatternResults
            // when a groups object has an own '__proto__' key, and the
            // polyfill's groups objects differ in prototype from native
            // ones. The JSON form captures the observable result content.
            assert.strictEqual(
              canonical(actual?.result ?? null),
              canonical(expected?.result ?? null),
              `${name}: ${first.pathname}, ${second.pathname}, ${input}`,
            );
            assert.strictEqual(actual?.value, expected?.value);
            // URL-object input, no baseURL: same normalization, and exec is
            // called without a base, so compare against a base-less oracle.
            assert.strictEqual(
              canonical(list.match(url)?.result ?? null),
              canonical(oracle(entries, url)?.result ?? null),
            );
          }
        }
      }
    });

    test('ignoreCase and empty URL components', () => {
      const entries = [
        [new Pattern({pathname: '/Case'}, {ignoreCase: true}), 1],
        [new Pattern({pathname: '/case', search: '', hash: '', port: ''}), 2],
      ] as const;
      const list = new URLPatternList<number>();
      for (const [pattern, value] of entries) {
        list.addPattern(pattern, value);
      }
      for (const input of [
        'https://example.com/case',
        'https://example.com/CASE?q=1',
        'http://example.com:80/case#',
        'http://example.com:81/case',
      ]) {
        const expected = oracle(entries, input);
        const actual = list.match(input);
        assert.deepStrictEqual(
          actual?.result ?? null,
          expected?.result ?? null,
        );
        assert.strictEqual(actual?.value, expected?.value);
      }
    });

    test('seeded literal/conservative permutations', () => {
      const seed = 1324;
      let state = seed;
      const next = () =>
        (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
      for (let iteration = 0; iteration < 150; iteration++) {
        const entries = Array.from({length: 20}, (_, id) => {
          const pathname =
            next() % 3 === 0 ? '/shared/:id' : `/shared/${next() % 30}`;
          return [new Pattern({pathname}), id] as const;
        });
        const input = `https://example.com/shared/${next() % 35}`;
        const mismatch = (
          candidate: ReadonlyArray<readonly [ListPattern, number]>,
        ) => {
          const list = new URLPatternList<number>();
          for (const [pattern, value] of candidate) {
            list.addPattern(pattern, value);
          }
          const actual = list.match(input);
          const expected = oracle(candidate, input);
          return (
            actual?.value !== expected?.value ||
            canonical(actual?.result) !== canonical(expected?.result)
          );
        };
        // Deletion shrinking keeps the original input/seed and reduces the
        // route sequence to a 1-minimal reproducer without changing record
        // identities.
        let minimal = entries;
        if (mismatch(entries)) {
          for (let index = 0; index < minimal.length; ) {
            const candidate = minimal.filter((_, i) => i !== index);
            if (mismatch(candidate)) {
              minimal = candidate;
              index = 0;
            } else {
              index++;
            }
          }
        }
        assert.strictEqual(
          mismatch(minimal),
          false,
          `seed=${seed} iteration=${iteration} input=${input} patterns=${JSON.stringify(
            minimal.map(([p, value]) => ({pathname: p.pathname, value})),
          )}`,
        );
      }
    });

    test('invalid and empty input boundary (TypeError), relative + baseURL', () => {
      for (const entries of [
        [],
        [[new Pattern({pathname: '*'}), 1] as const],
      ] as const) {
        const list = new URLPatternList<number>();
        for (const [pattern, value] of entries) {
          list.addPattern(pattern, value);
        }
        assert.throws(() => list.match('/relative'), TypeError);
        assert.throws(() => list.match('http://['), TypeError);
        assert.throws(() => list.match(''), TypeError);
        // Empty string with a base URL resolves to the base, like new URL().
        const expected = oracle(entries, '', 'https://example.com');
        assert.strictEqual(
          list.match('', 'https://example.com')?.value ?? null,
          expected?.value ?? null,
        );
        assert.strictEqual(
          list.match('https://example.com')?.value ?? null,
          entries.length !== 0 ? 1 : null,
        );
      }
    });

    test('regression: first match wins over deeper zero-consumption pattern', () => {
      const entries = [
        [new Pattern({pathname: '/foo'}), 'first'],
        [new Pattern({pathname: '/foo/:id?'}), 'second'],
      ] as const;
      const list = new URLPatternList<string>();
      for (const [pattern, value] of entries) {
        list.addPattern(pattern, value);
      }
      const match = list.match('https://example.com/foo');
      assert.strictEqual(match?.value, 'first');
    });

    test('regression: patterns on empty URL components are not pruned', () => {
      const inits: ReadonlyArray<URLPatternInit> = [
        {pathname: '/foo', search: ':s?'},
        {pathname: '/foo', hash: ':h?'},
        {hostname: 'example.com', port: ':p?'},
        {hostname: 'example.com', username: ':u?'},
      ];
      for (const init of inits) {
        const pattern = new Pattern(init);
        const list = new URLPatternList<string>();
        list.addPattern(pattern, 'only');
        const input = 'https://example.com/foo';
        const expected = oracle([[pattern, 'only']], input);
        assert.deepStrictEqual(
          list.match(input)?.result ?? null,
          expected?.result ?? null,
          `${name}: ${JSON.stringify(init)}`,
        );
        assert.strictEqual(list.match(input)?.value, expected?.value);
      }
    });
  });
}

if ('URLPattern' in globalThis) {
  test('admitted route patterns have consistent native/polyfill observable results', () => {
    for (const pathname of [
      '/',
      '/:id',
      '/a/:x*',
      '/a/:x(\\d+)',
      '/a{/:x}?',
      '/東京',
      '/a//b',
      // '/:__proto__' is intentionally absent: urlpattern-polyfill 10.1.0
      // loses the '__proto__' group key (plain-object groups), while Node's
      // native URLPattern returns it (null-prototype groups). The
      // per-constructor differential suites above still cover it.
    ]) {
      for (const path of [
        '/',
        '/a',
        '/a/123',
        '/a/b/c',
        '/a//b',
        '/東京',
        '/%2F',
        '/%E0%A4%A',
      ]) {
        const input = new URL(path, 'https://example.com').href;
        // Normalize object prototypes while preserving undefined captures.
        assert.deepStrictEqual(
          structuredClone(new URLPatternPolyfill({pathname}).exec(input)),
          structuredClone(new URLPattern({pathname}).exec(input)),
          `${pathname} ${input}`,
        );
      }
    }
  });
}
