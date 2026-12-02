// Only index complete ASCII literal segments and mandatory named parameters.
// The pattern's own matcher still validates every candidate.
const simplePath =
  /^\/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9_]*)(?:\/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9_]*))*$/;

export function parameterSegments(path: string): string[] | undefined {
  if (path.includes(':') && simplePath.test(path)) {
    return path.toLowerCase().slice(1).split('/');
  }
  return undefined;
}

type Children<T> = RadixNode<T> | Map<string, RadixNode<T>> | undefined;

class RadixNode<T> {
  children: Children<T>;
  parameter?: RadixNode<T>;
  entries?: T[];
  constructor(public label = '') {}
}

function childAt<T>(children: Children<T>, first: string) {
  if (children instanceof Map) {
    return children.get(first);
  }
  return children?.label[0] === first ? children : undefined;
}

function putChild<T>(parent: RadixNode<T>, child: RadixNode<T>) {
  const children = parent.children;
  const first = child.label[0];
  if (children instanceof Map) {
    children.set(first, child);
  } else if (!children || children.label[0] === first) {
    parent.children = child;
  } else {
    parent.children = new Map([
      [children.label[0], children],
      [first, child],
    ]);
  }
}

function insertLiteral<T>(parent: RadixNode<T>, label: string): RadixNode<T> {
  while (label.length) {
    const child = childAt(parent.children, label[0]);
    if (!child) {
      const leaf = new RadixNode<T>(label);
      putChild(parent, leaf);
      return leaf;
    }
    let shared = 1;
    while (
      shared < child.label.length &&
      shared < label.length &&
      child.label[shared] === label[shared]
    ) {
      shared++;
    }
    if (shared < child.label.length) {
      const fork = new RadixNode<T>(label.slice(0, shared));
      putChild(parent, fork);
      child.label = child.label.slice(shared);
      fork.children = child;
      parent = fork;
    } else {
      parent = child;
    }
    label = label.slice(shared);
  }
  return parent;
}

export class DynamicRadix<T extends {readonly sequence: number}> {
  readonly #root = new RadixNode<T>();

  add(segments: readonly string[], item: T) {
    let current = this.#root;
    let literal = '';
    for (const segment of segments) {
      literal += '/';
      if (segment.startsWith(':')) {
        current = insertLiteral(current, literal);
        current = current.parameter ??= new RadixNode<T>();
        literal = '';
      } else {
        literal += segment;
      }
    }
    current = insertLiteral(current, literal);
    if (current.entries) {
      current.entries.push(item);
    } else {
      current.entries = [item];
    }
  }

  candidates(path: string, fallback: readonly T[]): readonly T[] {
    let group = fallback;
    let combined: T[] | undefined;
    function visit(current: RadixNode<T>, pos: number) {
      for (;;) {
        if (pos === path.length) {
          if (current.entries) {
            if (!group.length) {
              group = current.entries;
            } else {
              combined ??= group.slice();
              for (const item of current.entries) {
                combined.push(item);
              }
            }
          }
          return;
        }
        const literal = childAt(current.children, path[pos]);
        const literalMatches = literal && path.startsWith(literal.label, pos);
        const parameter = current.parameter;
        if (parameter && path[pos] !== '/') {
          const slash = path.indexOf('/', pos);
          const end = slash < 0 ? path.length : slash;
          if (literalMatches) {
            visit(parameter, end);
          } else {
            current = parameter;
            pos = end;
            continue;
          }
        }
        if (!literalMatches) {
          return;
        }
        current = literal;
        pos += literal.label.length;
      }
    }
    visit(this.#root, 0);
    // Each terminal and the fallback are already ordered. Only an overlap
    // needs a merged copy, since traversal order has no routing priority.
    return combined ? combined.sort((a, b) => a.sequence - b.sequence) : group;
  }
}
