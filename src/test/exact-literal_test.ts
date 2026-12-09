import {describe, test} from 'node:test';
import * as assert from 'node:assert';
import {URLPatternList} from '../index.js';

type Pattern = new (
  init: {pathname: string; hostname?: string},
  options?: {ignoreCase?: boolean},
) => {exec: (input: {pathname: string}) => unknown};

const Native = (globalThis as {URLPattern?: Pattern}).URLPattern;

describe('matchExactLiteral', {skip: Native === undefined}, () => {
  test('answers an exact literal pathname directly, without exec', () => {
    const list = new URLPatternList<string>();
    const about = new Native!({pathname: '/about'});
    const exec = about.exec;
    let calls = 0;
    about.exec = (...args: Parameters<typeof exec>) => {
      calls += 1;
      return exec.apply(about, args) as unknown;
    };
    list.addPattern(about as never, 'about');

    const match = list.matchExactLiteral('/about');
    assert.ok(match);
    assert.strictEqual(match.pattern, about as never);
    assert.strictEqual(match.value, 'about');
    assert.deepStrictEqual(match.params, {});
    assert.strictEqual(calls, 0);
  });

  test('falls back to null when an earlier non-literal pattern may win', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/users/:id'}) as never, 'param');
    list.addPattern(new Native!({pathname: '/about'}) as never, 'about');
    assert.strictEqual(list.matchExactLiteral('/about'), null);
    // The ordered matcher still answers correctly.
    assert.strictEqual(list.matchPathname('/about')?.value, 'about');
  });

  test('an exact literal registered first answers directly', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/about'}) as never, 'about');
    list.addPattern(new Native!({pathname: '/users/:id'}) as never, 'param');
    assert.strictEqual(list.matchExactLiteral('/about')?.value, 'about');
    assert.strictEqual(list.matchExactLiteral('/users/7'), null);
  });

  test('case-sensitive literals are matched by exact spelling only', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/About'}) as never, 'about');
    assert.strictEqual(list.matchExactLiteral('/About')?.value, 'about');
    assert.strictEqual(list.matchExactLiteral('/about'), null);
  });

  test('duplicate literal pathnames keep the first registration', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/a'}) as never, 'first');
    list.addPattern(new Native!({pathname: '/a'}) as never, 'second');
    assert.strictEqual(list.matchExactLiteral('/a')?.value, 'first');
    assert.strictEqual(list.matchPathname('/a')?.value, 'first');
  });

  test('a non-pathname table refuses exact-literal matching', () => {
    const list = new URLPatternList<string>();
    list.addPattern(
      new Native!({pathname: '/a', hostname: 'example.com'}) as never,
      'a',
    );
    assert.throws(
      () => list.matchExactLiteral('/a'),
      /requires every pattern to constrain only the pathname/,
    );
  });

  test('a query, fragment or relative string is not a pathname', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/a'}) as never, 'a');
    assert.throws(
      () => list.matchExactLiteral('/a?x=1'),
      /Expected a pathname/,
    );
    assert.throws(() => list.matchExactLiteral('/a#h'), /Expected a pathname/);
    assert.throws(() => list.matchExactLiteral('a'), /Expected a pathname/);
  });
});
