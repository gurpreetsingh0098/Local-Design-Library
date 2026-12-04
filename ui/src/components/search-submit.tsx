import { Button } from "./ui/button";

export function SearchSubmit() {
  return (
    <Button className="search-submit" type="submit" size="sm" variant="ghost" aria-label="Search" title="Search">
      <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
      <span className="search-submit-label">Search</span>
    </Button>
  );
}
