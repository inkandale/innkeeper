import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toasts } from "../shell/Toasts";
import { Cards } from "./Cards";

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

const results = {
  total: 49,
  hits: [
    {
      id: 7,
      slug: "brakka",
      revision_id: 1,
      fields: { name: "Brakka", description: "A grumpy dwarf.", avatar: "ab".repeat(32) },
      tags: ["fantasy", "dwarf", "smith", "grumpy"],
      lorebooks: [3],
      targets: [{ instance: 2, is: "ahead" }],
    },
    { id: 8, slug: "carrow", revision_id: 1, fields: { name: "Carrow" } },
    { id: 9, slug: "dellin", revision_id: 1, fields: { name: "Dellin" } },
  ],
  facets: {
    tags: [
      { name: "fantasy", cards: 1234 },
      { name: "pirate", cards: 9 },
    ],
    targets: [{ instance: 2, is: "ahead", cards: 1 }],
  },
};

let keys: unknown;
let searches: { semantic?: boolean; fields?: string[] }[];
let posts: { path: string; body: unknown }[];
let previews: unknown[];
let family: unknown;
let puts: { path: string; body: unknown }[];
let gets: string[];
let judgeMax: number | undefined;
let vectorInstance: number | null;
let vectorsAvailable: boolean;
let settingsGate: Promise<void> | undefined;
let resultsGate: Promise<void> | undefined;
let libraryIds: number[];
let emptyResults: boolean;
let lorebookHits: unknown[];
beforeEach(() => {
  emptyResults = false;
  lorebookHits = [];
  libraryIds = [1, 2, 3];
  localStorage.clear();
  keys = { scorers: [], instances: [], browse: [] };
  judgeMax = undefined;
  vectorInstance = null;
  vectorsAvailable = true;
  settingsGate = undefined;
  resultsGate = undefined;
  searches = [];
  posts = [];
  previews = [];
  family = undefined;
  puts = [];
  gets = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const path = new URL(req.url).pathname;
      if (path === "/api/libraries") return new Response(JSON.stringify(libraryIds.map((id) => ({ id, name: `Library ${id}`, cards: 0, lorebooks: 0, created_at: "2026-10-01T00:00:00Z" }))), { headers: { "Content-Type": "application/json" } });
      if (path === "/api/saved-searches" && req.method === "POST") {
        posts.push({ path, body: await req.json() });
        return json({ id: 7, name: "Elves", filter: { tag: "elf" }, sort: "name", created_at: "" });
      }
      if (path === "/api/saved-searches/7" && req.method === "PATCH") {
        posts.push({ path, body: await req.json() });
        return json({ id: 7, name: "Junk", filter: { tag: "junk" }, sort: "", created_at: "" });
      }
      if (path === "/api/saved-searches/9") return new Promise<Response>(() => {});
      if (path === "/api/saved-searches/8") return new Response(JSON.stringify({ title: "Not Found", status: 404 }), { status: 404, headers: { "Content-Type": "application/problem+json" } });
      if (path === "/api/saved-searches/7") return json({ id: 7, name: "Junk", filter: { tag: "junk" }, sort: "", created_at: "" });
      if (req.method === "PUT") {
        puts.push({ path, body: await req.json() });
        return new Response(null, { status: 204 });
      }
      if (path === "/api/lorebooks/search") {
        searches.push(await req.json());
        return json({ hits: lorebookHits, total: lorebookHits.length });
      }
      if (path === "/api/cards/search") {
        const body = await req.json();
        searches.push(body);
        if (!body.facets_only) await resultsGate;
        if (emptyResults && !body.facets_only) return json({ hits: [], total: 0 });
        const problems = body.facets_only && body.facets?.find((f: string) => f.endsWith(":problems"))?.slice("enrichment:".length);
        const language = body.facets_only && body.facets?.find((f: string) => f.endsWith(":language"))?.slice("enrichment:".length);
        if (problems || language)
          return json({ hits: [], total: 4, facets: { enrichments: {
            ...(problems && { [problems]: [{ value: "markup", cards: 3 }, { value: "oversized", cards: 1 }] }),
            ...(language && { [language]: [{ value: "English", cards: 4 }] }),
          } } });
        if (body.facets_only && body.facets?.[0]?.startsWith("states"))
          return json({ hits: [], total: 1, facets: { states: [{ is: "ahead", cards: 1 }] } });
        if (body.facets_only && body.facets?.includes("targets"))
          return json({ hits: [], total: 1, facets: { targets: [{ instance: 2, is: "ahead", cards: 1 }] } });
        if (body.include?.includes("score")) {
          const scores: Record<number, unknown> = { 7: { instance: 5, key: "quality", value: 78, stale: false }, 8: { instance: 5, key: "quality", value: 40, stale: true } };
          return json({ ...results, hits: results.hits.map((h) => ({ ...h, score: scores[h.id] })) });
        }
        return json(family ? { ...results, hits: [{ ...results.hits[0]!, family }, ...results.hits.slice(1)] } : results);
      }
      if (path === "/api/pushes/preview") {
        previews.push(await req.json());
        return json({ total: 1, new: 0, ahead: 1, in_sync: 0, cant_check: 0, drifted: 0, confirm: "q1" });
      }
      if (path === "/api/cards/move/preview" || path === "/api/cards/move") {
        posts.push({ path, body: await req.json() });
        return json({ moved: [7, 8, 9, 10], archived: 2, variant_links_cleared: [8, 9], collection_memberships_dropped: 3, from_libraries: [1], bound_instances: [2] });
      }
      if (path === "/api/imports") {
        posts.push({ path, body: await req.json() });
        return json({ id: 11, kind: "import", status: "queued" });
      }
      if (path === "/api/bulk" || path === "/api/pushes" || path === "/api/enrichments/runs" || path === "/api/cards/purge") {
        posts.push({ path, body: await req.json() });
        return json({ id: 5, kind: "bulk", status: "waiting" });
      }
      if (path === "/api/instances")
        return json([
          { id: 2, label: "Lumiverse", name: "Lumiverse", plugin: "lumiverse" },
          { id: 3, label: "Cards folder", name: "Cards folder", plugin: "folder" },
          { id: 6, label: "url-import", name: "url-import", plugin: "url-import" },
          { id: 5, label: "Judge", name: "Judge", plugin: "judge" },
        ]);
      if (path === "/api/plugins")
        return json([
          { name: "lumiverse", capabilities: ["push", "pull"] },
          { name: "folder", capabilities: ["import"] },
          { name: "url-import", capabilities: ["import"], inputs: ["url"] },
          { name: "judge", capabilities: ["enrich"], enrich_max_cards: judgeMax },
        ]);
      if (path === "/api/collections") gets.push(path + new URL(req.url).search);
      if (path === "/api/collections") return json([{ id: 4, name: "Elves", cards: 0 }]);
      if (path === "/api/enrichments/keys") return json(keys);
      if (path === "/api/settings") await settingsGate;
      if (path === "/api/settings") return json({ theme: "", onboarding_done: true, vector_instance: vectorInstance, vectors_available: vectorsAvailable });
      return json([]);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderCards(entry: string) {
  const router = createMemoryRouter([{ path: "/cards", element: <Toasts><Cards /></Toasts> }], { initialEntries: [entry] });
  const { container, unmount } = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, container, unmount };
}

test("an empty library points to importing and the setup wizard", async () => {
  emptyResults = true;
  renderCards("/cards");
  expect(await screen.findByText("No cards in this library yet.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Run the setup wizard" })).toHaveAttribute("href", "/welcome");
});

