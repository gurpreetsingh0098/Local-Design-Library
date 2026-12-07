import type { NextFunction, Request, Response } from 'express';
import {
  consumeSessionFlashes,
  createCsrfToken,
  isValidCsrfToken,
  pushSessionFlash,
} from '../../security/session.ts';
import type { AppSessionData, SessionFlashMessage } from '../../../types/session.ts';

export function sessionData(req: Request): AppSessionData {
  const session = req.session;
  if (session) return session;
  req.session = {};
  return req.session ?? {};
}

export function setFlash(req: Request, message: string, category = 'success'): void {
  pushSessionFlash(sessionData(req), message, category);
}

export function takeFlashes(req: Request): SessionFlashMessage[] {
  return consumeSessionFlashes(sessionData(req));
}

export function csrfToken(req: Request): string {
  return createCsrfToken(sessionData(req));
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!isValidCsrfToken(sessionData(req).csrf, req.body?._csrf)) {
    res.status(400).send('The page expired. Go back and try again.');
    return;
  }
  next();
}
