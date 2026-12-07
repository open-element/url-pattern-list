import {describe, test} from 'node:test';
import * as assert from 'node:assert';
import {URLPatternList} from '../index.js';

type NativePattern = new (init: {
  pathname: string;
  hostname?: string;
}) => (ListPatternShape & {exec(input: string): unknown}) | never;

interface ListPatternShape {
  readonly pathname: string;
}

const Native = (globalThis as {URLPattern?: NativePattern}).URLPattern;

/**
 * The literal fast path must be observationally identical to `exec()`: same
 * complete result, same `inputs`, same registration-order winner. These cases
 * pin the components the direct reconstruction builds.
 */
describe('literal fast path', {skip: Native === undefined}, () => {
  const inputs = [
    'https://example.com/foo',
    'https://example.com/foo?q=1#h',
    'https://user:p%40ss@example.com:8080/foo?q=a%20b#h%20x',
  ];

  for (const input of inputs) {
    test(`exec matches the pattern result for ${input}`, () => {
      const pattern = new Native!({pathname: '/foo'});
      const list = new URLPatternList<number>();
      list.addPattern(pattern as never, 1);
      const expected = (
        pattern as unknown as {exec(value: string): unknown}
      ).exec(input);
      const actual = list.exec(input);
      assert.ok(actual);
      const {pattern: _pattern, ...result} = actual;
      assert.deepStrictEqual(
        JSON.parse(JSON.stringify(result)),
        JSON.parse(JSON.stringify(expected)),
      );
      assert.strictEqual(actual.pattern, pattern);
    });
  }

  test('match() returns the raw result without the pattern key', () => {
    const pattern = new Native!({pathname: '/foo'});
    const list = new URLPatternList<number>();
    list.addPattern(pattern as never, 7);
    const match = list.match('https://example.com/foo?q=1');
    assert.ok(match);
    assert.strictEqual(match.value, 7);
    assert.strictEqual('pattern' in match.result, false);
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(match.result)),
      JSON.parse(
        JSON.stringify(
          (pattern as unknown as {exec(value: string): unknown}).exec(
            'https://example.com/foo?q=1',
          ),
        ),
      ),
    );
  });

  test('case and percent spellings fall back to the pattern', () => {
    const pattern = new Native!({pathname: '/foo'});
    const list = new URLPatternList<number>();
    list.addPattern(pattern as never, 1);
    assert.strictEqual(list.exec('https://example.com/FOO'), null);
    assert.strictEqual(list.exec('https://example.com/f%6Fo'), null);
  });

  test('an earlier conservative registration still wins', () => {
    const earlier = new Native!({pathname: '/foo', hostname: 'other.example'});
    const later = new Native!({pathname: '/foo'});
    const list = new URLPatternList<string>();
    list.addPattern(earlier as never, 'earlier');
    list.addPattern(later as never, 'later');
    assert.strictEqual(list.match('https://example.com/foo')?.value, 'later');
    assert.strictEqual(
      list.match('https://other.example/foo')?.value,
      'earlier',
    );
  });
});