test("a search that matches nothing offers to clear its filters, not the setup wizard", async () => {
  emptyResults = true;
  const { router } = renderCards("/cards?q=brakka&f=tag:elf&shared=1&archived=1&view=list");
  expect(await screen.findByText("Nothing matches.")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Run the setup wizard" })).not.toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Clear filters" }));
  expect(router.state.location.search).toBe("?view=list&library=1");
});

test("an empty archive is not an empty library", async () => {
  emptyResults = true;
  renderCards("/cards?archived=1");
  expect(await screen.findByText("Nothing matches.")).toBeInTheDocument();
  expect(screen.queryByText("No cards in this library yet.")).not.toBeInTheDocument();
});

test("the URL becomes the search, and hits become tiles", async () => {
  const { container } = renderCards("/cards?f=tag:fantasy&page=2");
  expect(await screen.findByText("Brakka")).toBeInTheDocument();
  expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ tag: "fantasy" }] }, page: { size: 48, number: 2 } }));
  expect(screen.getByText("+1")).toBeInTheDocument();
  expect(screen.getByTitle("Lumiverse: not pushed")).toBeInTheDocument();
  expect(screen.getByText("49 cards, variants grouped")).toBeInTheDocument();
  expect(container.querySelector("img")).toHaveAttribute("src", `/api/blobs/${"ab".repeat(32)}?w=320`);
});

test("a facet click filters and shift-click excludes", async () => {
  const { router } = renderCards("/cards?page=3");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /^pirate/ }));
  expect(router.state.location.search).toBe("?f=tag%3Apirate&library=1");
  await user.keyboard("{Shift>}");
  await user.click(screen.getByRole("button", { name: /^fantasy/ }));
  await user.keyboard("{/Shift}");
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["tag:pirate", "-tag:fantasy"]);
});

test("the last results show as busy until a facet click's search answers", async () => {
  const { container } = renderCards("/cards");
  const user = userEvent.setup();
  const pirate = await screen.findByRole("button", { name: /^pirate/ });
  const results = container.querySelector(".results")!;
  expect(results).toHaveAttribute("aria-busy", "false");
  let answer!: () => void;
  resultsGate = new Promise((resolve) => (answer = resolve));
  await user.click(pirate);
  await waitFor(() => expect(results).toHaveAttribute("aria-busy", "true"));
  expect(screen.getByText("Brakka")).toBeInTheDocument();
  answer();
  await waitFor(() => expect(results).toHaveAttribute("aria-busy", "false"));
});

test("a chip removes its filter", async () => {
  const { router } = renderCards("/cards?f=tag:fantasy");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Remove tag: fantasy" }));
  expect(router.state.location.search).toBe("?library=1");
});

test("a lorebook chip shows the lorebook's name", async () => {
  lorebookHits = [{ id: 4, slug: "eldoria", revision_id: 1, fields: { name: "Eldoria" } }];
  renderCards("/cards?library=1&f=lorebook:4");
  expect(await screen.findByRole("button", { name: "Remove lorebook: Eldoria" })).toBeInTheDocument();
  expect(searches).toContainEqual({ library: 1, filter: { ids: [4] }, fields: ["name"], page: { size: 1 } });
});

test("a lorebook chip falls back to its ID when the name is unknown", async () => {
  renderCards("/cards?library=1&f=lorebook:4");
  expect(await screen.findByRole("button", { name: "Remove lorebook: #4" })).toBeInTheDocument();
});

test("the search box sets the text", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.type(await screen.findByRole("searchbox", { name: "Search cards" }), "dwarf{Enter}");
  expect(router.state.location.search).toBe("?q=dwarf&library=1");
});

test("a new search keeps a chosen sort", async () => {
  const { router } = renderCards("/cards?sort=name");
  const user = userEvent.setup();
  await user.type(await screen.findByRole("searchbox", { name: "Search cards" }), "x{Enter}");
  expect(router.state.location.search).toBe("?q=x&sort=name&library=1");
});

test("a new search from the default sort stays default", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.type(await screen.findByRole("searchbox", { name: "Search cards" }), "x{Enter}");
  expect(router.state.location.search).toBe("?q=x&library=1");
});

test("an active facet is pressed", async () => {
  renderCards("/cards?f=tag:pirate");
  expect(await screen.findByRole("button", { name: /^pirate/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /^fantasy/ })).toHaveAttribute("aria-pressed", "false");
});

test("only keeps one value in its section", async () => {
  const { router } = renderCards("/cards?f=tag:fantasy&f=source:chub");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Only pirate" }));
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["source:chub", "tag:pirate"]);
});

test("the exclude button excludes a value", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Exclude pirate" }));
  expect(router.state.location.search).toBe("?f=-tag%3Apirate&library=1");
});

test("a count past 1,000 shows in full", async () => {
  renderCards("/cards");
  expect(await screen.findByRole("button", { name: /^fantasy/ })).toHaveTextContent("fantasy 1,234");
});

test("a section's counts leave out its own selections", async () => {
  renderCards("/cards?f=tag:fantasy&f=source:chub");
  await screen.findByRole("button", { name: /^pirate/ });
  expect(searches).toContainEqual({ library: 1, filter: { and: [{ source: "chub" }] }, facets: ["tags"], facets_only: true });
  expect(searches).toContainEqual({
    library: 1,
    filter: { and: [{ tag: "fantasy" }, { source: "chub" }] },
    facets: ["states"],
    facets_only: true,
  });
});

test("match all ANDs a section's values and keeps them in its counts", async () => {
  const { router } = renderCards("/cards?f=tag:fantasy&f=tag:pirate");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Match all" }));
  expect(new URLSearchParams(router.state.location.search).getAll("all")).toEqual(["tag"]);
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ tag: "fantasy" }, { tag: "pirate" }] }, sort: "updated" })));
  expect(searches).toContainEqual({ library: 1, filter: { and: [{ tag: "fantasy" }, { tag: "pirate" }] }, facets: ["tags"], facets_only: true });
});

test("target rows name the app and state rows show the status dot", async () => {
  const { container } = renderCards("/cards");
  expect(await screen.findByRole("button", { name: /^Lumiverse/ })).toBeInTheDocument();
  const ahead = await screen.findByRole("button", { name: /^not pushed/ });
  expect(ahead.querySelector(".badge.ahead")).not.toBeNull();
  expect(container.querySelector(".facets")).toHaveTextContent("App");
});

