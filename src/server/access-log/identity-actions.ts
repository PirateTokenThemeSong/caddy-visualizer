"use server";

import { revalidatePath } from "next/cache";

import {
  createIdentity,
  deleteIdentity,
  getIdentity,
  type IdentityFormResult,
  type IdentityInput,
  normalizeRanges,
  updateIdentity,
} from "@/modules/access-log/identities";
import { MAX_NAME } from "@/modules/access-log/identity";
import { getMessages } from "@/messages/server";
import { requireAccess } from "@/server/auth/session";
import { getDb } from "@/server/db";

import { refreshIdentitySource } from "./identities";

/*
 * Server Actions of the identities panel. Like every action these are public
 * POST endpoints, so each checks the session itself. A new or changed list URL
 * is fetched right away: the addresses have to label the table the user is
 * looking at, not the one of a page load later.
 */

const MAX_SOURCE_URL = 2048;

export interface IdentityFormInput {
  /** Null creates a new identity. */
  id: number | null;
  name: string;
  ranges: string;
  sourceUrl: string;
}

export async function saveIdentityAction(
  input: IdentityFormInput,
): Promise<IdentityFormResult> {
  await requireAccess();
  const { t } = await getMessages();
  const texts = t.visitors.identities;

  const id = input.id === null ? null : Number(input.id);
  if (id !== null && (!Number.isInteger(id) || id <= 0)) {
    return { ok: false, message: texts.notFound };
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const fieldErrors: NonNullable<IdentityFormResult["fieldErrors"]> = {};
  if (name === "") fieldErrors.name = texts.nameRequired;
  else if (name.length > MAX_NAME)
    fieldErrors.name = texts.nameTooLong(MAX_NAME);

  const ranges = normalizeRanges(
    typeof input.ranges === "string" ? input.ranges : "",
  );
  if (ranges.truncated)
    fieldErrors.ranges = texts.rangesTooMany(ranges.ranges.length);
  else if (ranges.errors.length > 0) {
    fieldErrors.ranges = texts.invalidRanges(ranges.errors.join(", "));
  }

  const rawUrl =
    typeof input.sourceUrl === "string" ? input.sourceUrl.trim() : "";
  let sourceUrl: string | null = null;
  if (rawUrl !== "") {
    if (rawUrl.length > MAX_SOURCE_URL || !isHttpUrl(rawUrl)) {
      fieldErrors.sourceUrl = texts.urlInvalid;
    } else {
      sourceUrl = rawUrl;
    }
  }

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  if (ranges.ranges.length === 0 && sourceUrl === null) {
    return { ok: false, message: texts.needSource };
  }

  const values: IdentityInput = { name, ranges: ranges.text, sourceUrl };
  const db = getDb();
  const previous = id === null ? null : getIdentity(db, id);
  const saved =
    id === null ? createIdentity(db, values) : updateIdentity(db, id, values);
  if (saved === null) return { ok: false, message: texts.notFound };

  // A list is fetched on save when the URL is new or changed, or when the
  // identity has never had one: editing a name must not hit the network.
  const needsFetch =
    saved.sourceUrl !== null &&
    (previous === null ||
      previous.sourceUrl !== saved.sourceUrl ||
      previous.fetchedAt === null);
  let message: string | undefined = texts.saved(name);
  if (needsFetch) {
    const fetched = await refreshIdentitySource(db, saved.id, { log: console });
    message =
      fetched !== null && fetched.fetchError !== null
        ? texts.fetchFailed(fetched.fetchError)
        : texts.saved(name);
  }
  revalidatePath("/visitors");
  return { ok: true, message };
}

export async function deleteIdentityAction(
  id: number,
): Promise<IdentityFormResult> {
  await requireAccess();
  const { t } = await getMessages();
  const deleted = deleteIdentity(getDb(), Number(id));
  revalidatePath("/visitors");
  return deleted
    ? { ok: true, message: t.visitors.identities.deleted }
    : { ok: false, message: t.visitors.identities.notFound };
}

export async function refreshIdentityAction(
  id: number,
): Promise<IdentityFormResult> {
  await requireAccess();
  const { t } = await getMessages();
  const texts = t.visitors.identities;
  const fetched = await refreshIdentitySource(getDb(), Number(id), {
    log: console,
  });
  if (fetched === null) return { ok: false, message: texts.notFound };
  revalidatePath("/visitors");
  return fetched.fetchError === null
    ? { ok: true, message: texts.refreshed }
    : { ok: false, message: texts.fetchFailed(fetched.fetchError) };
}

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
