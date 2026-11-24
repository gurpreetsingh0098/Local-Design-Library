declare global {
  interface Window { htmx?: any }

  // Most gallery and inspector controls are authored in Nunjucks templates.
  // Their selectors are data-attribute based, so provide a typed HTMLElement
  // default for dynamic selectors while preserving tag-specific overloads.
  interface ParentNode {
    querySelector<E extends Element = HTMLElement>(selectors: string): E | null;
    querySelectorAll<E extends Element = HTMLElement>(selectors: string): NodeListOf<E>;
  }
  interface Element {
    closest<E extends Element = HTMLElement>(selectors: string): E | null;
    dataset: DOMStringMap;
    hidden: boolean;
    disabled: boolean;
    value: string;
    href: string;
    title: string;
    dateTime: string;
    content: string;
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
  interface Document {
    ariaNotify?(message: string, options?: { priority?: "high" | "normal" }): void;
  }
  interface Event { detail: any }
}
export {};