test("chips name targets and states", async () => {
  renderCards("/cards?f=target:2&f=state:ahead");
  expect(await screen.findByRole("button", { name: "Remove target: Lumiverse" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Remove state: not pushed" })).toBeInTheDocument();
});

test("the main search asks for no facets", async () => {
  renderCards("/cards");
  await screen.findByText("Brakka");
  const main = searches.find((s) => (s as { page?: { size?: number } }).page?.size === 48);
  expect(main).not.toHaveProperty("facets");
});

test("a page past the end offers the last page", async () => {
  renderCards("/cards?page=5");
  expect(await screen.findByRole("button", { name: "Go to page 2" })).toBeInTheDocument();
});

test("shift-click selects a range and tags it", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Brakka" }));
  await user.keyboard("{Shift>}");
  await user.click(screen.getByRole("checkbox", { name: "Select Dellin" }));
  await user.keyboard("{/Shift}");
  expect(screen.getByText("3 selected")).toBeInTheDocument();
  expect(screen.queryByRole("searchbox", { name: "Search cards" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Tag" }));
  await user.type(screen.getByRole("textbox", { name: "Tags" }), "elf, sage");
  await user.click(screen.getByRole("button", { name: "Add tags" }));
  await waitFor(() => expect(posts).toEqual([{ path: "/api/bulk", body: { query: { library: 1, filter: { ids: [7, 8, 9] } }, action: "tag", tags: ["elf", "sage"] } }]));
  expect(await screen.findByRole("link", { name: "View job" })).toHaveAttribute("href", "/settings/jobs/5");
  expect(screen.getByRole("searchbox", { name: "Search cards" })).toBeInTheDocument();
});

test("select page in the selection bar adds the rest of the page", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Select page" }));
  expect(screen.getByText("3 selected")).toBeInTheDocument();
});

test("select all matching archives the search", async () => {
  localStorage.setItem("innkeeper.library.ungrouped", "true");
  renderCards("/cards?f=tag:fantasy");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Select all 49 matching" }));
  expect(screen.getByText("All 49 matching cards")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Select Brakka" })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Archive" }));
  await user.click(screen.getByRole("button", { name: "Archive 49 cards" }));
  await waitFor(() =>
    expect(posts[0]).toEqual({ path: "/api/bulk", body: { query: { library: 1, filter: { and: [{ tag: "fantasy" }] } }, action: "archive", unpublish: false } }),
  );
  expect(posts[0]!.body).not.toHaveProperty("kind");
});

test("the Archived filter lists archived cards and offers only Unarchive", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Archived" }));
  expect(router.state.location.search).toBe("?archived=1&library=1");
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ archived: true }] }, page: { size: 48, number: 1 } })));
  expect(searches).not.toContainEqual(expect.objectContaining({ filter: { and: [{ archived: true }] }, group: "family" }));
  await user.click(await screen.findByRole("checkbox", { name: "Select Brakka" }));
  const bar = screen.getByRole("group", { name: "Selection" });
  expect(within(bar).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
  expect(within(bar).queryByRole("button", { name: "Tag" })).not.toBeInTheDocument();
  await user.click(within(bar).getByRole("button", { name: "Unarchive" }));
  await user.click(screen.getByRole("button", { name: "Unarchive 1 card" }));
  await waitFor(() => expect(posts).toEqual([{ path: "/api/bulk", body: { query: { library: 1, filter: { ids: [7] } }, action: "unarchive" } }]));
});

test("delete needs the count typed before it purges", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Brakka" }));
  await user.keyboard("{Shift>}");
  await user.click(screen.getByRole("checkbox", { name: "Select Dellin" }));
  await user.keyboard("{/Shift}");
  await user.click(screen.getByRole("button", { name: "Delete…" }));
  expect(screen.getByText(/can't be undone/)).toBeInTheDocument();
  const go = screen.getByRole("button", { name: "Delete 3 cards permanently" });
  expect(go).toBeDisabled();
  await user.type(screen.getByRole("textbox", { name: "Number of cards, to confirm" }), "2");
  expect(go).toBeDisabled();
  await user.clear(screen.getByRole("textbox", { name: "Number of cards, to confirm" }));
  await user.type(screen.getByRole("textbox", { name: "Number of cards, to confirm" }), "3");
  await user.click(go);
  await waitFor(() =>
    expect(posts).toEqual([{ path: "/api/cards/purge", body: { query: { library: 1, filter: { ids: [7, 8, 9] } }, confirm: "3" } }]),
  );
});

test("archive can also delete the cards from linked apps", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Archive" }));
  await user.click(screen.getByRole("checkbox", { name: "Also delete from linked apps, chats included" }));
  await user.click(screen.getByRole("button", { name: "Archive 1 card" }));
  await waitFor(() => expect(posts[0]?.body).toMatchObject({ action: "archive", unpublish: true }));
});

test("push offers only targets that push", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Push" }));
  const targets = await screen.findByRole("group", { name: "Push to" });
  expect(within(targets).getAllByRole("checkbox").map((c) => c.closest("label")!.textContent!.trim())).toEqual(["Lumiverse"]);
  expect(await screen.findByText("1 not pushed")).toBeInTheDocument();
  expect(previews).toEqual([{ instance_id: 2, query: { library: 1, filter: { ids: [8] } } }]);
  await user.click(screen.getByRole("button", { name: "Push 1 card" }));
  await waitFor(() =>
    expect(posts[0]).toEqual({ path: "/api/pushes", body: { instance_id: 2, query: { library: 1, filter: { ids: [8] } }, confirm: "q1" } }),
  );
  expect(posts[0]!.body).not.toHaveProperty("kind");
});

test("export offers PNG only when a codec instance writes it", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  // Push's target list waits for plugins and instances, so both have loaded.
  await user.click(screen.getByRole("button", { name: "Push" }));
  await screen.findByRole("group", { name: "Push to" });
  await user.click(screen.getByRole("button", { name: "Export" }));
  const format = screen.getByRole("combobox", { name: "Format" });
  expect(Array.from((format as HTMLSelectElement).options).map((o) => o.text)).toEqual(["JSON"]);
});

// answer replaces the fake response for one path.
function answer(path: string, f: (req: Request, rest: (req: Request) => Promise<Response>) => Promise<Response>) {
  const rest = fetch;
  vi.stubGlobal("fetch", vi.fn(async (req: Request) => (new URL(req.url).pathname === path ? f(req, rest) : rest(req))));
}
const never = () => new Promise<Response>(() => {});

test("a section with no values has no header", async () => {
  answer("/api/cards/search", async (req, rest) => {
    const body = await req.clone().json();
    return body.facets?.includes("sources") ? json({ hits: [], total: 0, facets: {} }) : rest(req);
  });
  renderCards("/cards");
  await screen.findByRole("button", { name: /^pirate/ });
  expect(screen.queryByRole("button", { name: "Sources" })).not.toBeInTheDocument();
});

