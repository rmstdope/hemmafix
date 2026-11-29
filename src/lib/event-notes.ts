// An event's notes as the sheet shows them: text with its line breaks, and the web addresses in it
// as links. Google keeps formatted notes as HTML; it is turned into text here and never rendered.

export type NotePart = { text: string; href: string | null };

/** The tags that make notes HTML. Without one, a "<" is only a character. */
const HTML = /<\/?(?:a|b|br|div|em|h[1-6]|i|li|ol|p|span|strong|table|tr|u|ul)(?:\s[^<>]*)?\/?>/i;
const TAG = /(<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>)/;
const OWN_LINE = new Set(["div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ol", "p", "table", "tr", "ul"]);

const ENTITIES: Record<string, string> = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };

const decoded = (text: string) =>
  text.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** The address a link may lead to: the web, and nothing else. */
function webHref(tag: string): string | null {
  const found = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  const href = decoded(found?.[1] ?? found?.[2] ?? found?.[3] ?? "").trim();
  return /^https?:\/\//i.test(href) ? href : null;
}

function fromHtml(html: string): NotePart[] {
  const parts: NotePart[] = [];
  let href: string | null = null;
  const add = (text: string) => parts.push({ text, href });
  const newLine = () => {
    const last = parts.at(-1);
    if (last && !last.text.endsWith("\n")) parts.push({ text: "\n", href: null });
  };
  const visible = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
  for (const [index, piece] of visible.split(new RegExp(TAG, "g")).entries()) {
    // The split puts the tags at the odd places.
    if (index % 2 === 0) {
      if (piece) add(decoded(piece));
      continue;
    }
    const tag = /^<(\/?)([a-z0-9]+)/i.exec(piece);
    if (!tag) continue;
    const closing = tag[1] === "/";
    const name = tag[2]!.toLowerCase();
    if (name === "a") href = closing ? null : webHref(piece);
    else if (name === "br") parts.push({ text: "\n", href: null });
    else if (OWN_LINE.has(name)) {
      newLine();
      if (name === "li" && !closing) add("• ");
    }
  }
  return parts;
}

/** With a scheme or "www.", any address; without, one that ends as the common ones do. */
const ADDRESS =
  /(?:https?:\/\/|(?<![\p{L}\p{N}@._/-])www\.)[^\s<>"]+|(?<![\p{L}\p{N}@._/-])(?:[\p{L}\p{N}-]+\.)+(?:app|com|de|dev|dk|eu|fi|info|io|net|no|nu|org|se|uk)(?![\p{L}\p{N}@_-]|\.[\p{L}\p{N}])(?:[/?#:][^\s<>"]*)?/giu;

const OPENERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
const count = (text: string, char: string) => text.split(char).length - 1;

/** The address without the punctuation of the sentence around it. */
function trimmed(address: string): string {
  let end = address.length;
  for (; end > 0; end--) {
    const last = address[end - 1]!;
    const opener = OPENERS[last];
    if (opener) {
      const kept = address.slice(0, end);
      if (count(kept, last) <= count(kept, opener)) break;
    } else if (!".,;:!?'”’…".includes(last)) break;
  }
  return address.slice(0, end);
}

function linked(text: string): NotePart[] {
  const parts: NotePart[] = [];
  let from = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const address = trimmed(match[0]);
    parts.push({ text: text.slice(from, match.index), href: null });
    parts.push({ text: address, href: /^https?:/i.test(address) ? address : `https://${address}` });
    from = match.index + address.length;
  }
  parts.push({ text: text.slice(from), href: null });
  return parts;
}

/** Neighbouring plain text as one, and no empty parts. */
function joined(parts: NotePart[]): NotePart[] {
  const result: NotePart[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    if (!part.text) continue;
    if (last && last.href === part.href) last.text += part.text;
    else result.push({ ...part });
  }
  return result;
}

export function noteParts(notes: string | null | undefined): NotePart[] {
  const source = (notes ?? "").replace(/\r\n?/g, "\n");
  const parts = joined(HTML.test(source) ? fromHtml(source) : [{ text: decoded(source), href: null }]);
  const first = parts[0];
  if (first) first.text = first.text.trimStart();
  const last = parts.at(-1);
  if (last) last.text = last.text.trimEnd();
  return joined(joined(parts).flatMap((part) => (part.href ? [part] : linked(part.text))));
}
