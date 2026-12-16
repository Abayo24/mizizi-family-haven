import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead("Terms of use", "The terms for using Mizizi family workspaces.", { noindex: false }),
  component: Terms,
});

function Terms() {
  return (
    <LegalPage title="Terms of use" updated="16 December 2026">
      <p>By creating an account or joining a family workspace you agree to these terms.</p>
      <h2>Using a workspace</h2>
      <ul>
        <li>Record only accurate information, and only information you are entitled to share.</li>
        <li>Treat other members' details, and especially welfare requests, as confidential.</li>
        <li>Keep your password private. You are responsible for activity under your account.</li>
        <li>
          Officials who create a workspace are responsible for who they invite and which roles they
          give.
        </li>
      </ul>
      <h2>Money</h2>
      <p>
        Mizizi records payments and expenses; it does not hold or move money. A payment counts as
        received only after an authorised official verifies it against the family's M-Pesa or bank
        statement. Welfare approvals record a decision; the family pays out from its own accounts.
      </p>
      <h2>Availability</h2>
      <p>
        We work to keep the service available and your data safe, but the service is provided as is.
        Keep your own copies of important records; officials can export the ledger at any time.
      </p>
      <h2>Ending use</h2>
      <p>
        You can leave a workspace at any time. Workspace officials can suspend access for people who
        misuse it.
      </p>
    </LegalPage>
  );
}