test("sampled counts show as approximate until the exact ones arrive", async () => {
  let sampled = true;
  answer("/api/cards/search", async (req, rest) => {
    const body = await req.clone().json();
    if (!body.facets?.includes("tags")) return rest(req);
    const answer = sampled
      ? { hits: [], total: 0, facets: { tags: [{ name: "fantasy", cards: 12_340 }], approximate: true } }
      : { hits: [], total: 0, facets: { tags: [{ name: "fantasy", cards: 12_345 }, { name: "pirate", cards: 9 }] } };
    sampled = false;
    return json(answer);
  });
  renderCards("/cards");
  expect(await screen.findByRole("button", { name: /^fantasy\s*~12\.3K/ })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: /^pirate\s*9/ }, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^fantasy\s*12,345/ })).toBeInTheDocument();
});

test("no collections sends no collections count", async () => {
  answer("/api/collections", async () => json([]));
  renderCards("/cards");
  await screen.findByRole("button", { name: /^pirate/ });
  expect(searches).not.toContainEqual(expect.objectContaining({ facets: ["collections"] }));
});

test("an excluded state keeps the target rows", async () => {
  answer("/api/cards/search", async (req, rest) => {
    const body = await req.clone().json();
    if (!body.facets?.includes("targets")) return rest(req);
    return json({ hits: [], total: 5, facets: { targets: [{ instance: 2, is: "in_sync", cards: 5 }] } });
  });
  renderCards("/cards?f=-state:ahead");
  expect(await screen.findByRole("button", { name: "Lumiverse 5" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Exclude not pushed" })).toHaveAttribute("aria-pressed", "true");
});

test("a target row sums its states, over the included states only", async () => {
  answer("/api/cards/search", async (req, rest) => {
    const body = await req.clone().json();
    if (!body.facets?.includes("targets")) return rest(req);
    const targets = [{ instance: 2, is: "ahead", cards: 3 }, { instance: 2, is: "in_sync", cards: 5 }];
    return json({ hits: [], total: 8, facets: { targets } });
  });
  renderCards("/cards");
  expect(await screen.findByRole("button", { name: "Lumiverse 8" })).toBeInTheDocument();
  cleanup();
  renderCards("/cards?f=state:in_sync");
  expect(await screen.findByRole("button", { name: "Lumiverse 5" })).toBeInTheDocument();
});

test("a second click while the job starts sends nothing more", async () => {
  answer("/api/bulk", async (req) => {
    posts.push({ path: "/api/bulk", body: await req.json() });
    return never();
  });
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Archive" }));
  await user.click(screen.getByRole("button", { name: "Archive 1 card" }));
  await waitFor(() => expect(posts).toHaveLength(1));
  await user.click(screen.getByRole("button", { name: "Archive 1 card" }));
  await new Promise((r) => setTimeout(r, 20));
  expect(posts).toHaveLength(1);
});

test("a push refused for a stale preview shows the new one", async () => {
  answer("/api/pushes", async () => new Response(JSON.stringify({ detail: "the push would differ from the preview" }), { status: 409 }));
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Push" }));
  await screen.findByText("1 not pushed");
  await user.click(screen.getByRole("button", { name: "Push 1 card" }));
  expect(await screen.findByText(/differ from the preview/)).toBeInTheDocument();
  await waitFor(() => expect(previews).toHaveLength(2));
});

test("a facet click clears the selection, and paging keeps it", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "2" }));
  expect(router.state.location.search).toBe("?page=2&library=1");
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^pirate/ }));
  expect(screen.getByRole("searchbox", { name: "Search cards" })).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Select Carrow" })).not.toBeChecked();
});

test("collection actions wait for a collection", async () => {
  answer("/api/collections", async () => json([]));
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Collection" }));
  expect(screen.getByRole("button", { name: "Add to collection" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Remove from collection" })).toBeDisabled();
});

test("push waits for targets before saying there are none", async () => {
  answer("/api/plugins", never);
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Push" }));
  expect(screen.getByText("Loading…")).toBeInTheDocument();
  expect(screen.queryByText(/No target can take pushes/)).not.toBeInTheDocument();
});

test("going back to a search doesn't bring its selection back", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: /^pirate/ }));
  await user.click(screen.getByRole("button", { name: "Remove tag: pirate" }));
  expect(screen.getByRole("checkbox", { name: "Select Carrow" })).not.toBeChecked();
  expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
});

const manyTags = Array.from({ length: 12 }, (_, i) => ({ name: `t${i + 1}`, cards: 20 - i }));

test("tags show the ten most used, then all, and filter as you type", async () => {
  answer("/api/cards/search", async () => json({ ...results, facets: { ...results.facets, tags: manyTags } }));
  renderCards("/cards?f=tag:t12");
  const user = userEvent.setup();
  expect(await screen.findByRole("button", { name: /^t10 / })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^t11 / })).not.toBeInTheDocument();
  // Selected tags show even outside the top ten.
  expect(screen.getByRole("button", { name: /^t12 / })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show all 12" }));
  expect(screen.getByRole("button", { name: /^t11 / })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show fewer" }));
  await user.type(screen.getByRole("searchbox", { name: "Find a tag" }), "t1");
  expect(screen.getByRole("button", { name: /^t11 / })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^t2 / })).not.toBeInTheDocument();
});

test("a collapsed section stays collapsed and shows its selection count", async () => {
  const first = renderCards("/cards?f=tag:fantasy&f=tag:pirate");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Tags · 2" }));
  expect(screen.getByRole("button", { name: "Tags · 2" })).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("button", { name: /^fantasy/ })).not.toBeInTheDocument();
  first.unmount();
  renderCards("/cards");
  expect(await screen.findByRole("button", { name: "Tags" })).toHaveAttribute("aria-expanded", "false");
});

test("a tag in the URL matches its facet row in any case", async () => {
  renderCards("/cards?f=tag:Fantasy");
  expect(await screen.findByRole("button", { name: /^fantasy / })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("button", { name: /^fantasy /i })).toHaveLength(1);
});

