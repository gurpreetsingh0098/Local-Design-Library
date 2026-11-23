import type { InspectorGeometry } from "./domain.ts";

declare global {
  interface FolioDomElement extends HTMLElement {
    open: boolean;
    value: string;
    href: string;
    disabled: boolean;
    dateTime: string;
    content: string;
    form: HTMLFormElement | null;
    checked: boolean;
    selected: boolean;
    showModal(): void;
    close(): void;
    focus(options?: FocusOptions): void;
  }

  interface Document {
    getElementById(elementId: string): FolioDomElement | null;
    querySelector<E extends HTMLElement = FolioDomElement>(selectors: string): E | null;
    querySelectorAll<E extends HTMLElement = FolioDomElement>(selectors: string): NodeListOf<E>;
    ariaNotify(text: string): void;
  }

  interface ParentNode {
    querySelector<E extends HTMLElement = FolioDomElement>(selectors: string): E | null;
    querySelectorAll<E extends HTMLElement = FolioDomElement>(selectors: string): NodeListOf<E>;
  }

  interface Window {
    FolioInspectorGeometry?: InspectorGeometry;
    htmx?: { ajax: (...args: any[]) => any; [key: string]: any };
  }
}

export {};
