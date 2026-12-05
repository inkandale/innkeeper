import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { SetUpPlugins } from "./SetUpPlugins";
import { ResumeWizard, Welcome } from "./Welcome";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// The API names a plugin with no manifest title by its name.
const titled = <P extends { name: string }>(plugins: P[]) => plugins.map((p) => ({ title: p.name, ...p }));

let sent: { method: string; path: string; body: unknown }[];
let instances: unknown[];
let lumiverse: boolean;
beforeEach(() => {
  sent = [];
  instances = [];
  lumiverse = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      if (u.pathname === "/api/plugins")
        return json(titled([
          { name: "lumiverse", source: "official", builtin: false, version: "1", capabilities: ["push", "pull"], secrets: [] },
          { name: "card-codec", source: "builtin", builtin: true, version: "1", capabilities: ["codec"], secrets: [] },
        ].filter((p) => lumiverse || p.name !== "lumiverse")));
      if (req.method === "POST" && u.pathname === "/api/instances") {
        instances = [{ id: 9, plugin: "lumiverse", label: "Lumiverse", config: {}, secrets: [] }];
        return json(instances[0]);
      }
      if (u.pathname === "/api/instances/1/cards") return json([]);
      if (u.pathname === "/api/instances") return json(instances);
      if (u.pathname === "/api/instances/9/cards") return json({ title: "Bad Gateway", status: 502, detail: "connection refused" }, 502);
      const body = await req.json();
      sent.push({ method: req.method, path: u.pathname, body });
      return json({ theme: "", ...(body as object) });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderWizard(at = "/welcome/plugins") {
  const router = createMemoryRouter(
    [
      { path: "/welcome/*", element: <Welcome /> },
      { path: "/cards", element: <p>cards page</p> },
    ],
    { initialEntries: [at] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

test("the rail lists chosen plugins and Finish later ends the wizard", async () => {
  const user = userEvent.setup();
  renderWizard();
  const rail = screen.getByRole("navigation", { name: "Setup steps" });
  expect(await screen.findByRole("link", { name: "lumiverse" })).toHaveAttribute("href", "/welcome/setup/lumiverse");
  expect(rail).not.toHaveTextContent("card-codec");
  await user.click(screen.getByRole("button", { name: "Finish later" }));
  expect(await screen.findByText("cards page")).toBeInTheDocument();
  expect(sent).toEqual([{ method: "PATCH", path: "/api/settings", body: { onboarding_done: true } }]);
});

test("the last step, which has its own way out, drops Finish later from the rail", async () => {
  renderWizard("/welcome/done");
  expect(await screen.findByRole("link", { name: "lumiverse" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Finish later" })).not.toBeInTheDocument();
});

test("the rail ticks off plugins that are set up", async () => {
  instances = [{ id: 1, plugin: "lumiverse", label: "Lumiverse", config: {}, secrets: [] }];
  renderWizard();
  expect(await screen.findByRole("link", { name: "✓ lumiverse" })).toBeInTheDocument();
});

test("the rail flags a plugin that can't reach its app instead of ticking it off", async () => {
  const router = createMemoryRouter(
    [{ path: "/welcome", element: <Welcome />, children: [{ path: "setup/:plugin", element: <SetUpPlugins /> }] }],
    { initialEntries: ["/welcome/setup/lumiverse"] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("connection refused")).toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "! lumiverse" })).toBeInTheDocument();
});

test("the rail flags an app set up on an earlier visit that can't be reached", async () => {
  instances = [{ id: 9, plugin: "lumiverse", label: "Lumiverse", config: {}, secrets: [] }];
  renderWizard();
  expect(await screen.findByRole("link", { name: "! lumiverse" })).toBeInTheDocument();
});

function renderResume() {
  const router = createMemoryRouter(
    [
      { path: "/welcome", element: <ResumeWizard /> },
      { path: "/welcome/plugins", element: <p>plugins step</p> },
      { path: "/welcome/setup", element: <p>setup step</p> },
    ],
    { initialEntries: ["/welcome"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

test("the wizard resumes at setting up plugins once some are installed", async () => {
  renderResume();
  expect(await screen.findByText("setup step")).toBeInTheDocument();
});

test("the wizard starts at choosing plugins when none are installed", async () => {
  lumiverse = false;
  renderResume();
  expect(await screen.findByText("plugins step")).toBeInTheDocument();
});
