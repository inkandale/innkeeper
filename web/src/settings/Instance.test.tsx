import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toasts } from "../shell/Toasts";
import { Instance, InstanceForm } from "./Instance";
import type { Plugin } from "./Plugins";

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

// The API names a plugin with no manifest title by its name.
const titled = <P extends { name: string }>(plugins: P[]) => plugins.map((p) => ({ title: p.name, ...p }));

const now = new Date().toISOString();
const st = {
  name: "sillytavern", version: "0.1.0", capabilities: ["push", "pull"], secrets: ["password"],
  multiple_instances: true, status: "ready" as const,
  config: {
    type: "object", required: ["url"],
    properties: {
      url: { type: "string", title: "Server URL" },
      auth: { type: "string", title: "Login", enum: ["none", "basic"] },
    },
  },
};
// gated shows its password only once Login is basic.
const gated = {
  ...st,
  name: "gated",
  config: {
    ...st.config,
    "x-secrets": { password: { title: "Server password", description: "SillyTavern's login password.", "x-when": { auth: ["basic"] } } },
  },
};
const login = { name: "password-login", version: "0.1.0", capabilities: ["auth"], secrets: ["password_hash"], multiple_instances: true };
const ai = {
  name: "forge-ai", version: "0.1.0", capabilities: ["action", "records"], permissions: ["library.read"], secrets: [],
  records: { skills: { label: "Skills", schema: { type: "object", properties: { name: { type: "string" } } } } },
};
const broken = {
  id: 3, plugin: "sillytavern", label: "home", name: "home", config: { url: "http://st", auth: "none" }, secrets: ["password"],
  broken_error: "connection refused", disabled: false, status: "broken" as const, broken_at: now, created_at: now, updated_at: now,
  sync_library: 1, enrich_on_change: false, enrich_on_change_since: now,
};
const owned = { ...broken, id: 4, plugin: "password-login", label: "pw", name: "pw", config: {}, secrets: [], owner_subject: "me" };
const forge = { ...broken, id: 5, plugin: "forge-ai", label: "ai", name: "ai", config: {}, secrets: [], broken_error: undefined, grants: [] };
const judge = { name: "judge", version: "0.1.0", capabilities: ["enrich"], secrets: [], multiple_instances: true, status: "ready" as const };
const judgeInst = { ...forge, id: 7, plugin: "judge", label: "judge", name: "judge", enrich_on_change: false };
const conf = {
  name: "conf", version: "0.1.0", capabilities: ["settings"], secrets: ["api_key"],
  multiple_instances: false, status: "ready" as const,
  settings_actions: { test: "Test connection" },
  config: {
    type: "object",
    properties: {
      url: { type: "string", title: "URL" },
      prompts: { type: "object", title: "Prompts", properties: { greet: { type: "string", title: "Greet", contentMediaType: "text/plain" } } },
    },
  },
};
const required = {
  name: "required", version: "0.1.0", capabilities: [], secrets: [],
  config: {
    type: "object", required: ["url"],
    properties: {
      url: { type: "string", title: "URL" },
      prompts: { type: "object", title: "Prompts", required: ["greet"], properties: { greet: { type: "string", title: "Greet" } } },
    },
  },
};
const confInst = { ...broken, id: 6, plugin: "conf", label: "c", name: "c", config: { url: "http://x" }, secrets: ["api_key"], broken_error: undefined, status: "ready" as const };

