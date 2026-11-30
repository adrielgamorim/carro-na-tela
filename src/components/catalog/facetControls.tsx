import { useRef, useState } from "react";
import type { RefObject } from "react";
import { Search } from "lucide-react";
import type { FacetOption } from "../../catalog/filters";
import type { Labeler } from "./facetValues";
import "./facetControls.css";

// Building blocks of the catalog filter panel: a checkbox list (with a search
// box for long lists), a chip group, and the helpers they share.

export interface FacetProps {
  options: FacetOption[];
  selected: string[];
  label: Labeler;
  onToggle: (value: string) => void;
}

// Lists longer than this get a search box.
const searchableFrom = 10;

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

export function CheckList({
  options,
  selected,
  label,
  onToggle,
  hideEmpty = false,
  searchLabel,
  collapse = false,
  more = "opções",
}: FacetProps & {
  hideEmpty?: boolean;
  searchLabel: string;
  /** Once something is checked, show only the checked options and a button to open the rest. */
  collapse?: boolean;
  /** What the rest are called, for that button ("marcas"). */
  more?: string;
}) {
  const [search, setSearch] = useState("");
  // The selection the list was opened for: a new choice folds it again.
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // The button pressed goes away: the focus (the TV remote cursor) goes to the checked option.
  const fold = (opened: string | null) => {
    setOpenedFor(opened);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>("input:checked")?.focus());
  };
  const selection = selected.join("|");
  const foldable = collapse && selected.length > 0;
  const folded = foldable && openedFor !== selection;
  const available = hideEmpty
    ? options.filter(
        (option) => option.count > 0 || selected.includes(option.value),
      )
    : options;
  const term = normalize(search.trim());
  // Selected options stay visible so they can be unchecked while searching.
  const visible = folded
    ? options.filter((option) => selected.includes(option.value))
    : term
    ? available.filter(
        (option) =>
          selected.includes(option.value) ||
          normalize(label(option.value)).includes(term),
      )
    : available;

  if (available.length === 0) {
    return <p className="facet-empty">Nenhuma opção para os filtros atuais.</p>;
  }

  return (
    <>
      {/* Same slots folded or not, so the list (and its focused checkbox) stays the same element. */}
      {foldable && !folded && (
        <button type="button" className="facet-more" onClick={() => fold(null)}>
          Recolher {more}
        </button>
      )}
      {!folded && available.length > searchableFrom && (
        <label className="facet-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
          />
        </label>
      )}
      {visible.length === 0 ? (
        <p className="facet-empty">Nada encontrado para “{search.trim()}”.</p>
      ) : (
        <CheckListItems
          listRef={list}
          options={visible}
          selected={selected}
          label={label}
          onToggle={onToggle}
        />
      )}
      {folded && (
        <button type="button" className="facet-more" onClick={() => fold(selection)}>
          Mostrar todas as {more} ({options.length})
        </button>
      )}
    </>
  );
}

function CheckListItems({
  options: visible,
  selected,
  label,
  onToggle,
  listRef,
}: FacetProps & { listRef?: RefObject<HTMLUListElement | null> }) {
  return (
    <ul className="facet-checklist" ref={listRef}>
      {visible.map((option) => {
        const checked = selected.includes(option.value);
        return (
          <li key={option.value}>
            <label
              className={`facet-check${option.count === 0 && !checked ? " facet-disabled" : ""}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={option.count === 0 && !checked}
                onChange={() => onToggle(option.value)}
              />
              <span>{label(option.value)}</span>
              <small>{option.count}</small>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function ChipGroup({ options, selected, label, onToggle }: FacetProps) {
  if (options.length === 0) {
    return <p className="facet-empty">Sem dados para este filtro ainda.</p>;
  }

  return (
    <div className="facet-chips">
      {options.map((option) => {
        const pressed = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            className={`facet-chip${pressed ? " facet-chip-active" : ""}`}
            aria-pressed={pressed}
            disabled={option.count === 0 && !pressed}
            onClick={() => onToggle(option.value)}
          >
            {label(option.value)} <small>{option.count}</small>
          </button>
        );
      })}
    </div>
  );
}
