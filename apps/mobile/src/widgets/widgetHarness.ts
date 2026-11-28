/**
 * Test harness for the widget and Live Activity layouts (U-78). The Babel `'widget'` directive turns each layout
 * function into a STRING that the widget runtime evaluates with the swift-ui components as globals. Jest has no widget
 * runtime, so this evaluates the same string with stub globals and returns the tree it builds: the tests assert on
 * the text, the symbols, the links and the modifiers that the code draws. Used by tests only.
 */

export type WidgetNode = {
  type: string;
  props: Record<string, unknown> & { children?: unknown };
};

export type WidgetModifier = { modifier: string; args: unknown[] };

const isNode = (value: unknown): value is WidgetNode =>
  typeof value === 'object' && value !== null && 'type' in value && 'props' in value;

/** Evaluates a serialized layout function (`function(props, environment){...}`) against stub swift-ui globals. */
export function evalLayout<T>(layout: unknown, props: object, environment: object): T {
  if (typeof layout !== 'string') throw new Error('The layout is not serialized: the widget babel plugin did not run.');
  const components = new Map<string, (p: Record<string, unknown>) => WidgetNode>();
  const stub = (name: string) => {
    if (/^[A-Z]/.test(name)) {
      let component = components.get(name);
      if (component === undefined) {
        component = Object.assign((p: Record<string, unknown>) => ({ type: name, props: p }), { displayName: name });
        components.set(name, component);
      }
      return component;
    }
    return (...args: unknown[]): WidgetModifier => ({ modifier: name, args });
  };
  const jsx = (type: unknown, p: Record<string, unknown>): WidgetNode => ({
    type: typeof type === 'function' ? ((type as { displayName?: string }).displayName ?? 'Anonymous') : String(type),
    props: p,
  });
  const scope = new Proxy({} as Record<string, unknown>, {
    has: (_t, key) => typeof key === 'string' && !(key in globalThis),
    get: (_t, key) => {
      if (key === Symbol.unscopables) return undefined;
      if (key === '_jsx' || key === '_jsxs') return jsx;
      if (key === '_Fragment') return 'Fragment';
      return stub(String(key));
    },
  });
  // eslint-disable-next-line no-new-func
  const factory = new Function('scope', `with (scope) { return (${layout}); }`) as (s: unknown) => (p: object, e: object) => T;
  return factory(scope)(props, environment);
}

const childrenOf = (node: WidgetNode): unknown[] => {
  const raw = node.props.children;
  return raw === undefined || raw === null ? [] : Array.isArray(raw) ? raw.flat(Infinity) : [raw];
};

/** Every node of the tree, depth first. Accepts a node or a `{ section: node }` map (a Live Activity layout). */
export function walk(root: unknown): WidgetNode[] {
  if (isNode(root)) return [root, ...childrenOf(root).flatMap(walk)];
  if (Array.isArray(root)) return root.flatMap(walk);
  if (typeof root === 'object' && root !== null) return Object.values(root).flatMap(walk);
  return [];
}

/** The text a node draws: its string children and those of every descendant, in order. */
export function textOf(root: unknown): string[] {
  if (typeof root === 'string' || typeof root === 'number') return [String(root)];
  if (isNode(root)) {
    const out: string[] = [];
    for (const child of childrenOf(root)) out.push(...textOf(child));
    return out;
  }
  if (Array.isArray(root)) return root.flatMap(textOf);
  if (typeof root === 'object' && root !== null) return Object.values(root).flatMap(textOf);
  return [];
}

/** Everything a tree says to a person: drawn text plus spoken labels (the accessibility modifiers). */
export function spokenAndDrawn(root: unknown): string[] {
  const labels = walk(root).flatMap((node) =>
    modifiersOf(node)
      .filter((m) => m.modifier === 'accessibilityLabel')
      .map((m) => String(m.args[0])),
  );
  return [...textOf(root), ...labels];
}

export const modifiersOf = (node: WidgetNode): WidgetModifier[] =>
  Array.isArray(node.props.modifiers) ? (node.props.modifiers as WidgetModifier[]) : [];

export const find = (root: unknown, type: string): WidgetNode[] => walk(root).filter((n) => n.type === type);

export const hasModifier = (root: unknown, name: string): boolean =>
  walk(root).some((n) => modifiersOf(n).some((m) => m.modifier === name));
