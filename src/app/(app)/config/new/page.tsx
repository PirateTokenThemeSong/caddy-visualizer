import type { Metadata } from "next";

import { getMessages } from "@/messages/server";
import { requireAccess } from "@/server/auth/session";
import { checkRateLimitModule } from "@/server/caddy/admin";
import { createSiteAction } from "@/server/caddy/site-actions";
import { emptySiteFormValues } from "@/server/caddy/site-form";

import { SiteEditor } from "../site-editor";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getMessages()).t.config.editor.newTitle };
}

export default async function NewSitePage() {
  await requireAccess();
  const { t } = await getMessages();
  return (
    <SiteEditor
      action={createSiteAction}
      initialValues={emptySiteFormValues}
      title={t.config.editor.newTitle}
      submitLabel={t.config.editor.newSubmit}
      rateLimitModule={await checkRateLimitModule()}
    />
  );
}