test("an excluded row's pick button is not pressed", async () => {
  renderCards("/cards?f=-tag:fantasy");
  expect(await screen.findByRole("button", { name: /^not fantasy / })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Exclude fantasy" })).toHaveAttribute("aria-pressed", "true");
});

test("Import cards opens the importer and imports a page URL", async () => {
  vi.stubGlobal("EventSource", class { addEventListener() {} close() {} });
  renderCards("/cards");
  const open = await screen.findByRole("button", { name: "Import cards" });
  expect(screen.getByLabelText("Import from a page URL")).not.toBeVisible();
  await userEvent.click(open);
  await userEvent.type(screen.getByLabelText("Import from a page URL"), "https://chub.ai/characters/u/brakka");
  await userEvent.click(screen.getByRole("button", { name: "Import" }));
  await waitFor(() =>
    expect(posts).toEqual([{ path: "/api/imports", body: { instance_id: 6, library: 1, params: { url: "https://chub.ai/characters/u/brakka" } } }]),
  );
  expect(await screen.findByRole("link", { name: /brakka/ })).toHaveAttribute("href", "/settings/jobs/11");
});

test("push sends one push per ticked target", async () => {
  answer("/api/instances", async () =>
    json([
      { id: 2, label: "Lumiverse", name: "Lumiverse", plugin: "lumiverse" },
      { id: 5, label: "SillyTavern", name: "SillyTavern", plugin: "sillytavern" },
    ]),
  );
  answer("/api/plugins", async () =>
    json([
      { name: "lumiverse", capabilities: ["push", "pull"] },
      { name: "sillytavern", capabilities: ["push"] },
    ]),
  );
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Push" }));
  await user.click(await screen.findByRole("checkbox", { name: "SillyTavern" }));
  expect(await screen.findByText(/SillyTavern: 1 not pushed/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Push 1 card" }));
  await waitFor(() =>
    expect(posts).toEqual([
      { path: "/api/pushes", body: { instance_id: 2, query: { library: 1, filter: { ids: [8] } }, confirm: "q1" } },
      { path: "/api/pushes", body: { instance_id: 5, query: { library: 1, filter: { ids: [8] } }, confirm: "q1" } },
    ]),
  );
  await waitFor(() => expect(screen.queryByText("1 selected")).not.toBeInTheDocument());
});

test("New card links to the new-card page", async () => {
  renderCards("/cards");
  expect(await screen.findByRole("link", { name: "New card" })).toHaveAttribute("href", "/cards/new?library=1");
});

const judgeKeys = [
  { key: "quality", label: "Quality", type: "score", range: [0, 100], grid: true, browse: true, section: "score" },
  { key: "summary", label: "Summary", type: "text" },
];
const voiceKey = { key: "voice", label: "Voice", type: "score", range: [0, 100] };
const qualityKey = { key: "quality", label: "Quality", type: "score", range: [0, 100], grid: true, browse: true, section: "score", instances: [5] };
const scored = { scorers: [{ instance: 5, key: "quality" }], instances: [{ id: 5, label: "Judge", scored: true, keys: judgeKeys }], browse: [qualityKey] };
const problemsKey = { key: "problems", label: "Problems", type: "list", browse: true, section: "problems", instances: [5] };
const languageKey = { key: "language", label: "Language", type: "text", browse: true, section: "kind", instances: [5] };

test("tiles show the grid score on the top scorer's gold medal, dimmed when stale", async () => {
  keys = scored;
  renderCards("/cards");
  const fresh = await screen.findByRole("img", { name: "Quality 78" });
  expect(fresh).toHaveClass("gold");
  expect(fresh).not.toHaveClass("stale");
  const stale = screen.getByRole("img", { name: "Quality 40, stale: from an older revision" });
  expect(stale).toHaveClass("stale");
  expect(searches).toContainEqual(expect.objectContaining({ include: ["tags", "lorebooks", "targets", "score"] }));
});

test("an instance that has scored nothing gets no filters, and a hint on how to run it", async () => {
  keys = { ...scored, instances: [{ id: 5, label: "Judge", scored: false, keys: judgeKeys }] };
  renderCards("/cards");
  expect(await screen.findByText(/Judge hasn't scored any cards yet/)).toBeInTheDocument();
  expect(screen.queryByRole("slider", { name: "Quality at least" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Score" })).not.toBeInTheDocument();
});

test("without a scorer the grid asks for no scores", async () => {
  renderCards("/cards");
  await screen.findByText("Brakka");
  expect(screen.queryByRole("img", { name: /^Quality/ })).not.toBeInTheDocument();
  expect(searches).not.toContainEqual(expect.objectContaining({ include: expect.arrayContaining(["score"]) }));
});

test("a score range filters, and Not evaluated replaces it", async () => {
  keys = scored;
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  const min = await screen.findByRole("slider", { name: "Quality at least" });
  fireEvent.change(min, { target: { value: "70" } });
  fireEvent.pointerUp(min);
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["score:quality:70.."]);
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ enrichment: "quality", gte: 70 }] } })));
  expect(screen.getByRole("button", { name: "Remove score: quality 70–…" })).toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Quality not evaluated" }));
  expect(screen.getByRole("slider", { name: "Quality at least" })).toBeDisabled();
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["score:quality:none"]);
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ enrichment: "quality", missing: true }] } })));
  // Only score keys get a range.
  expect(screen.queryByRole("slider", { name: "Summary at least" })).not.toBeInTheDocument();
});

test("Reverse order flips the sort in the URL and the search", async () => {
  const { router } = renderCards("/cards?sort=name");
  const user = userEvent.setup();
  const reverse = await screen.findByRole("button", { name: "Reverse order" });
  expect(reverse).toHaveAttribute("aria-pressed", "false");
  await user.click(reverse);
  expect(new URLSearchParams(router.state.location.search).get("rev")).toBe("1");
  expect(reverse).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ sort: "name", reverse: true })));
});

test("a score slider applies its range on release", async () => {
  keys = scored;
  const { router } = renderCards("/cards");
  fireEvent.change(await screen.findByRole("slider", { name: "Quality at least" }), { target: { value: "40" } });
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual([]);
  const max = screen.getByRole("slider", { name: "Quality at most" });
  fireEvent.change(max, { target: { value: "80" } });
  fireEvent.pointerUp(max);
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["score:quality:40..80"]);
});

test("a browsable score key is a sort, named without its instance", async () => {
  keys = scored;
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await screen.findByRole("option", { name: "Quality" });
  await user.selectOptions(screen.getByRole("combobox", { name: "Sort" }), "Quality");
  expect(router.state.location.search).toBe("?sort=enrichment%3Aquality&library=1");
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ sort: "enrichment:quality" })));
});

test("a link sorting by a key that isn't browsable keeps its sort, and the menu shows it", async () => {
  keys = { ...scored, instances: [{ id: 5, label: "Judge", scored: true, keys: [...judgeKeys, voiceKey] }] };
  renderCards("/cards?sort=enrichment:5:voice");
  expect(await screen.findByRole("option", { name: "Voice · Judge" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Sort" })).toHaveValue("enrichment:5:voice");
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ sort: "enrichment:5:voice" })));
});

test("Score starts a run on the selection", async () => {
  keys = scored;
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(within(screen.getByRole("group", { name: "Selection" })).getByRole("button", { name: "Score" }));
  await user.click(screen.getByRole("button", { name: "Score 1 card" }));
  await waitFor(() => expect(posts).toEqual([{ path: "/api/enrichments/runs", body: { instance_id: 5, query: { library: 1, filter: { ids: [8] } }, rescore: false } }]));
});

