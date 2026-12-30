/** Turns the Markdown the manual is written in into HTML. Only what those pages use. */

export type Crop = { x: number; y: number; width: number; height: number };

export type Hooks = {
  /** Where a link should lead in the PDF. */
  link: (href: string) => string;
  /** A screenshot with its caption, or "" to leave it out. */
  figure: (src: string, alt: string, caption: string, crop?: Crop) => string;
  /** The anchor for a heading. */
  id: (slug: string) => string;
};

export const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The anchor GitHub gives a heading. */
export const slug = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[`*]/g, "")
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");

function inline(text: string, hooks: Hooks): string {
  const code: string[] = [];
  let out = text.replace(/`([^`]+)`/g, (_, value: string) => `\u0000${code.push(value) - 1}\u0000`);
  out = out.replace(/<(https?:\/\/[^>]+)>/g, "[$1]($1)");
  out = escapeHtml(out)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => `<a href="${escapeHtml(hooks.link(href))}">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return out.replace(/\u0000(\d+)\u0000/g, (_, index: string) => `<code>${escapeHtml(code[Number(index)])}</code>`);
}

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));

const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const HTML_IMAGE = /^<img\s+src="([^"]+)"[^>]*alt="([^"]*)"[^>]*>$/;
const STARTS_BLOCK = /^(#{1,6} |```|\||>|\d+\. |- |!\[|<!--)/;

export function toHtml(markdown: string, hooks: Hooks): string {
  const lines = markdown.replace(/\r/g, "").split("\n");
  const blocks: string[] = [];
  let crop: Crop | undefined;
  let at = 0;

  /** A figure stays on the page with the sentence that introduces it. */
  const addFigure = (html: string) => {
    if (!html) return;
    if (blocks.at(-1)?.startsWith("<p>")) blocks.push(`<div class="keep">${blocks.pop()}${html}</div>`);
    else blocks.push(html);
  };

  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) {
      at += 1;
    } else if (line.startsWith("<!--")) {
      const found = /crop:\s*([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)/.exec(line);
      if (found) crop = { x: +found[1], y: +found[2], width: +found[3], height: +found[4] };
      if (line.includes("new page")) blocks.push('<div class="new-page"></div>');
      at += 1;
    } else if (/^#{1,6} /.test(line)) {
      const level = line.indexOf(" ");
      const title = line.slice(level + 1);
      blocks.push(`<h${level} id="${hooks.id(slug(title))}">${inline(title, hooks)}</h${level}>`);
      at += 1;
    } else if (line.startsWith("```")) {
      const code: string[] = [];
      for (at += 1; at < lines.length && !lines[at].startsWith("```"); at += 1) code.push(lines[at]);
      at += 1;
      // A diagram only GitHub can draw is left out.
      if (line !== "```mermaid") blocks.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
    } else if (line.startsWith("|")) {
      const rows: string[][] = [];
      for (; at < lines.length && lines[at].startsWith("|"); at += 1) rows.push(cells(lines[at]));
      const [head, , ...body] = rows;
      const pictures = body.flat().filter((cell) => HTML_IMAGE.test(cell));
      if (pictures.length > 0) {
        const figures = pictures.map((cell, index) => {
          const [, src, alt] = HTML_IMAGE.exec(cell)!;
          return hooks.figure(src, alt, head[index] ?? alt);
        });
        addFigure(`<div class="pair">${figures.join("")}</div>`);
      } else {
        const row = (values: string[], tag: string) =>
          `<tr>${values.map((value) => `<${tag}>${inline(value, hooks)}</${tag}>`).join("")}</tr>`;
        const group = (values: string[][], name: string) =>
          values.length > 0 ? `<tbody class="${name}">${values.map((cellsOf) => row(cellsOf, "td")).join("")}</tbody>` : "";
        // A short table stays whole. A long one breaks neither after its first row nor before its last.
        const short = body.length <= 6;
        const groups = short
          ? group(body, "together")
          : group(body.slice(0, 2), "together") + group(body.slice(2, -2), "") + group(body.slice(-2), "together");
        blocks.push(
          `<table class="cols${head.length}${short ? " together" : ""}"><thead>${row(head, "th")}</thead>${groups}</table>`,
        );
      }
    } else if (line.startsWith(">")) {
      const quoted: string[] = [];
      for (; at < lines.length && lines[at].startsWith(">"); at += 1) quoted.push(lines[at].replace(/^> ?/, ""));
      blocks.push(`<aside class="check">${inline(quoted.join(" "), hooks)}</aside>`);
    } else if (/^(\d+\.|-) /.test(line)) {
      const ordered = /^\d/.test(line);
      const marker = ordered ? /^\d+\. / : /^- /;
      const items: string[] = [];
      while (at < lines.length && marker.test(lines[at])) {
        const item = [lines[at].replace(marker, "")];
        for (at += 1; at < lines.length && /^\s+\S/.test(lines[at]); at += 1) item.push(lines[at].trim());
        items.push(`<li>${inline(item.join(" "), hooks)}</li>`);
      }
      const tag = ordered ? "ol" : "ul";
      const list = `<${tag}>${items.join("")}</${tag}>`;
      // "You do:" must not be left at the foot of a page without its steps.
      if (items.length <= 6 && /^<p>.*:(<\/strong>)?<\/p>$/.test(blocks.at(-1) ?? "")) {
        blocks.push(`<div class="keep">${blocks.pop()}${list}</div>`);
      } else blocks.push(list);
    } else if (IMAGE.test(line)) {
      const [, alt, src] = IMAGE.exec(line)!;
      at += 1;
      // A line in italics under a picture is its caption.
      let next = at;
      while (next < lines.length && !lines[next].trim()) next += 1;
      const caption = /^\*([^*].*)\*$/.exec(lines[next] ?? "")?.[1];
      if (caption) at = next + 1;
      addFigure(hooks.figure(src, alt, caption ?? "", crop));
      crop = undefined;
    } else {
      const text = [line];
      for (at += 1; at < lines.length && lines[at].trim() && !STARTS_BLOCK.test(lines[at]); at += 1) text.push(lines[at]);
      blocks.push(`<p>${inline(text.join(" "), hooks)}</p>`);
    }
  }
  return blocks.join("\n");
}