let sent: { method: string; path: string; body: unknown }[];
let instances: unknown[];
let libraries: unknown[];
// Set to hold the conf plugin's defaults until it resolves.
let defaultsHeld: Promise<void> | undefined;
let defaultsFetches: number;
beforeEach(() => {
  sent = [];
  instances = [];
  libraries = [{ id: 1, name: "Library", cards: 3, lorebooks: 0, created_at: now }];
  defaultsHeld = undefined;
  defaultsFetches = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      if (u.pathname === "/api/plugins") return json(titled([login, st, ai, conf, required, gated, judge]));
      if (req.method === "GET" && u.pathname === "/api/instances") return json(instances);
      if (req.method === "GET" && u.pathname === "/api/libraries") return json(libraries);
      if (req.method === "GET" && u.pathname === "/api/instances/3") return json(broken);
      if (req.method === "GET" && u.pathname === "/api/instances/4") return json(owned);
      if (req.method === "PATCH" && u.pathname === "/api/instances/4") {
        const body = await req.json();
        sent.push({ method: req.method, path: u.pathname, body });
        return json({ ...owned, ...(body as object) });
      }
      if (u.pathname === "/api/instances/7") {
        if (req.method === "PATCH") sent.push({ method: req.method, path: u.pathname, body: await req.json() });
        return json(judgeInst);
      }
      if (req.method === "GET" && u.pathname === "/api/instances/8") return json({ ...judgeInst, id: 8, enrich_on_change: true });
      if (req.method === "GET" && u.pathname === "/api/instances/5") return json(forge);
      if (req.method === "GET" && u.pathname === "/api/instances/5/records/skills") return json([{ id: "noir", name: "noir" }]);
      if (u.pathname === "/api/instances/3/check") {
        sent.push({ method: req.method, path: u.pathname, body: null });
        return json({ ok: false, error: "login refused" });
      }
      if (req.method === "GET" && u.pathname === "/api/instances/6") return json(confInst);
      if (u.pathname === "/api/plugins/conf/settings/defaults") {
        defaultsFetches++;
        await defaultsHeld;
        return json({ defaults: { "/prompts/greet": "Hello" }, updated: [] });
      }
      if (u.pathname.endsWith("/settings/defaults")) return json({ defaults: {}, updated: [] });
      if (u.pathname === "/api/plugins/conf/settings/run") {
        const body = await req.json();
        sent.push({ method: req.method, path: u.pathname, body });
        return json({ ok: false, message: "The key was refused.", checks: [{ name: "chat", ok: false, latency_ms: 12 }] });
      }
      const body = await req.json();
      sent.push({ method: req.method, path: u.pathname, body });
      return json({ ...broken, ...(body as object), id: 9 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(entry: string) {
  const router = createMemoryRouter(
    [
      { path: "/settings/plugins", element: <p>list</p> },
      { path: "/settings/plugins/:plugin/new", element: <Instance /> },
      { path: "/settings/instances/:id", element: <Instance /> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  return router;
}

test("creates an instance from the schema form and opens its page", async () => {
  const user = userEvent.setup();
  const router = renderAt("/settings/plugins/sillytavern/new");
  await user.type(await screen.findByLabelText("Name"), "home");
  await user.type(screen.getByLabelText("Server URL"), "http://st");
  await user.selectOptions(screen.getByLabelText("Login"), "basic");
  expect(screen.getByText("Not set.")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Password"), "pw");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/settings/instances/9"));
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/api/instances",
      body: { plugin: "sillytavern", name: "home", config: { url: "http://st", auth: "basic" }, secrets: { password: "pw" } },
    },
  ]);
});

test("a secret with x-when shows, titled and described, only once its condition holds", async () => {
  const user = userEvent.setup();
  renderAt("/settings/plugins/gated/new");
  await screen.findByLabelText("Server URL");
  expect(screen.queryByLabelText("Server password")).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Login"), "basic");
  expect(screen.getByLabelText("Server password")).toBeInTheDocument();
  expect(screen.getByText("SillyTavern's login password.")).toBeInTheDocument();
});

test("a singleton's form has no Name", async () => {
  renderAt("/settings/plugins/forge-ai/new");
  await screen.findByRole("button", { name: "Save" });
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
});

test("a second instance may go unnamed, and says it's numbered", async () => {
  instances = [{ ...broken, id: 1, name: undefined, label: "sillytavern" }];
  renderAt("/settings/plugins/sillytavern/new");
  const name = await screen.findByLabelText("Name");
  expect(await screen.findByText("Left blank, it's numbered: sillytavern 2, sillytavern 3, and so on.")).toBeInTheDocument();
  expect(name).not.toBeRequired();
});

test("a plugin's first instance may go unnamed", async () => {
  const user = userEvent.setup();
  renderAt("/settings/plugins/sillytavern/new");
  expect(await screen.findByLabelText("Name")).not.toBeRequired();
  await user.type(screen.getByLabelText("Server URL"), "http://st");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ plugin: "sillytavern", config: { url: "http://st" } });
});

test("edits a broken instance and sends only what changed", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/3");
  expect(await screen.findByText(/connection refused/)).toBeInTheDocument();
  expect(screen.getByText("Set. Type to replace it.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove password" }));
  const name = screen.getByLabelText("Name");
  await user.clear(name);
  await user.type(name, "home2");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({
    method: "PATCH",
    path: "/api/instances/3",
    body: { name: "home2", secrets: { password: null } },
  });
});