test("Score re-scores cards already scored when asked", async () => {
  keys = scored;
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(within(screen.getByRole("group", { name: "Selection" })).getByRole("button", { name: "Score" }));
  await user.click(screen.getByRole("checkbox", { name: "Re-score cards already scored" }));
  await user.click(screen.getByRole("button", { name: "Score 1 card" }));
  await waitFor(() => expect(posts).toEqual([{ path: "/api/enrichments/runs", body: { instance_id: 5, query: { library: 1, filter: { ids: [8] } }, rescore: true } }]));
});

test("a list key's values count in the sidebar, and a click filters on one", async () => {
  keys = { scorers: [], instances: [{ id: 5, label: "Lint", scored: true, keys: [problemsKey] }], browse: [problemsKey] };
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /^Markup\s*3/ }));
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["value:problems=markup"]);
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ enrichment: "problems", is: "markup" }] } })));
  expect(screen.getByRole("button", { name: "Remove problems: Markup" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Exclude Oversized" }));
  await waitFor(() =>
    expect(searches).toContainEqual(
      expect.objectContaining({ filter: { and: [{ enrichment: "problems", is: "markup" }, { not: { enrichment: "problems", is: "oversized" } }] } }),
    ),
  );
  // The section counts over every filter but its own.
  const counts = searches.filter((s) => (s as { facets?: string[] }).facets?.includes("enrichment:problems"));
  expect((counts.at(-1) as { filter?: unknown }).filter).toBeUndefined();
});

test("value sections with nothing picked share one count search", async () => {
  keys = { scorers: [], instances: [{ id: 5, label: "Lint", scored: true, keys: [problemsKey, languageKey] }], browse: [problemsKey, languageKey] };
  renderCards("/cards");
  const user = userEvent.setup();
  const valueCounts = () => searches.map((s) => (s as { facets?: string[] }).facets ?? []).filter((f) => f.some((n) => n.startsWith("enrichment:")));
  await user.click(await screen.findByRole("button", { name: /^Markup\s*3/ }));
  // In sidebar order: Kind before Problems.
  expect(valueCounts()[0]).toEqual(["enrichment:language", "enrichment:problems"]);
  // A picked section counts without its own terms, so it leaves the shared search.
  await waitFor(() =>
    expect(searches).toContainEqual(expect.objectContaining({ facets: ["enrichment:language"], filter: { and: [{ enrichment: "problems", is: "markup" }] } })),
  );
  const own = searches.filter((s) => (s as { facets?: string[] }).facets?.join() === "enrichment:problems");
  expect(own).toHaveLength(1);
  expect((own[0] as { filter?: unknown }).filter).toBeUndefined();
});

test("enrichment filters sit under section headings in section order, then Other, and each section collapses", async () => {
  const tokensKey = { key: "tokens", label: "Tokens", type: "score", range: [0, 10000], browse: true, instances: [5] };
  keys = { ...scored, browse: [problemsKey, tokensKey, languageKey, qualityKey] };
  renderCards("/cards");
  const user = userEvent.setup();
  await screen.findByRole("slider", { name: "Quality at least" });
  const sections = ["Score", "Popularity", "Kind", "Content warnings", "Problems", "Other"];
  const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
  expect(headings.filter((h) => sections.includes(h))).toEqual(["Score", "Kind", "Problems", "Other"]);
  await user.click(screen.getByRole("button", { name: "Score" }));
  expect(screen.queryByRole("slider", { name: "Quality at least" })).not.toBeInTheDocument();
  expect(screen.getByRole("slider", { name: "Tokens at least" })).toBeInTheDocument();
});

test("Score past the plugin's limit asks before sending confirm", async () => {
  keys = scored;
  judgeMax = 10;
  localStorage.setItem("innkeeper.library.ungrouped", "true");
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Brakka" }));
  await user.click(screen.getByRole("button", { name: "Select all 49 matching" }));
  await user.click(within(screen.getByRole("group", { name: "Selection" })).getByRole("button", { name: "Score" }));
  const run = screen.getByRole("button", { name: "Score 49 cards" });
  expect(run).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Send all 49 cards to Judge, over its usual limit of 10" }));
  await user.click(run);
  await waitFor(() => expect(posts).toEqual([{ path: "/api/enrichments/runs", body: expect.objectContaining({ instance_id: 5, confirm: true }) }]));
});

test("a score filter and sort from a link naming no instance read the merged key", async () => {
  keys = scored;
  renderCards("/cards?f=score:quality:70..&sort=enrichment:quality");
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ enrichment: "quality", gte: 70 }] }, sort: "enrichment:quality" })));
  expect(screen.queryByText(/from this link are off/)).not.toBeInTheDocument();
});

test("without a scorer, score filters and sort from an older link are dropped with a note", async () => {
  renderCards("/cards?f=score:quality:70..&f=tag:fantasy&sort=enrichment:quality");
  expect(await screen.findByText(/Some score filters or the sort from this link are off/)).toBeInTheDocument();
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ tag: "fantasy" }] }, sort: "updated" })));
  expect(searches).not.toContainEqual(expect.objectContaining({ sort: "enrichment:quality" }));
});

test("a collapsed section group counts its active filters", async () => {
  keys = scored;
  const user = userEvent.setup();
  renderCards("/cards?f=score:quality:70..");
  await screen.findByRole("slider", { name: "Quality at least" });
  await user.click(screen.getByRole("button", { name: "Score · 1" }));
  expect(screen.queryByRole("slider", { name: "Quality at least" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Score · 1" })).toHaveAttribute("aria-expanded", "false");
});

test("a key two instances declare is one filter and one sort, under the merged label", async () => {
  keys = {
    scorers: [{ instance: 7, key: "quality" }, { instance: 5, key: "quality" }],
    instances: [
      { id: 5, label: "Judge", scored: true, keys: [...judgeKeys, voiceKey] },
      { id: 7, label: "Critic", scored: true, keys: [{ ...judgeKeys[0], label: "Critic quality" }] },
    ],
    browse: [{ ...qualityKey, label: "Critic quality", instances: [7, 5] }],
  };
  const { router } = renderCards("/cards");
  const lo = await screen.findByRole("slider", { name: "Critic quality at least" });
  expect(screen.getAllByRole("slider", { name: /quality at least/i })).toHaveLength(1);
  expect(screen.getAllByRole("option", { name: /quality/i })).toHaveLength(1);
  // A key that isn't browsable is neither a filter nor a sort.
  expect(screen.queryByRole("slider", { name: "Voice at least" })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Voice/ })).not.toBeInTheDocument();
  fireEvent.change(lo, { target: { value: "70" } });
  fireEvent.pointerUp(lo);
  expect(new URLSearchParams(router.state.location.search).getAll("f")).toEqual(["score:quality:70.."]);
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ filter: { and: [{ enrichment: "quality", gte: 70 }] } })));
});

const mainSearches = () => searches.filter((s) => (s as { page?: { size?: number } }).page?.size === 48);

