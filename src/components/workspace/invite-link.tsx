import { useState } from "react";
import { Check, Copy, Mail, MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format";

export function inviteUrl(token: string) {
  return `${window.location.origin}/join/${token}`;
}

/** Shows a freshly created invitation link once; the token is never stored in plain text. */
export function InviteLinkDialog({
  invite,
  organizationName,
  onClose,
}: {
  invite: { token: string; email: string; expiresAt: string } | null;
  organizationName: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  if (!invite) return null;
  const url = inviteUrl(invite.token);
  const message = `You're invited to join ${organizationName} on Mizizi. Sign in with ${invite.email} and open: ${url}`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invitation ready</DialogTitle>
          <DialogDescription>
            Send this link to {invite.email}. It works only for that email address and expires on{" "}
            {formatDate(invite.expiresAt)}. For security it is shown only now.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input
            readOnly
            value={url}
            aria-label="Invitation link"
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle aria-hidden="true" /> Share on WhatsApp
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a
              href={`mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(`Join ${organizationName} on Mizizi`)}&body=${encodeURIComponent(message)}`}
            >
              <Mail aria-hidden="true" /> Send by email
            </a>
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
