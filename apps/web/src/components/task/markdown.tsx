// Markdown de una persona (PRD §7.2) pintado sin riesgo (xss.markdown-fixtures): `react-markdown` no
// interpreta HTML (lo muestra como texto), quita los enlaces con protocolos peligrosos, y
// `rehype-sanitize` deja solo etiquetas y atributos de su lista. Una imagen se muestra como enlace a
// ella: cargarla sola avisaría a un tercero de quién lee la tarea. Sus títulos empiezan en el nivel del
// apartado donde está: ni compiten con el de la tarea ni saltan un nivel.
import { type ComponentPropsWithoutRef, createContext, useContext, useId, useMemo } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { isCostly, remarkLimits } from "./markdown-limits";
import { useSectionLevel } from "./section-heading";

export interface MarkdownLabels {
  /** Título del bloque de notas al pie. */
  footnotes: string;
  /** Nombre accesible del enlace que vuelve de una nota al texto. */
  back: string;
  done: string;
  pending: string;
}

/** Lo que lleva delante cada `id` de un texto: ni pisa los de la página ni los de otro texto que se vea a
 * la vez, como lo escrito y lo guardado al comparar una descripción. */
const IdPrefix = createContext("user-content-");

/** Una ruta de esta web (`/t/FOC-42`); `//otro.sitio` y `/\otro.sitio` llevan fuera. */
function isLocal(href: string): boolean {
  return /^(?:#|\/(?![/\\]))/.test(href);
}

function Anchor({
  node: _node,
  href,
  children,
  ...rest
}: ComponentPropsWithoutRef<"a"> & ExtraProps) {
  const prefix = useContext(IdPrefix);
  if (href === undefined || href === "") return <span>{children}</span>;
  // `rehype-sanitize` antepone el prefijo a los `id` pero no a
  // los enlaces que los citan: sin él, una nota al pie no lleva a ningún sitio.
  const target = href.startsWith("#") ? `#${prefix}${href.slice(1)}` : href;
  return (
    <a
      {...rest}
      href={target}
      {...(isLocal(href) ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" })}
    >
      {children}
    </a>
  );
}

export function Markdown({ source, labels }: { source: string; labels: MarkdownLabels }) {
  const top = useSectionLevel();
  const prefix = `user-content-${useId()}-`;
  const schema = useMemo(() => ({ ...defaultSchema, clobberPrefix: prefix }), [prefix]);
  const heading = (level: number) => `h${Math.min(top + level - 1, 6)}` as "h2" | "h6";
  const components: Components = {
    a: Anchor,
    img: ({ src, alt }) => {
      const href = typeof src === "string" ? src : "";
      return <Anchor href={href}>{alt === undefined || alt === "" ? href : alt}</Anchor>;
    },
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    // La casilla de una lista de tareas de GFM no se puede marcar aquí: es texto, no un control.
    input: ({ checked }) => (
      <span>
        <span aria-hidden="true">{checked ? "☑" : "☐"}</span>
        <span className="sr-only">{checked ? labels.done : labels.pending}</span>
      </span>
    ),
    // Una tabla ancha se desplaza dentro de su caja, no la página.
    table: ({ node: _node, ...props }) => (
      <div className="overflow-x-auto">
        <table {...props} />
      </div>
    ),
  };
  if (isCostly(source)) {
    return (
      <div className="markdown" dir="auto" data-user-content>
        <pre>
          <code>{source}</code>
        </pre>
      </div>
    );
  }
  return (
    <div className={`markdown markdown-h${top}`} dir="auto" data-user-content>
      <IdPrefix value={prefix}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, [remarkLimits, { source }]]}
          remarkRehypeOptions={{ footnoteLabel: labels.footnotes, footnoteBackLabel: labels.back }}
          rehypePlugins={[[rehypeSanitize, schema]]}
          components={components}
        >
          {source}
        </ReactMarkdown>
      </IdPrefix>
    </div>
  );
}
