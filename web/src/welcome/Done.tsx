import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { Link } from "react-router";
import { inkDocs, withCapability } from "../api/client";
import { instancesQuery, pluginsQuery } from "../api/queries";
import { useAppChecks, useFinish } from "./Welcome";
import { setupPlugins } from "./wizard";

/** Done ends the wizard: how to use the library from the apps and from Claude, and the optional AI features. */
export function Done() {
  const finish = useFinish();
  const plugins = useQuery(pluginsQuery);
  const instances = useQuery(instancesQuery);
  const { unreachable } = useAppChecks();
  const apps = withCapability(withCapability(instances.data, plugins.data, "pull"), plugins.data, "push").filter(
    (i) => !unreachable.some((u) => u.id === i.id),
  );
  const ai = setupPlugins(plugins.data ?? [], true);
  return (
    <div className="panel">
      <h2>Start using it</h2>
      {apps.length > 0 && (
        <>
          <h3>Send cards to {apps.map((i) => i.label).join(" and ")}</h3>
          <p>
            Select cards in your library and choose Push. Edit a card in either place, and Sync brings the change
            across.
          </p>
        </>
      )}
      {unreachable.map((i) => (
        <Fragment key={i.id}>
          <h3>Finish connecting {i.label}</h3>
          <p>
            Innkeeper couldn't reach it, so nothing syncs yet.{" "}
            <Link to={`/welcome/setup/${encodeURIComponent(i.plugin)}`}>Fix its connection</Link>
          </p>
        </Fragment>
      ))}
      <h3>Use it from Claude or the command line</h3>
      <p>
        Make an API token in Settings › Access. It comes with the command that adds Innkeeper to Claude Code, and the{" "}
        <a href={inkDocs} target="_blank" rel="noreferrer">
          ink command line
        </a>{" "}
        uses the same token. Other MCP clients connect to <code>{location.origin}/mcp</code>.
      </p>
      <button className="button" disabled={finish.isPending} onClick={() => finish.mutate("/settings/access")}>
        Make a token
      </button>
      <h3>AI features (optional)</h3>
      {ai.length > 0 ? (
        <p>Turned on: {ai.map((p) => p.title).join(", ")}.</p>
      ) : (
        <p className="muted">An AI co-writer, card ratings, and finding similar cards. They need an AI model.</p>
      )}
      <Link className="button" to="/welcome/ai">
        {ai.length > 0 ? "Change AI features" : "Turn on AI features"}
      </Link>
      <p>
        <button className="button primary" disabled={finish.isPending} onClick={() => finish.mutate()}>
          Go to your library
        </button>
      </p>
      {finish.error && <p className="error">{finish.error.message}</p>}
    </div>
  );
}
