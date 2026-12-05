import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, importingDocs, must, upload, withCapability } from "../api/client";
import { importText, progressText, useJob, type Job } from "../settings/jobUtil";

type Plugin = { name: string; description?: string; capabilities?: string[] | null; inputs?: string[] | null };
type Instance = { id: number; plugin: string; label: string };

/** Importers are the import instances that take files, page URLs, and their own folder, if any, and what the URL one's plugin says it reads. */
export type Importers = { file?: Instance; url?: Instance; folder?: Instance; urlHelp?: string };

/** importers picks, for each input, the first import instance whose manifest declares it. */
export function importers(instances: Instance[] | null | undefined, plugins: Plugin[] | null | undefined): Importers {
  const inputs = new Map((plugins ?? []).map((p) => [p.name, p.inputs ?? []]));
  const all = withCapability(instances, plugins, "import");
  const url = all.find((i) => inputs.get(i.plugin)?.includes("url"));
  return {
    file: all.find((i) => inputs.get(i.plugin)?.includes("file")),
    url,
    folder: all.find((i) => inputs.get(i.plugin)?.includes("folder")),
    urlHelp: (plugins ?? []).find((p) => p.name === url?.plugin)?.description,
  };
}

/** importedTo is the card an import was about when it had exactly one, else the import's job page. */
function importedTo(j: Job | undefined, id: number): string {
  const cards = (j?.progress as { cards?: number[] } | null)?.cards ?? [];
  return cards.length === 1 ? `/cards/${cards[0]}` : `/settings/jobs/${id}`;
}

/** JobLine is one job's live status, linking to its page, or to wherever to sends the job. */
export function JobLine({ label, id, to, text = importText }: { label: string; id: number; to: string | ((j?: Job) => string); text?: (j: Job) => string }) {
  const j = useJob(id).data;
  return (
    <p>
      <Link to={typeof to === "string" ? to : to(j)}>
        {label}: {j && (text(j) || [j.status, progressText(j)].filter(Boolean).join(" "))}
      </Link>
      {j?.error && <span className="error"> {j.error}</span>}
    </p>
  );
}

/** Upload is a file or page URL sent to an importer, and its job. */
type Upload = { key: number; name: string; job?: number; error?: string };

/** ImportForm imports uploaded files, page URLs, and an importer's folder into library, and lists each one's job. */
export function ImportForm({ file, url, folder, urlHelp, library }: Importers & { library: number }) {
  const qc = useQueryClient();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [pageURL, setPageURL] = useState("");
  const nextKey = useRef(0);

  // Seeds the cache so the job line has a status before its first fetch.
  const track = (job: Job) => {
    qc.setQueryData(["job", job.id], job);
    return job.id;
  };
  // One file at a time: avatars can be large.
  const sendFiles = async (instance_id: number, files: File[]) => {
    const added = files.map((f) => ({ key: nextKey.current++, name: f.name }));
    setUploads((all) => [...all, ...added]);
    for (const [i, f] of files.entries()) {
      let u: Upload = added[i]!;
      try {
        u = { ...u, job: track(must(await api.POST("/imports", { body: { instance_id, library, params: { blob: await upload(f), name: f.name } } }))) };
      } catch (e) {
        u = { ...u, error: (e as Error).message };
      }
      setUploads((all) => all.map((x) => (x.key === u.key ? u : x)));
    }
  };
  const send = async (instance_id: number, name: string, params: Record<string, string>) => {
    let u: Upload = { key: nextKey.current++, name };
    setUploads((all) => [...all, u]);
    try {
      u = { ...u, job: track(must(await api.POST("/imports", { body: { instance_id, library, params } }))) };
    } catch (e) {
      u = { ...u, error: (e as Error).message };
    }
    setUploads((all) => all.map((x) => (x.key === u.key ? u : x)));
  };
  const sending = uploads.some((u) => !u.job && !u.error);

  return (
    <div className="import-form">
      {file && (
        <div>
          <label>
            Upload files
            <input
              type="file"
              multiple
              accept=".png,.json,.charx"
              disabled={sending}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void sendFiles(file.id, files);
              }}
            />
          </label>
          <span className="muted">Cards and lorebooks as PNG, JSON, or CHARX.</span>
        </div>
      )}
      {url && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const page = pageURL.trim();
            void send(url.id, page, { url: page });
            setPageURL("");
          }}
        >
          <label>
            Import from a page URL
            <input
              className="input"
              type="url"
              required
              placeholder="https://chub.ai/characters/…"
              value={pageURL}
              onChange={(e) => setPageURL(e.target.value)}
            />
          </label>
          <button className="button" type="submit" disabled={sending}>
            Import
          </button>
          {urlHelp && <span className="muted">{urlHelp}</span>}
        </form>
      )}
      {folder && (
        <p>
          <button className="button" disabled={sending} onClick={() => void send(folder.id, folder.label, {})}>
            Import folder
          </button>{" "}
          <span className="muted">
            Imports every card and lorebook in {folder.label}'s folder on the server.{" "}
            <a href={importingDocs} target="_blank" rel="noreferrer">
              Where to put files
            </a>
          </span>
        </p>
      )}
      {uploads.map((u) =>
        u.job ? (
          <JobLine key={u.key} label={u.name} id={u.job} to={(j) => importedTo(j, u.job!)} />
        ) : (
          <p key={u.key} className={u.error ? "error" : "muted"}>
            {u.name}: {u.error ?? "uploading…"}
          </p>
        ),
      )}
    </div>
  );
}
