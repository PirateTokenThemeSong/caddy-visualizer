"use client";

import { Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useMessages } from "@/messages/client";
import { formatCount } from "@/lib/format";
import type {
  IdentityFormResult,
  IdentityView,
} from "@/modules/access-log/identities";
import { MAX_NAME } from "@/modules/access-log/identity";
import {
  deleteIdentityAction,
  refreshIdentityAction,
  saveIdentityAction,
} from "@/server/access-log/identity-actions";

/*
 * Identities: named address lists, so a visitor of Discord's crawler or an
 * image proxy is labelled as that service in the address table. Ranges can be
 * pasted or fetched from the txt list the service publishes; the fetched list
 * is refreshed daily by the server.
 */
export function IdentitiesPanel({ items }: { items: IdentityView[] }) {
  const { t } = useMessages();
  const v = t.visitors.identities;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  return (
    <section
      aria-labelledby="identities-heading"
      className="surface flex flex-col gap-4 p-5 md:p-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="identities-heading" className="heading">
          {v.heading}
        </h2>
        <p className="max-w-prose text-xs text-muted-foreground">{v.hint}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{v.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/70 border-y border-border/70">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 py-3">
              {editing === item.id ? (
                <IdentityForm item={item} onDone={() => setEditing(null)} />
              ) : (
                <IdentityRow item={item} onEdit={() => setEditing(item.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <IdentityForm onDone={() => setAdding(false)} />
      ) : (
        <div>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => {
              setEditing(null);
              setAdding(true);
            }}
          >
            <Plus aria-hidden data-icon="inline-start" />
            {v.add}
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{v.footnote}</p>
    </section>
  );
}

function IdentityRow({
  item,
  onEdit,
}: {
  item: IdentityView;
  onEdit: () => void;
}) {
  const { locale, t } = useMessages();
  const v = t.visitors.identities;
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<IdentityFormResult | null>(null);

  function refresh() {
    setMessage(null);
    startTransition(async () => {
      setMessage(await refreshIdentityAction(item.id));
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Badge variant="outline" className="max-w-full truncate">
          {item.name}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {v.rangeCounts(item.manualRanges, item.remoteRanges)}
        </span>
        {item.requests > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {v.matched(formatCount(item.requests, locale), item.ips)}
          </span>
        ) : null}
        <span className="ms-auto flex items-center gap-1.5">
          {item.sourceUrl !== null ? (
            <Button
              variant="ghost"
              size="sm"
              className="max-md:h-10"
              disabled={pending}
              onClick={refresh}
            >
              {pending ? (
                <Spinner aria-hidden data-icon="inline-start" />
              ) : (
                <RefreshCw aria-hidden data-icon="inline-start" />
              )}
              {v.refresh}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className="max-md:h-10"
            disabled={pending}
            onClick={onEdit}
          >
            <Pencil aria-hidden data-icon="inline-start" />
            {v.edit}
          </Button>
          <DeleteIdentity item={item} />
        </span>
      </div>
      {item.sourceUrl !== null ? (
        <p className="mono min-w-0 text-xs break-all text-muted-foreground">
          {item.sourceUrl}
        </p>
      ) : null}
      {item.sourceUrl !== null ? (
        <p
          className={
            item.fetchError === null
              ? "text-xs text-muted-foreground"
              : "text-xs text-destructive"
          }
        >
          {item.fetchError !== null
            ? v.fetchFailed(item.fetchError)
            : item.fetchedLabel === null
              ? v.neverFetched
              : v.fetchedAt(item.fetchedLabel)}
        </p>
      ) : null}
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {message?.message}
      </p>
    </>
  );
}

function DeleteIdentity({ item }: { item: IdentityView }) {
  const { t } = useMessages();
  const v = t.visitors.identities;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    setError(null);
    startTransition(async () => {
      const outcome = await deleteIdentityAction(item.id);
      if (outcome.ok) setOpen(false);
      else setError(outcome.message ?? v.deleteFailed);
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="max-md:h-10">
          <Trash2 aria-hidden data-icon="inline-start" />
          <span className="sr-only">{v.remove}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{v.removeConfirmTitle(item.name)}</AlertDialogTitle>
          <AlertDialogDescription>{v.removeConfirm}</AlertDialogDescription>
        </AlertDialogHeader>
        {error !== null ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{v.cancel}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => remove()}
          >
            {pending ? <Spinner aria-hidden data-icon="inline-start" /> : null}
            {v.remove}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function IdentityForm({
  item,
  onDone,
}: {
  item?: IdentityView;
  onDone: () => void;
}) {
  const { t } = useMessages();
  const v = t.visitors.identities;
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<IdentityFormResult | null>(null);
  const key = item?.id ?? "new";
  const errors = result?.fieldErrors ?? {};

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = {
      id: item?.id ?? null,
      name: String(data.get("name") ?? ""),
      ranges: String(data.get("ranges") ?? ""),
      sourceUrl: String(data.get("sourceUrl") ?? ""),
    };
    setResult(null);
    startTransition(async () => {
      const outcome = await saveIdentityAction(input);
      setResult(outcome);
      if (outcome.ok) onDone();
    });
  }

  return (
    <form
      onSubmit={submit}
      aria-label={item ? v.edit : v.add}
      className="flex flex-col gap-3 rounded-md border border-line-control/50 bg-band/30 p-4"
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`identity-name-${key}`}>{v.name}</Label>
          <Input
            id={`identity-name-${key}`}
            name="name"
            defaultValue={item?.name ?? ""}
            placeholder={v.namePlaceholder}
            maxLength={MAX_NAME}
            required
            autoComplete="off"
            aria-invalid={errors.name !== undefined}
            aria-describedby={
              errors.name === undefined
                ? undefined
                : `identity-name-error-${key}`
            }
          />
          {errors.name !== undefined ? (
            <p
              id={`identity-name-error-${key}`}
              className="text-xs text-destructive"
            >
              {errors.name}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`identity-url-${key}`}>{v.sourceUrl}</Label>
          <Input
            id={`identity-url-${key}`}
            name="sourceUrl"
            type="url"
            defaultValue={item?.sourceUrl ?? ""}
            placeholder="https://cdn.discordapp.com/ipranges/discord.txt"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={errors.sourceUrl !== undefined}
            aria-describedby={
              errors.sourceUrl === undefined
                ? `identity-url-hint-${key}`
                : `identity-url-error-${key}`
            }
          />
          {errors.sourceUrl !== undefined ? (
            <p
              id={`identity-url-error-${key}`}
              className="text-xs text-destructive"
            >
              {errors.sourceUrl}
            </p>
          ) : (
            <p
              id={`identity-url-hint-${key}`}
              className="text-xs text-muted-foreground"
            >
              {v.sourceUrlHint}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`identity-ranges-${key}`}>{v.ranges}</Label>
        <textarea
          id={`identity-ranges-${key}`}
          name="ranges"
          defaultValue={item?.ranges ?? ""}
          rows={4}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={v.rangesPlaceholder}
          aria-invalid={errors.ranges !== undefined}
          aria-describedby={
            errors.ranges === undefined
              ? `identity-ranges-hint-${key}`
              : `identity-ranges-error-${key}`
          }
          className="field mono block min-h-24 w-full resize-y px-3.5 py-2.5 text-sm"
        />
        {errors.ranges !== undefined ? (
          <p
            id={`identity-ranges-error-${key}`}
            className="text-xs text-destructive"
          >
            {errors.ranges}
          </p>
        ) : (
          <p
            id={`identity-ranges-hint-${key}`}
            className="text-xs text-muted-foreground"
          >
            {v.rangesHint}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className="max-md:h-11">
          {pending ? <Spinner aria-hidden data-icon="inline-start" /> : null}
          {pending ? v.saving : v.save}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={onDone}
          className="max-md:h-11"
        >
          <X aria-hidden data-icon="inline-start" />
          {v.cancel}
        </Button>
        <p
          aria-live="polite"
          className={
            result !== null && !result.ok
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {result?.message}
        </p>
      </div>
    </form>
  );
}
