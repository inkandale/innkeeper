import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, must, mustOk } from "../api/client";
import { pluginsQuery } from "../api/queries";
import { aiFeature, alternatives, choose, groupCatalog, pickGroups, providerTitles, recommended, startChosen, type Offer } from "./wizard";

/**
 * ChoosePlugins offers the catalog's plugins by category and installs the ones the owner picks: the AI features
 * when ai is set, the rest otherwise.
 */
export function ChoosePlugins({ ai = false }: { ai?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const catalog = useQuery({ queryKey: ["plugin-catalog"], queryFn: async () => must(await api.GET("/plugin-catalog")) });
  const plugins = useQuery(pluginsQuery);
  // Null until the owner changes something, so the recommended plugins start chosen once the catalog loads.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const installed = new Set((plugins.data ?? []).map((p) => p.name));
  const builtin = new Set((plugins.data ?? []).filter((p) => p.builtin).map((p) => p.name));
  const groups = pickGroups(groupCatalog(catalog.data ?? []), (o) => aiFeature(o) === ai);
  const setup = ai ? "/welcome/ai/setup" : "/welcome/setup";
  const chosen = picked ?? startChosen(groups);
  const top = pickGroups(groups, recommended);
  const more = pickGroups(groups, (o) => !recommended(o));

  const install = useMutation({
    mutationFn: async (offers: Offer[]) => {
      const failed: Record<string, string> = {};
      // One at a time, so one failure doesn't stop the rest and each error lands on its card.
      for (const o of offers) {
        try {
          mustOk(
            await api.POST("/plugins/{name}/install", {
              params: { path: { name: o.name } },
              body: { source: o.source, version: o.version },
            }),
          );
        } catch (e) {
          failed[o.name] = (e as Error).message;
        }
      }
      return failed;
    },
    onSuccess: async (failed) => {
      setErrors(failed);
      // The setup step renders from these lists, so a stale one would skip what was just installed.
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["plugins"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["instances"], refetchType: "all" }),
      ]);
      if (Object.keys(failed).length === 0) navigate(setup);
    },
  });

  const offers = groups.flatMap((g) => g.plugins);
  const toggle = (name: string) => setPicked(choose(chosen, name, offers, plugins.data ?? []));
  const pending = offers.filter((o) => chosen.has(o.name) && !installed.has(o.name));
  // Until /plugins answers, an installed plugin would look unchosen and get installed again.
  const locked = !plugins.isSuccess || install.isPending;
  const empty = catalog.isSuccess && groups.length === 0 && !catalog.data?.some((s) => s.error);

  const group = (g: (typeof groups)[number]) => {
    const body = (
      <>
        {alternatives(g) && <p className="muted">Pick the ones you use.</p>}
        <div className="grid">
          {g.plugins.map((p) => {
            const have = installed.has(p.name);
            const errorId = `install-error-${p.name}`;
            if (builtin.has(p.name)) {
              return (
                <div key={p.name} className="offer">
                  <div className="top">
                    <span>{p.title || p.name}</span>
                    <span className="badge">Included</span>
                  </div>
                  <div className="desc">{p.description}</div>
                </div>
              );
            }
            return (
              <div key={p.name}>
                <label className="offer">
                  <div className="top">
                    <span>
                      <input
                        type="checkbox"
                        aria-label={p.title || p.name}
                        aria-describedby={errors[p.name] ? errorId : undefined}
                        checked={have || chosen.has(p.name)}
                        disabled={have || locked}
                        onChange={() => toggle(p.name)}
                      />{" "}
                      {p.title || p.name}
                      {have && <span className="badge">installed</span>}
                    </span>
                  </div>
                  <div className="desc">{p.description}</div>
                  {providerTitles(p, offers).map((t) => (
                    <div key={t} className="needs">
                      Needs {t}
                    </div>
                  ))}
                </label>
                {errors[p.name] && (
                  <p id={errorId} className="error" role="alert">
                    {errors[p.name]}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </>
    );
    // The index's Advanced category holds plugins few owners need, so it starts folded.
    return g.category === "Advanced" ? (
      <details key={g.category} className="more">
        <summary className="group">{g.category}</summary>
        {body}
      </details>
    ) : (
      <div key={g.category}>
        <div className="group">{g.category}</div>
        {body}
      </div>
    );
  };

  return (
    <div className="panel">
      {ai ? (
        <>
          <h2>Turn on AI features</h2>
          <p>
            Optional. These need an AI model: a hosted one with an API key, or one you run yourself, such as Ollama
            or LM Studio. Choosing one also chooses the AI plugin that connects to the model.
          </p>
        </>
      ) : (
        <>
          <h2>Welcome to Innkeeper</h2>
          <p>
            Innkeeper keeps one library of your character cards and lorebooks, in step with the apps you chat in.
          </p>
          <p className="muted">
            Pick the app you chat in. If you only have card files, pick Card import instead. You can turn on AI
            features at the end, and change plugins later in Settings.
          </p>
        </>
      )}
      {catalog.isPending && <p className="muted">Reading the catalog…</p>}
      {(catalog.error ?? plugins.error) && <p className="error">{(catalog.error ?? plugins.error)!.message}</p>}
      {(catalog.data ?? [])
        .filter((s) => s.error)
        .map((s) => (
          <p key={s.source.id} className="error">
            {s.source.id}: {s.error}
          </p>
        ))}
      {empty && <p className="muted">Nothing in the catalog to install. Skip to continue.</p>}
      {(top.length ? top : more).map(group)}
      {top.length > 0 && more.length > 0 && (
        <details className="more">
          <summary>Optional extras</summary>
          {more.map(group)}
        </details>
      )}
      <div className="toolbar">
        {!empty && (
          <button className="button primary" disabled={locked} onClick={() => install.mutate(pending)}>
            {install.isPending ? "Installing…" : pending.length ? "Install and continue" : "Continue"}
          </button>
        )}
        {/* A pending install navigates when it ends, so leaving first would be undone. */}
        <button className="button" disabled={install.isPending} onClick={() => navigate(ai ? "/welcome/done" : setup)}>
          Skip
        </button>
      </div>
    </div>
  );
}
