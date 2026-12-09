import {DynamicRadix, parameterSegments} from './internal/dynamic-radix.js';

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
export interface URLPatternListPathnameMatch<
  T,
  P extends ListPattern = ListPattern,
> {
  pattern: P;
  value: T;
  /** Raw pathname groups: named parameters and numeric groups, exactly as `exec()` reports them. */
  params: Record<string, string>;
}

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
 * A pathname literal the fast path may reconstruct directly: lowercase ASCII,
 * no operators, escapes or percent spelling. Everything else keeps `exec()`.
 */
const fastLiteralPathname = (pathname: string): boolean =>
  /^\/[a-z0-9/_-]*$/.test(pathname);

/**
 * A pathname literal the exact-literal index may answer directly: the router's
 * explicit-literal alphabet (ASCII letters, digits, `/`, `.`, `_`, `~`, `%`,
 * `-`), with no operators or escapes. Unlike `fastLiteralPathname`, the
 * spelling keeps its case, so a case-sensitive pattern is looked up by the
 * exact pathname it declares.
 */
const exactLiteralPathname = (pathname: string): boolean =>
  /^\/[A-Za-z0-9/._~%-]*$/.test(pathname);

type PathSegment = string | {readonly name: string};

const simpleParamPath =
  /^\/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9_]*)(?:\/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9_]*))*$/;

/** Pathname segments that are only complete literals or mandatory `:name` params. */
const paramSegments = (pathname: string): PathSegment[] | undefined => {
  if (!pathname.includes(':') || !simpleParamPath.test(pathname)) {
    return undefined;
  }
  return pathname
    .slice(1)
    .split('/')
    .map((segment) =>
      segment.startsWith(':') ? {name: segment.slice(1)} : segment,
    );
};

const matchParamSegments = (
  segments: readonly PathSegment[],
  pathname: string,
): Record<string, string> | null => {
  const parts = pathname.slice(1).split('/');
  if (parts.length !== segments.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const part = parts[index];
    if (typeof segment === 'string') {
      if (part !== segment) {
        return null;
      }
    } else if (part === '') {
      return null;
    } else {
      params[segment.name] = part;
    }
  }
  return params;
};

const PATHNAME_ONLY_COMPONENTS = [
  'protocol',
  'username',
  'password',
  'hostname',
  'port',
  'search',
  'hash',
] as const;

/** Every component except pathname is the wildcard, so a pathname alone decides the match. */
const pathnameOnly = (pattern: ListPattern): boolean =>
  PATHNAME_ONLY_COMPONENTS.every(
    (component) =>
      (pattern as unknown as Record<string, unknown>)[component] === '*',
  );

const wildcardComponents = (pattern: ListPattern): boolean => {
  const Native = (globalThis as {URLPattern?: unknown}).URLPattern;
  if (
    typeof Native !== 'function' ||
    !(pattern instanceof (Native as Function))
  ) {
    return false;
  }
  const components = [
    'protocol',
    'username',
    'password',
    'hostname',
    'port',
    'search',
    'hash',
  ] as const;
  return components.every(
    (component) =>
      (pattern as unknown as Record<string, unknown>)[component] === '*',
  );
};

type FastBuilder<T, P extends ListPattern, R> = (
  item: URLPatternListItem<T, P>,
  url: URL,
  input: URLPatternInput,
  baseURL: string | undefined,
) => R;

function fastComponent(value: string): ComponentResult {
  return {input: value, groups: {0: value}};
}

function fastComponents(url: URL): Omit<URLPatternResult, 'inputs'> {
  return {
    protocol: fastComponent(url.protocol.slice(0, -1)),
    username: fastComponent(url.username),
    password: fastComponent(url.password),
    hostname: fastComponent(url.hostname),
    port: fastComponent(url.port),
    pathname: {input: url.pathname, groups: {}},
    search: fastComponent(url.search.slice(1)),
    hash: fastComponent(url.hash.slice(1)),
  };
}

function fastUrlResult<T, P extends ListPattern>(
  item: URLPatternListItem<T, P>,
  url: URL,
  input: URLPatternInput,
  baseURL: string | undefined,
): URLPatternListResult<P> {
  return {
    inputs: baseURL === undefined ? [input] : [input, baseURL],
    ...fastComponents(url),
    pattern: item.pattern,
  };
}

function fastRawResult(
  url: URL,
  input: URLPatternInput,
  baseURL: string | undefined,
): URLPatternResult {
  return {
    inputs: baseURL === undefined ? [input] : [input, baseURL],
    ...fastComponents(url),
  };
}

/**
 * A collection of URL patterns and associated values, with methods for adding
 * patterns and matching URLs against those patterns.
 *
 * Canonical literal paths share a Map. For HTTP(S) URLs, a compact radix
 * tree narrows the simple parameter routes. Other dynamic patterns remain
 * candidates, and registrations across all indexes keep their original order.
 */
