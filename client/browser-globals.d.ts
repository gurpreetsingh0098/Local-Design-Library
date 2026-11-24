declare global {
  interface Window { htmx?: any }

  interface Document {
    querySelector<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    querySelectorAll<T extends HTMLElement = HTMLElement>(selectors: string): NodeListOf<T>;
    ariaNotify?(message: string, options?: { priority?: "high" | "normal" }): void;
  }
  interface Element {
    querySelector<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    querySelectorAll<T extends HTMLElement = HTMLElement>(selectors: string): NodeListOf<T>;
    closest<T extends HTMLElement = HTMLElement>(selectors: string): T | null;
    dataset: DOMStringMap;
    hidden: boolean;
    disabled: boolean;
    value: string;
    href: string;
    title: string;
    dateTime: string;
    open: boolean;
    naturalWidth: number;
    offsetWidth: number;
    offsetHeight: number;
    returnValue: string;
    action: string;
    elements: HTMLFormControlsCollection;
    form: HTMLFormElement | null;
    style: CSSStyleDeclaration;
    showModal(): void;
    close(returnValue?: string): void;
    showPopover(): void;
    hidePopover(): void;
    reset(): void;
    select(): void;
    click(): void;
    focus(options?: FocusOptions): void;
  }
  interface Event { detail: any }
}
export {};
