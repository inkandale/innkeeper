import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, NavLink, Outlet, useMatch, useNavigate } from "react-router";
import { api, must } from "../api/client";
import { instancesQuery, pluginsQuery, settingsQuery } from "../api/queries";
import { Loading } from "../shell/Loading";
import { setupPlugins } from "./wizard";
import "./Welcome.css";

/** useFinish marks the wizard done and goes to the page it's given, the library by default. */
export function useFinish() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async (to: string | void) => ({
      settings: must(await api.PATCH("/settings", { body: { onboarding_done: true } })),
      to: to || "/cards",
    }),
    onSuccess: ({ settings, to }) => {
      qc.setQueryData(settingsQuery.queryKey, settings);
      navigate(to, { replace: true });
    },
    meta: { toast: false },
  });
}

/** ResumeWizard opens the wizard where the owner left off: setting up plugins once any are installed, otherwise choosing them. */
export function ResumeWizard() {
  const plugins = useQuery(pluginsQuery);
  if (plugins.error) return <p className="error">{plugins.error.message}</p>;
  if (plugins.isPending) return <Loading />;
  return <Navigate to={setupPlugins(plugins.data ?? []).length ? "/welcome/setup" : "/welcome/plugins"} replace />;
}

/** Welcome is the setup wizard: a rail of steps beside the current one. */
export function Welcome() {
  const plugins = useQuery(pluginsQuery);
  const instances = useQuery(instancesQuery);
  const setUp = new Set((instances.data ?? []).map((i) => i.plugin));
  // The latest connection check of each plugin, so one that can't reach its app isn't ticked off.
  const checks = useMutationState({
    filters: { mutationKey: ["instance-check"] },
    select: (m) => [m.options.mutationKey?.[1], m.state.status] as const,
  });
  const unreachable = new Set(Object.entries(Object.fromEntries(checks)).filter(([, s]) => s === "error").map(([name]) => name));
  const finish = useFinish();
  const sub = (p: { name: string; title: string }) => (
    <NavLink key={p.name} className="sub" to={`/welcome/setup/${encodeURIComponent(p.name)}`}>
      {unreachable.has(p.name) ? "! " : setUp.has(p.name) && "✓ "}
      {p.title}
    </NavLink>
  );
  // The last step has its own button to the library.
  const last = useMatch("/welcome/done");
  return (
    <div className="welcome">
      <nav className="welcome-rail" aria-label="Setup steps">
        <span className="done">✓ Claimed</span>
        <NavLink to="/welcome/plugins">1. Connect your app</NavLink>
        {setupPlugins(plugins.data ?? []).map(sub)}
        <NavLink to="/welcome/cards">2. Bring in cards</NavLink>
        <NavLink to="/welcome/done">3. Start using it</NavLink>
        {setupPlugins(plugins.data ?? [], true).map(sub)}
        {!last && (
          <button className="button" disabled={finish.isPending} onClick={() => finish.mutate()}>
            Finish later
          </button>
        )}
        {finish.error && <p className="error">{finish.error.message}</p>}
      </nav>
      <section className="welcome-step">
        <Outlet />
      </section>
    </div>
  );
}
