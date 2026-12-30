"use client";

import { type FormEvent, useState } from "react";
import { safeNextPath } from "@/lib/auth/redirect";

export function LoginForm({ next }: { next?: string }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (password === "") {
      setError("Enter the console password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, next: safeNextPath(next) }),
      });
      const payload = (await response.json()) as { next?: string; message?: string };
      if (response.ok) {
        window.location.assign(safeNextPath(payload.next));
        return;
      }
      setError(
        response.status === 401
          ? "That password is not correct."
          : (payload.message ?? "Sign in failed. Try again."),
      );
    } catch {
      setError("No response from the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  return (
    // method="post" keeps the password out of the address bar if this is submitted before hydration.
    <form className="space-y-3 text-left" method="post" onSubmit={signIn} noValidate>
      <label className="block font-semibold">
        Password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          className="field mt-1 font-normal"
          value={password}
          aria-invalid={error !== null}
          aria-describedby="login-error"
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy ? "Signing in" : "Sign in"}
      </button>
      <p id="login-error" role="alert" className="text-sm font-semibold text-bad empty:hidden">
        {error}
      </p>
    </form>
  );
}
