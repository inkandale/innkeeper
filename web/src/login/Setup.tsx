import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { api, ApiError, firstLoginDocs, must, mustOk } from "../api/client";
import { formFields } from "./fields";
import { Loading } from "../shell/Loading";
import { Mark } from "../shell/Mark";
import "./Login.css";

/** Setup claims a server that has no login provider yet. */
export function Setup() {
  const setup = useQuery({ queryKey: ["setup"], queryFn: async () => must(await api.GET("/setup")) });
  const [chosen, setChosen] = useState<string | null>(null);
  const list = setup.data ?? [];
  const plugin = list.find((p) => p.plugin === chosen) ?? (list.length === 1 ? list[0] : undefined);

  let body;
  if (setup.isPending) body = <Loading />;
  else if (setup.error instanceof ApiError && setup.error.status === 404)
    body = (
      <p>
        This server is already set up. <Link to="/login">Log in</Link>
      </p>
    );
  else if (setup.isError) body = <p className="error">{setup.error.message}</p>;
  else if (list.length === 0)
    body = (
      <p>
        No installed login plugin can claim a server.{" "}
        <a href={firstLoginDocs} target="_blank" rel="noreferrer">
          How to add one
        </a>
      </p>
    );
  else if (!plugin)
    body = (
      <>
        <p>Choose how you'll log in:</p>
        {list.map((p) => (
          <button key={p.plugin} className="button" onClick={() => setChosen(p.plugin)}>
            {p.title}
          </button>
        ))}
      </>
    );
  else body = <ClaimForm plugin={plugin.plugin} form={plugin.form} />;

  return (
    <main className="login">
      <Mark size={40} />
      <h1>Set up Innkeeper</h1>
      {body}
    </main>
  );
}

function ClaimForm({ plugin, form }: { plugin: string; form: unknown }) {
  const navigate = useNavigate();
  // The server log's link carries the code in the fragment.
  const linked = new URLSearchParams(useLocation().hash.slice(1)).get("code") ?? "";
  const fields = formFields(form);
  const claim = useMutation({
    mutationFn: async (data: FormData) => {
      const params = Object.fromEntries(fields.map((f) => [f.name, String(data.get(f.name) ?? "")]));
      mustOk(await api.POST("/setup", { body: { code: String(data.get("code") ?? ""), plugin, params } }));
    },
    onSuccess: () => navigate("/", { replace: true }),
    meta: { toast: false },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    claim.mutate(new FormData(e.currentTarget));
  }

  return (
    <form onSubmit={submit} className="login-form">
      <p>
        Open the link in the server log, or enter the setup code from it, then choose your password. To find it, run:
      </p>
      <pre className="hint">docker compose logs api | grep "setup code"</pre>
      <p className="hint">
        On Kubernetes: <code>kubectl logs deploy/innkeeper -c api | grep "setup code"</code>
      </p>
      <label>
        Setup code
        <input className="input" name="code" required autoComplete="off" defaultValue={linked} />
      </label>
      {fields.map((f) => (
        <label key={f.name}>
          {f.label}
          <input
            className="input"
            name={f.name}
            type={f.type}
            required={f.required}
            autoComplete={f.type === "password" ? "new-password" : f.autoComplete}
          />
        </label>
      ))}
      {claim.isError && <p className="error">{claim.error.message}</p>}
      <button className="button primary" type="submit" disabled={claim.isPending}>
        Claim this server
      </button>
      <p className="hint">
        Or set the password in the deployment with <code>INNKEEPER_OWNER_PASSWORD_HASH</code> and restart. Other login
        providers, such as OIDC, can be added in Settings after setup.
      </p>
    </form>
  );
}
