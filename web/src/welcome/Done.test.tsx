import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Done } from "./Done";

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

let sent: { method: string; path: string; body: unknown }[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      if (u.pathname === "/api/plugins")
        return json([
          { name: "sillytavern", title: "SillyTavern", source: "official", builtin: false, version: "1", capabilities: ["push", "pull"], secrets: [] },
          { name: "forge-ai", title: "Forge", category: "AI", source: "official", builtin: false, version: "1", capabilities: ["action"], secrets: [] },
        ]);
      if (u.pathname === "/api/instances") return json([{ id: 1, plugin: "sillytavern", label: "SillyTavern", config: {}, secrets: [] }]);
      const body = await req.json();
      sent.push({ method: req.method, path: u.pathname, body });
      return json({ theme: "", ...(body as object) });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderDone() {
  const router = createMemoryRouter(
    [
      { path: "/welcome/done", element: <Done /> },
      { path: "/settings/access", element: <p>access page</p> },
    ],
    { initialEntries: ["/welcome/done"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

test("the last step says how to send cards to the app and lists the AI features turned on", async () => {
  renderDone();
  expect(await screen.findByRole("heading", { name: "Send cards to SillyTavern" })).toBeInTheDocument();
  expect(await screen.findByText("Turned on: Forge.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Change AI features" })).toHaveAttribute("href", "/welcome/ai");
});

test("Make a token ends the wizard in Settings, Access", async () => {
  renderDone();
  await userEvent.click(await screen.findByRole("button", { name: "Make a token" }));
  expect(await screen.findByText("access page")).toBeInTheDocument();
  expect(sent).toEqual([{ method: "PATCH", path: "/api/settings", body: { onboarding_done: true } }]);
});
