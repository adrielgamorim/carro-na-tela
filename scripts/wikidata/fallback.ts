// Fallback pictures for catalog lines the Wikidata matching leaves without a
// model (Fiat Punto, Iveco Daily, Citroën Basalt…): the Wikipedia article of
// "<brand> <line>" (Portuguese, then English), else a Wikimedia Commons file.
// Both are free and CC-licensed, credited like the Wikidata pictures. A result
// is accepted only when its title names the brand and the line, so a search
// that drifts to another model ("JAC T40" → "JAC Refine S2") gives nothing.

import type { CatalogModelInfo } from "../../src/catalog/wikidata.ts";
import { brandNames } from "./match.ts";

export type GetJson = <T>(url: string) => Promise<T>;

/** data/wikidata/fallback.json: line key → picture, or null when nothing fits. */
export type FallbackFile = Record<string, CatalogModelInfo | null>;

export const fallbackKey = (brand: string, family: string) => `${brand}\n${family}`;

const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

// Words of a FIPE family that do not tell the line apart.
const genericWords = new Set(["GRAND", "NEW", "NOVO", "NOVA", "THE", "SUV", "VAN", "PICKUP", "PIK"]);

// Brands whose names are common words: a search finds villages ("Wake"),
// people ("Rely") or paintings ("Baby Buggy") instead of cars.
// Motorcycle brands too: "Green" found Omaha Beach's "Easy Red und Fox Green", "Bull" a pub.
const wordBrands = new Set(["ARROW", "BABY", "BRM", "BULL", "FEVER", "FYBER", "GREEN", "JPX", "RELY", "TAC", "WAKE", "WALK"]);
// Brands with Wikipedia articles of their own, but whose name is a word in
// file names: "RAM 2500" found a museum amulet of a ram, item 2500.
const commonsWordBrands = new Set(["RAM"]);

/** Name used to search for the brand ("VW - VolksWagen" → "Volkswagen"). */
export function searchBrand(brand: string): string {
  return brandNames[brand]?.[0] ?? brand;
}

/**
 * A title fits when it has one of the brand's names and the line's most
 * telling word ("Fiat Siena" fits "Grand Siena"; "JAC Refine S2" does not fit "T40").
 */
export function titleFits(title: string, brand: string, family: string): boolean {
  const titleWords = words(title);
  // Word by word, so "RAM" is not found inside "BRAMPTON"; "VW - VolksWagen"
  // counts by any of its names.
  const brands = [brand, ...(brandNames[brand] ?? [])].map(words);
  const hasBrand = brands.some((name) =>
    titleWords.some((_, start) => name.length > 0 && name.every((word, offset) => titleWords[start + offset] === word)),
  );
  if (!hasBrand) return false;
  const lineWords = words(family).filter((word) => !genericWords.has(word));
  const key = [...lineWords].sort((a, b) => b.length - a.length)[0];
  // One letter ("BMW M") is no line name; numbers are ("MG 4", "Omoda 5").
  if (key === undefined || (key.length < 2 && !/^\d$/.test(key))) return false;
  return titleWords.some((word) => word === key || word.startsWith(key));
}

const pictureFile = /\.(jpe?g|png|webp)$/i;
const stripHtml = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const commonsPage = (file: string) =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`;

/** First sentences of a summary, up to about 360 characters. */
function shorten(extract: string): string {
  const sentences = extract.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? [extract];
  let text = "";
  for (const sentence of sentences) {
    if (text && text.length + sentence.length > 360) break;
    text += sentence;
  }
  return text.trim();
}

/** 480 px thumbnail, author and license of a Commons file. */
async function commonsImage(getJson: GetJson, file: string): Promise<CatalogModelInfo["image"] | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "480",
    iiextmetadatafilter: "Artist|LicenseShortName",
    titles: `File:${file}`,
  });
  const result = await getJson<{
    query?: { pages?: { imageinfo?: { thumburl?: string; extmetadata?: Record<string, { value: string } | undefined> }[] }[] };
  }>(`https://commons.wikimedia.org/w/api.php?${params}`);
  const info = result.query?.pages?.[0]?.imageinfo?.[0];
  if (!info?.thumburl) return null;
  const artist = info.extmetadata?.Artist?.value;
  const license = info.extmetadata?.LicenseShortName?.value;
  return {
    thumb: info.thumburl,
    page: commonsPage(file),
    ...(artist && { artist: stripHtml(artist).slice(0, 120) }),
    ...(license && { license: stripHtml(license) }),
  };
}

