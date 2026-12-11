/**
 * Minimal, independent reader of the sheet XML inside an .xlsx (zip) — does NOT use exceljs.
 * Used to verify that what the importer stored matches the original cells.
 * Scope of "raw value" verified: cell value text/number/boolean, cell type, and formula text
 * (or shared-formula membership). Styles/fonts/rich-text run formatting are not part of the raw value.
 */
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";

export interface XmlCell {
  type: "s" | "str" | "n" | "b" | "inlineStr" | "e" | "d";
  value: string | null; // text as stored (shared string resolved)
  formula: string | null; // formula text; "" for a shared-formula child
}

// XML 1.0 §2.11: a conforming parser turns literal CR LF / CR into LF before anything else.
// (The source file stores 60 literal CRs inside shared strings; Excel and exceljs both read them as LF.)
const decode = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Concatenate every <t> inside an element (plain or rich-text runs). */
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => decode(m[1] ?? "")).join("");

export function readSheetXml(file: string, sheetName: string): Map<string, XmlCell> {
  const zip = unzipSync(new Uint8Array(readFileSync(file)));
  const get = (p: string) => (zip[p] ? strFromU8(zip[p]) : "");

  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));

  const wbXml = get("xl/workbook.xml");
  const sheet = [...wbXml.matchAll(/<sheet\b([^>]*)\/>/g)]
    .map((m) => m[1])
    .find((attrs) => decode(/name="([^"]*)"/.exec(attrs)![1]) === sheetName);
  if (!sheet) throw new Error(`sheet not found: ${sheetName}`);
  const rid = /r:id="([^"]+)"/.exec(sheet)![1];
  const rels = get("xl/_rels/workbook.xml.rels");
  const target = new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)
    ?? new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels);
  const path = "xl/" + target![1].replace(/^\/?xl\//, "");
  const xml = get(path);

  const cells = new Map<string, XmlCell>();
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1];
    const body = m[2] ?? "";
    const ref = /\br="([A-Z]+\d+)"/.exec(attrs)![1];
    const type = (/\bt="([^"]+)"/.exec(attrs)?.[1] ?? "n") as XmlCell["type"];
    const f = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let value: string | null = v === undefined ? null : decode(v);
    if (type === "s" && value !== null) value = shared[+value];
    if (type === "inlineStr") value = texts(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
    cells.set(ref, { type, value, formula: f ? decode(f[1] ?? "") : null });
  }
  return cells;
}
