import { useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, humanize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "./workspace-context";

// ---------------------------------------------------------------------------------------
// Data hooks
// ---------------------------------------------------------------------------------------

/** Suspense query scoped to the active organization: key ["org", orgId, ...key]. */
export function useOrgQuery<T>(
  key: readonly unknown[],
  fetcher: (organizationId: string) => Promise<T>,
) {
  const { organization } = useWorkspace();
  return useSuspenseQuery({
    queryKey: ["org", organization.id, ...key],
    queryFn: () => fetcher(organization.id),
  }).data;
}

/**
 * Run a mutation with a pending flag, a toast for the outcome, and cache invalidation of the
 * given organization-scoped keys (["org", orgId, key]). Returns true on success.
 */
export function useAction() {
  const queryClient = useQueryClient();
  const { organization } = useWorkspace();
  const [pending, setPending] = useState(false);

  const run = async (
    action: () => Promise<unknown>,
    options: { success?: string; invalidate?: string[]; onSuccess?: () => void } = {},
  ) => {
    setPending(true);
    try {
      await action();
      if (options.success) toast.success(options.success);
      await Promise.all(
        [...(options.invalidate ?? []), "summary"].map((key) =>
          queryClient.invalidateQueries({ queryKey: ["org", organization.id, key] }),
        ),
      );
      options.onSuccess?.();
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setPending(false);
    }
  };

  return { run, pending };
}

// ---------------------------------------------------------------------------------------
// Form helpers
// ---------------------------------------------------------------------------------------
export function formText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function formOptional(form: FormData, name: string) {
  const value = formText(form, name);
  return value === "" ? undefined : value;
}

export function formNumber(form: FormData, name: string) {
  const value = formText(form, name).replace(/,/g, "");
  if (value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function NativeSelect({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function SubmitButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </Button>
  );
}

// ---------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------
export function PageHeading({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {eyebrow}
        </p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{title}</h1>
        {description ? (
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children ? <div className="flex shrink-0 flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("rounded-md border border-border bg-card p-4 shadow-sm sm:p-5", className)}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  detail,
  children,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-36 flex-col items-center justify-center px-4 py-7 text-center">
      <span className="flex size-10 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-medium">{title}</p>
      {detail ? (
        <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{detail}</p>
      ) : null}
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

const toneClasses = {
  neutral: "bg-muted text-muted-foreground",
  good: "bg-panel-green text-foreground",
  warn: "bg-panel-yellow text-foreground",
  bad: "bg-destructive/10 text-destructive",
  info: "bg-panel-blue text-foreground",
  accent: "bg-panel-pink text-foreground",
} as const;

const statusTones: Record<string, keyof typeof toneClasses> = {
  active: "good",
  verified: "good",
  paid: "good",
  approved: "good",
  disbursed: "good",
  done: "good",
  published: "good",
  accepted: "good",
  completed: "good",
  yes: "good",
  pending: "warn",
  partial: "warn",
  submitted: "warn",
  under_review: "warn",
  info_requested: "warn",
  in_progress: "info",
  open: "info",
  scheduled: "info",
  draft: "neutral",
  high: "accent",
  urgent: "bad",
  overdue: "bad",
  rejected: "bad",
  reversed: "bad",
  suspended: "bad",
  cancelled: "neutral",
  revoked: "neutral",
  expired: "neutral",
  archived: "neutral",
  waived: "neutral",
  closed: "neutral",
  left: "neutral",
  deceased: "neutral",
};

export function StatusBadge({
  value,
  tone,
  label,
}: {
  value: string;
  tone?: keyof typeof toneClasses;
  label?: string;
}) {
  const resolved = tone ?? statusTones[value] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-medium",
        toneClasses[resolved],
      )}
    >
      {label ?? humanize(value)}
    </span>
  );
}

export function StatCard({
  label,
  value,
  note,
  icon: Icon,
  panel,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: LucideIcon;
  panel: string;
}) {
  return (
    <article className={cn("min-h-32 rounded-md border border-border p-4", panel)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{label}</p>
        <Icon className="size-4 shrink-0 text-foreground/65" aria-hidden="true" />
      </div>
      <p className="mt-4 text-2xl font-semibold tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-xs text-foreground/65">{note}</p> : null}
    </article>
  );
}

export function TableWrap({
  children,
  minWidth = 680,
}: {
  children: ReactNode;
  minWidth?: number;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        "border-b border-border pb-3 pr-4 text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <td className={cn("border-b border-border py-3 pr-4 align-top", className)}>{children}</td>
  );
}

// ---------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------

/** Ask for a reason before an irreversible or sensitive action (reject, reverse, waive). */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = true,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: (reason: string) => Promise<boolean>;
}) {
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reason = formText(new FormData(event.currentTarget), "reason");
    setPending(true);
    const ok = await onConfirm(reason);
    setPending(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-1.5">
            <Label htmlFor="reason-input">Reason</Label>
            <Textarea
              id="reason-input"
              name="reason"
              required
              minLength={3}
              maxLength={1000}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <SubmitButton pending={pending} variant={destructive ? "destructive" : "default"}>
              {confirmLabel}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<boolean>;
}) {
  const [pending, setPending] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              const ok = await onConfirm();
              setPending(false);
              if (ok) onOpenChange(false);
            }}
          >
            {pending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A dialog that hosts a form; closes itself when the submit handler resolves true. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  onSubmit,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  submitLabel: string;
  onSubmit: (form: FormData) => Promise<boolean>;
  children: ReactNode;
  wide?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    const ok = await onSubmit(new FormData(event.currentTarget));
    setPending(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-h-[90vh] overflow-y-auto", wide && "sm:max-w-2xl")}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <div className="my-5 grid gap-4">{children}</div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Notice({
  tone = "info",
  icon: Icon,
  children,
}: {
  tone?: "info" | "warn";
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex items-start gap-3 rounded-md border p-3 text-sm",
        tone === "warn" ? "border-panel-yellow bg-panel-yellow" : "border-panel-blue bg-panel-blue",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
