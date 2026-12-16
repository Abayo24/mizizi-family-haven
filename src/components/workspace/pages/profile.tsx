import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { leaveOrganization, updateMyProfile } from "@/lib/api/workspace.functions";
import { errorMessage } from "@/lib/format";
import {
  ConfirmDialog,
  Field,
  formOptional,
  formText,
  PageHeading,
  Section,
  SubmitButton,
} from "../ui";
import { OrganizationSetup } from "../workspace-shell";
import { useWorkspace } from "../workspace-context";

export const MIN_PASSWORD_LENGTH = 10;

export function ProfilePage() {
  const { user, profile, organization } = useWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const saveFn = useServerFn(updateMyProfile);
  const leaveFn = useServerFn(leaveOrganization);
  const [saving, setSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  return (
    <>
      <PageHeading
        eyebrow="Account"
        title="Profile and security"
        description="Your details are shared with the leaders of the workspaces you belong to."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Your details">
          <form
            className="grid gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              setSaving(true);
              try {
                await saveFn({
                  data: {
                    displayName: formText(form, "displayName"),
                    phone: formOptional(form, "phone"),
                    emergencyContactName: formOptional(form, "emergencyContactName"),
                    emergencyContactPhone: formOptional(form, "emergencyContactPhone"),
                  },
                });
                await queryClient.invalidateQueries({
                  queryKey: ["workspace", "profile", user.id],
                });
                toast.success("Profile saved.");
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setSaving(false);
              }
            }}
          >
            <Field label="Email">
              <Input value={user.email ?? ""} readOnly disabled />
            </Field>
            <Field label="Full name" htmlFor="pf-name">
              <Input
                id="pf-name"
                name="displayName"
                required
                maxLength={120}
                defaultValue={profile?.display_name ?? ""}
                autoComplete="name"
              />
            </Field>
            <Field label="Phone" htmlFor="pf-phone">
              <Input
                id="pf-phone"
                name="phone"
                type="tel"
                maxLength={40}
                defaultValue={profile?.phone ?? ""}
                autoComplete="tel"
                placeholder="07xx xxx xxx"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Emergency contact" htmlFor="pf-ec-name">
                <Input
                  id="pf-ec-name"
                  name="emergencyContactName"
                  maxLength={120}
                  defaultValue={profile?.emergency_contact_name ?? ""}
                />
              </Field>
              <Field label="Emergency contact phone" htmlFor="pf-ec-phone">
                <Input
                  id="pf-ec-phone"
                  name="emergencyContactPhone"
                  type="tel"
                  maxLength={40}
                  defaultValue={profile?.emergency_contact_phone ?? ""}
                />
              </Field>
            </div>
            <div>
              <SubmitButton pending={saving}>Save profile</SubmitButton>
            </div>
          </form>
        </Section>

        <div className="space-y-5">
          <Section title="Change password">
            <form
              className="grid gap-4"
              onSubmit={async (event) => {
                event.preventDefault();
                const formElement = event.currentTarget;
                const form = new FormData(formElement);
                const password = formText(form, "password");
                if (password.length < MIN_PASSWORD_LENGTH) {
                  toast.error(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
                  return;
                }
                if (password !== formText(form, "confirm")) {
                  toast.error("The passwords do not match.");
                  return;
                }
                setChangingPassword(true);
                const { error } = await supabase.auth.updateUser({ password });
                setChangingPassword(false);
                if (error) {
                  toast.error(error.message || "Your password could not be changed.");
                  return;
                }
                formElement.reset();
                toast.success("Password changed.");
              }}
            >
              <Field
                label="New password"
                htmlFor="pf-pass"
                hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              >
                <Input
                  id="pf-pass"
                  name="password"
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  maxLength={72}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirm new password" htmlFor="pf-pass2">
                <Input
                  id="pf-pass2"
                  name="confirm"
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  maxLength={72}
                  autoComplete="new-password"
                />
              </Field>
              <div>
                <SubmitButton pending={changingPassword}>Change password</SubmitButton>
              </div>
            </form>
          </Section>

          <Section
            title={`Leave ${organization.name}`}
            description="You lose access to this workspace. Your member record, payments and history stay with the family for their records."
          >
            <Button
              variant="outline"
              className="text-destructive"
              onClick={() => setConfirmLeave(true)}
            >
              Leave workspace
            </Button>
          </Section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={`Leave ${organization.name}?`}
        description="You will need a new invitation to come back. If you are the only administrator, appoint someone else first."
        confirmLabel="Leave workspace"
        onConfirm={async () => {
          try {
            await leaveFn({ data: { organizationId: organization.id } });
            window.localStorage.removeItem("mizizi.activeOrganization");
            queryClient.removeQueries({ queryKey: ["org"] });
            await queryClient.invalidateQueries({
              queryKey: ["workspace", "organizations", user.id],
            });
            toast.success(`You have left ${organization.name}.`);
            await navigate({ to: "/dashboard", replace: true });
            return true;
          } catch (error) {
            toast.error(errorMessage(error));
            return false;
          }
        }}
      />
    </>
  );
}

export function NewWorkspacePage() {
  const { user, setActiveOrganizationId } = useWorkspace();
  const queryClient = useQueryClient();
  return (
    <OrganizationSetup
      user={user}
      standalone={false}
      onCreated={(organizationId) => {
        queryClient.removeQueries({ queryKey: ["org"] });
        setActiveOrganizationId(organizationId);
      }}
    />
  );
}
