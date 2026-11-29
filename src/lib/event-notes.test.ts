import { describe, expect, it } from "vitest";
import { noteParts } from "./event-notes";

const text = (notes: string) => noteParts(notes).map((p) => p.text).join("");
const links = (notes: string) => noteParts(notes).flatMap((p) => (p.href ? [[p.text, p.href]] : []));

describe("plain notes", () => {
  it("keep their line breaks, without blank space around them", () => {
    expect(noteParts("\n Ta med badmössa.\r\n\r\nElsa har nivå 3, a < b > c. \n")).toEqual([
      { text: "Ta med badmössa.\n\nElsa har nivå 3, a < b > c.", href: null },
    ]);
  });

  it("are empty when there is nothing in them", () => {
    expect(noteParts(null)).toEqual([]);
    expect(noteParts("  \n ")).toEqual([]);
    expect(noteParts("<p><br></p>")).toEqual([]);
  });
});

describe("web addresses", () => {
  it("are links, with or without https and www", () => {
    expect(noteParts("Schema: simskolan.se/hosten, eller www.bad.nu")).toEqual([
      { text: "Schema: ", href: null },
      { text: "simskolan.se/hosten", href: "https://simskolan.se/hosten" },
      { text: ", eller ", href: null },
      { text: "www.bad.nu", href: "https://www.bad.nu" },
    ]);
    expect(links("Se http://exempel.xyz/a?b=1&c=2#d och https://åäö.se")).toEqual([
      ["http://exempel.xyz/a?b=1&c=2#d", "http://exempel.xyz/a?b=1&c=2#d"],
      ["https://åäö.se", "https://åäö.se"],
    ]);
  });

  it("leave the punctuation and brackets around them out", () => {
    expect(links("(se bad.se/x). Mer: https://sv.wikipedia.org/wiki/Bad_(rum)!").map(([t]) => t)).toEqual([
      "bad.se/x",
      "https://sv.wikipedia.org/wiki/Bad_(rum)",
    ]);
  });

  it("are not taken from e-mail addresses, abbreviations, times or file names", () => {
    expect(links("anna@exempel.se per.holm@mail.example.com t.ex. kl.10 bild.jpg bl.a. slut.Sedan")).toEqual([]);
  });
});

describe("notes Google keeps as HTML", () => {
  it("become text with the same line breaks", () => {
    expect(text("<p>Hej <b>alla</b>!</p><p>Vi ses.<br>Anna</p><ul><li>Kaka</li><li>Saft</li></ul>Slut")).toBe(
      "Hej alla!\nVi ses.\nAnna\n• Kaka\n• Saft\nSlut",
    );
  });

  it("read their entities", () => {
    expect(text("Tom &amp; Jerry&nbsp;&lt;3 &quot;hej&quot; &#39;då&#39; &#229;&#xE4; &okänd; &#99999999;")).toBe(
      "Tom & Jerry <3 \"hej\" 'då' åä &okänd; &#99999999;",
    );
  });

  it("keep a named link as a link", () => {
    expect(noteParts('Anmälan <a href="https://kalas.se/s?a=1&amp;b=2" target="_blank">här</a>.')).toEqual([
      { text: "Anmälan ", href: null },
      { text: "här", href: "https://kalas.se/s?a=1&b=2" },
      { text: ".", href: null },
    ]);
    expect(links('<a href="bad.se">https://bad.se</a>')).toEqual([["https://bad.se", "https://bad.se"]]);
  });

  it("never link anything but the web", () => {
    const notes = '<a href="javascript:alert(1)">klicka</a> <a href="mailto:a@b.se">mejla</a>';
    expect(links(notes)).toEqual([]);
    expect(text(notes)).toBe("klicka mejla");
  });

  it("show no markup, scripts or styles", () => {
    expect(text('<style>p{}</style><div><span style="x">Hej</span><img src=x onerror=alert(1)></div><script>x()</script>')).toBe(
      "Hej",
    );
  });
});
