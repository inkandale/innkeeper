import { useEffect, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { api, must } from "../api/client";
import { instancesQuery, pluginsQuery } from "../api/queries";
import { InstanceForm } from "../settings/Instance";
import { type InstanceInfo, type Plugin } from "../settings/Plugins";
import { orderedProperties, type Schema } from "../settings/SchemaForm";
import { appCheck } from "./Welcome";
import { app, nextStep, setupPlugins } from "./wizard";
import { count } from "../shell/count";
import { Loading } from "../shell/Loading";

/** SetUpPlugins sets up an instance of each chosen plugin, one plugin per page: the AI features when ai is set. */
export function SetUpPlugins({ ai = false }: { ai?: boolean }) {
  const { plugin: name } = useParams();
  const plugins = useQuery(pluginsQuery);
  const instances = useQuery(instancesQuery);
  const failed = plugins.error ?? instances.error;
  if (failed) return <p className="error">{failed.message}</p>;
  if (plugins.isPending || instances.isPending) return <Loading />;
  const installed = plugins.data ?? [];
  const all = instances.data ?? [];
  if (!name) return <Navigate to={nextStep(installed, all, undefined, ai)} replace />;
  const plugin = [...setupPlugins(installed), ...setupPlugins(installed, true)].find((p) => p.name === name);
  if (!plugin) return <p className="error">No plugin named {name} is installed.</p>;
  return (
    <PluginStep
      key={name}
      plugin={plugin}
      providers={installed.filter((p) => plugin.needs?.some((need) => p.capabilities?.includes(need)))}
      done={all.filter((i) => i.plugin === name)}
      next={nextStep(installed, all, name)}
      skip={nextStep(installed, [], name)}
    />
  );
}

/** useMissingServices is plugin's required instance pickers that nothing set up can fill yet, and whether that's being rechecked. */
function useMissingServices(plugin: Plugin): { missing?: [string, Schema][]; checking: boolean } {
  const schema = plugin.config as Schema | undefined;
  const pickers = orderedProperties(schema).filter(([k, s]) => schema?.required?.includes(k) && s.format === "instance" && s["x-offers"]);
  // Keyed like the form's own pickers, so they share the list and saving an instance refreshes both.
  const offering = useQueries({
    queries: pickers.map(([, s]) => ({
      queryKey: ["instances", { offers: s["x-offers"] }],
      queryFn: async () => ({ offers: s["x-offers"], list: must(await api.GET("/instances", { params: { query: { offers: s["x-offers"]! } } })) }),
    })),
  });
  const checking = offering.some((q) => q.isFetching);
  if (offering.some((q) => q.isPending)) return { checking };
  return { missing: pickers.filter((_, i) => offering[i]!.data?.list?.length === 0), checking };
}

/**
 * PluginStep sets up one plugin, then checks it can reach its app if it reads one. Next skips plugins already
 * set up; skip goes to the next plugin in the list.
 */
function PluginStep({
  plugin,
  providers,
  done,
  next,
  skip,
}: {
  plugin: Plugin;
  /** The installed plugins that meet plugin's needs. */
  providers: Plugin[];
  done: InstanceInfo[];
  next: string;
  skip: string;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [created, setCreated] = useState<InstanceInfo>();
  const [editing, setEditing] = useState(false);
  const { missing, checking } = useMissingServices(plugin);
  // An app set up on an earlier visit is checked again, so a connection that failed then doesn't pass for working.
  const saved = created ?? (app(plugin) ? done[0] : undefined);
  const check = useQuery({ ...appCheck(saved?.id ?? 0), enabled: !!saved });
  const afterSave = (inst: InstanceInfo) => {
    setEditing(false);
    if (!app(plugin)) return navigate(next);
    setCreated(inst);
    void qc.invalidateQueries({ queryKey: appCheck(inst.id).queryKey });
  };

  // Nothing to ask for, so create the instance straight away.
  const bare = !Object.keys((plugin.config as Schema | undefined)?.properties ?? {}).length && !plugin.secrets?.length;
  const create = useMutation({
    mutationFn: async () => must(await api.POST("/instances", { body: { plugin: plugin.name } })),
    meta: { toast: false },
    onSuccess: (inst) => {
      qc.invalidateQueries({ queryKey: ["instances"] });
      afterSave(inst);
    },
  });
  // A ref, not state, so StrictMode's second effect run doesn't create a second instance.
  const started = useRef(false);
  useEffect(() => {
    if (!bare || done.length > 0 || started.current) return;
    started.current = true;
    create.mutate();
  }, [bare, done.length, create]);

  if (saved && editing) {
    return (
      <div className="panel">
        <InstanceForm plugin={plugin} instance={saved} onSaved={afterSave} cancelTo={null} />
      </div>
    );
  }
  if (saved) {
    return (
      <div className="panel">
        <h2>{saved.label}</h2>
        {check.isFetching && <p className="muted">Checking the connection…</p>}
        {!check.isFetching && check.isSuccess && (
          <>
            <p>✓ Connected</p>
            <p className="muted">
              Found {count(check.data?.length ?? 0, "character")} in {saved.label} to bring into your library.
            </p>
            <button className="button primary" onClick={() => navigate(next)}>
              Next
            </button>
          </>
        )}
        {!check.isFetching && check.isError && (
          <>
            <p className="error">Innkeeper couldn't read {saved.label}'s characters.</p>
            <p className="muted">{check.error.message}</p>
            <div className="toolbar">
              <button className="button" onClick={() => void check.refetch()}>
                Retry
              </button>
              <button className="button" onClick={() => setEditing(true)}>
                Edit
              </button>
              <Link className="button" to={skip}>
                Skip
              </Link>
            </div>
          </>
        )}
      </div>
    );
  }
  if (done.length > 0) {
    return (
      <div className="panel">
        <h2>{plugin.title}</h2>
        {done.map((i) => (
          <p key={i.id}>✓ {i.label}</p>
        ))}
        <Link className="button primary" to={next}>
          Next
        </Link>
      </div>
    );
  }
  if (bare) {
    return (
      <div className="panel">
        <h2>{plugin.title}</h2>
        {create.error ? <p className="error">{create.error.message}</p> : <p className="muted">Setting up…</p>}
        {create.error && (
          <div className="toolbar">
            <button className="button" disabled={create.isPending} onClick={() => create.mutate()}>
              Retry
            </button>
            <Link className="button" to={skip}>
              Skip this plugin
            </Link>
          </div>
        )}
      </div>
    );
  }
  if (missing === undefined) return <Loading />;
  const [need] = missing;
  if (need && providers.length > 0) return <ProviderStep plugin={plugin} need={need} provider={providers[0]!} checking={checking} skip={skip} />;
  return (
    <div className="panel">
      {plugin.description && <p className="muted">{plugin.description}</p>}
      <InstanceForm plugin={plugin} onSaved={afterSave} cancelTo={null} />
      <Link className="button" to={skip}>
        Skip this plugin
      </Link>
    </div>
  );
}

/**
 * ProviderStep sets up the connection plugin needs before plugin's own form, such as a second AI connection
 * for embeddings. It keeps editing the connection it made until that offers what the field needs.
 */
function ProviderStep({
  plugin,
  need,
  provider,
  checking,
  skip,
}: {
  plugin: Plugin;
  need: [string, Schema];
  provider: Plugin;
  checking: boolean;
  skip: string;
}) {
  const [made, setMade] = useState<InstanceInfo>();
  const [key, field] = need;
  return (
    <div className="panel">
      <h2>First, a connection for {plugin.title}</h2>
      <p>
        Set up the <strong>{field.title ?? key}</strong> that {plugin.title} needs
        {field.description ? `: ${field.description}` : "."}
      </p>
      {made && !checking && (
        <p className="error" role="alert">
          {made.label} doesn't offer that yet. Change what it provides, then save again.
        </p>
      )}
      <InstanceForm
        key={made?.id}
        plugin={provider}
        instance={made}
        preset={offering(provider.config as Schema | undefined, field["x-offers"])}
        onSaved={setMade}
        cancelTo={null}
      />
      <Link className="button" to={skip}>
        Skip this plugin
      </Link>
    </div>
  );
}

/** offering is the config that makes a new instance offer service: the choice its schema marks with that x-offers. */
export function offering(schema: Schema | undefined, service: string | undefined): Record<string, unknown> | undefined {
  for (const [key, prop] of Object.entries(schema?.properties ?? {})) {
    const choice = (prop.items ?? prop).oneOf?.find((o) => o["x-offers"] === service);
    if (choice) return { [key]: prop.type === "array" ? [choice.const] : choice.const };
  }
  return undefined;
}
