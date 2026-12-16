import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead("Privacy notice", "How Mizizi handles family and member information.", {
      noindex: false,
    }),
  component: Privacy,
});

function Privacy() {
  return (
    <LegalPage title="Privacy notice" updated="16 December 2026">
      <p>
        Mizizi helps family associations keep membership, contribution, welfare and decision
        records. Each family workspace is run by that family's own officials, who decide what is
        recorded and who is invited. This notice explains what the service stores and how it is
        protected.
      </p>
      <h2>What we store</h2>
      <ul>
        <li>
          Your account: email address, name, and optionally your phone number and an emergency
          contact.
        </li>
        <li>
          Records your family keeps about members: names, contact details, relationships and
          membership status.
        </li>
        <li>
          Money records: dues, payments with their M-Pesa or bank references, receipts and expenses.
        </li>
        <li>
          Welfare requests, including the details and documents members choose to share, and the
          decisions made on them.
        </li>
        <li>
          Events, tasks, announcements, votes (without linking a ballot to the voter in anything
          shown to others) and uploaded documents.
        </li>
        <li>An activity log of changes, kept so families can see who did what.</li>
      </ul>
      <h2>Who can see it</h2>
      <p>
        Only people a family has invited can open its workspace, and each person sees what their
        role allows. Welfare requests are visible only to the member concerned and to officials with
        welfare permissions. Money records are visible to officials with finance permissions;
        members see their own. These rules are enforced by the database itself, not just by the
        screens.
      </p>
      <h2>How it is protected</h2>
      <p>
        Data is encrypted in transit. Files are stored privately and opened through links that
        expire after a minute. Payment and expense records cannot be edited after the fact;
        corrections are made by recorded reversals.
      </p>
      <h2>Your choices</h2>
      <p>
        You can update your profile at any time and leave a workspace from your profile page.
        Records a family keeps about its members and their payments belong to that family's books;
        ask the family's officials to correct or remove information about you. Under the Kenya Data
        Protection Act, 2019, you may ask for access to, correction of, or deletion of your personal
        data, subject to records the family must keep.
      </p>
      <h2>Contact</h2>
      <p>
        For questions about a particular family's records, contact that family's officials. Contact
        details appear on the workspace's account page.
      </p>
    </LegalPage>
  );
}
