import { useEffect, useState } from "react";
import type { CatalogIndex } from "../catalog/types";
import { requestErrorMessage } from "../services/errors";
import { loadCatalogIndex } from "../services/providers/catalog";

type CatalogIndexState =
  | { status: "loading" }
  | { status: "ready"; index: CatalogIndex }
  | { status: "missing" }
  | { status: "error"; message: string; retry: () => void };

export function useCatalogIndex(): CatalogIndexState {
  const [state, setState] = useState<CatalogIndexState>({ status: "loading" });
  // Bumped by "Tentar novamente": a failed load is forgotten by the provider,
  // so loading again fetches the file again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    loadCatalogIndex()
      .then((index) => {
        if (!active) return;
        setState(index ? { status: "ready", index } : { status: "missing" });
      })
      .catch((cause: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: requestErrorMessage(cause),
            retry: () => {
              setState({ status: "loading" });
              setAttempt((count) => count + 1);
            },
          });
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  return state;
}
