import { useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SearchableEdit = { id: string; original: string; replacement: string };

export function findEditMatches<T extends SearchableEdit>(edits: readonly T[], query: string) {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [];
  return edits.flatMap((edit, index) =>
    edit.original.toLocaleLowerCase().includes(term) || edit.replacement.toLocaleLowerCase().includes(term)
      ? [{ edit, index }]
      : [],
  );
}

export function EditSearch({ edits, disabled, onSelect }: {
  edits: readonly SearchableEdit[];
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = findEditMatches(edits, query);
  const searching = query.trim().length > 0;

  return (
    <div className="mb-4 space-y-2 border-b border-border pb-4">
      <label htmlFor="edit-search" className="block text-sm font-semibold">Search text</label>
      <form role="search" onSubmit={event => {
        event.preventDefault();
        const first = matches[0];
        if (first && !disabled) onSelect(first.edit.id);
      }} className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
        <Input id="edit-search" type="search" value={query} disabled={disabled || edits.length === 0}
          onChange={event => setQuery(event.target.value)} placeholder="Country, percentage, traffic source…"
          className="h-11 bg-panel pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden" />
        {query && <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 size-11"
          disabled={disabled} aria-label="Clear text search" onClick={() => setQuery("")}><X aria-hidden="true" /></Button>}
      </form>
      {searching && <>
        <p role="status" aria-atomic="true" className="text-xs text-muted-foreground">
          {matches.length ? `${matches.length} matching ${matches.length === 1 ? "text" : "texts"}` : "No matching text. Try another word or detect a different frame."}
        </p>
        {matches.length > 0 && <ul aria-label="Matching texts" className="max-h-60 overflow-y-auto overscroll-contain divide-y divide-border">
          {matches.map(({ edit, index }) => <li key={edit.id}>
            <Button type="button" variant="ghost" disabled={disabled} onClick={() => onSelect(edit.id)}
              aria-label={`Go to text ${index + 1}: ${edit.original}`}
              className="h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-2 py-3 text-left">
              <span className="shrink-0 text-xs font-bold text-primary">{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0 flex-1 break-words">{edit.original}
                {edit.replacement !== edit.original && <span className="block text-xs text-muted-foreground">→ {edit.replacement || "Removed text"}</span>}
              </span>
              <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-primary" />
            </Button>
          </li>)}
        </ul>}
      </>}
    </div>
  );
}