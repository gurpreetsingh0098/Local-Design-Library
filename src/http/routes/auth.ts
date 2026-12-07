import * as crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { csrfToken, requireCsrf } from '../middleware/session.ts';

export interface LoginViewContext {
  csrf_token: string;
  error: string;
}

export interface AuthRouteDependencies {
  authRequired: boolean;
  authPassword: string | undefined;
  renderLogin: (req: Request, res: Response, context: LoginViewContext) => void;
}

export function createAuthRouter(dependencies: AuthRouteDependencies): Router {
  const router = express.Router();
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });

  router.get('/login', (req, res) => {
    if (!dependencies.authRequired) return res.redirect('/');
    dependencies.renderLogin(req, res, { csrf_token: csrfToken(req), error: '' });
  });

  router.post('/login', authLimiter, requireCsrf, (req, res) => {
    const expected = Buffer.from(dependencies.authPassword || '');
    const submitted = Buffer.from(String(req.body.password || ''));
    const valid = expected.length > 0 &&
      expected.length === submitted.length &&
      crypto.timingSafeEqual(expected, submitted);

    if (!valid) {
      res.status(401);
      return dependencies.renderLogin(req, res, {
        csrf_token: csrfToken(req),
        error: 'That password did not match.',
      });
    }

    req.session = { authenticated: true, csrf: crypto.randomBytes(32).toString('hex') };
    res.redirect('/');
  });

  router.post('/logout', requireCsrf, (_req, res) => {
    res.clearCookie('ldl_session');
    res.redirect('/login');
  });

  return router;
}
