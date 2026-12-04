import express from "express";
import nunjucks from "nunjucks";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(projectDirectory, "../../..");
const csrfToken = "folio-poc-only-csrf-token";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.urlencoded({ extended: false, limit: "16kb" }));
  app.use("/assets", express.static(resolve(projectDirectory, "dist/assets"), { fallthrough: false }));
  app.use("/folio-static", express.static(resolve(repositoryRoot, "static")));

  nunjucks.configure(resolve(projectDirectory, "views"), {
    autoescape: true,
    express: app,
    noCache: true,
  });
  app.set("view engine", "njk");

  app.get("/health", (_request, response) => response.status(200).json({ ok: true }));
  app.get("/", (_request, response) => {
    response.set("Cache-Control", "no-store");
    response.render("index.njk", { csrfToken });
  });
  app.get("/fragments/controls", (_request, response) => response.render("htmx-fragment.njk"));
  app.post("/poc/form-submit", (request, response) => {
    if (request.body?._csrf !== csrfToken) {
      return response.status(403).send('<p id="form-error">Invalid POC token.</p>');
    }

    const displayName = typeof request.body?.displayName === "string"
      ? request.body.displayName.trim()
      : "";

    if (displayName.length < 2) {
      return response.status(422).send('<p id="form-error">Display name is required.</p>');
    }

    return response.render("form-result.njk", { displayName });
  });

  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.WA_POC_PORT || 4175);
  const host = "127.0.0.1";
  const server = createApp().listen(port, host, () => {
    process.stdout.write("Web Awesome POC listening on http://" + host + ":" + port + "\n");
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
