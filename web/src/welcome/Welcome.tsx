import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, NavLink, Outlet, useMatch, useNavigate } from "react-router";
import { api, must } from "../api/client";
import { instancesQuery, pluginsQuery, settingsQuery } from "../api/queries";
import { Loading } from "../shell/Loading";
import { setupPlugins } from "./wizard";
import "./Welcome.css";

/** useFinish marks the wizard done and goes to the library. */
export function useFinish() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async () => must(await api.PATCH("/settings", { body: { onboarding_done: true } })),
    onSuccess: (s) => {
      qc.setQueryData(settingsQuery.queryKey, s);
      navigate("/cards", { replace: true });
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
  const finish = useFinish();
  const chosen = setupPlugins(plugins.data ?? []);
  // The last step has its own Finish button.
  const last = useMatch("/welcome/cards");
  return (
    <div className="welcome">
      <nav className="welcome-rail" aria-label="Setup steps">
        <span className="done">✓ Claimed</span>
        <NavLink to="/welcome/plugins">Choose plugins</NavLink>
        <NavLink to="/welcome/setup">Set up plugins</NavLink>
        {chosen.map((p) => (
          <NavLink key={p.name} className="sub" to={`/welcome/setup/${encodeURIComponent(p.name)}`}>
            {setUp.has(p.name) && "✓ "}
            {p.title}
          </NavLink>
        ))}
        <NavLink to="/welcome/cards">Bring in cards</NavLink>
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
