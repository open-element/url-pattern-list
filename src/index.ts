/**
 * url-pattern-list - efficiently match URLs against a collection of URL
 * patterns.
 *
 * This implementation is derived from the semantics OpenElement established
 * for its maintained fork: only canonical pathname literals are indexed, every
 * other pattern is matched conservatively, and candidates are merged by
 * registration order before a full `exec()` decides the match. See
 * PROVENANCE.md and DIVERGENCE.md.
 */

type URLComponent =
  | 'protocol'
  | 'username'
  | 'password'
  | 'hostname'
  | 'port'
  | 'pathname'
  | 'search'
  | 'hash';

interface ComponentResult {
  input: string;
  groups: Record<string, string | undefined>;
}

// Web IDL reads dictionary members in lexicographic order at the API boundary.
const inputMembers = [
  'baseURL',
  'hash',
  'hostname',
  'password',
  'pathname',
  'port',
  'protocol',
  'search',
  'username',
] as const;

export type URLPatternInput =
  | string
  | Partial<Record<URLComponent | 'baseURL', string>>;

function snapshotInput(input: Exclude<URLPatternInput, string>) {
  const copy: Exclude<URLPatternInput, string> = {};
  for (const member of inputMembers) {
    const value = input?.[member];
    if (value !== undefined) {
      copy[member] = `${value}`;
    }
  }
  return copy;
}

/** Structural result shared by native and polyfilled URLPattern instances. */
export interface URLPatternResult
  extends Record<URLComponent, ComponentResult> {
  inputs: Array<URLPatternInput>;
}

/**
 * The minimal pattern interface stored by a URLPatternList.
 *
 * Any object with a `pathname` getter and the `exec()` method of the
 * URLPattern interface works: native `URLPattern` instances and
 * polyfill (`urlpattern-polyfill`) instances alike. Pattern parsing,
 * compilation and capture semantics belong entirely to the pattern's
 * constructor; this library only stores, indexes and matches patterns in
 * registration order.
 */
export interface ListPattern {
  readonly pathname: string;
  exec(input: URLPatternInput, baseURL?: string): URLPatternResult | null;
  /** Optional boolean check with the same matching semantics as exec(). */
  test?(input: URLPatternInput, baseURL?: string): boolean;
}

/**
 * The internal storage for a URL pattern and its metadata.
 *
 * @internal
 */
export interface URLPatternListItem<T, P extends ListPattern = ListPattern> {
  readonly sequence: number;
  readonly pattern: P;
  readonly value: T;
}

/**
 * The return type of `URLPatternList.match()`.
 *
 * Includes the result of `pattern.exec()` and the matching pattern's associated
 * metadata value.
 */
export interface URLPatternListMatch<T> {
  result: URLPatternResult;
  value: T;
}

/** Proposal-shaped exec result, retaining the original registered object. */
export interface URLPatternListResult<P extends ListPattern = ListPattern>
  extends URLPatternResult {
  pattern: P;
}

/** A matching registration. The index is zero-based across the whole list. */
export interface ExplainedMatch<T, P extends ListPattern = ListPattern> {
  index: number;
  pattern: P;
  value: T;
}

export interface MatchExplanation<T, P extends ListPattern = ListPattern> {
  matches: Array<ExplainedMatch<T, P>>;
  winner: ExplainedMatch<T, P> | null;
  reason: 'first-registered-match' | 'no-match';
}

type CheckCandidate<T, P extends ListPattern, R> = (
  item: URLPatternListItem<T, P>,
  input: URLPatternInput,
  baseURL: string | undefined,
) => R | null;

function execPattern(
  pattern: ListPattern,
  input: URLPatternInput,
  baseURL?: string,
) {
  return baseURL === undefined
    ? pattern.exec(input)
    : pattern.exec(input, baseURL);
}

function execResult<T, P extends ListPattern>(
  {pattern}: URLPatternListItem<T, P>,
  input: URLPatternInput,
  baseURL?: string,
): URLPatternListResult<P> | null {
  const result = execPattern(pattern, input, baseURL);
  return result === null ? null : {...result, pattern};
}

function matchResult<T>(
  {pattern, value}: URLPatternListItem<T>,
  input: URLPatternInput,
  baseURL?: string,
): URLPatternListMatch<T> | null {
  const result = execPattern(pattern, input, baseURL);
  return result === null ? null : {result, value};
}

