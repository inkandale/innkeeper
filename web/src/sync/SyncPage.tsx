import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, followers, must, mustOk, withCapability } from "../api/client";
import type { components } from "../api/schema";
import { changeCountsQuery, instancesQuery, librariesQuery, pluginsQuery } from "../api/queries";
import { age, finished, useJob, type Job } from "../settings/jobUtil";
import { useLibrary } from "../shell/library";
import { needsYou, sourceChanges, stateCounts, syncProblem } from "./sync";
import "./Sync.css";
import { toastJob } from "../shell/Toasts";

/** useRun starts a job and watches it until it finishes, then refreshes the page's counts. problem is what a run that succeeded still got wrong. */
function useRun(start: () => Promise<Job>, text: string, problem?: (j: Job) => string) {
  const qc = useQueryClient();
  const [id, setId] = useState<number>();
  const job = useJob(id ?? 0, {
    enabled: id !== undefined,
    follow: false,
    // ponytail: polls every 2s; the job's event stream would also work but holds a connection open.
    // A job that can't be read, such as one pruned since, stops the polling.
    refetchInterval: (q) => (q.state.status === "error" || (q.state.data && finished(q.state.data)) ? false : 2000),
  });
  const done = job.isError || (!!job.data && finished(job.data));
  useEffect(() => {
    if (!done) return;
    setId(undefined);
    for (const queryKey of [["search", "card", "sync-counts"], ["jobs", "target.reconcile"], ["sync", "changes"]])
      void qc.invalidateQueries({ queryKey });
  }, [done, qc]);
  const run = useMutation({
    mutationFn: start,
    onSuccess: (j) => {
      // The response is the job, so a joined run doesn't read as finished from an older fetch.
      qc.setQueryData(["job", j.id], j);
      setId(j.id);
      toastJob(j, text, undefined, problem);
    },
  });
  return { start: () => run.mutate(), busy: run.isPending || id !== undefined };
}