/**
 * File name of an upload.wikimedia.org URL: ".../e/e2/Car.jpg", or a
 * thumbnail ".../thumb/e/e2/Car.jpg/3840px-Car.jpg?utm_source=…", which is
 * what Wikipedia summaries give as the "original" image.
 */
export function commonsFileOf(source: string): string {
  const parts = new URL(source).pathname.split("/");
  const name = parts.includes("thumb") ? parts.at(-2) : parts.at(-1);
  return decodeURIComponent(name ?? "");
}

interface Summary {
  type?: string;
  title?: string;
  extract?: string;
  originalimage?: { source: string };
  content_urls?: { desktop?: { page?: string } };
}

type TitleFit = (title: string) => boolean;

async function fromWikipedia(
  getJson: GetJson,
  lang: "pt" | "en",
  query: string,
  fits: TitleFit,
): Promise<CatalogModelInfo | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    list: "search",
    srsearch: query,
    srlimit: "5",
    srnamespace: "0",
  });
  const search = await getJson<{ query?: { search?: { title: string }[] } }>(
    `https://${lang}.wikipedia.org/w/api.php?${params}`,
  );
  const title = search.query?.search?.find((hit) => fits(hit.title))?.title;
  return title ? fromArticle(getJson, lang, title) : null;
}

/** The picture (and, in Portuguese, the summary) of one Wikipedia article. */
async function fromArticle(
  getJson: GetJson,
  lang: "pt" | "en",
  title: string,
): Promise<CatalogModelInfo | null> {
  const summary = await getJson<Summary>(
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`,
  );
  if (summary.type === "disambiguation" || !summary.originalimage) return null;
  const file = commonsFileOf(summary.originalimage.source);
  if (!pictureFile.test(file)) return null;
  const image = await commonsImage(getJson, file);
  if (!image) return null;
  return {
    id: `wikipedia:${lang}:${summary.title ?? title}`,
    label: summary.title ?? title,
    // English text would read oddly in the app; the English article still gives the picture.
    ...(lang === "pt" && summary.extract && { description: shorten(summary.extract) }),
    ...(summary.content_urls?.desktop?.page && { wikipedia: summary.content_urls.desktop.page }),
    image,
  };
}

async function fromCommons(
  getJson: GetJson,
  query: string,
  fits: TitleFit,
  label: string,
): Promise<CatalogModelInfo | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    list: "search",
    srsearch: query,
    srlimit: "10",
    srnamespace: "6",
  });
  const search = await getJson<{ query?: { search?: { title: string }[] } }>(
    `https://commons.wikimedia.org/w/api.php?${params}`,
  );
  const hit = search.query?.search?.find(
    ({ title }) => pictureFile.test(title) && fits(title.replace(/^File:/, "")),
  );
  if (!hit) return null;
  const file = hit.title.replace(/^File:/, "");
  const image = await commonsImage(getJson, file);
  if (!image) return null;
  return { id: `commons:${file}`, label, image };
}

/** "JAC iEV 40"; "SERES 3", not "SERES SERES 3", when the line already starts with the brand. */
export function lineLabel(brand: string, family: string): string {
  const name = searchBrand(brand);
  return words(family)[0] === words(name).join("") ? family : `${name} ${family}`;
}

// Words after a motorcycle's name that are engine, fuel or trim, not the model.
const motorcycleTrimWords = new Set(["FLEX", "MIX", "ABS", "CBS", "EFI", "ES", "ED", "EX", "KS", "SE", "SPECIAL", "EDITION", "BASE"]);

/**
 * A motorcycle's model, more precise than FIPE's family ("CG" covers the 125,
 * 150 and 160): the first word with its number ("CG 160 TITAN" → "CG 160",
 * "WEB 97cc" → "WEB 97"), a word that has one already ("NX-4 FALCON 400" →
 * "NX-4"), or two words of a name ("FAT BOB FXDF" → "FAT BOB"). Null when the
 * name gives nothing better than one plain word.
 */