function testPattern(
  {pattern}: URLPatternListItem<unknown>,
  input: URLPatternInput,
  baseURL?: string,
): true | null {
  const test = pattern.test;
  if (typeof test === 'function') {
    const matches =
      baseURL === undefined
        ? test.call(pattern, input)
        : test.call(pattern, input, baseURL);
    return matches ? true : null;
  }
  return execPattern(pattern, input, baseURL) === null ? null : true;
}

/**
 * Returns the index key for a pattern pathname, or `undefined` if the pathname
 * is not a canonical literal.
 *
 * This is deliberately a small literal alphabet, not a URLPattern grammar
 * parser. These characters have no pattern operators or escapes. Every other
 * spelling remains conservative, including groups, regex, empty paths and
 * Unicode.
 *
 * ASCII case folding over-selects candidates for case-sensitive patterns and
 * admits ignoreCase patterns without relying on a non-standard URLPattern
 * options getter; `exec()` still determines the real case semantics.
 */
const literalPathnameKey = (pathname: string): string | undefined => {
  if (!pathname.startsWith('/')) {
    return undefined;
  }
  for (const char of pathname) {
    if (
      !'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_-.%~'.includes(
        char,
      )
    ) {
      return undefined;
    }
  }
  return pathname.toLowerCase();
};

/**
 * A collection of URL patterns and associated values, with methods for adding
 * patterns and matching URLs against those patterns.
 *
 * Patterns with a canonical pathname literal are stored in a Map
 * keyed by that literal; all other patterns are stored in a conservative list.
 * Matching execs the candidates of both collections in registration order and
 * returns the first complete match. This maintains first-match-wins
 * semantics - the result is the same as scanning a linear list of patterns -
 * while only execing the patterns that can possibly match.
 *
 * Pruning is based solely on canonical pathname literal equality, which is a
 * necessary condition for `exec()` to match. Pruning never involves other URL
 * components, so empty URL components never disappear from matching and the
 * final `exec()` sees every pattern that could match.
 */
export class URLPatternList<T = unknown, P extends ListPattern = ListPattern> {
  readonly #fixed = new Map<string, Array<URLPatternListItem<T, P>>>();
  readonly #fixedInOrder: Array<URLPatternListItem<T, P>> = [];
  readonly #conservative: Array<URLPatternListItem<T, P>> = [];
  #sequenceCounter = 0;

  constructor();
  constructor(patterns: undefined extends T ? Iterable<P> : never);
  constructor(patterns?: Iterable<P>) {
    if (arguments.length === 0) {
      return;
    }
    if (patterns == null) {
      throw new TypeError('Expected a nonempty sequence of URL patterns');
    }
    const seen = new Set<P>();
    for (const pattern of patterns) {
      if (seen.has(pattern)) {
        throw new TypeError('Duplicate URL pattern');
      }
      if (
        typeof pattern?.exec !== 'function' ||
        typeof pattern.pathname !== 'string'
      ) {
        throw new TypeError('Expected a URL pattern');
      }
      seen.add(pattern);
      // The sequence overload requires a metadata type that includes undefined.
      this.#addPattern(pattern, undefined as T);
    }
    if (seen.size === 0) {
      throw new TypeError('Expected a nonempty sequence of URL patterns');
    }
  }

  /**
   * Add a URL pattern to the collection.
   */
  addPattern(pattern: P, value: T): void {
    this.#addPattern(pattern, value);
  }

