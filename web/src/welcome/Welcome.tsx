import { queryOptions, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, NavLink, Outlet, useMatch, useNavigate } from "react-router";
import { api, must } from "../api/client";
import { instancesQuery, pluginsQuery, settingsQuery } from "../api/queries";
import { Loading } from "../shell/Loading";
import { app, setupPlugins } from "./wizard";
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

/** appCheck reads an app instance's characters, the wizard's test that the app can be reached. The rail and the steps share one answer. */
export const appCheck = (id: number) =>
  queryOptions({
    queryKey: ["instance-check", id],
    queryFn: async () => must(await api.GET("/instances/{id}/cards", { params: { path: { id } } })),
    retry: false,
    staleTime: Infinity,
  });

/** useAppChecks checks every app that's set up, and returns the instances that can't be reached and the ones still being checked. */
export function useAppChecks() {
  const plugins = useQuery(pluginsQuery);
  const instances = useQuery(instancesQuery);
  const apps = (instances.data ?? []).filter((i) => (plugins.data ?? []).some((p) => p.name === i.plugin && app(p)));
  const checks = useQueries({ queries: apps.map((i) => appCheck(i.id)) });
  return {
    unreachable: apps.filter((_, n) => checks[n]!.isError),
    checking: apps.filter((_, n) => checks[n]!.isFetching),
  };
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
  // An app that can't be reached isn't ticked off, nor is one still being checked.
  const checks = useAppChecks();
  const unreachable = new Set(checks.unreachable.map((i) => i.plugin));
  const checking = new Set(checks.checking.map((i) => i.plugin));
  const finish = useFinish();
  const mark = (name: string) => (checking.has(name) ? "" : unreachable.has(name) ? "! " : setUp.has(name) ? "✓ " : "");
  const sub = (p: { name: string; title: string }) => (
    <NavLink key={p.name} className="sub" to={`/welcome/setup/${encodeURIComponent(p.name)}`}>
      {mark(p.name)}
      {p.title}
    </NavLink>
  );
  // The last step has its own button to the library.
  const last = useMatch("/welcome/done");
  return (
    <div className="welcome">
      <nav className="welcome-rail" aria-label="Setup steps">
        <span className="done">✓ Claimed</span>
        <NavLink to="/welcome/plugins">1. Choose what to connect</NavLink>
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