test("a target app picks the library it syncs with", async () => {
  libraries = [...libraries, { id: 2, name: "Chub archive", cards: 9, lorebooks: 0, created_at: now }];
  const user = userEvent.setup();
  renderAt("/settings/instances/3");
  const picker = await screen.findByRole("combobox", { name: "Syncs with" });
  expect(picker).toHaveDisplayValue("Library");
  await user.selectOptions(picker, "Chub archive");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({ method: "PATCH", path: "/api/instances/3", body: { name: "home", sync_library: 2 } });
});

test("with one library there's no sync library to pick", async () => {
  renderAt("/settings/instances/3");
  expect(await screen.findByText(/connection refused/)).toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Syncs with" })).not.toBeInTheDocument();
});

test("checks an instance and shows why it doesn't work", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/3");
  await user.click(await screen.findByRole("button", { name: "Check" }));
  expect(await screen.findByText("Doesn't work: login refused")).toBeInTheDocument();
  expect(sent).toEqual([{ method: "POST", path: "/api/instances/3/check", body: null }]);
});

test("a login provider edits its owner and warns about sessions", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/4");
  expect(await screen.findByText(/ends every login through this provider/)).toBeInTheDocument();
  const owner = screen.getByLabelText("Owner subject");
  expect(owner).toHaveValue("me");
  await user.clear(owner);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ name: "pw", owner_subject: "" });
});

test("an owner saved with trailing spaces leaves the form clean", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/4");
  const owner = await screen.findByLabelText("Owner subject");
  await user.type(owner, "2 ");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ name: "pw", owner_subject: "me2" });
  await vi.waitFor(() => expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument());
});

test("a config edited back to its old value isn't sent", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/3");
  const url = await screen.findByLabelText("Server URL");
  await user.clear(url);
  await user.type(url, "http://st");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ name: "home" });
});

test("InstanceForm calls onSaved instead of going to Settings", async () => {
  const user = userEvent.setup();
  const onSaved = vi.fn();
  const router = createMemoryRouter(
    [{ path: "/", element: <InstanceForm plugin={{ ...st, title: "SillyTavern", source: "official", builtin: false } satisfies Plugin} onSaved={onSaved} cancelTo="/welcome" /> }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/welcome");
  await user.type(screen.getByLabelText("Name"), "home");
  await user.type(screen.getByLabelText("Server URL"), "http://st");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 9 })));
  expect(router.state.location.pathname).toBe("/");
});

test("saving an instance stays on its page and clears the unsaved bar", async () => {
  const user = userEvent.setup();
  const router = renderAt("/settings/instances/3");
  const url = await screen.findByLabelText("Server URL");
  expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  await user.clear(url);
  await user.type(url, "http://other");
  expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/^Saved /)).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/settings/instances/3");
  expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Server URL")).toHaveValue("http://other");
});

test("discard puts back the saved values", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/3");
  const url = await screen.findByLabelText("Server URL");
  await user.clear(url);
  await user.type(url, "http://other");
  await user.click(screen.getByRole("button", { name: "Remove password" }));
  await user.click(screen.getByRole("button", { name: "Discard" }));
  expect(url).toHaveValue("http://st");
  expect(screen.getByText("Set. Type to replace it.")).toBeInTheDocument();
  expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Cancel" })).toBeInTheDocument();
  expect(sent).toEqual([]);
});