/** Sync lists each target app with how its cards stand, and refreshes or syncs every app at once. */
export function Sync() {
  const instances = useQuery(instancesQuery);
  const plugins = useQuery(pluginsQuery);
  const library = useLibrary();
  const libraryName = useQuery(librariesQuery).data?.find((l) => l.id === library)?.name ?? `library ${library}`;
  const facets = useQuery({
    queryKey: ["search", "card", "sync-counts", library],
    queryFn: async () => must(await api.POST("/cards/search", { body: { library, facets: ["targets"], facets_only: true } })),
  });
  const runs = useQuery({
    queryKey: ["jobs", "target.reconcile"],
    // ponytail: the newest 200 runs across all instances; an instance not run in that window shows Never.
    queryFn: async () => must(await api.GET("/jobs", { params: { query: { kind: "target.reconcile", limit: 200 } } })),
  });
  const changes = useQuery(changeCountsQuery);
  const targets = withCapability(instances.data, plugins.data, "push");
  const follows = followers(instances.data, plugins.data);
  const sourceCount = [...follows].reduce((n, i) => n + sourceChanges(changes.data?.counts[String(i)]), 0);
  // Changes filters to one instance, so several sources link to every change.
  const sourcesLink = follows.size === 1 ? `/sync/changes?instance_id=${[...follows][0]}` : "/sync/changes";
  const cantCheck = targets.some((i) => stateCounts(facets.data?.facets?.targets, i.id).cant_check > 0);

  const refresh = useRun(async () => must(await api.POST("/scans")), "Refreshing every app…");
  const sync = useRun(
    async () => must(await api.POST("/syncs", { body: {} })),
    "Syncing every app…",
    (j) => syncProblem(j, (id) => targets.find((i) => i.id === id)?.label ?? `app ${id}`),
  );
  const checkSources = useRun(
    async () => must(await api.POST("/source-checks", { params: { query: { library } } })),
    `Checking every source in ${libraryName} for updates…`,
  );

  if (instances.isError) return <p className="error page">{instances.error.message}</p>;
  return (
    <section className="page sync">
      <h1>Sync</h1>
      {instances.data && plugins.data && !targets.length && (
        <p>
          No apps yet. Set one up in <Link to="/settings/plugins">Settings</Link>.
        </p>
      )}
      {!!targets.length && (
        <>
          <div className="toolbar">
            <button className="button" disabled={refresh.busy} onClick={refresh.start}>
              Refresh
            </button>
            <button className="button primary" disabled={sync.busy} onClick={sync.start}>
              Sync
            </button>
          </div>
          <p className="muted">
            Refresh checks every app for changes and changes nothing. Sync also brings in edits made only in an app,
            imports characters the library doesn't have, binds characters that match a library card exactly, and lists
            the rest under Needs you.
          </p>
        </>
      )}
      {[facets, runs, changes].map((q, n) => q.isError && <p key={n} className="error">{q.error.message}</p>)}
      {(!!targets.length || !!follows.size) && (
        <p>
          <Link to="/sync/changes">Changes</Link>
        </p>
      )}
      {!!targets.length && (
        <table>
          <thead>
            <tr>
              <th>App</th>
              <th>Up to date</th>
              <th>Needs you</th>
              <th>Edits not pushed</th>
              <th>Missing</th>
              {cantCheck && <th>Can't check</th>}
              <th>Last sync</th>
            </tr>
          </thead>
          <tbody>
            {targets.map((i) => {
              const c = stateCounts(facets.data?.facets?.targets, i.id);
              const last = runs.data?.find((j) => j.instance_id === i.id);
              const wait = facets.isPending;
              const n = changes.data?.counts[String(i.id)] ?? {};
              const queue = (state?: string) => `/sync/changes?instance_id=${i.id}${state ? `&state=${state}` : ""}`;
              return (
                <tr key={i.id}>
                  <td>{i.label}</td>
                  <td>{wait ? "…" : c.in_sync}</td>
                  {changes.data ? (
                    <>
                      <td>
                        <Link to={queue()}>{needsYou(n)}</Link>
                      </td>
                      <td>
                        <Link to={queue("ahead")}>{n.ahead ?? 0}</Link>
                      </td>
                      <td>
                        <Link to={queue("missing")}>{n.missing ?? 0}</Link>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>…</td>
                      <td>…</td>
                      <td>…</td>
                    </>
                  )}
                  {cantCheck && <td>{c.cant_check}</td>}
                  <td>
                    {last ? (
                      <Link className={last.status === "failed" ? "error" : undefined} to={`/sync/reconciles/${last.id}`}>
                        {age(last.created_at)} ago{last.status !== "succeeded" && ` (${last.status})`}
                      </Link>
                    ) : runs.isPending ? (
                      "…"
                    ) : (
                      "Never"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!!follows.size && (
        <section>
          <h2>Sources</h2>
          <div className="toolbar">
            <Link to={sourcesLink}>
              {sourceCount} {sourceCount === 1 ? "change" : "changes"} on their sites
            </Link>
            <button className="button" disabled={checkSources.busy} onClick={checkSources.start}>
              Check for updates
            </button>
          </div>
          {!!changes.data?.gone?.length && <GoneNotice gone={changes.data.gone} />}
        </section>
      )}
    </section>
  );
}

/** GoneNotice names the cards and lorebooks a source check found gone from their sites, which are no longer followed. */
function GoneNotice({ gone }: { gone: components["schemas"]["GoneSource"][] }) {
  const qc = useQueryClient();
  const dismiss = useMutation({
    // Up to the newest shown, so a source found gone after this render stays listed.
    mutationFn: async () => {
      const before = gone.reduce((max, g) => (g.gone_at > max ? g.gone_at : max), "");
      mustOk(await api.POST("/sync/gone/dismiss", { body: { before } }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sync", "changes"] }),
  });
  return (
    <p className="muted">
      {gone.length === 1 ? "1 item is" : `${gone.length} items are`} gone from their sites and no longer followed:{" "}
      {gone.map((g, n) => (
        <span key={`${g.kind}-${g.id}`}>
          {n > 0 && ", "}
          <Link to={`/${g.kind === "lorebook" ? "lorebooks" : "cards"}/${g.id}`}>{g.name || `${g.kind} ${g.id}`}</Link>
        </span>
      ))}
      .{" "}
      <button className="link-button" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>
        Dismiss
      </button>
    </p>
  );
}