test("variants group by default, and a family row expands to its members", async () => {
  family = { root_id: 7, size: 3, matched: [7, 9] };
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "+2 variants" }));
  expect(mainSearches()[0]).toMatchObject({ group: "family" });
  const list = await screen.findByRole("list", { name: "Variants of Brakka" });
  expect(searches).toContainEqual({ library: 1, filter: { variant_of_root: 7 }, fields: ["name"], page: { size: 500 } });
  expect(await within(list).findByRole("link", { name: "Carrow" })).toHaveAttribute("href", "/cards/8");
  expect(within(list).getAllByText("matched")).toHaveLength(2);
});

test("unchecking Group variants drops the grouping, and is remembered", async () => {
  const { unmount } = renderCards("/cards");
  const user = userEvent.setup();
  const group = await screen.findByRole("checkbox", { name: "Group variants" });
  expect(group).toBeChecked();
  await user.click(group);
  await waitFor(() => expect(mainSearches().at(-1)).not.toHaveProperty("group"));
  expect(localStorage.getItem("innkeeper.library.ungrouped")).toBe("true");
  expect(screen.getByText("49 cards")).toBeInTheDocument();
  await user.click(group);
  expect(await screen.findByText("49 cards, variants grouped")).toBeInTheDocument();
  await user.click(group);
  unmount();
  renderCards("/cards");
  expect(await screen.findByRole("checkbox", { name: "Group variants" })).not.toBeChecked();
});

test("the view control switches between grid and list", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  const view = within(await screen.findByRole("group", { name: "View" }));
  expect(view.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
  expect(await screen.findAllByRole("article")).toHaveLength(3);
  await user.click(view.getByRole("button", { name: "List" }));
  expect(view.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
  expect(view.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "false");
  expect(await screen.findByRole("table")).toBeInTheDocument();
  expect(screen.queryAllByRole("article")).toHaveLength(0);
});

test("the grid shows a loading skeleton until the search answers", async () => {
  answer("/api/cards/search", never);
  renderCards("/cards");
  expect(await screen.findByRole("status", { name: "Loading cards" })).toHaveAttribute("aria-busy", "true");
});

test("grouped, select all matching names no count, since total counts families", async () => {
  renderCards("/cards?f=tag:fantasy");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Select all matching" }));
  expect(screen.getByText("All matching cards")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Archive" }));
  await user.click(screen.getByRole("button", { name: "Archive all matching cards" }));
  await waitFor(() =>
    expect(posts[0]).toEqual({ path: "/api/bulk", body: { query: { library: 1, filter: { and: [{ tag: "fantasy" }] } }, action: "archive", unpublish: false } }),
  );
});

test("Shares a source filters the list", async () => {
  const { router } = renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Shares a source" }));
  expect(router.state.location.search).toBe("?shared=1&library=1");
  await waitFor(() => expect(mainSearches().at(-1)).toMatchObject({ filter: { and: [{ shares_source: true }] } }));
});

test("Set parent… recommends the oldest pick and links the others to the chosen one", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("checkbox", { name: "Select Dellin" }));
  await user.click(screen.getByRole("checkbox", { name: "Select Brakka" }));
  await user.click(screen.getByRole("button", { name: "Set parent…" }));
  expect(screen.getByRole("radio", { name: "Brakka (recommended)" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "Carrow" }));
  await user.click(screen.getByRole("button", { name: "Set parent" }));
  await waitFor(() =>
    expect(puts).toEqual([
      { path: "/api/cards/9/variant_of", body: { id: 8 } },
      { path: "/api/cards/7/variant_of", body: { id: 8 } },
    ]),
  );
});

test("the URL's library scopes the search, facets, and collections, and stays in the URL", async () => {
  const { router } = renderCards("/cards?library=2");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /^pirate/ }));
  expect(searches.length).toBeGreaterThan(0);
  expect(searches.every((s) => (s as { library?: number }).library === 2)).toBe(true);
  expect(gets).toContain("/api/collections?library=2");
  expect(router.state.location.search).toBe("?f=tag%3Apirate&library=2");
});

test("without ?library= the page opens the last library used", async () => {
  localStorage.setItem("innkeeper.library", "3");
  renderCards("/cards");
  await screen.findByText("Brakka");
  expect(searches).toContainEqual(expect.objectContaining({ library: 3, fields: ["name", "avatar", "creator"] }));
});

test("switching library clears a select-all, so a bulk action can't hit the new library", async () => {
  localStorage.setItem("innkeeper.library.ungrouped", "true");
  const { router } = renderCards("/cards?f=tag:fantasy&library=1");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Select all 49 matching" }));
  expect(screen.getByText("All 49 matching cards")).toBeInTheDocument();
  await act(() => router.navigate("/cards?f=tag:fantasy&library=2"));
  expect(screen.queryByText("All 49 matching cards")).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Select Carrow" })).not.toBeChecked();
});

test("switching library clears the imports listed for the old one", async () => {
  vi.stubGlobal("EventSource", class { addEventListener() {} close() {} });
  const { router } = renderCards("/cards?library=1");
  await userEvent.click(await screen.findByRole("button", { name: "Import cards" }));
  await userEvent.type(screen.getByLabelText("Import from a page URL"), "https://chub.ai/characters/u/brakka");
  await userEvent.click(screen.getByRole("button", { name: "Import" }));
  expect(await screen.findByText(/^https:\/\/chub.ai\/characters\/u\/brakka/)).toBeInTheDocument();
  await act(() => router.navigate("/cards?library=2"));
  expect(screen.queryByText(/^https:\/\/chub.ai\/characters\/u\/brakka/)).not.toBeInTheDocument();
});

test("Move to library… previews the move, then moves the picked cards and clears the selection", async () => {
  renderCards("/cards?library=2");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  await user.click(screen.getByRole("button", { name: "Move to library…" }));
  const dialog = screen.getByRole("dialog", { name: "Move to library" });
  expect(within(dialog).getAllByRole("option").map((o) => o.textContent)).toEqual(["Pick a library", "Library 1", "Library 3"]);
  await user.selectOptions(within(dialog).getByRole("combobox", { name: "Library" }), "Library 3");
  expect(await within(dialog).findByText("Moves 4 cards (1 selected + 3 variants, 2 archived)")).toBeInTheDocument();
  expect(within(dialog).getByText("2 lose their parent link")).toBeInTheDocument();
  expect(within(dialog).getByText("Leaves 3 collection places")).toBeInTheDocument();
  expect(within(dialog).getByText("Keeps syncing to: Lumiverse")).toBeInTheDocument();
  const collectionGets = gets.length;
  await user.click(within(dialog).getByRole("button", { name: "Move" }));
  await waitFor(() => expect(posts.at(-1)).toEqual({ path: "/api/cards/move", body: { ids: [8], library: 3 } }));
  await waitFor(() => expect(gets.length).toBeGreaterThan(collectionGets));
  expect(await screen.findByText("Moved 4 cards to Library 3.")).toBeInTheDocument();
  expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
});

