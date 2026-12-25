// xss.markdown-fixtures: batería de payloads en Markdown. Lo pintado se analiza como HTML con
// HTMLRewriter: ninguna etiqueta, atributo ni enlace que pueda ejecutar algo o cargar un recurso.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "./markdown";
import { TaskHeadingProvider } from "./section-heading";

const labels = { footnotes: "Notas", back: "Volver", done: "Hecho", pending: "Pendiente" };
const render = (source: string) =>
  renderToStaticMarkup(<Markdown source={source} labels={labels} />);

const TAGS = new Set(
  "div p a span h3 h4 h5 h6 em strong del code pre blockquote ul ol li table thead tbody tr th td br hr section sup".split(
    " ",
  ),
);
const ATTRIBUTES = new Set(
  "class dir data-user-content href target rel id aria-hidden aria-label aria-describedby data-footnotes data-footnote-ref data-footnote-backref start align title style".split(
    " ",
  ),
);

/** Lo que no debería haber en el HTML. */
async function dangers(html: string): Promise<string[]> {
  const found: string[] = [];
  await new HTMLRewriter()
    .on("*", {
      element(element) {
        if (!TAGS.has(element.tagName)) found.push(`<${element.tagName}>`);
        for (const [name, value] of element.attributes) {
          if (!ATTRIBUTES.has(name)) found.push(`${element.tagName}[${name}]`);
          if (name === "style" && !/^text-align:(left|right|center)$/.test(value!)) {
            found.push(`style=${value}`);
          }
          if (name === "href" && !/^(https?:|mailto:|#|\/)/i.test(value!)) {
            found.push(`href=${value}`);
          }
        }
      },
    })
    .transform(new Response(html))
    .text();
  return found;
}

const FIXTURES = [
  `<script>window.__xss=1</script>`,
  `<img src=x onerror="window.__xss=1">`,
  `<svg onload="window.__xss=1"><script>alert(1)</script></svg>`,
  `<svg><animate onbegin=alert(1) attributeName=x dur=1s>`,
  `<iframe srcdoc="<script>alert(1)</script>"></iframe>`,
  `<a href="javascript:alert(1)">x</a>`,
  `<details open ontoggle=alert(1)>`,
  `<math><mtext></table></math><img src=x onerror=alert(1)>`,
  `<style>@import 'https://evil.test/x.css';</style>`,
  `<form action="https://evil.test"><input name=q></form>`,
  `<base href="https://evil.test/">`,
  `<meta http-equiv="refresh" content="0;url=https://evil.test">`,
  `[x](javascript:alert(1))`,
  `[x](JaVaScRiPt:alert(1))`,
  `[x](java&#x0A;script:alert(1))`,
  `[x](&#106;avascript:alert(1))`,
  `[x](javascript&colon;alert(1))`,
  `[x](<java\tscript:alert(1)>)`,
  `[x](\u0001javascript:alert(1))`,
  `[x](vbscript:msgbox(1))`,
  `[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)`,
  `[x](blob:https://foco.test/1)`,
  `[x](file:///etc/passwd)`,
  `<javascript:alert(1)>`,
  `![x](javascript:alert(1))`,
  `![x](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)`,
  `![x](https://evil.test/pixel.png "onerror=alert(1)")`,
  `![x"onerror="alert(1)](https://evil.test/y.png)`,
  `[x](https://a.test "\\"onmouseover=\\"alert(1)")`,
  `[ref]\n\n[ref]: javascript:alert(1)`,
  "```html\n<script>alert(1)</script>\n```",
  '```"onload="alert(1)\nx\n```',
  `nota[^1]\n\n[^1]: <img src=x onerror=alert(1)> [y](javascript:alert(1))`,
  `| <script>alert(1)</script> | [x](javascript:alert(1)) |\n|:-:|--|\n| a | b |`,
  `- [x] <b onclick=alert(1)>hecho</b>`,
];

describe("xss.markdown-fixtures", () => {
  for (const source of FIXTURES) {
    test(JSON.stringify(source).slice(0, 90), async () => {
      expect(await dangers(render(source))).toEqual([]);
    });
  }

  test("el comprobador detecta lo peligroso", async () => {
    expect(await dangers(`<p onclick="x"><img src=x><a href="javascript:1">y</a></p>`)).toEqual([
      "p[onclick]",
      "<img>",
      "img[src]",
      "href=javascript:1",
    ]);
  });
});

describe("adv.markdown-bombs", () => {
  // Caben en una descripción (20 000 caracteres) y, sin límite, tardan segundos, desbordan la pila o
  // agotan la memoria del servidor.
  const nested = (open: string, close: string, times: number) =>
    open.repeat(times) + "x" + close.repeat(times);
  test.each([
    ["citas anidadas", "> ".repeat(9_500) + "x"],
    ["citas sin espacio", ">".repeat(19_000) + "x"],
    ["listas en una línea", "- ".repeat(9_500) + "x"],
    ["listas numeradas en una línea", "1. ".repeat(6_000) + "x"],
    ["citas y listas mezcladas", "> - ".repeat(4_900) + "x"],
    ["listas por sangría", Array.from({ length: 190 }, (_, i) => `${" ".repeat(i)}- a`).join("\n")],
    ["tabla ancha y larga", `${"|a".repeat(300)}\n${"|-".repeat(300)}\n${"|b\n".repeat(1_500)}`],
    ["énfasis anidado", nested("*a _b ", " b_ a*", 1_600)],
    ["enlaces anidados", "[a](".repeat(4_900)],
    ["corchetes", "[".repeat(19_900)],
    ["imágenes anidadas", nested("![", "](a)", 3_300)],
    ["asteriscos", "*a ".repeat(6_600)],
    ["asteriscos y guiones", "*a_ ".repeat(4_900)],
    ["comillas invertidas", `${"`".repeat(9_999)}a${"`".repeat(9_998)}`],
    ["notas repetidas", `[^a]: x\n\n${"[^a]".repeat(4_900)}`],
    ["etiquetas", "<a".repeat(9_900)],
    ["entidades", "&#x1F600;".repeat(2_200)],
    ["direcciones", "http://a.".repeat(2_200)],
    ["correos", "a@".repeat(9_900)],
    ["correos con puntos", "a.b@c.".repeat(3_300)],
    ["tachados", "~~a ~".repeat(3_900)],
    ["definiciones", "[a]: b\n".repeat(2_800)],
    ["separaciones", `${"- ".repeat(99)}\n`.repeat(100)],
    ["una separación enorme", "- ".repeat(9_900)],
    ["asteriscos en líneas de separación", `*a_ b\n${"* ".repeat(60)}\n`.repeat(150)],
    // Lo más caro que cabe justo por debajo de los límites.
    ["énfasis al límite", `${nested("*a _b ", " b_ a*", 50)}\n\n`.repeat(12)],
    ["un párrafo al límite", nested("*a _b ", " b_ a*", 175)],
    ["corchetes al límite", `${nested("[", "]", 20)} `.repeat(460)],
    ["imágenes al límite", `${nested("![", "](a)", 20)} `.repeat(160)],
    ["citas al límite", `${"> ".repeat(10)}x\n`.repeat(470)],
    ["listas al límite", `${"- ".repeat(10)}x\n`.repeat(470)],
    ["citas y listas al límite", `${"> - ".repeat(5)}x\n`.repeat(470)],
    ["tabla al límite", `${"|a".repeat(99)}\n${"|-".repeat(99)}\n${"|b\n".repeat(95)}`],
    [
      "listas y citas por líneas",
      Array.from({ length: 140 }, (_, i) => `${"  ".repeat(i)}- > a`).join("\n"),
    ],
  ])("%s", (_name, source) => {
    // El mejor de tres: con toda la suite en paralelo, un solo intento mide la carga del equipo. Una
    // bomba de verdad pasa del máximo en los tres.
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3 && best >= 1_500; i++) {
      const start = performance.now();
      expect(render(source).length).toBeLessThan(2_000_000);
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(1_500);
  });
});

describe("Markdown", () => {
  test("formato habitual, títulos rebajados y casillas como texto", () => {
    const html = render("# Uno\n\n**a** ~~b~~ `c`\n\n- [x] hecho\n- [ ] falta");
    expect(html).toContain("<h3>Uno</h3>");
    expect(html).toContain("<strong>a</strong>");
    expect(html).toContain("<del>b</del>");
    expect(html).toContain("☑");
    expect(html).toContain("Pendiente");
    expect(html).not.toContain("<input");
  });

  test.each([
    ["h1", ["h2", "h3", "h4", "h5", "h6", "h6"]],
    ["h2", ["h3", "h4", "h5", "h6", "h6", "h6"]],
  ] as const)("con la tarea en %s, los títulos empiezan en el nivel del apartado", (task, tags) => {
    const source = [1, 2, 3, 4, 5, 6].map((level) => `${"#".repeat(level)} T${level}`).join("\n\n");
    const html = renderToStaticMarkup(
      <TaskHeadingProvider value={task}>
        <Markdown source={source} labels={labels} />
      </TaskHeadingProvider>,
    );
    expect([...(html.match(/<h\d/g) ?? [])]).toEqual(tags.map((tag) => `<${tag}`));
  });

  test("un texto que pasa los límites sale entero y sin formato", () => {
    const quotes = `**hola** \n${"> ".repeat(30)}<b>x</b>`;
    expect(render(quotes)).toContain("<code>**hola** \n&gt; &gt; ");
    expect(render(quotes)).toContain("&lt;b&gt;x&lt;/b&gt;</code>");
    const table = `**hola**\n\n${"|a".repeat(300)}\n${"|-".repeat(300)}\n${"|b\n".repeat(50)}`;
    expect(render(table)).toContain("<code>**hola**\n\n|a|a");
  });

  test("un texto largo y normal conserva su formato", () => {
    const section = [
      "## Título con **negrita** y _cursiva_",
      "Un párrafo con `código`, [un enlace](https://a.test) y snake_case_largo_de_verdad.",
      Array.from({ length: 30 }, (_, i) => `- [ ] Paso **${i}** con _detalle_`).join("\n"),
      `| a | b |\n|---|---|\n${"| **x** | _y_ |\n".repeat(30)}`,
      "> Cita\n> > dentro de otra",
      `Subrayado\n${"-".repeat(40)}`,
      "-".repeat(60),
      "- ".repeat(30),
      "* ".repeat(30),
    ].join("\n\n");
    const html = render(Array.from({ length: 10 }, () => section).join("\n\n"));
    expect(html.match(/<table>/g)).toHaveLength(10);
    expect(html).not.toContain("<pre>");
  });

  test("un enlace de fuera se abre aparte y sin referencia; uno propio, aquí mismo", () => {
    const outside = render("[x](https://a.test)");
    expect(outside).toContain('target="_blank"');
    expect(outside).toContain('rel="noopener noreferrer nofollow"');
    expect(render("[x](//a.test)")).toContain('target="_blank"');
    expect(render("[x](/t/FOC-1)")).not.toContain("target");
  });

  test("una imagen es un enlace: no se carga sola", () => {
    const html = render("![Plano](https://a.test/plano.png)");
    expect(html).toContain('href="https://a.test/plano.png"');
    expect(html).toContain(">Plano</a>");
    expect(html).not.toContain("<img");
  });

  // Lo escrito y lo guardado se comparan en la misma página.
  test("dos textos con la misma nota no se cruzan: cada una lleva a la suya", () => {
    const source = "nota[^1]\n\n[^1]: texto";
    const html = renderToStaticMarkup(
      <>
        <Markdown source={source} labels={labels} />
        <Markdown source={source} labels={labels} />
      </>,
    );
    const all = (name: string) =>
      [...html.matchAll(new RegExp(` ${name}="#?([^"]*)"`, "g"))].map(([, value]) => value!);
    const ids = all("id");
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    // Cada enlace y cada referencia, a un `id` que existe, y las dos mitades sin repetirse.
    const targets = [...all("href"), ...all("aria-describedby")];
    for (const target of targets) expect(ids).toContain(target);
    expect(new Set(targets).size).toBe(targets.length);
  });

  test("las notas al pie salen en español", () => {
    const html = render("nota[^1]\n\n[^1]: texto");
    expect(html).toContain("Notas");
    expect(html).not.toContain("Footnotes");
    expect(html).toContain('aria-label="Volver"');
    // Cada enlace interno lleva a un `id` que existe, siempre con el prefijo del saneado.
    const targets = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    expect(targets).toHaveLength(2);
    for (const target of targets) expect(html).toContain(`id="${target}"`);
  });
});
