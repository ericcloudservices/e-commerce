"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { saveProfile } from "../lib/api";
import { getUserManager } from "../lib/auth";

// Cognito sends the visitor back here after sign-in. Finish the sign-in, save the profile (the first time this
// also queues the welcome email), then return to the page they came from.
export default function CallbackPage() {
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    getUserManager()
      .signinRedirectCallback()
      .then(async (user) => {
        if (user.id_token) {
          try {
            await saveProfile(user.id_token);
          } catch {
            // a profile hiccup should not block signing in; it is saved again at the next sign-in
          }
        }

        const state = user.state as { returnTo?: unknown } | undefined;
        const returnTo =
          typeof state?.returnTo === "string" &&
          state.returnTo.startsWith("/") &&
          !state.returnTo.startsWith("//")
            ? state.returnTo
            : "/";

        window.location.replace(returnTo);
      })
      .catch(() => setFailed(true));
  }, []);

  return (
    <main className="mx-auto max-w-2xl px-6 py-20">
      {failed ? (
        <>
          <h1 className="text-3xl font-bold text-gray-900">
            Sign-in didn&apos;t finish
          </h1>
          <p className="mt-4 text-gray-600">
            Something went wrong while signing you in. Please try again.
          </p>
          <Link href="/" className="mt-6 inline-block text-gray-900 underline">
            Return home
          </Link>
        </>
      ) : (
        <p className="text-gray-500">Signing you in…</p>
      )}
    </main>
  );
}
