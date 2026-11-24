import type { AppSessionData } from './session.js';

declare global {
  namespace CookieSessionInterfaces {
    interface CookieSessionObject extends AppSessionData {}
  }
}

export {};
