import { useState, type ChangeEvent, type JSX } from "react";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";

export function CategoryFilter(): JSX.Element {
  const [value, setValue] = useState("");
  const [hasMatches, setHasMatches] = useState(true);

  function applyFilter(nextValue: string): void {
    const query = nextValue.trim().toLocaleLowerCase();
    let found = false;

    document.querySelectorAll<HTMLElement>(".category-link").forEach((link) => {
      const label = link.querySelector(".category-name")?.textContent?.trim().toLocaleLowerCase() ?? "";
      const matches = label.includes(query);
      link.hidden = !matches;
      if (matches) found = true;
    });

    setValue(nextValue);
    setHasMatches(found);
  }

  return (
    <>
      <div className="category-filter-field">
        <span className="material-symbols-outlined" aria-hidden="true">search</span>
        <Input
          aria-label="Filter categories"
          aria-controls="category-links"
          autoComplete="off"
          className="category-filter-input"
          onChange={(event: ChangeEvent<HTMLInputElement>) => applyFilter(event.target.value)}
          placeholder="Filter categories"
          spellCheck="false"
          type="search"
          value={value}
        />
        {value && (
          <Button
            aria-label="Clear category filter"
            className="category-filter-clear"
            onClick={() => applyFilter("")}
            size="icon-sm"
            variant="ghost"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </Button>
        )}
      </div>
      <p className="category-filter-empty" role="status" hidden={!value || hasMatches}>
        No matching categories.
      </p>
    </>
  );
}
