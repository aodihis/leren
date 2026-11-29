import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  RichTextEditor,
  Tabs,
  TabsContent,
  Textarea,
} from "@leren/ui";
import type { ValidateAddress } from "@leren/ui";
import {
  REPLY_PLACEHOLDER,
  countReplyPlaceholders,
  isAbsoluteLink,
  isExternalImageSrc,
} from "@leren/inbox/email-template-rules";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Node } from "@tiptap/react";
import type { InferRequestType } from "hono/client";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { api } from "../../modules/api/api-client";
import { loadEmailTemplatesOrNone } from "../../modules/email-templates/load-email-templates";
import type { EmailTemplate } from "../../modules/email-templates/types";
import { PageTabsList } from "../../modules/layout/components/page-tabs-list";
import { StickyPageHeader } from "../../modules/layout/components/sticky-page-header";

type ProfileValues = InferRequestType<typeof api.api.me.$patch>["json"];

type TabName = "profile" | "email-templates";

const TABS: { value: TabName; label: string }[] = [
  { value: "profile", label: "Profile" },
  { value: "email-templates", label: "Email templates" },
];

const PROFILE_FORM_ID = "profile-form";

export const Route = createFileRoute("/_authed/profile")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabName } => ({
    tab: search.tab === "email-templates" ? "email-templates" : undefined,
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab }),
  loader: ({ deps }) => (deps.tab === "email-templates" ? loadEmailTemplatesOrNone() : []),
  component: ProfilePage,
});

/**
 * The reply placeholder as one atomic block. It is stored as `<p>{reply}</p>`, the form that puts
 * the paragraphs of a reply between the blocks of the email template (decision 0072), and a
 * paragraph that holds only the placeholder is read back as this node.
 */
const ReplyPlaceholder = Node.create({
  name: "replyPlaceholder",
  group: "block",
  atom: true,
  parseHTML: () => [
    {
      tag: "p",
      priority: 60,
      getAttrs: (element) => (element.textContent?.trim() === REPLY_PLACEHOLDER ? null : false),
    },
  ],
  renderHTML: () => ["p", REPLY_PLACEHOLDER],
  addNodeView: () => () => {
    const dom = document.createElement("p");
    const chip = document.createElement("span");

    chip.className = "rounded-full bg-brand-soft px-2 py-0.5 font-mono text-label text-brand";
    chip.textContent = REPLY_PLACEHOLDER;
    dom.contentEditable = "false";
    dom.append(chip);

    return { dom };
  },
});

/**
 * The body of a new email template: only the reply. The reply already has its greeting and its
 * sign-off, so the user adds what goes around them, such as a logo or a footer.
 */
const NEW_TEMPLATE_BODY = `<p>${REPLY_PLACEHOLDER}</p>`;

type EmailTemplateValues = InferRequestType<(typeof api.api)["email-templates"]["$post"]>["json"];

const EDITOR_EXTENSIONS = [ReplyPlaceholder];

/** Refuses an address that the API would remove from the email template (decision 0072). */
const validateAddress: ValidateAddress = (kind, address) => {
  if (kind === "image") {
    return isExternalImageSrc(address) ? null : "Enter an image address that starts with https://";
  }

  return isAbsoluteLink(address)
    ? null
    : "Enter a link that starts with https://, http:// or mailto:";
};

