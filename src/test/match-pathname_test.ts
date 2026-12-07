import {describe, test} from 'node:test';
import * as assert from 'node:assert';
import {URLPatternList} from '../index.js';

type Pattern = new (
  init: {pathname: string; hostname?: string},
  options?: {ignoreCase?: boolean},
) => never;

const Native = (globalThis as {URLPattern?: Pattern}).URLPattern;

describe('matchPathname', {skip: Native === undefined}, () => {
  test('matches static and parameter pathnames without a URL', () => {
    const list = new URLPatternList<string>();
    const about = new Native!({pathname: '/about'});
    const user = new Native!({pathname: '/users/:id'});
    list.addPattern(about as never, 'about');
    list.addPattern(user as never, 'user');

    const staticMatch = list.matchPathname('/about');
    assert.ok(staticMatch);
    assert.strictEqual(staticMatch.pattern, about as never);
    assert.strictEqual(staticMatch.value, 'about');
    assert.deepStrictEqual(staticMatch.params, {});

    const paramMatch = list.matchPathname('/users/7');
    assert.ok(paramMatch);
    assert.strictEqual(paramMatch.value, 'user');
    assert.deepStrictEqual(paramMatch.params, {id: '7'});
  });

  test('registration order decides between overlapping patterns', () => {
    const list = new URLPatternList<string>();
    const literal = new Native!({pathname: '/users/:id'});
    const fallback = new Native!({pathname: '/users/*'});
    list.addPattern(literal as never, 'param');
    list.addPattern(fallback as never, 'wildcard');
    assert.strictEqual(list.matchPathname('/users/7')?.value, 'param');
  });

  test('complex pathnames are evaluated with a pathname-only input', () => {
    const list = new URLPatternList<string>();
    const pattern = new Native!({pathname: '/files/:name(.*)'});
    list.addPattern(pattern as never, 'files');
    const expected = (
      pattern as unknown as {
        exec(input: {pathname: string}): {pathname: {groups: object}} | null;
      }
    ).exec({pathname: '/files/a/b'});
    const actual = list.matchPathname('/files/a/b');
    assert.ok(expected);
    assert.ok(actual);
    assert.deepStrictEqual(actual.params, expected.pathname.groups);
  });

  test('ignoreCase patterns still match through the fallback', () => {
    const list = new URLPatternList<string>();
    const pattern = new Native!({pathname: '/users/:id'}, {ignoreCase: true});
    list.addPattern(pattern as never, 'user');
    assert.strictEqual(list.matchPathname('/USERS/7')?.value, 'user');
  });

  test('a table with non-pathname components refuses pathname-only matching', () => {
    const list = new URLPatternList<string>();
    list.addPattern(
      new Native!({pathname: '/a', hostname: 'example.com'}) as never,
      'a',
    );
    assert.throws(
      () => list.matchPathname('/a'),
      /requires every pattern to constrain only the pathname/,
    );
  });

  test('a query or fragment is not a pathname', () => {
    const list = new URLPatternList<string>();
    list.addPattern(new Native!({pathname: '/a'}) as never, 'a');
    assert.throws(() => list.matchPathname('/a?x=1'), /Expected a pathname/);
    assert.throws(() => list.matchPathname('/a#h'), /Expected a pathname/);
    assert.throws(() => list.matchPathname('a'), /Expected a pathname/);
  });
});
