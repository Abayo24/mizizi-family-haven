import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Sprout } from "lucide-react";

export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-canvas px-5 py-10 text-foreground">
      <article className="mx-auto max-w-2xl">
        <Link to="/" className="mb-8 inline-flex items-center gap-2 font-semibold">
          <Sprout className="size-5 text-primary" aria-hidden="true" /> Mizizi
        </Link>
        <h1 className="text-3xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated {updated}</p>
        <div className="mt-8 space-y-5 text-sm leading-7 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc">
          {children}
        </div>
      </article>
    </main>
  );
}
