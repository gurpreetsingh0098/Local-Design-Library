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
    click(): void;
    select(): void;
    reset(): void;
    action: string;
    returnValue: string;
    elements: HTMLFormControlsCollection;
    naturalWidth: number;
    focus(options?: FocusOptions): void;
    matches(selectors: string): boolean;
  }

  interface Document {
    getElementById(elementId: string): FolioDomElement | null;
    querySelector<E extends HTMLElement = FolioDomElement>(selectors: string): E | null;
    querySelectorAll<E extends HTMLElement = FolioDomElement>(selectors: string): NodeListOf<E>;
    ariaNotify(text: string, options?: { priority?: 'normal' | 'high' }): void;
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