export function motorcycleLine(name: string): string | null {
  const parts = name
    .replace(/(\d)\s*cc\b/gi, "$1")
    .split(/[\s/]+/)
    .filter(Boolean);
  const [first, second] = parts;
  if (!first) return null;
  const nameWord = second !== undefined && /^[A-Za-z]{3,}$/.test(second) && !motorcycleTrimWords.has(second.toUpperCase());
  // A bare number keeps the name after it: KTM's "990 ADVENTURE" is no "990 Super Duke".
  // Followed by a code ("1190 RC8"), the number alone would be any of them.
  if (/^\d+$/.test(first)) return nameWord ? `${first} ${second}` : !second && first.length >= 3 ? first : null;
  if (/\d/.test(first)) return first.length >= 3 ? first : null;
  if (!second) return null;
  if (/^\d/.test(second)) return `${first} ${second}`;
  return nameWord ? `${first} ${second}` : null;
}

/**
 * Whether a title shows that motorcycle: it has the brand, and some run of up
 * to three of its words reads as the model once spaces go ("Honda Flex Titan
 * CG 150 Mix" is a "CG 150"; "CB500F" a "CB 500F"), alone or followed by a
 * name ("XTZ250Tenere"). Not a "Honda NXR 150" for an "NX 150", nor a CB500X
 * for a "CB 500".
 */
export function motorcycleTitleFits(title: string, brand: string, line: string): boolean {
  if (!titleFits(title, brand, line.split(/\s+/)[0] ?? line)) return false;
  const target = words(line).join("");
  const titleWords = words(title.replace(/\.[a-z]+$/i, ""));
  // A bare number ("KTM 890", "Husqvarna 701") must follow the brand: "SBM 400"
  // is no Boeing "737-400" registered "OO-SBM".
  if (/^\d+$/.test(target)) {
    const brandWords = [brand, ...(brandNames[brand] ?? [])].map(words);
    return titleWords.some(
      (word, index) =>
        word === target &&
        brandWords.some((name) => name.length > 0 && name.every((part, offset) => titleWords[index - name.length + offset] === part)),
    );
  }
  return titleWords.some((_, start) =>
    [1, 2, 3].some((count) => {
      if (start + count > titleWords.length) return false;
      const run = titleWords.slice(start, start + count).join("");
      return run === target || (run.startsWith(target) && /^[A-Z]{4,}$/.test(run.slice(target.length)));
    }),
  );
}

/** Key of a motorcycle model's picture in fallback.json, apart from the family's. */
export const motorcycleFallbackKey = (brand: string, line: string) => fallbackKey(brand, `moto:${line}`);

/**
 * A motorcycle model's picture: the Wikipedia article (pt, then en), else a
 * Commons file, whose title names the brand and that model. A hand-picked
 * source in fallback-titles.json uses the family "moto:<line>".
 */
export async function findMotorcycleFallback(
  getJson: GetJson,
  brand: string,
  line: string,
  titles: FallbackTitle[] = [],
): Promise<CatalogModelInfo | null> {
  // FIPE writes most motorcycle brands in capitals: "HONDA" → "Honda", "HARLEY-DAVIDSON" → "Harley-Davidson".
  const brandName = searchBrand(brand).replace(/\b([A-Z])([A-Z]{3,})\b/g, (_, first: string, rest: string) => first + rest.toLowerCase());
  const label = `${brandName} ${line}`;
  const chosen = titles.find((item) => item.brand === brand && item.family === `moto:${line}`);
  if (chosen) return fromSource(getJson, chosen.source, label);
  if (wordBrands.has(words(brand).join(""))) return null;
  const fits = (title: string) => motorcycleTitleFits(title, brand, line);
  // File names often glue the number to the name ("CB500F"): searched both ways.
  const glued = `${brandName} ${words(line).join("")}`;
  const commonsQueries = /\d/.test(line) && glued !== label ? [label, glued] : [label];
  const found =
    (await fromWikipedia(getJson, "pt", label, fits)) ?? (await fromWikipedia(getJson, "en", label, fits));
  if (found) return found;
  for (const query of commonsQueries) {
    const file = await fromCommons(getJson, query, fits, label);
    if (file) return file;
  }
  return null;
}

/**
 * A source chosen by hand (data/wikidata/fallback-titles.json) for a line the
 * search gets wrong: "pt:Opel Zafira" (a Wikipedia article),
 * "commons:Neta X 002.jpg" (a file) or "none" (what the search finds is
 * another model, and nothing fits).
 */
export interface FallbackTitle {
  brand: string;
  family: string;
  source: string;
  reason?: string;
}

