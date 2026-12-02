import type { FipeVehicle } from "../types/vehicle";

const sessionKey = "carro-na-tela:session:v1";
const maxComparison = 4;
// Consulted vehicles kept between visits: the most recent ones, plus any in
// the comparison. Each consultation and comparison adds one, so without a cap
// the list would only grow.
export const maxStoredConsulted = 50;

export interface StoredSession {
  consulted: FipeVehicle[];
  comparison: FipeVehicle[];
}

type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): KeyValueStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function isVehicle(value: unknown): value is FipeVehicle {
  if (typeof value !== "object" || value === null) return false;
  const vehicle = value as Record<string, unknown>;

  return (
    typeof vehicle.id === "string" &&
    typeof vehicle.category === "string" &&
    typeof vehicle.brand === "string" &&
    typeof vehicle.model === "string" &&
    typeof vehicle.codeFipe === "string" &&
    typeof vehicle.yearCode === "string" &&
    typeof vehicle.modelYear === "number" &&
    typeof vehicle.price === "string" &&
    typeof vehicle.priceValue === "number" &&
    typeof vehicle.referenceCode === "string"
  );
}

export function loadSession(
  storage: KeyValueStorage | undefined = defaultStorage(),
): StoredSession {
  const empty: StoredSession = { consulted: [], comparison: [] };

  try {
    const raw = storage?.getItem(sessionKey);
    if (!raw) return empty;

    const parsed = JSON.parse(raw) as {
      consulted?: unknown;
      comparisonIds?: unknown;
    };
    const consulted = Array.isArray(parsed.consulted)
      ? parsed.consulted.filter(isVehicle)
      : [];
    const comparisonIds = Array.isArray(parsed.comparisonIds)
      ? parsed.comparisonIds.filter((id) => typeof id === "string")
      : [];
    const comparison = comparisonIds
      .map((id) => consulted.find((vehicle) => vehicle.id === id))
      .filter((vehicle) => vehicle !== undefined)
      .slice(0, maxComparison);

    return { consulted, comparison };
  } catch {
    return empty;
  }
}

/** The consulted vehicles to store: newest first, capped, compared ones kept. */
export function storedConsulted({ consulted, comparison }: StoredSession): FipeVehicle[] {
  const kept = consulted.slice(0, maxStoredConsulted);
  const compared = consulted.filter(
    (vehicle) => comparison.some((item) => item.id === vehicle.id) && !kept.includes(vehicle),
  );
  return [...kept, ...compared];
}

export function saveSession(
  session: StoredSession,
  storage: KeyValueStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(
      sessionKey,
      JSON.stringify({
        consulted: storedConsulted(session),
        comparisonIds: session.comparison.map((vehicle) => vehicle.id),
      }),
    );
  } catch {
    // Storage may be full or blocked; persistence is a convenience only.
  }
}
