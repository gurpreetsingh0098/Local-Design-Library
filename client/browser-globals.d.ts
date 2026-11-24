declare global {
  interface Window { htmx?: any }

  interface ParentNode {
    querySelector<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    querySelectorAll<T extends HTMLElement = HTMLElement>(selectors: string): NodeListOf<T>;
  }
  interface Document {
    querySelector<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    querySelectorAll<T extends HTMLElement = HTMLElement>(selectors: string): NodeListOf<T>;
    ariaNotify?(message: string, options?: { priority?: "high" | "normal" }): void;
  }
  interface Element {
    querySelector<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    querySelectorAll<T extends HTMLElement = HTMLElement>(selectors: string): NodeListOf<T>;
    closest<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
  }
  interface HTMLElement {
    value: string;
    href: string;
    hidden: boolean;
    disabled: boolean;
    open: boolean;
    dateTime: string;
    naturalWidth: number;
    offsetWidth: number;
    offsetHeight: number;
    returnValue: string;
    action: string;
    elements: HTMLFormControlsCollection;
    form: HTMLFormElement | null;
    showModal(): void;
    close(returnValue?: string): void;
    showPopover(): void;
    hidePopover(): void;
    reset(): void;
    select(): void;
    click(): void;
  }
  interface Event { detail: any }
}
export {};