async function fromSource(getJson: GetJson, source: string, label: string): Promise<CatalogModelInfo | null> {
  if (source === "none") return null;
  const [kind, ...rest] = source.split(":");
  const name = rest.join(":");
  if (kind === "pt" || kind === "en") return fromArticle(getJson, kind, name);
  if (kind !== "commons") throw new Error(`Fonte inválida em fallback-titles.json: ${source}`);
  const image = await commonsImage(getJson, name);
  return image ? { id: `commons:${name}`, label, image } : null;
}

/** Wikipedia (pt, then en), else Commons; null when nothing fits. */
export async function findFallback(
  getJson: GetJson,
  brand: string,
  family: string,
  titles: FallbackTitle[] = [],
): Promise<CatalogModelInfo | null> {
  const chosen = titles.find((item) => item.brand === brand && item.family === family);
  if (chosen) return fromSource(getJson, chosen.source, lineLabel(brand, family));
  if (wordBrands.has(words(brand).join(""))) return null;
  // "SERES / SERES": the family is just the brand again.
  if (words(family).join("") === words(brand).join("")) return null;
  const query = `${searchBrand(brand)} ${family}`;
  const fits = (title: string) => titleFits(title, brand, family);
  return (
    (await fromWikipedia(getJson, "pt", query, fits)) ??
    (await fromWikipedia(getJson, "en", query, fits)) ??
    (commonsWordBrands.has(words(brand).join("")) ? null : await fromCommons(getJson, query, fits, lineLabel(brand, family)))
  );
}

/**
 * Whether a line's fallback picture may stand in for a Wikidata model without
 * an image: the fallback title must name the model ("Toyota Hilux" for
 * "Toyota Hilux SW4"). FIPE families can be broad ("Volvo XC" covers the XC40,
 * XC60 and XC90), so the line alone is not enough.
 */
/**
 * A motorcycle's line is its model number ("CB 500X"), which FIPE's family
 * ("CB") loses: the line's fallback fits only when its title, without the
 * brand, is in the version's name ("Royal Enfield Bullet" for "Bullet 500",
 * "Honda CB500X" for "CB 500X") or says its displacement; not "Honda CBX 750F"
 * for a "CB 500X" nor "Honda Super Cub" for a "SUPER HAWK 1000".
 *
 * A Commons file is labeled by the line alone ("HONDA NXR"), so its name
 * decides too: a model number in it must be the version's ("Honda NXR 750
 * Dakar" is no "NXR 160 BROS", "Harley Davidson XL 1200" no "XL 883").
 */
export function fallbackFitsMotorcycle(
  fallbackLabel: string,
  versionName: string,
  brand: string,
  displacementCc: number | undefined,
  commonsFile?: string,
): boolean {
  if (commonsFile !== undefined && !commonsNumbersFit(commonsFile, versionName)) return false;
  const plain = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  let line = plain(fallbackLabel);
  const brandKey = [brand, ...(brandNames[brand] ?? [])].map(plain).find((key) => key && line.startsWith(key));
  if (brandKey) line = line.slice(brandKey.length);
  if (line && plain(versionName).includes(line)) return true;
  return displacementCc !== undefined && new RegExp(`(?<!\\d)${displacementCc}(?!\\d)`).test(fallbackLabel);
}

/**
 * Whether the numbers of a Commons file name are all in the version's name.
 * Years ("2015", "1996"), counters ("01", "0801") and photo ids (5+ digits)
 * tell nothing about the model and are skipped.
 */
export function commonsNumbersFit(file: string, versionName: string): boolean {
  const own = new Set(versionName.match(/\d+/g) ?? []);
  return (file.replace(/\.[a-z]+$/i, "").match(/\d+/g) ?? [])
    .filter((number) => number.length >= 2 && number.length <= 4 && !number.startsWith("0"))
    .filter((number) => !(number.length === 4 && Number(number) >= 1950 && Number(number) <= 2099))
    .every((number) => own.has(number));
}

export function fallbackFitsModel(fallbackLabel: string, modelLabel: string, brand: string): boolean {
  // The brand is in both titles ("Volvo XC90", "Volvo EX40") and tells nothing.
  const brandWords = new Set([brand, ...(brandNames[brand] ?? [])].flatMap(words));
  const modelWords = new Set(words(modelLabel));
  return words(fallbackLabel).some(
    (word) =>
      modelWords.has(word) &&
      !brandWords.has(word) &&
      !genericWords.has(word) &&
      (word.length >= 3 || /\d/.test(word)),
  );
}