export class URLPatternList<T = unknown, P extends ListPattern = ListPattern> {
  readonly #fixed = new Map<string, Array<URLPatternListItem<T, P>>>();
  readonly #fixedInOrder: Array<URLPatternListItem<T, P>> = [];
  readonly #fast = new Map<string, URLPatternListItem<T, P>>();
  readonly #exactLiteral = new Map<string, URLPatternListItem<T, P>>();
  #minNonExactSequence = Infinity;
  readonly #paramSegments = new Map<
    URLPatternListItem<T, P>,
    readonly PathSegment[]
  >();
  #pathnameOnly = true;
  readonly #conservative: Array<URLPatternListItem<T, P>> = [];
  #tree?: DynamicRadix<URLPatternListItem<T, P>>;
  #fallback?: Array<URLPatternListItem<T, P>>;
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
    const pathname = pattern.pathname;
    if (!pathnameOnly(pattern)) {
      this.#pathnameOnly = false;
    }
    const exactLiteral =
      exactLiteralPathname(pathname) && wildcardComponents(pattern);
    if (exactLiteral) {
      if (!this.#exactLiteral.has(pathname)) {
        this.#exactLiteral.set(pathname, item);
      }
    } else if (item.sequence < this.#minNonExactSequence) {
      this.#minNonExactSequence = item.sequence;
    }
    const key = literalPathnameKey(pathname);
    if (key === undefined) {
      this.#conservative.push(item);
      const segments = parameterSegments(pathname);
      if (segments) {
        (this.#tree ??= new DynamicRadix()).add(segments, item);
        if (pathname.toLowerCase() === pathname) {
          const fast = paramSegments(pathname);
          if (fast !== undefined) {
            this.#paramSegments.set(item, fast);
          }
        }
      } else {
        (this.#fallback ??= []).push(item);
      }
      return;
    }
    this.#fixedInOrder.push(item);
    if (fastLiteralPathname(pathname) && wildcardComponents(pattern)) {
      if (!this.#fast.has(pathname)) {
        this.#fast.set(pathname, item);
      }
    } else if (pathname.toLowerCase() === pathname) {
      const segments = paramSegments(pathname);
      if (segments !== undefined) {
        this.#paramSegments.set(item, segments);
      }
    }
    const bucket = this.#fixed.get(key);
    if (bucket === undefined) {
      this.#fixed.set(key, [item]);
    } else {
      bucket.push(item);
    }
  }

  /**
   * Return the first full URLPattern result with its original pattern.
   * Forward the caller's input so the pattern owns captures and result.inputs.
   */
  exec(
    input: URLPatternInput = {},
    baseURL?: string,
  ): URLPatternListResult<P> | null {
    return this.#query(input, baseURL, execResult, (item, url, query, base) =>
      fastUrlResult(item, url, query, base),
    );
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
    fast?: FastBuilder<T, P, R>,
  ): R | null {
    // Dictionary inputs follow the pattern constructor's component and baseURL
    // rules. Preserve those semantics by considering all fixed patterns.
    if (typeof input === 'string') {
      let url: URL | undefined;
      try {
        url = new URL(input, baseURL);
      } catch {
        // A pattern implementation may still accept this input.
      }
      if (url !== undefined) {
        return this.#queryURL(url, input, baseURL, check, fast);
      }
    } else {
      // Each candidate observes the same components, even for accessor inputs.
      input = snapshotInput(input);
    }
    return this.#firstMatch(
      this.#fixedInOrder,
      this.#conservative,
      input,
      baseURL,
      check,
    );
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
    return this.#queryURL(
      normalized,
      normalized.href,
      baseUrl,
      matchResult,
      (item, url, query, base) => ({
        result: fastRawResult(url, query, base),
        value: item.value,
      }),
    );
  }

  /**
   * Match a pathname against a table whose patterns carry no non-pathname
   * components. No URL is constructed or normalized: literal and simple
   * parameter patterns match directly, every other pattern receives
   * `{pathname}` as its `exec()` input. Registration order is the same as
   * {@link match}.
   *
   * The whole table must be pathname-only; a table with host/search/hash
   * constraints throws instead of silently ignoring them.
   */
  matchPathname(pathname: string): URLPatternListPathnameMatch<T, P> | null {
    if (
      typeof pathname !== 'string' ||
      !pathname.startsWith('/') ||
      pathname.includes('?') ||
      pathname.includes('#')
    ) {
      throw new TypeError('Expected a pathname string');
    }
    if (!this.#pathnameOnly) {
      throw new TypeError(
        'matchPathname requires every pattern to constrain only the pathname',
      );
    }
    const key = pathname.toLowerCase();
    const fixed = this.#fixed.get(key) ?? [];
    const dynamic =
      this.#tree !== undefined
        ? this.#tree.candidates(key, this.#fallback ?? [])
        : this.#conservative;
    let fixedIndex = 0;
    let dynamicIndex = 0;
    while (fixedIndex < fixed.length || dynamicIndex < dynamic.length) {
      let item: URLPatternListItem<T, P>;
      if (fixedIndex >= fixed.length) {
        item = dynamic[dynamicIndex++];
      } else if (dynamicIndex >= dynamic.length) {
        item = fixed[fixedIndex++];
      } else if (fixed[fixedIndex].sequence < dynamic[dynamicIndex].sequence) {
        item = fixed[fixedIndex++];
      } else {
        item = dynamic[dynamicIndex++];
      }
      const literal = this.#fast.get(pathname);
      if (literal === item) {
        return {pattern: item.pattern, value: item.value, params: {}};
      }
      const segments = this.#paramSegments.get(item);
      if (segments !== undefined) {
        const params = matchParamSegments(segments, pathname);
        if (params !== null) {
          return {pattern: item.pattern, value: item.value, params};
        }
        // A case-variant literal or ignoreCase pattern may still match; the
        // pattern owns those semantics, so fall through to its exec().
      }
      const result = execPattern(item.pattern, {pathname});
      if (result !== null) {
        return {
          pattern: item.pattern,
          value: item.value,
          params: result.pathname.groups as Record<string, string>,
        };
      }
    }
    return null;
  }

  #queryURL<R>(
    url: URL,
    input: URLPatternInput,
    baseURL: string | undefined,
    check: CheckCandidate<T, P, R>,
    fast?: FastBuilder<T, P, R>,
  ): R | null {
    const pathname = url.pathname.toLowerCase();
    const fixed = this.#fixed.get(pathname) ?? [];
    const dynamic =
      this.#tree && (url.protocol === 'https:' || url.protocol === 'http:')
        ? this.#tree.candidates(pathname, this.#fallback ?? [])
        : this.#conservative;
    if (fast !== undefined) {
      const item = this.#fast.get(url.pathname);
      if (
        item !== undefined &&
        (fixed.length === 0 || item.sequence <= fixed[0].sequence) &&
        (dynamic.length === 0 || item.sequence < dynamic[0].sequence)
      ) {
        return fast(item, url, input, baseURL);
      }
    }
    return this.#firstMatch(fixed, dynamic, input, baseURL, check);
  }

  #firstMatch<R>(
    fixed: ReadonlyArray<URLPatternListItem<T, P>>,
    dynamic: ReadonlyArray<URLPatternListItem<T, P>>,
    input: URLPatternInput,
    baseUrl: string | undefined,
    check: CheckCandidate<T, P, R>,
  ): R | null {
    // Merge the fixed-path candidates and the dynamic candidates by
    // original sequence, so the first complete exec match in registration
    // order wins. Both arrays are already sorted by sequence.
    let fixedIndex = 0;
    let dynamicIndex = 0;
    while (fixedIndex < fixed.length || dynamicIndex < dynamic.length) {
      let item: URLPatternListItem<T, P>;
      if (fixedIndex >= fixed.length) {
        item = dynamic[dynamicIndex++];
      } else if (dynamicIndex >= dynamic.length) {
        item = fixed[fixedIndex++];
      } else if (fixed[fixedIndex].sequence < dynamic[dynamicIndex].sequence) {
        item = fixed[fixedIndex++];
      } else {
        item = dynamic[dynamicIndex++];
      }
      const result = check(item, input, baseUrl);
      if (result !== null) {
        return result;
      }
    }
    return null;
  }

  /**
   * Match an exact literal pathname against a pathname-only table in O(1),
   * returning the winning registration or `null` when the caller must fall back
   * to {@link matchPathname}.
   *
   * The fast answer is only produced when the literal's registration precedes
   * every pattern that is not itself an exact literal: a registered parameter,
   * wildcard or host-constrained pattern may legally win by registration order,
   * so the method returns `null` (never a wrong winner) in that case. A
   * pathname that is not an exact literal, or one whose case differs from a
   * case-sensitive pattern, also returns `null`.
   *
   * Like {@link matchPathname}, the whole table must constrain only the
   * pathname; a table with host/search/hash constraints throws instead of
   * silently ignoring them.
   */
  matchExactLiteral(
    pathname: string,
  ): URLPatternListPathnameMatch<T, P> | null {
    if (
      typeof pathname !== 'string' ||
      !pathname.startsWith('/') ||
      pathname.includes('?') ||
      pathname.includes('#')
    ) {
      throw new TypeError('Expected a pathname string');
    }
    if (!this.#pathnameOnly) {
      throw new TypeError(
        'matchExactLiteral requires every pattern to constrain only the pathname',
      );
    }
    const item = this.#exactLiteral.get(pathname);
    if (item === undefined || item.sequence >= this.#minNonExactSequence) {
      return null;
    }
    return {pattern: item.pattern, value: item.value, params: {}};
  }

  /**
   * Diagnostic upper bound on the number of patterns that `match()` would
   * exec for the given input. Not part of the matching semantics; no matcher
   * internals are exposed.
   */
  candidateCount(url: string | URL, baseUrl?: string): number {
    const normalized = new URL(String(url), baseUrl);
    return (
      (this.#fixed.get(normalized.pathname.toLowerCase())?.length ?? 0) +
      this.#conservative.length
    );
  }
}
