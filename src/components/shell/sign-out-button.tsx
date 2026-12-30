"use client";

import { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const signOut = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      // A full load drops every cached page that needed the session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <div className="px-0">
      <button type="button" className="nav-item w-full" disabled={busy} onClick={signOut}>
        {busy ? "Signing out" : "Sign out"}
      </button>
      <p role="alert" className="px-3 text-sm text-white empty:hidden">
        {failed ? "Sign out failed. Try again." : null}
      </p>
    </div>
  );
}
