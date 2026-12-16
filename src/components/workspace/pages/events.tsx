import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, MapPin, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  createEvent,
  eventTypes,
  listEvents,
  respondToEvent,
  setEventStatus,
} from "@/lib/api/community.functions";
import { formatDateTime, humanize } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  formOptional,
  formText,
  FormDialog,
  NativeSelect,
  PageHeading,
  StatusBadge,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

type EventRow = Awaited<ReturnType<typeof listEvents>>[number];

/** Convert a datetime-local value (browser time zone) to an ISO timestamp. */
function localToIso(value: string | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function EventsPage() {
  const { can, organization } = useWorkspace();
  const createFn = useServerFn(createEvent);
  const { run } = useAction();
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageHeading
        eyebrow="Events"
        title="Meetings and family events"
        description="Plan gatherings and see who is coming."
      >
        {can("events.manage") ? (
          <Button onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" /> New event
          </Button>
        ) : null}
      </PageHeading>
      <Tabs defaultValue="upcoming">
        <TabsList>
          <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
          <TabsTrigger value="past">Past</TabsTrigger>
        </TabsList>
        <TabsContent value="upcoming" className="mt-4">
          <EventList scope="upcoming" />
        </TabsContent>
        <TabsContent value="past" className="mt-4">
          <EventList scope="past" />
        </TabsContent>
      </Tabs>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="New event"
        description="Members are notified when an event is created."
        submitLabel="Create event"
        wide
        onSubmit={(form) =>
          run(
            () =>
              createFn({
                data: {
                  organizationId: organization.id,
                  title: formText(form, "title"),
                  eventType: formText(form, "eventType") as (typeof eventTypes)[number],
                  details: formOptional(form, "details"),
                  location: formOptional(form, "location"),
                  startsAt: localToIso(formOptional(form, "startsAt")) ?? "",
                  endsAt: localToIso(formOptional(form, "endsAt")),
                },
              }),
            { success: "Event created.", invalidate: ["events"] },
          )
        }
      >
        <Field label="Title" htmlFor="ev-title">
          <Input
            id="ev-title"
            name="title"
            required
            minLength={3}
            maxLength={160}
            placeholder="Quarterly family meeting"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="ev-type">
            <NativeSelect id="ev-type" name="eventType" defaultValue="meeting">
              {eventTypes.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Location" htmlFor="ev-location">
            <Input
              id="ev-location"
              name="location"
              maxLength={240}
              placeholder="Home, church hall or a video link"
            />
          </Field>
          <Field label="Starts" htmlFor="ev-start">
            <Input id="ev-start" name="startsAt" type="datetime-local" required />
          </Field>
          <Field label="Ends (optional)" htmlFor="ev-end">
            <Input id="ev-end" name="endsAt" type="datetime-local" />
          </Field>
        </div>
        <Field label="Details" htmlFor="ev-details">
          <Textarea
            id="ev-details"
            name="details"
            maxLength={3000}
            rows={4}
            placeholder="Agenda, what to bring, contribution expected"
          />
        </Field>
      </FormDialog>
    </>
  );
}

function EventList({ scope }: { scope: "upcoming" | "past" }) {
  const listFn = useServerFn(listEvents);
  const events = useOrgQuery(["events", scope], (organizationId) =>
    listFn({ data: { organizationId, scope } }),
  );
  if (!events.length) {
    return (
      <div className="rounded-md border border-border bg-card">
        <EmptyState
          icon={CalendarDays}
          title={scope === "upcoming" ? "No upcoming events" : "No past events"}
        />
      </div>
    );
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {events.map((e) => (
        <EventCard key={e.id} event={e} past={scope === "past"} />
      ))}
    </div>
  );
}

const responses = [
  { value: "yes", label: "Going" },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "Can't make it" },
] as const;

function EventCard({ event: e, past }: { event: EventRow; past: boolean }) {
  const { can, organization } = useWorkspace();
  const respondFn = useServerFn(respondToEvent);
  const statusFn = useServerFn(setEventStatus);
  const { run, pending } = useAction();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const active = e.status === "scheduled" && !past;

  return (
    <article className="rounded-md border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{e.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {humanize(e.event_type)} · {formatDateTime(e.starts_at)}
            {e.ends_at ? ` – ${formatDateTime(e.ends_at)}` : ""}
          </p>
        </div>
        {e.status !== "scheduled" ? <StatusBadge value={e.status} /> : null}
      </div>
      {e.location ? (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin className="size-3.5" aria-hidden="true" /> {e.location}
        </p>
      ) : null}
      {e.details ? <p className="mt-2 whitespace-pre-wrap text-sm">{e.details}</p> : null}
      <p className="mt-3 text-xs text-muted-foreground">
        {e.going} going · {e.maybe} maybe · {e.notGoing} not going
      </p>
      {active ? (
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Your response"
        >
          {responses.map((r) => (
            <Button
              key={r.value}
              size="sm"
              variant={e.myResponse === r.value ? "default" : "outline"}
              disabled={pending}
              aria-pressed={e.myResponse === r.value}
              className={cn(e.myResponse === r.value && "pointer-events-none")}
              onClick={() =>
                void run(() => respondFn({ data: { eventId: e.id, response: r.value } }), {
                  invalidate: ["events"],
                })
              }
            >
              {r.label}
            </Button>
          ))}
          {can("events.manage") ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive"
              onClick={() => setConfirmCancel(true)}
            >
              Cancel event
            </Button>
          ) : null}
        </div>
      ) : null}
      {past && e.status === "scheduled" && can("events.manage") ? (
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          onClick={() =>
            void run(
              () =>
                statusFn({
                  data: { organizationId: organization.id, eventId: e.id, status: "completed" },
                }),
              { success: "Marked as held.", invalidate: ["events"] },
            )
          }
        >
          Mark as held
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this event?"
        description="Members will see it as cancelled. This cannot be undone; create a new event if plans change again."
        confirmLabel="Cancel event"
        onConfirm={() =>
          run(
            () =>
              statusFn({
                data: { organizationId: organization.id, eventId: e.id, status: "cancelled" },
              }),
            { success: "Event cancelled.", invalidate: ["events"] },
          )
        }
      />
    </article>
  );
}
