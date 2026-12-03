import { Button } from "./ui/button";

export function SearchSubmit() {
  return (
    <Button className="search-submit" type="submit" aria-label="Submit image search" title="Search images">
      <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
    </Button>
  );
}