test("leaving with unsaved edits asks first", async () => {
  const user = userEvent.setup();
  const router = renderAt("/settings/instances/3");
  await user.type(await screen.findByLabelText("Name"), "x");
  await act(() => router.navigate("/settings/plugins"));
  await user.click(await screen.findByRole("button", { name: "Stay" }));
  expect(router.state.location.pathname).toBe("/settings/instances/3");
  await act(() => router.navigate("/settings/plugins"));
  await user.click(await screen.findByRole("button", { name: "Leave" }));
  expect(router.state.location.pathname).toBe("/settings/plugins");
});

test("an action plugin's instance turns on Library access", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/5");
  const access = await screen.findByLabelText("Library access");
  expect(access).not.toBeChecked();
  await user.click(access);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ grants: ["library.read"] });
});

test("turning off the last permission sends an empty grants list", async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter(
    [{ path: "/", element: <InstanceForm plugin={{ ...ai, title: "ai", source: "official", builtin: false, multiple_instances: false, status: "ready" } satisfies Plugin} instance={{ ...forge, grants: ["library.read"] }} /> }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  const access = await screen.findByLabelText("Library access");
  expect(access).toBeChecked();
  await user.click(access);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ grants: [] });
});

test("a new instance starts with every permission ticked", async () => {
  const user = userEvent.setup();
  const assistant = { ...ai, capabilities: ["action", "records", "ui"], permissions: ["panel", "library.read", "cards.edit"], ui_title: "AI Assistant" };
  const router = createMemoryRouter(
    [{ path: "/", element: <InstanceForm plugin={{ ...assistant, title: "Forge", source: "official", builtin: false, multiple_instances: false, status: "ready" } satisfies Plugin} onSaved={() => {}} /> }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  expect(await screen.findByLabelText("Show AI Assistant")).toBeChecked();
  await user.click(screen.getByLabelText("Library access"));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toMatchObject({ grants: ["panel", "cards.edit"] });
});

test("a ui plugin's Show switch comes first, named for its panel", async () => {
  const user = userEvent.setup();
  const assistant = { ...ai, capabilities: ["action", "records", "ui"], permissions: ["panel", "library.read", "cards.edit"], ui_title: "AI Assistant" };
  const router = createMemoryRouter(
    [{ path: "/", element: <InstanceForm plugin={{ ...assistant, title: "Forge", source: "official", builtin: false, multiple_instances: false, status: "ready" } satisfies Plugin} instance={forge} /> }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  const show = await screen.findByLabelText("Show AI Assistant");
  expect(show.compareDocumentPosition(screen.getByLabelText("Library access")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(show);
  await user.click(screen.getByLabelText("Offer edits to the open card"));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ grants: ["panel", "cards.edit"] });
});

test("an enrich plugin's instance turns on Update cards as they change", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/7");
  const box = await screen.findByLabelText("Update cards as they change");
  expect(box).not.toBeChecked();
  await user.click(box);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ name: "judge", enrich_on_change: true });
});

test("an untouched enrich instance sends no enrich_on_change", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/7");
  await user.type(await screen.findByLabelText("Name"), "x");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body).toEqual({ name: "judgex" });
});

test("an enrich instance that is on renders checked", async () => {
  renderAt("/settings/instances/8");
  expect(await screen.findByLabelText("Update cards as they change")).toBeChecked();
});

test("other plugins have no Update cards as they change setting", async () => {
  renderAt("/settings/instances/3");
  expect(await screen.findByLabelText("Name")).toBeInTheDocument();
  expect(screen.queryByLabelText("Update cards as they change")).toBeNull();
});

test("other plugins have no Library access setting", async () => {
  renderAt("/settings/instances/3");
  expect(await screen.findByLabelText("Name")).toBeInTheDocument();
  expect(screen.queryByLabelText("Library access")).toBeNull();
});

