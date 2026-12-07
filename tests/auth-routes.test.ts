import assert from 'node:assert/strict';
import { test } from 'node:test';
import cookieSession from 'cookie-session';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Request, Response, Router } from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface LoginViewContext {
  csrf_token: string;
  error: string;
}

interface AuthRouteDependencies {
  authRequired: boolean;
  authPassword: string | undefined;
  renderLogin: (req: Request, res: Response, context: LoginViewContext) => void;
}

interface AuthRoutesModule {
  createAuthRouter(dependencies: AuthRouteDependencies): Router;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const authRoutesUrl = pathToFileURL(path.join(root, 'src/http/routes/auth.ts')).href;
const { createAuthRouter } = await import(authRoutesUrl) as AuthRoutesModule;

interface RunningAuthServer {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startAuthServer(authRequired = true): Promise<RunningAuthServer> {
  const app = express();
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.use(cookieSession({
    name: 'folio_auth_test',
    keys: ['test-only-signing-secret-that-is-long-enough'],
    maxAge: 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
  }));
  app.use((req, res, next) => {
    if (!authRequired || req.path === '/login' || req.path.startsWith('/static/')) return next();
    if (req.session?.authenticated) return next();
    if (req.method === 'GET' || req.method === 'HEAD') return res.redirect('/login');
    return res.status(401).send('Sign in to use the library.');
  });
  app.use(createAuthRouter({
    authRequired,
    authPassword: 'test-auth-password',
    renderLogin: (_req, res, context) => res.json(context),
  }));
  app.get('/protected', (_req, res) => res.type('text').send('protected'));

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;

  return {
    baseUrl: 'http://127.0.0.1:' + address.port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

function cookieFrom(response: globalThis.Response, fallback = ''): string {
  const cookies = response.headers.getSetCookie().map((value) => value.split(';', 1)[0]);
  return cookies.length ? cookies.join('; ') : fallback;
}

async function postForm(
  baseUrl: string,
  route: string,
  values: Record<string, string>,
  cookie = '',
): Promise<globalThis.Response> {
  return fetch(baseUrl + route, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(values),
  });
}

test('login checks CSRF before comparing a submitted password', async (t) => {
  const server = await startAuthServer();
  t.after(server.close);

  const loginPage = await fetch(server.baseUrl + '/login', { redirect: 'manual' });
  assert.equal(loginPage.status, 200);
  const cookie = cookieFrom(loginPage);
  assert.ok(cookie.startsWith('folio_auth_test='));
  const page = await loginPage.json() as LoginViewContext;
  assert.match(page.csrf_token, /^[a-f0-9]{64}$/);
  assert.equal(page.error, '');

  const missingCsrf = await postForm(server.baseUrl, '/login', { password: 'test-auth-password' }, cookie);
  assert.equal(missingCsrf.status, 400);
  assert.equal(await missingCsrf.text(), 'The page expired. Go back and try again.');

  const invalidCsrf = await postForm(
    server.baseUrl,
    '/login',
    { _csrf: 'not-a-valid-token', password: 'test-auth-password' },
    cookie,
  );
  assert.equal(invalidCsrf.status, 400);
  assert.equal(await invalidCsrf.text(), 'The page expired. Go back and try again.');

  const invalidPassword = await postForm(
    server.baseUrl,
    '/login',
    { _csrf: page.csrf_token, password: 'wrong-password' },
    cookie,
  );
  assert.equal(invalidPassword.status, 401);
  const errorPage = await invalidPassword.json() as LoginViewContext;
  assert.equal(errorPage.error, 'That password did not match.');
  assert.equal(errorPage.csrf_token, page.csrf_token);
});

test('valid login establishes an authenticated session and logout revokes it', async (t) => {
  const server = await startAuthServer();
  t.after(server.close);

  const loginPage = await fetch(server.baseUrl + '/login');
  const initialCookie = cookieFrom(loginPage);
  const page = await loginPage.json() as LoginViewContext;
  const login = await postForm(
    server.baseUrl,
    '/login',
    { _csrf: page.csrf_token, password: 'test-auth-password' },
    initialCookie,
  );
  assert.equal(login.status, 302);
  assert.equal(login.headers.get('location'), '/');
  const authenticatedCookie = cookieFrom(login, initialCookie);

  const protectedPage = await fetch(server.baseUrl + '/protected', {
    headers: { cookie: authenticatedCookie },
    redirect: 'manual',
  });
  assert.equal(protectedPage.status, 200);
  assert.equal(await protectedPage.text(), 'protected');

  const logoutPage = await fetch(server.baseUrl + '/login', {
    headers: { cookie: authenticatedCookie },
  });
  const logoutPageContext = await logoutPage.json() as LoginViewContext;
  const logout = await postForm(
    server.baseUrl,
    '/logout',
    { _csrf: logoutPageContext.csrf_token },
    cookieFrom(logoutPage, authenticatedCookie),
  );
  assert.equal(logout.status, 302);
  assert.equal(logout.headers.get('location'), '/login');

  const revokedPage = await fetch(server.baseUrl + '/protected', {
    headers: { cookie: cookieFrom(logout, authenticatedCookie) },
    redirect: 'manual',
  });
  assert.equal(revokedPage.status, 302);
  assert.equal(revokedPage.headers.get('location'), '/login');
});

test('login redirects to the home page when authentication is disabled', async (t) => {
  const server = await startAuthServer(false);
  t.after(server.close);

  const response = await fetch(server.baseUrl + '/login', { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/');
});
