import { expandCatalogIndex } from "../../catalog/indexFormat";
import type { CatalogIndexFile } from "../../catalog/indexFormat";
import { brandShardPath } from "../../catalog/indexShards";
import type { Depreciation } from "../../catalog/depreciation";
import type { CatalogFleetInfo } from "../../catalog/fleet";
import type { InmetroSpec } from "../../catalog/inmetro";
import type { PressSpecs } from "../../catalog/press";
import type { SafetyInfo } from "../../catalog/safety";
import type { CatalogEntry, CatalogIndex } from "../../catalog/types";
import type { CatalogModelInfo } from "../../catalog/wikidata";
import { HttpError, requestJson } from "../http";
import type { Provider, VehicleRef } from "./types";

// The static catalog index (public/catalog/index.json), loaded once and shared
// by the catalog page and the providers that read from it. The Consulta FIPE
// loads only the slice of the vehicle's brand (public/catalog/marcas/), unless
// the whole index is already in memory.

const catalogUrl = `${import.meta.env.BASE_URL}catalog/`;
let indexPromise: Promise<CatalogIndex | null> | undefined;
const brandIndexes = new Map<string, Promise<CatalogIndex | null>>();

function loadIndexFile(path: string, timeoutMs: number, forget: () => void) {
  return requestJson<CatalogIndexFile>("Catálogo", catalogUrl + path, { timeoutMs })
    .then((file) => {
      if (file.version !== 2) {
        throw new Error("Formato de catálogo desatualizado: rode npm run build:catalog");
      }
      return expandCatalogIndex(file);
    })
    .catch(async (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return null;
      // A file that is not there comes back as the app's page (Vite's dev
      // server, and the Worker's single-page fallback): not generated yet. A
      // JSON that does not parse (cut short) is an error, worth retrying.
      if (error instanceof HttpError && error.kind === "parse" && (await servesPage(catalogUrl + path))) {
        return null;
      }
      forget();
      throw error;
    });
}

/** Whether the server answers `url` with an HTML page instead of the file. */
async function servesPage(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    return (response.headers.get("Content-Type") ?? "").includes("text/html");
  } catch {
    return false;
  }
}

/** Resolves to null when the index was not generated yet. */
export function loadCatalogIndex(): Promise<CatalogIndex | null> {
  indexPromise ??= loadIndexFile("index.json", 30_000, () => {
    indexPromise = undefined;
  });
  return indexPromise;
}

/**
 * The part of the catalog with the vehicle's brand: the whole index when it
 * was loaded already, else the brand's slice. Null when the catalog has no
 * such brand (motorcycles and trucks, for now).
 */
export function loadCatalogIndexFor(
  vehicle: Pick<VehicleRef, "category" | "brand">,
): Promise<CatalogIndex | null> {
  if (indexPromise) return indexPromise;
  const path = brandShardPath(vehicle.category, vehicle.brand);
  let promise = brandIndexes.get(path);
  if (!promise) {
    promise = loadIndexFile(path, 15_000, () => brandIndexes.delete(path));
    brandIndexes.set(path, promise);
  }
  return promise;
}

/** Test hook: forget the loaded index and brand slices. */
export function resetCatalogIndex() {
  indexPromise = undefined;
  brandIndexes.clear();
}

const lookupKey = (brand: string, model: string, yearCode: string) =>
  `${brand}|${model.replace(/\s+/g, " ").trim()}|${yearCode}`.toLocaleLowerCase("pt-BR");

const entryMaps = new WeakMap<CatalogIndex, Map<string, CatalogEntry>>();

/**
 * Finds the catalog entry of a consulted vehicle. Both come from the same
 * FIPE API, so brand, model name and year code identify it exactly.
 */
export function findCatalogEntry(
  index: CatalogIndex,
  vehicle: VehicleRef,
): CatalogEntry | undefined {
  let entries = entryMaps.get(index);
  if (!entries) {
    entries = new Map();
    for (const entry of index.entries) {
      entries.set(lookupKey(entry.fipeBrand, entry.model, entry.yearCode), entry);
    }
    entryMaps.set(index, entries);
  }
  return entries.get(lookupKey(vehicle.brand, vehicle.model, vehicle.yearCode));
}

/** INMETRO PBEV data (size, consumption, transmission…) matched in the catalog. */
export function createInmetroProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<InmetroSpec> {
  return {
    id: "inmetro",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      const inmetro = index ? findCatalogEntry(index, vehicle)?.inmetro : null;
      return inmetro
        ? { source: "inmetro", confidence: inmetro.confidence, data: inmetro }
        : null;
    },
  };
}

export const inmetroProvider = createInmetroProvider();

/**
 * Picture and description of the model line from Wikidata. The year does not
 * matter (the match is per version), so any year of the version will do.
 */
export function createModelInfoProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<CatalogModelInfo> {
  return {
    id: "model",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      if (!index) return null;
      const entry =
        findCatalogEntry(index, vehicle) ??
        index.entries.find(
          (item) =>
            lookupKey(item.fipeBrand, item.model, "") === lookupKey(vehicle.brand, vehicle.model, ""),
        );
      return entry?.wikidata
        ? { source: "wikidata", confidence: "fuzzy", data: entry.wikidata }
        : null;
    },
  };
}

export const modelInfoProvider = createModelInfoProvider();

/**
 * Fleet in circulation of the vehicle's model line (Senatran). Counted per
 * line (brand + family), so any year of the version will do.
 */
export function createFleetProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<CatalogFleetInfo> {
  return {
    id: "fleet",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      if (!index) return null;
      const entry =
        findCatalogEntry(index, vehicle) ??
        index.entries.find(
          (item) =>
            lookupKey(item.fipeBrand, item.model, "") === lookupKey(vehicle.brand, vehicle.model, ""),
        );
      return entry?.fleet
        ? { source: "senatran", confidence: "fuzzy", data: entry.fleet }
        : null;
    },
  };
}

export const fleetProvider = createFleetProvider();

/** Average yearly depreciation of the version, from its prices in the catalog. */
export function createDepreciationProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<Depreciation> {
  return {
    id: "depreciation",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      const depreciation = index ? findCatalogEntry(index, vehicle)?.depreciation : null;
      return depreciation ? { source: "fipe", confidence: "exact", data: depreciation } : null;
    },
  };
}

export const depreciationProvider = createDepreciationProvider();

/**
 * Trunk and torque from the carmaker's press releases, for the version's
 * model year: given for the line (and engine), so a close match.
 */
export function createPressProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<PressSpecs> {
  return {
    id: "press",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      const press = index ? findCatalogEntry(index, vehicle)?.press : null;
      return press ? { source: "imprensa", confidence: "fuzzy", data: press } : null;
    },
  };
}

export const pressProvider = createPressProvider();

/**
 * The line's Latin NCAP test for the model year and the insurance figures of
 * the FIPE code (AUTOSEG), when the catalog has them.
 */
export function createSafetyProvider(
  loadIndex: (vehicle: VehicleRef) => Promise<CatalogIndex | null> = loadCatalogIndexFor,
): Provider<SafetyInfo> {
  return {
    id: "safety",
    async lookup(vehicle) {
      const index = await loadIndex(vehicle);
      const entry = index ? findCatalogEntry(index, vehicle) : undefined;
      if (!entry?.crashTest && !entry?.insurance) return null;
      return {
        source: "latinncap",
        confidence: "fuzzy",
        data: { ...(entry.crashTest && { crash: entry.crashTest }), ...(entry.insurance && { insurance: entry.insurance }) },
      };
    },
  };
}

export const safetyProvider = createSafetyProvider();
