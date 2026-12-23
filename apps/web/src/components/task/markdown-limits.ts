// Límites del Markdown que se da formato (TRD D70, adv.markdown-bombs). El analizador tarda tiempo
// cuadrático con marcas anidadas y una tabla rellena sus celdas vacías: 20 KB bastaban para agotar la
// memoria del servidor. Un texto que los pasa se muestra tal cual, sin formato. Quedan muy por encima
// de lo que escribe una persona.

/** Lo que se mira de un nodo de mdast. */
interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  /** Una por columna, solo en una tabla. */
  align?: unknown[] | null;
}

/** Citas y listas abiertas en una misma línea. */
const MAX_CONTAINERS = 10;
/** Corchetes sin cerrar dentro de un párrafo. */
const MAX_BRACKETS = 20;
/** Suma, por párrafo, del cuadrado de sus marcas de énfasis: lo que crece el coste. */
const MAX_EMPHASIS_COST = 500_000;
/** Elementos del resultado, contando las celdas que una tabla rellena. */
const MAX_NODES = 10_000;
const MAX_DEPTH = 100;

const CONTAINERS = new RegExp(
  `^(?:[ \\t]*(?:>|(?:[-+*]|\\d{1,9}[.)])(?=[ \\t]|$))){${MAX_CONTAINERS + 1}}`,
);
/** Una línea de separación (`- - -`), que no abre ninguna lista. */
const RULE = /^[ \t]*([-*_])(?:[ \t]*\1)*[ \t]*$/;

/** Antes de analizarlo: si hacerlo costaría demasiado. */
export function isCostly(source: string): boolean {
  let marks = 0;
  let open = 0;
  let cost = 0;
  for (const line of source.split(/\r\n|\n|\r/)) {
    if (RULE.test(line)) continue;
    if (CONTAINERS.test(line)) return true;
    if (line.trim() === "") {
      cost += marks * marks;
      marks = 0;
      open = 0;
      continue;
    }
    marks += line.match(/[*_~]+/g)?.length ?? 0;
    for (const [bracket] of line.matchAll(/[[\]]/g)) {
      open = bracket === "[" ? open + 1 : Math.max(0, open - 1);
      if (open > MAX_BRACKETS) return true;
    }
    if (cost + marks * marks > MAX_EMPHASIS_COST) return true;
  }
  return false;
}

function isHuge(tree: MarkdownNode): boolean {
  const pending: { node: MarkdownNode; depth: number }[] = [{ node: tree, depth: 0 }];
  let nodes = 0;
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { node, depth } = next;
    nodes += 1 + (node.align?.length ?? 0) * (node.children?.length ?? 0);
    if (nodes > MAX_NODES || depth > MAX_DEPTH) return true;
    for (const child of node.children ?? []) pending.push({ node: child, depth: depth + 1 });
  }
  return false;
}

/** Ya analizado y antes de convertirlo en elementos: si es enorme, el texto tal cual. */
export function remarkLimits({ source }: { source: string }) {
  return (tree: MarkdownNode): void => {
    if (isHuge(tree)) tree.children = [{ type: "code", value: source }];
  };
}
