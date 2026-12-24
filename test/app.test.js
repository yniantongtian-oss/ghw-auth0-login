const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const code = readFileSync(join(__dirname, "../app.js"), "utf8");
const html = readFileSync(join(__dirname, "../index.html"), "utf8");

function element() {
  return {
    style: {}, children: [], events: {},
    addEventListener(name, fn) { this.events[name] = fn; },
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; },
  };
}

async function openPage({ search = "", signedIn = false, sdk = true } = {}) {
  const nodes = Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(m => [m[1], element()]));
  const calls = [];
  const client = {
    isAuthenticated: async () => signedIn,
    getUser: async () => ({ name: "Ada", email: "ada@example.test" }),
    getIdTokenClaims: async () => ({ __raw: "omitted", name: "Ada" }),
    handleRedirectCallback: async () => calls.push("callback"),
    loginWithRedirect: async args => calls.push(args.authorizationParams.redirect_uri),
    logout: async args => calls.push(args.logoutParams.returnTo),
  };
  const window = {
    location: { origin: "https://example.test", pathname: "/demo/", search },
    history: { replaceState: (_state, _title, url) => calls.push(url) },
    auth0: sdk ? { createAuth0Client: async () => client } : undefined,
  };
  const document = { getElementById: id => nodes[id], createElement: element };
  await vm.runInNewContext(code, { window, document, URLSearchParams });
  return { nodes, calls };
}

test("login and logout preserve the deployed subdirectory", async () => {
  const { nodes, calls } = await openPage();
  assert.equal(nodes["logged-in"].style.display, "none");
  await nodes["login-btn"].events.click();
  await nodes["logout-btn"].events.click();
  assert.deepEqual(calls, ["https://example.test/demo/", "https://example.test/demo/"]);
});

test("redirect callback clears the URL and renders only decoded claims", async () => {
  const { nodes, calls } = await openPage({ search: "?code=test&state=test", signedIn: true });
  assert.deepEqual(calls, ["callback", "/demo/"]);
  assert.equal(nodes["logged-out"].style.display, "none");
  assert.equal(nodes.profile.children[1].textContent, "Ada");
  assert.deepEqual(JSON.parse(nodes.claims.textContent), { name: "Ada" });
});

test("missing SDK shows a visible error and hides the app", async () => {
  const { nodes } = await openPage({ sdk: false });
  assert.equal(nodes.error.style.display, "block");
  assert.equal(nodes.app.style.display, "none");
  assert.match(nodes["error-details"].textContent, /SDK failed to load/);
});
