import { Button } from "./ui/button.jsx";

export function SearchSubmit() {
  return (
    <Button className="search-submit" type="submit">
      <span className="material-symbols-outlined" aria-hidden="true">search</span>
      <span>Search</span>
    </Button>
  );
}