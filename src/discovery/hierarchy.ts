import type { DeclaredAttribute, DeclaredCallable, DeclaredClass } from './declarations';
import type { SymbolTable } from './symbols';

/** A method a class has, and the class or trait whose body declares it. */
export interface ClassMethod {
  readonly method: DeclaredCallable;
  readonly declaredBy: DeclaredClass;
}

/**
 * The class attributes Testo sees on [cls]: its own, those of the traits it uses and of their traits, then the same
 * for each parent (`T:core/Common/Reflection.php` `fetchClassAttributes`, `fetchTraits`).
 */
export function classAttributes(cls: DeclaredClass, symbols: SymbolTable): DeclaredAttribute[] {
  return ancestry(cls, symbols).flatMap((layer) => [
    ...layer.attributes,
    ...traitsOf(layer, symbols).flatMap((trait) => trait.attributes),
  ]);
}

/**
 * The methods of [cls] as `ReflectionClass::getMethods()` gives them: its own, then those of its traits, then those
 * of its parent the class does not override; a name counts once, case-insensitively.
 */
export function methodsOf(cls: DeclaredClass, symbols: SymbolTable): ClassMethod[] {
  const seen = new Set<string>();
  const methods: ClassMethod[] = [];
  for (const layer of ancestry(cls, symbols)) {
    for (const entry of layerMethods(layer, symbols)) {
      const key = entry.method.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        methods.push(entry);
      }
    }
  }
  return methods;
}

/** The method [name] of [cls], declared or inherited. */
export function methodOf(cls: DeclaredClass, name: string, symbols: SymbolTable): ClassMethod | undefined {
  return methodsOf(cls, symbols).find((entry) => entry.method.name.toLowerCase() === name.toLowerCase());
}

/**
 * The attributes of a method of [cls] and of its prototypes: the methods of that name it overrides in the parents of
 * the class it comes from, then those of the interfaces (`Reflection::fetchFunctionAttributes`, `includePrototypes`).
 */
export function methodAttributes(cls: DeclaredClass, entry: ClassMethod, symbols: SymbolTable): DeclaredAttribute[] {
  const name = entry.method.name.toLowerCase();
  const layers = ancestry(cls, symbols);
  const from = layers.findIndex((layer) => layerMethods(layer, symbols).some((other) => other.method === entry.method));
  const prototypes = layers
    .slice(from + 1)
    .flatMap((layer) => layerMethods(layer, symbols).filter((other) => other.method.name.toLowerCase() === name).slice(0, 1));
  const interfaceMethods = interfacesOf(layers, symbols).flatMap((iface) =>
    iface.methods.filter((method) => method.name.toLowerCase() === name),
  );
  return [entry.method, ...prototypes.map((other) => other.method), ...interfaceMethods].flatMap((method) => method.attributes);
}

/** [cls] and its parents, nearest first; a cycle or a parent outside the index ends the chain. */
function ancestry(cls: DeclaredClass, symbols: SymbolTable): DeclaredClass[] {
  const chain: DeclaredClass[] = [];
  for (let layer: DeclaredClass | undefined = cls; layer !== undefined && !chain.includes(layer); ) {
    chain.push(layer);
    layer = layer.parent === undefined ? undefined : symbols.classOf(layer.parent);
  }
  return chain;
}

/** The methods one class body has: its own, then those of its traits and of their traits. */
function layerMethods(layer: DeclaredClass, symbols: SymbolTable): ClassMethod[] {
  return [layer, ...traitsOf(layer, symbols)].flatMap((declaredBy) => declaredBy.methods.map((method) => ({ method, declaredBy })));
}

/** The traits [cls] uses, then the traits those use, each once (`Reflection::fetchTraits`). */
function traitsOf(cls: DeclaredClass, symbols: SymbolTable): DeclaredClass[] {
  const found: DeclaredClass[] = [];
  const visit = (names: readonly string[]): void => {
    for (const name of names) {
      const trait = symbols.classOf(name);
      if (trait?.kind === 'trait' && !found.includes(trait)) {
        found.push(trait);
        visit(trait.traits);
      }
    }
  };
  visit(cls.traits);
  return found;
}

/** The interfaces the classes of [layers] implement, with the interfaces those extend, each once. */
function interfacesOf(layers: readonly DeclaredClass[], symbols: SymbolTable): DeclaredClass[] {
  const found: DeclaredClass[] = [];
  const visit = (names: readonly string[]): void => {
    for (const name of names) {
      const iface = symbols.classOf(name);
      if (iface?.kind === 'interface' && !found.includes(iface)) {
        found.push(iface);
        visit(iface.interfaces);
      }
    }
  };
  for (const layer of layers) {
    visit(layer.interfaces);
  }
  return found;
}
