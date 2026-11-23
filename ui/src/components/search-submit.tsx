import { Button } from "./ui/button.tsx";
import type { JSX } from "react";

export function SearchSubmit(): JSX.Element {
  return (
    <Button className="search-submit" type="submit">
      <span className="material-symbols-outlined" aria-hidden="true">search</span>
      <span>Search</span>
    </Button>
  );
}