test("Move to library… is not offered for select all matching", async () => {
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  expect(screen.getByRole("button", { name: "Move to library…" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Select all matching" }));
  expect(screen.queryByRole("button", { name: "Move to library…" })).not.toBeInTheDocument();
});

test("Move to library… is not offered with only one library", async () => {
  libraryIds = [1];
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  expect(screen.getByRole("button", { name: "Set parent…" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Move to library…" })).not.toBeInTheDocument();
});

test("the Semantic checkbox searches by meaning and sorts by relevance", async () => {
  vectorInstance = 5;
  renderCards("/cards?q=dwarf&library=1");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Semantic" }));
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ semantic: true, text: "dwarf", sort: "relevance" })));
});

test("without a vector source there is no Semantic checkbox", async () => {
  renderCards("/cards?q=dwarf&library=1");
  await screen.findByText("Brakka");
  expect(screen.queryByRole("checkbox", { name: "Semantic" })).toBeNull();
});

test("without pgvector there is no Semantic checkbox even with a vector instance", async () => {
  vectorInstance = 5;
  vectorsAvailable = false;
  renderCards("/cards?q=dwarf&library=1");
  await screen.findByText("Brakka");
  expect(screen.queryByRole("checkbox", { name: "Semantic" })).toBeNull();
});

test("a semantic search offers picks but not select all matching", async () => {
  vectorInstance = 5;
  renderCards("/cards?q=dwarf&semantic=1&library=1");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "Select Carrow" }));
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Select all .*matching/ })).not.toBeInTheDocument();
});

test("a semantic link without text searches by words and the checkbox waits for text", async () => {
  vectorInstance = 5;
  renderCards("/cards?semantic=1&library=1");
  const box = await screen.findByRole("checkbox", { name: "Semantic" });
  expect(box).toBeDisabled();
  expect(box).not.toBeChecked();
  expect(searches.length).toBeGreaterThan(0);
  expect(searches.every((s) => !s.semantic)).toBe(true);
});

test("a semantic link waits for settings, so it never searches by words first", async () => {
  vectorInstance = 5;
  let open!: () => void;
  settingsGate = new Promise((resolve) => (open = resolve));
  renderCards("/cards?q=dwarf&semantic=1&library=1");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(searches.filter((s) => s.fields)).toEqual([]);
  open();
  await waitFor(() => expect(searches).toContainEqual(expect.objectContaining({ semantic: true, fields: expect.anything() })));
});

test("Save search saves the filter and sort under a name", async () => {
  renderCards("/cards?f=tag:elf&sort=name");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Save search" }));
  await user.type(screen.getByRole("textbox", { name: "Saved search name" }), "Elves");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(posts).toContainEqual({ path: "/api/saved-searches", body: { name: "Elves", filter: { and: [{ tag: "elf" }] }, sort: "name" } }),
  );
});

test("opening a saved search ANDs its filter with the page's and shows it as a chip", async () => {
  const { router } = renderCards("/cards?saved=7&f=tag:elf");
  const user = userEvent.setup();
  const chip = await screen.findByRole("button", { name: "Close saved search Junk" });
  const want = JSON.stringify({ and: [{ tag: "junk" }, { and: [{ tag: "elf" }] }] });
  await waitFor(() => expect(searches.some((s) => JSON.stringify((s as { filter?: unknown }).filter) === want)).toBe(true));
  await user.click(chip);
  expect(router.state.location.search).not.toContain("saved=");
});

test("Update folds the page's terms into the saved search and drops them from the URL", async () => {
  const { router } = renderCards("/cards?saved=7&f=tag:elf");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Update Junk" }));
  await waitFor(() =>
    expect(posts).toContainEqual({ path: "/api/saved-searches/7", body: { filter: { and: [{ tag: "junk" }, { and: [{ tag: "elf" }] }] }, sort: "" } }),
  );
  await waitFor(() => expect(router.state.location.search).not.toContain("f="));
  expect(router.state.location.search).toContain("saved=7");
});

test("a saved search that won't load blocks the grid and can still be closed", async () => {
  const { router, container } = renderCards("/cards?saved=8&f=tag:elf");
  const user = userEvent.setup();
  const chip = await screen.findByRole("button", { name: "Close saved search #8" });
  await waitFor(() => expect(container.querySelector("p.error")?.textContent).toMatch(/^Saved search: /));
  expect(screen.queryByRole("status", { name: "Loading cards" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save search" })).not.toBeInTheDocument();
  expect(searches.filter((s) => !(s as { facets_only?: boolean }).facets_only)).toEqual([]);
  await user.click(chip);
  expect(router.state.location.search).not.toContain("saved=");
  await waitFor(() => expect(searches.filter((s) => !(s as { facets_only?: boolean }).facets_only)).not.toEqual([]));
});

test("Save search waits for the open saved search to load", async () => {
  renderCards("/cards?saved=9&f=tag:elf");
  await screen.findByRole("button", { name: "Close saved search #9" });
  expect(screen.getByRole("status", { name: "Loading cards" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save search" })).not.toBeInTheDocument();
});

test("clicking a tile previews it below, with its blurb, tags, and contents, and next steps to the following card", async () => {
  answer("/api/cards/7", async () =>
    json({
      id: 7,
      library_id: 1,
      slug: "brakka",
      revision: {
        id: 1,
        avatar: "ab".repeat(32),
        data: { name: "Brakka", creator: "smithy", creator_notes: "A grumpy dwarf smith.", description: "x", alternate_greetings: ["a", "b"], tags: ["fantasy", "dwarf"] },
      },
    }),
  );
  answer("/api/cards/8", async () => json({ id: 8, library_id: 1, slug: "carrow", revision: { id: 2, data: { name: "Carrow" } } }));
  renderCards("/cards");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: "Brakka" }));
  const preview = await screen.findByRole("region", { name: "Preview of Brakka" });
  expect(await within(preview).findByText("A grumpy dwarf smith.")).toBeInTheDocument();
  expect(within(preview).getByText("#dwarf")).toBeInTheDocument();
  expect(within(preview).getByRole("link", { name: "Open the page →" })).toHaveAttribute("href", "/cards/7");
  expect(within(preview).getByText("Greetings")).toHaveTextContent("Greetings2");
  await user.click(within(preview).getByRole("button", { name: "Next card" }));
  expect(await screen.findByRole("region", { name: "Preview of Carrow" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Close preview" }));
  expect(screen.queryByRole("region", { name: /^Preview of/ })).not.toBeInTheDocument();
});

test("an enrichment section whose keys have no values in the library hides its heading", async () => {
  const warningsKey = { key: "warnings", label: "Warnings", type: "list", browse: true, section: "warnings", instances: [5] };
  keys = { scorers: [], instances: [{ id: 5, label: "Lint", scored: true, keys: [problemsKey, warningsKey] }], browse: [problemsKey, warningsKey] };
  renderCards("/cards");
  await screen.findByRole("button", { name: /^Markup\s*3/ });
  const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
  await waitFor(() => expect(headings()).not.toContain("Content warnings"));
  expect(headings()).toContain("Problems");
});