interface EmailTemplateDialogProps {
  emailTemplate: EmailTemplate | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/**
 * Creates an email template, or replaces `emailTemplate` when it is given. The API checks that the
 * body holds the reply placeholder exactly once, and its message is shown under the body.
 */
function EmailTemplateDialog({ emailTemplate, onClose, onSaved }: EmailTemplateDialogProps) {
  const form = useForm<EmailTemplateValues>({
    defaultValues: {
      name: emailTemplate?.name ?? "",
      body: emailTemplate?.body ?? NEW_TEMPLATE_BODY,
    },
  });

  async function handleSubmit(values: EmailTemplateValues) {
    const endpoint = api.api["email-templates"];

    const response = emailTemplate
      ? await endpoint[":id"].$put({ param: { id: emailTemplate.id }, json: values })
      : await endpoint.$post({ json: values });

    if (response.status === 400) {
      const { fieldErrors } = await response.json();
      const rejected = (["name", "body"] as const).filter((field) => fieldErrors[field]?.[0]);

      for (const field of rejected) {
        form.setError(field, { message: fieldErrors[field]?.[0] });
      }

      if (rejected.length === 0) {
        form.setError("root", { message: "Could not save the email template" });
      }

      return;
    }

    if (!response.ok) {
      form.setError("root", { message: "Could not save the email template" });

      return;
    }

    await onSaved();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <Form {...form}>
          <form className="space-y-5" onSubmit={form.handleSubmit(handleSubmit)}>
            <DialogHeader>
              <DialogTitle>
                {emailTemplate ? "Edit email template" : "New email template"}
              </DialogTitle>
              <DialogDescription>
                The frame around a reply. The reply goes where the reply placeholder is.
              </DialogDescription>
            </DialogHeader>
            {form.formState.errors.root && (
              <Alert variant="destructive">
                <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
              </Alert>
            )}
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Company footer" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Body</FormLabel>
                  <FormControl>
                    <RichTextEditor
                      defaultValue={field.value}
                      onChange={field.onChange}
                      extensions={EDITOR_EXTENSIONS}
                      validateAddress={validateAddress}
                      aria-label="Body"
                      renderToolbarEnd={(editor) => (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={countReplyPlaceholders(field.value) > 0}
                          onClick={() =>
                            editor
                              .chain()
                              .focus()
                              .insertContent({ type: ReplyPlaceholder.name })
                              .run()
                          }
                        >
                          Insert reply
                        </Button>
                      )}
                    />
                  </FormControl>
                  <FormDescription>
                    The reply goes where the placeholder is, with its own greeting and sign-off. Add
                    what goes around it, such as a logo or a footer.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {emailTemplate ? "Save changes" : "Create email template"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteEmailTemplateDialogProps {
  emailTemplate: EmailTemplate;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}

/**
 * Asks before an email template is deleted. When an enabled playbook that is in or before its
 * period uses it, the dialog names those playbooks, because they will reply without one.
 */
function DeleteEmailTemplateDialog({
  emailTemplate,
  onClose,
  onDeleted,
}: DeleteEmailTemplateDialogProps) {
  const [failed, setFailed] = useState(false);
  const inUse = emailTemplate.playbooks.filter((playbook) => playbook.inUse);

  async function handleDelete() {
    const response = await api.api["email-templates"][":id"].$delete({
      param: { id: emailTemplate.id },
    });

    if (!response.ok) {
      setFailed(true);

      return;
    }

    await onDeleted();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {emailTemplate.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {inUse.length > 0
              ? "These playbooks are enabled and use this email template. They will reply without one."
              : "Playbooks that chose this email template will reply without one."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {inUse.length > 0 && (
          <ul className="list-disc space-y-1 pl-6 text-body-sm">
            {inUse.map((playbook) => (
              <li key={playbook.id}>{playbook.topic}</li>
            ))}
          </ul>
        )}
        {failed && (
          <Alert variant="destructive">
            <AlertDescription>Could not delete the email template</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            Delete email template
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type OpenDialog =
  | { kind: "none" }
  | { kind: "edit"; emailTemplate: EmailTemplate | null }
  | { kind: "delete"; emailTemplate: EmailTemplate };

/**
 * Lists the user's email templates and creates, edits and deletes them. A saved change reloads the
 * route, so the list shows what the API stored.
 */
function EmailTemplatesSection({ emailTemplates }: { emailTemplates: EmailTemplate[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<OpenDialog>({ kind: "none" });

  const close = () => setDialog({ kind: "none" });

  async function handleChanged() {
    close();
    await router.invalidate();
  }

  return (
    <section className="max-w-xl space-y-4 pb-12 pt-6" aria-label="Email templates">
      <div className="flex items-center justify-between gap-4">
        <p className="text-body-sm text-ink-muted">
          A frame around replies, such as a logo or a footer. A playbook chooses one.
        </p>
        <Button type="button" onClick={() => setDialog({ kind: "edit", emailTemplate: null })}>
          New email template
        </Button>
      </div>
      {emailTemplates.length === 0 ? (
        <p className="rounded-lg border bg-surface p-4 text-body-sm text-ink-muted">
          You have no email templates yet.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-surface">
          {emailTemplates.map((emailTemplate) => (
            <li key={emailTemplate.id} className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{emailTemplate.name}</p>
                <p className="text-body-sm text-ink-muted">
                  {emailTemplate.playbooks.length === 1
                    ? "Used by 1 playbook"
                    : `Used by ${emailTemplate.playbooks.length} playbooks`}
                </p>
              </div>
              <div className="flex flex-none gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Edit ${emailTemplate.name}`}
                  onClick={() => setDialog({ kind: "edit", emailTemplate })}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Delete ${emailTemplate.name}`}
                  onClick={() => setDialog({ kind: "delete", emailTemplate })}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {dialog.kind === "edit" && (
        <EmailTemplateDialog
          emailTemplate={dialog.emailTemplate}
          onClose={close}
          onSaved={handleChanged}
        />
      )}
      {dialog.kind === "delete" && (
        <DeleteEmailTemplateDialog
          emailTemplate={dialog.emailTemplate}
          onClose={close}
          onDeleted={handleChanged}
        />
      )}
    </section>
  );
}

/**
 * Shows the profile and the email templates as two tabs, and keeps the active tab in the URL. The
 * Save button submits the profile form by its id, so the email template dialogs stay outside it.
 */
function ProfilePage() {
  const { user } = Route.useRouteContext();
  const emailTemplates = Route.useLoaderData();
  const tab = Route.useSearch().tab ?? "profile";
  const navigate = useNavigate();

  const form = useForm<ProfileValues>({
    defaultValues: {
      firstName: user.firstName ?? "",
      lastName: user.lastName ?? "",
      replyInstruction: user.replyInstruction ?? "",
    },
  });

  async function handleSubmit(values: ProfileValues) {
    const response = await api.api.me.$patch({ json: values });

    if (response.status === 400) {
      const { fieldErrors } = await response.json();

      form.setError("firstName", { message: fieldErrors.firstName?.[0] });
      form.setError("lastName", { message: fieldErrors.lastName?.[0] });
      form.setError("replyInstruction", { message: fieldErrors.replyInstruction?.[0] });

      return;
    }

    if (!response.ok) {
      form.setError("root", { message: "Could not save your profile" });

      return;
    }

    await navigate({ to: "/" });
  }

  return (
    <Tabs
      value={tab}
      onValueChange={(value) =>
        void navigate({
          to: "/profile",
          search: value === "email-templates" ? { tab: "email-templates" } : {},
          replace: true,
        })
      }
      className="gap-0"
    >
      <StickyPageHeader className="space-y-3 pt-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-title-lg font-semibold">{user.name || "Your profile"}</h1>
            <p className="truncate text-body-sm text-ink-muted">{user.email}</p>
          </div>
          {tab === "profile" && (
            <Button type="submit" form={PROFILE_FORM_ID} disabled={form.formState.isSubmitting}>
              Save
            </Button>
          )}
        </div>
        <PageTabsList tabs={TABS} />
      </StickyPageHeader>
      <TabsContent value="profile">
        <Form {...form}>
          <form id={PROFILE_FORM_ID} onSubmit={form.handleSubmit(handleSubmit)}>
            {form.formState.errors.root && (
              <Alert variant="destructive" className="mt-6">
                <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
              </Alert>
            )}
            <div className="max-w-xl space-y-5 pb-12 pt-6">
              <FormField
                control={form.control}
                name="firstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>First name</FormLabel>
                    <FormControl>
                      <Input autoComplete="given-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="lastName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Last name</FormLabel>
                    <FormControl>
                      <Input autoComplete="family-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="replyInstruction"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default instruction</FormLabel>
                    <FormControl>
                      <Textarea
                        className="min-h-28"
                        placeholder="Write in a friendly and short tone. Sign as Erin."
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      How replies are written, such as the tone and what must not be said. A
                      playbook can add its own instruction, which wins where the two conflict.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </form>
        </Form>
      </TabsContent>
      <TabsContent value="email-templates">
        <EmailTemplatesSection emailTemplates={emailTemplates} />
      </TabsContent>
    </Tabs>
  );
}
