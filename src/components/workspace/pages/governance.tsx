import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Megaphone, Plus, Vote, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  castVote,
  closePoll,
  createAnnouncement,
  createPoll,
  listAnnouncements,
  listPolls,
  setAnnouncementStatus,
} from "@/lib/api/community.functions";
import { formatDateTime, formatRelative } from "@/lib/format";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  formOptional,
  formText,
  FormDialog,
  NativeSelect,
  PageHeading,
  Section,
  StatusBadge,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

export function GovernancePage() {
  return (
    <>
      <PageHeading
        eyebrow="Governance"
        title="Announcements and votes"
        description="Keep everyone informed and make decisions together with secret ballots."
      />
      <Tabs defaultValue="announcements">
        <TabsList>
          <TabsTrigger value="announcements">Announcements</TabsTrigger>
          <TabsTrigger value="votes">Votes</TabsTrigger>
        </TabsList>
        <TabsContent value="announcements" className="mt-4">
          <Announcements />
        </TabsContent>
        <TabsContent value="votes" className="mt-4">
          <Polls />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Announcements() {
  const { can, organization } = useWorkspace();
  const listFn = useServerFn(listAnnouncements);
  const createFn = useServerFn(createAnnouncement);
  const statusFn = useServerFn(setAnnouncementStatus);
  const announcements = useOrgQuery(["announcements"], (organizationId) =>
    listFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [publish, setPublish] = useState(true);
  const manage = can("governance.manage");

  return (
    <Section
      title="Announcements"
      action={
        manage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" /> New announcement
          </Button>
        ) : null
      }
    >
      {announcements.length ? (
        <ul className="space-y-4">
          {announcements.map((a) => (
            <li key={a.id} className="rounded-md border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{a.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {a.authorName ?? "A leader"} ·{" "}
                    {a.published_at
                      ? formatDateTime(a.published_at)
                      : `draft, ${formatRelative(a.created_at)}`}
                    {a.audience === "leaders" ? " · leaders only" : ""}
                  </p>
                </div>
                {a.status === "draft" ? <StatusBadge value="draft" /> : null}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{a.body}</p>
              {manage ? (
                <div className="mt-3 flex gap-2">
                  {a.status === "draft" ? (
                    <Button
                      size="sm"
                      onClick={() =>
                        void run(
                          () =>
                            statusFn({
                              data: {
                                organizationId: organization.id,
                                announcementId: a.id,
                                status: "published",
                              },
                            }),
                          {
                            success: "Announcement published.",
                            invalidate: ["announcements"],
                          },
                        )
                      }
                    >
                      Publish
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void run(
                        () =>
                          statusFn({
                            data: {
                              organizationId: organization.id,
                              announcementId: a.id,
                              status: "archived",
                            },
                          }),
                        {
                          success: "Announcement archived.",
                          invalidate: ["announcements"],
                        },
                      )
                    }
                  >
                    Archive
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Megaphone} title="No announcements yet" />
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="New announcement"
        submitLabel={publish ? "Publish" : "Save draft"}
        wide
        onSubmit={(form) =>
          run(
            () =>
              createFn({
                data: {
                  organizationId: organization.id,
                  title: formText(form, "title"),
                  body: formText(form, "body"),
                  audience: formText(form, "audience") as "all" | "leaders",
                  publish,
                },
              }),
            {
              success: publish ? "Announcement published." : "Draft saved.",
              invalidate: ["announcements"],
            },
          )
        }
      >
        <Field label="Title" htmlFor="an-title">
          <Input id="an-title" name="title" required minLength={3} maxLength={160} />
        </Field>
        <Field label="Message" htmlFor="an-body">
          <Textarea id="an-body" name="body" required minLength={3} maxLength={5000} rows={6} />
        </Field>
        <Field label="Who can see it" htmlFor="an-audience">
          <NativeSelect id="an-audience" name="audience" defaultValue="all">
            <option value="all">Everyone in the workspace</option>
            <option value="leaders">Leaders only</option>
          </NativeSelect>
        </Field>
        <div className="flex items-center gap-2">
          <Checkbox
            id="an-publish"
            checked={publish}
            onCheckedChange={(v) => setPublish(v === true)}
          />
          <Label htmlFor="an-publish" className="font-normal">
            Publish now and notify people
          </Label>
        </div>
      </FormDialog>
    </Section>
  );
}

function Polls() {
  const { can, organization } = useWorkspace();
  const listFn = useServerFn(listPolls);
  const createFn = useServerFn(createPoll);
  const polls = useOrgQuery(["polls"], (organizationId) => listFn({ data: { organizationId } }));
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState(["Yes", "No"]);

  return (
    <Section
      title="Votes"
      description="Ballots are secret: nobody, including leaders, can see how an individual voted."
      action={
        can("governance.manage") ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" /> New vote
          </Button>
        ) : null
      }
    >
      {polls.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {polls.map((p) => (
            <PollCard key={p.id} poll={p} />
          ))}
        </div>
      ) : (
        <EmptyState icon={Vote} title="No votes yet" />
      )}
      <FormDialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) setOptions(["Yes", "No"]);
        }}
        title="New vote"
        submitLabel="Open vote"
        wide
        onSubmit={(form) => {
          const closes = formOptional(form, "closesAt");
          return run(
            () =>
              createFn({
                data: {
                  organizationId: organization.id,
                  title: formText(form, "title"),
                  description: formOptional(form, "description"),
                  options: options.map((o) => o.trim()).filter(Boolean),
                  closesAt: closes ? new Date(closes).toISOString() : undefined,
                },
              }),
            {
              success: "Vote opened.",
              invalidate: ["polls"],
              onSuccess: () => setOptions(["Yes", "No"]),
            },
          );
        }}
      >
        <Field label="Question" htmlFor="poll-title">
          <Input
            id="poll-title"
            name="title"
            required
            minLength={3}
            maxLength={200}
            placeholder="Should we raise the monthly contribution to KES 1,500?"
          />
        </Field>
        <Field label="Background (optional)" htmlFor="poll-desc">
          <Textarea id="poll-desc" name="description" maxLength={3000} rows={3} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Choices</legend>
          {options.map((option, index) => (
            <div key={index} className="flex gap-2">
              <Input
                aria-label={`Choice ${index + 1}`}
                value={option}
                required
                maxLength={200}
                onChange={(e) =>
                  setOptions((current) => current.map((o, i) => (i === index ? e.target.value : o)))
                }
              />
              {options.length > 2 ? (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove choice ${index + 1}`}
                  onClick={() => setOptions((current) => current.filter((_, i) => i !== index))}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          ))}
          {options.length < 10 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOptions((current) => [...current, ""])}
            >
              <Plus aria-hidden="true" /> Add choice
            </Button>
          ) : null}
        </fieldset>
        <Field
          label="Closes (optional)"
          htmlFor="poll-close"
          hint="Leave empty to close it manually."
        >
          <Input id="poll-close" name="closesAt" type="datetime-local" />
        </Field>
      </FormDialog>
    </Section>
  );
}

function PollCard({ poll: p }: { poll: Awaited<ReturnType<typeof listPolls>>[number] }) {
  const { can, organization } = useWorkspace();
  const voteFn = useServerFn(castVote);
  const closeFn = useServerFn(closePoll);
  const { run, pending } = useAction();
  const [choice, setChoice] = useState<string>("");
  const [confirmClose, setConfirmClose] = useState(false);
  const canVote = !p.closed && !p.myOptionId;

  return (
    <article className="rounded-md border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">{p.title}</p>
        <StatusBadge value={p.closed ? "closed" : "open"} />
      </div>
      {p.description ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{p.description}</p>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        {p.totalVotes} vote{p.totalVotes === 1 ? "" : "s"}
        {p.closes_at && !p.closed ? ` · closes ${formatDateTime(p.closes_at)}` : ""}
        {p.myOptionId ? " · you have voted" : ""}
      </p>

      {canVote ? (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!choice) return;
            void run(() => voteFn({ data: { pollId: p.id, optionId: choice } }), {
              success: "Your vote has been recorded.",
              invalidate: ["polls"],
            });
          }}
        >
          <fieldset className="space-y-1.5">
            <legend className="sr-only">Choose one</legend>
            {p.options.map((o) => (
              <label
                key={o.id}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
              >
                <input
                  type="radio"
                  name={`poll-${p.id}`}
                  value={o.id}
                  checked={choice === o.id}
                  onChange={() => setChoice(o.id)}
                  className="accent-primary"
                />
                {o.label}
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">Votes cannot be changed once cast.</p>
          <Button type="submit" size="sm" disabled={!choice || pending}>
            Cast vote
          </Button>
        </form>
      ) : p.resultsVisible ? (
        <ul className="mt-3 space-y-2">
          {p.options.map((o) => {
            const share = p.totalVotes ? Math.round(((o.votes ?? 0) / p.totalVotes) * 100) : 0;
            return (
              <li key={o.id}>
                <div className="flex justify-between text-sm">
                  <span>
                    {o.label}
                    {p.myOptionId === o.id ? (
                      <span className="ml-1 text-xs text-muted-foreground">(your vote)</span>
                    ) : null}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {o.votes ?? 0} · {share}%
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true">
                  <div className="h-2 rounded-full bg-primary" style={{ width: `${share}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Results are shown once you vote or the vote closes.
        </p>
      )}

      {!p.closed && can("governance.manage") ? (
        <Button size="sm" variant="ghost" className="mt-3" onClick={() => setConfirmClose(true)}>
          Close vote
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Close this vote?"
        description="No more votes can be cast and results become visible to everyone."
        confirmLabel="Close vote"
        onConfirm={() =>
          run(() => closeFn({ data: { organizationId: organization.id, pollId: p.id } }), {
            success: "Vote closed.",
            invalidate: ["polls"],
          })
        }
      />
    </article>
  );
}
