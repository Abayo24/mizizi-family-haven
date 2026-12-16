import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ListChecks, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createTask,
  deleteTask,
  listTasks,
  setTaskStatus,
  taskStatuses,
} from "@/lib/api/community.functions";
import { listPeople } from "@/lib/api/workspace.functions";
import { formatDate, humanize, todayInNairobi } from "@/lib/format";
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

type Task = Awaited<ReturnType<typeof listTasks>>[number];

export function TasksPage() {
  const { can, organization, user } = useWorkspace();
  const listFn = useServerFn(listTasks);
  const peopleFn = useServerFn(listPeople);
  const createFn = useServerFn(createTask);
  const tasks = useOrgQuery(["tasks"], (organizationId) => listFn({ data: { organizationId } }));
  const people = useOrgQuery(["people"], (organizationId) =>
    peopleFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"active" | "mine" | "all">("active");

  const visible = tasks.filter((t) => {
    if (filter === "mine")
      return t.assigned_to === user.id && (t.status === "open" || t.status === "in_progress");
    if (filter === "active") return t.status === "open" || t.status === "in_progress";
    return true;
  });

  return (
    <>
      <PageHeading
        eyebrow="Tasks"
        title="Follow-ups"
        description="Action items from meetings and welfare cases, with a clear owner and due date."
      >
        {can("tasks.manage") ? (
          <Button onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" /> New task
          </Button>
        ) : null}
      </PageHeading>
      <Section
        title="Tasks"
        action={
          <NativeSelect
            aria-label="Show"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            className="w-auto"
          >
            <option value="active">Open and in progress</option>
            <option value="mine">Assigned to me</option>
            <option value="all">All tasks</option>
          </NativeSelect>
        }
      >
        {visible.length ? (
          <ul className="divide-y divide-border">
            {visible.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={ListChecks}
            title="Nothing here"
            detail="Tasks assigned to you or created by leaders appear in this list."
          />
        )}
      </Section>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="New task"
        submitLabel="Create task"
        onSubmit={(form) =>
          run(
            () =>
              createFn({
                data: {
                  organizationId: organization.id,
                  title: formText(form, "title"),
                  description: formOptional(form, "description"),
                  dueOn: formOptional(form, "dueOn"),
                  priority: formText(form, "priority") as "low" | "normal" | "high",
                  assignedTo: formOptional(form, "assignedTo"),
                },
              }),
            { success: "Task created.", invalidate: ["tasks"] },
          )
        }
      >
        <Field label="Title" htmlFor="task-title">
          <Input id="task-title" name="title" required minLength={3} maxLength={180} />
        </Field>
        <Field label="Details" htmlFor="task-desc">
          <Textarea id="task-desc" name="description" maxLength={3000} rows={3} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Assign to" htmlFor="task-assignee" className="sm:col-span-3">
            <NativeSelect id="task-assignee" name="assignedTo" defaultValue="">
              <option value="">Nobody yet</option>
              {people
                .filter((p) => p.status === "active")
                .map((p) => (
                  <option key={p.profile_id} value={p.profile_id}>
                    {p.display_name} · {p.role_name}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label="Due" htmlFor="task-due">
            <Input id="task-due" name="dueOn" type="date" min={todayInNairobi()} />
          </Field>
          <Field label="Priority" htmlFor="task-priority">
            <NativeSelect id="task-priority" name="priority" defaultValue="normal">
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </NativeSelect>
          </Field>
        </div>
      </FormDialog>
    </>
  );
}

function TaskRow({ task: t }: { task: Task }) {
  const { can, organization, user } = useWorkspace();
  const statusFn = useServerFn(setTaskStatus);
  const deleteFn = useServerFn(deleteTask);
  const { run, pending } = useAction();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canChange = can("tasks.manage") || t.assigned_to === user.id;
  const overdue =
    t.due_on && t.due_on < todayInNairobi() && (t.status === "open" || t.status === "in_progress");

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {t.title}
          {t.priority === "high" ? <StatusBadge value="high" label="High priority" /> : null}
          {overdue ? <StatusBadge value="overdue" /> : null}
        </p>
        {t.description ? (
          <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{t.description}</p>
        ) : null}
        <p className="mt-1 text-xs text-muted-foreground">
          {t.assigneeName ? `Assigned to ${t.assigneeName}` : "Unassigned"}
          {t.due_on ? ` · due ${formatDate(t.due_on)}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {canChange ? (
          <NativeSelect
            aria-label={`Status of ${t.title}`}
            value={t.status}
            disabled={pending}
            className="w-36"
            onChange={(e) =>
              void run(
                () =>
                  statusFn({
                    data: { taskId: t.id, status: e.target.value as (typeof taskStatuses)[number] },
                  }),
                { invalidate: ["tasks"] },
              )
            }
          >
            {taskStatuses.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <StatusBadge value={t.status} />
        )}
        {can("tasks.manage") ? (
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Delete ${t.title}`}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this task?"
        description="The task is removed for everyone. The activity log keeps a record that it existed."
        confirmLabel="Delete task"
        onConfirm={() =>
          run(() => deleteFn({ data: { organizationId: organization.id, taskId: t.id } }), {
            success: "Task deleted.",
            invalidate: ["tasks"],
          })
        }
      />
    </li>
  );
}
