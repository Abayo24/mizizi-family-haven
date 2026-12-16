import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bell, CheckCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { listNotifications, markNotificationsRead } from "@/lib/api/community.functions";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState, PageHeading, Section, useAction, useOrgQuery } from "../ui";
import { useWorkspace } from "../workspace-context";

/** Only follow links that point inside the app. */
function safeInternalLink(link: string | null) {
  return link && link.startsWith("/") && !link.startsWith("//") ? link : null;
}

export function NotificationsPage() {
  const { organization } = useWorkspace();
  const listFn = useServerFn(listNotifications);
  const markFn = useServerFn(markNotificationsRead);
  const notifications = useOrgQuery(["notifications"], (organizationId) =>
    listFn({ data: { organizationId } }),
  );
  const { run, pending } = useAction();
  const unread = notifications.filter((n) => !n.read_at).length;

  const markRead = (notificationId?: string) =>
    run(() => markFn({ data: { organizationId: organization.id, notificationId } }), {
      invalidate: ["notifications", "unread"],
    });

  return (
    <>
      <PageHeading
        eyebrow="Notifications"
        title="Updates for you"
        description="Payments, welfare decisions, announcements and tasks that involve you."
      >
        {unread ? (
          <Button variant="outline" disabled={pending} onClick={() => void markRead()}>
            <CheckCheck aria-hidden="true" /> Mark all as read
          </Button>
        ) : null}
      </PageHeading>
      <Section title={unread ? `${unread} unread` : "All caught up"}>
        {notifications.length ? (
          <ul className="divide-y divide-border">
            {notifications.map((n) => {
              const link = safeInternalLink(n.link);
              const content = (
                <>
                  <p className={cn("text-sm", n.read_at ? "text-muted-foreground" : "font-medium")}>
                    {n.title}
                  </p>
                  {n.body ? <p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatRelative(n.created_at)}
                  </p>
                </>
              );
              return (
                <li key={n.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <span
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.read_at ? "bg-transparent" : "bg-primary",
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    {link ? (
                      <Link
                        to={link}
                        className="block hover:underline"
                        onClick={() => !n.read_at && void markRead(n.id)}
                      >
                        {content}
                      </Link>
                    ) : (
                      content
                    )}
                  </div>
                  {!n.read_at ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void markRead(n.id)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={Bell} title="No notifications yet" />
        )}
      </Section>
    </>
  );
}