test("a saved instance of a records plugin lists each record type", async () => {
  renderAt("/settings/instances/5");
  expect(await screen.findByRole("heading", { name: "Skills" })).toBeInTheDocument();
  expect(await screen.findByText("noir")).toBeInTheDocument();
});

test("a new instance shows no records until it's saved", async () => {
  renderAt("/settings/plugins/forge-ai/new");
  await screen.findByRole("button", { name: "Save" });
  expect(screen.queryByRole("heading", { name: "Skills" })).not.toBeInTheDocument();
});

test("an object in the config gets its own tab, and the default shows there", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/6");
  expect(await screen.findByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByLabelText("URL")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Prompts" }));
  expect(screen.getByLabelText("Greet")).toHaveValue("Hello");
  expect(screen.getByLabelText("URL")).not.toBeVisible();
});

test("arrow keys move between the instance form's tabs", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/6");
  await user.click(await screen.findByRole("tab", { name: "General" }));
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Prompts" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tab", { name: "Prompts" })).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
});

test("saving an override sends the default it replaced", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/6");
  await user.click(await screen.findByRole("tab", { name: "Prompts" }));
  await user.type(screen.getByLabelText("Greet"), "!");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(sent.some((s) => s.method === "PATCH")).toBe(true));
  const patch = sent.find((s) => s.method === "PATCH");
  expect(patch?.body).toMatchObject({
    config: { url: "http://x", prompts: { greet: "Hello!" } },
    default_bases: { "/prompts/greet": "Hello" },
  });
});

test("a settings button runs against the draft and shows each check", async () => {
  const user = userEvent.setup();
  renderAt("/settings/instances/6");
  await user.type(await screen.findByLabelText("API key"), "nope");
  await user.click(screen.getByRole("button", { name: "Test connection" }));
  expect((await screen.findByText("The key was refused.")).closest('[role="status"]')).toHaveTextContent("12 ms");
  expect(screen.getByText(/chat/)).toHaveTextContent("12 ms");
  expect(screen.queryByText(/nope/)).not.toBeInTheDocument();
  const run = sent.find((s) => s.path === "/api/plugins/conf/settings/run");
  expect(run?.body).toEqual({ action: "test", instance: 6, config: { url: "http://x" }, secrets: { api_key: "nope" } });
});

test("a required field on a hidden tab opens that tab on save", async () => {
  const user = userEvent.setup();
  renderAt("/settings/plugins/required/new");
  await screen.findByRole("button", { name: "Save" });
  await user.type(screen.getByLabelText("URL"), "http://x");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("tab", { name: "Prompts" })).toHaveAttribute("aria-selected", "true");
  expect(sent).toEqual([]);
});

test("with invalid fields on two tabs, save opens the first", async () => {
  const user = userEvent.setup();
  renderAt("/settings/plugins/required/new");
  await screen.findByRole("button", { name: "Save" });
  await user.click(screen.getByRole("tab", { name: "Prompts" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
});

test("save waits for the defaults, so the bases are never skipped", async () => {
  let release!: () => void;
  defaultsHeld = new Promise((r) => (release = r));
  renderAt("/settings/instances/6");
  expect(await screen.findByRole("button", { name: "Save" })).toBeDisabled();
  release();
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
});

test("saving refetches the defaults, so a saved override's update mark is current", async () => {
  const user = userEvent.setup();
  const onSaved = vi.fn();
  const router = createMemoryRouter(
    [{ path: "/", element: <InstanceForm plugin={{ ...conf, title: "conf", source: "official", builtin: false } satisfies Plugin} instance={{ ...confInst, grants: [], enrich_on_change: false, enrich_on_change_since: now }} onSaved={onSaved} /> }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toasts>
        <RouterProvider router={router} />
      </Toasts>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
  expect(defaultsFetches).toBe(1);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
  await vi.waitFor(() => expect(defaultsFetches).toBe(2));
});
