import type { DeclaredAttribute, DeclaredCallable, DeclaredClass } from './declarations';
import type { SymbolTable } from './symbols';

/** A method a class has, and the class or trait whose body declares it. */
export interface ClassMethod {
  readonly method: DeclaredCallable;
  readonly declaredBy: DeclaredClass;
}

/**
 * The class attributes Testo sees on [cls]: its own, those of the traits it uses and of the traits those use, one
 * level and no deeper, then the same for each parent (`T:core/Common/Reflection.php` `fetchClassAttributes`,
 * `fetchTraits`: `class_uses` of the class, then of each of its traits).
 */
export function classAttributes(cls: DeclaredClass, symbols: SymbolTable): DeclaredAttribute[] {
  return ancestry(cls, symbols).flatMap((layer) => {
    const direct = traitsNamed(layer.traits, symbols);
    const traits = [...new Set([...direct, ...direct.flatMap((trait) => traitsNamed(trait.traits, symbols))])];
    return [...layer.attributes, ...traits.flatMap((trait) => trait.attributes)];
  });
}

function traitsNamed(names: readonly string[], symbols: SymbolTable): DeclaredClass[] {
  return names.flatMap((name) => {
    const trait = symbols.classOf(name);
    return trait?.kind === 'trait' ? [trait] : [];
  });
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

/**
 * The methods `ReflectionClass::getMethods()` gives for [cls], abstract ones included: {@link methodsOf}, then those of
 * the interfaces it implements or extends that it does not declare (spec S24, criterion 1).
 */
export function reflectionMethodsOf(cls: DeclaredClass, symbols: SymbolTable): ClassMethod[] {
  const methods = methodsOf(cls, symbols);
  const seen = new Set(methods.map((entry) => entry.method.name.toLowerCase()));
  for (const iface of interfacesOf(ancestry(cls, symbols), symbols)) {
    for (const method of iface.methods) {
      const key = method.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        methods.push({ method, declaredBy: iface });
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
 * The attributes of a method of [cls] and of its prototype, the method `ReflectionMethod::getPrototype()` gives
 * (`Reflection::fetchFunctionAttributes`, `includePrototypes`; spec S2, criterion 20). The overrides in between add
 * nothing.
 */
export function methodAttributes(cls: DeclaredClass, entry: ClassMethod, symbols: SymbolTable): DeclaredAttribute[] {
  const layers = ancestry(cls, symbols);
  const from = layers.findIndex((layer) => layerMethods(layer, symbols).some((other) => other.method === entry.method));
  const name = entry.method.name.toLowerCase();
  let prototype = from < 0 ? undefined : parentPrototype(layers, from, name, symbols);
  for (let index = Math.max(from, 0); index >= 0; index--) {
    prototype = interfacePrototype(layers, index, name, symbols) ?? prototype;
  }
  return [entry.method, ...(prototype === undefined ? [] : [prototype])].flatMap((method) => method.attributes);
}

/** A method of name [name] in the method table of a class: the method and its prototype. */
interface TableEntry {
  readonly method: DeclaredCallable;
  readonly prototype: DeclaredCallable | undefined;
}

/**
 * The prototype a method declared in [layers][[index]] takes from the parent's method it overrides: that method's own
 * prototype, else that method; none when there is no such method or it is private.
 */
function parentPrototype(
  layers: readonly DeclaredClass[],
  index: number,
  name: string,
  symbols: SymbolTable,
): DeclaredCallable | undefined {
  const parent = tableEntry(layers, index + 1, name, symbols);
  if (parent === undefined || parent.method.modifiers.has('private')) {
    return undefined;
  }
  return parent.prototype ?? parent.method;
}

/** The method [name] that the class [layers][[index]] has, declared, inherited or from an interface. */
function tableEntry(layers: readonly DeclaredClass[], index: number, name: string, symbols: SymbolTable): TableEntry | undefined {
  const layer = layers[index];
  if (layer === undefined) {
    return undefined;
  }
  const own = layerMethods(layer, symbols).find((entry) => entry.method.name.toLowerCase() === name);
  const inherited = own === undefined ? tableEntry(layers, index + 1, name, symbols) : undefined;
  const fromInterface = interfacePrototype(layers, index, name, symbols);
  if (own !== undefined) {
    return { method: own.method, prototype: fromInterface ?? parentPrototype(layers, index, name, symbols) };
  }
  if (inherited !== undefined) {
    return { method: inherited.method, prototype: fromInterface ?? inherited.prototype };
  }
  return fromInterface === undefined ? undefined : { method: fromInterface, prototype: undefined };
}

/**
 * The prototype the interfaces that [layers][[index]] implements, and its parents do not, give a method [name]: its
 * declaration in the last of them, in PHP's order, that declares it. An interface method has no prototype of its own,
 * so nothing above that interface counts (`zend_do_implement_interfaces`; checked on PHP 8.4 and Testo 0.10.63).
 */
function interfacePrototype(
  layers: readonly DeclaredClass[],
  index: number,
  name: string,
  symbols: SymbolTable,
): DeclaredCallable | undefined {
  const inherited = interfacesOf(layers.slice(index + 1), symbols);
  const own = interfacesOf(layers.slice(index, index + 1), symbols).filter((iface) => !inherited.includes(iface));
  return own
    .map((iface) => iface.methods.find((method) => method.name.toLowerCase() === name))
    .filter((method) => method !== undefined)
    .at(-1);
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

/**
 * The interfaces the classes of [layers] implement, each once, in PHP's order: per class, each listed interface after
 * the interfaces it extends.
 */
function interfacesOf(layers: readonly DeclaredClass[], symbols: SymbolTable): DeclaredClass[] {
  const found: DeclaredClass[] = [];
  // Interfaces that extend each other, as while the code is typed, end the walk.
  const entered = new Set<DeclaredClass>();
  const visit = (names: readonly string[]): void => {
    for (const name of names) {
      const iface = symbols.classOf(name);
      if (iface?.kind === 'interface' && !entered.has(iface)) {
        entered.add(iface);
        visit(iface.interfaces);
        found.push(iface);
      }
    }
  };
  for (const layer of layers) {
    visit(layer.interfaces);
  }
  return found;
}
