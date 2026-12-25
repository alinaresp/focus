"use client";

// Lo que se ve si falla una página entera, sin el marco de la app.
import { PageError } from "../components/api/page-error";

export default function ErrorPage(props: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-4">
      <PageError {...props} />
    </main>
  );
}