  #addPattern(pattern: P, value: T): void {
    const item: URLPatternListItem<T, P> = {
      sequence: this.#sequenceCounter++,
      pattern,
      value,
    };
    const key = literalPathnameKey(pattern.pathname);
    if (key === undefined) {
      this.#conservative.push(item);
      return;
    }
    this.#fixedInOrder.push(item);
    const bucket = this.#fixed.get(key);
    if (bucket === undefined) {
      this.#fixed.set(key, [item]);
    } else {
      bucket.push(item);
    }
  }

  /**
   * The patterns whose canonical pathname literal equals the URL's pathname.
   */
  #fixedCandidates(url: URL): ReadonlyArray<URLPatternListItem<T, P>> {
    return this.#fixed.get(url.pathname.toLowerCase()) ?? [];
  }

  /**
   * Return the first full URLPattern result with its original pattern.
   * Forward the caller's input so the pattern owns captures and result.inputs.
   */
  exec(
    input: URLPatternInput = {},
    baseURL?: string,
  ): URLPatternListResult<P> | null {
    return this.#query(input, baseURL, execResult);
  }

  /** Whether any registered pattern matches the supplied input. */
  test(input: URLPatternInput = {}, baseURL?: string): boolean {
    return this.#query(input, baseURL, testPattern) !== null;
  }

  /** Collect all full matches for diagnostics, using the same inputs and order as exec(). */
  explain(
    input: URLPatternInput = {},
    baseURL?: string,
  ): MatchExplanation<T, P> {
    const matches: Array<ExplainedMatch<T, P>> = [];
    this.#query(input, baseURL, ({sequence, pattern, value}, query, base) => {
      if (execPattern(pattern, query, base) !== null) {
        matches.push({index: sequence, pattern, value});
      }
      // Continue past the winner to report the later matching registrations.
      return null;
    });
    const winner = matches[0] ?? null;
    return {
      matches,
      winner,
      reason: winner ? 'first-registered-match' : 'no-match',
    };
  }

  #query<R>(
    input: URLPatternInput,
    baseURL: string | undefined,
    check: CheckCandidate<T, P, R>,
  ): R | null {
    // Dictionary inputs follow the pattern constructor's component and baseURL
    // rules. Preserve those semantics by considering all fixed patterns.
    let fixed: ReadonlyArray<URLPatternListItem<T, P>> = this.#fixedInOrder;
    if (typeof input === 'string') {
      let url: URL | undefined;
      try {
        url = new URL(input, baseURL);
      } catch {
        // A pattern implementation may still accept this input.
      }
      if (url !== undefined) {
        fixed = this.#fixedCandidates(url);
      }
    } else {
      // Each candidate observes the same components, even for accessor inputs.
      input = snapshotInput(input);
    }
    return this.#firstMatch(fixed, input, baseURL, check);
  }

  /**
   * Match a URL against the URLPatterns, returning the first match found and
   * its associated value.
   *
   * The input is normalized once with the `URL` constructor and both pruning
   * and `exec()` consume the same normalized URL. Invalid input throws a
   * `TypeError`, including for an empty list; relative string input requires a
   * `baseUrl`.
   *
   * @param url - The URL to match
   * @param baseUrl - Optional base URL for relative path resolution
   */
  match(url: string | URL, baseUrl?: string): URLPatternListMatch<T> | null {
    const normalized = new URL(String(url), baseUrl);
    return this.#firstMatch(
      this.#fixedCandidates(normalized),
      normalized.href,
      baseUrl,
      matchResult,
    );
  }

  #firstMatch<R>(
    fixed: ReadonlyArray<URLPatternListItem<T, P>>,
    input: URLPatternInput,
    baseUrl: string | undefined,
    check: CheckCandidate<T, P, R>,
  ): R | null {
    // Merge the fixed-path candidates and the conservative candidates by
    // original sequence, so the first complete exec match in registration
    // order wins. Both arrays are already sorted by sequence.
    let fixedIndex = 0;
    let conservativeIndex = 0;
    while (
      fixedIndex < fixed.length ||
      conservativeIndex < this.#conservative.length
    ) {
      let item: URLPatternListItem<T, P>;
      if (fixedIndex >= fixed.length) {
        item = this.#conservative[conservativeIndex++];
      } else if (conservativeIndex >= this.#conservative.length) {
        item = fixed[fixedIndex++];
      } else if (
        fixed[fixedIndex].sequence <
        this.#conservative[conservativeIndex].sequence
      ) {
        item = fixed[fixedIndex++];
      } else {
        item = this.#conservative[conservativeIndex++];
      }
      const result = check(item, input, baseUrl);
      if (result !== null) {
        return result;
      }
    }
    return null;
  }

  /**
   * Diagnostic upper bound on the number of patterns that `match()` would
   * exec for the given input. Not part of the matching semantics; no matcher
   * internals are exposed.
   */
  candidateCount(url: string | URL, baseUrl?: string): number {
    const normalized = new URL(String(url), baseUrl);
    return this.#fixedCandidates(normalized).length + this.#conservative.length;
  }
}
