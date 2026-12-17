import { Skeleton } from "@/components/ui/skeleton";
import { getMessages } from "@/messages/server";

/** Shown while the certificate results are loaded. */
export default async function CertificatesLoading() {
  const { t } = await getMessages();
  return (
    <div className="flex flex-col gap-4" aria-busy aria-live="polite">
      <span className="sr-only">{t.certificates.loading}</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="h-12 w-full rounded-lg" />
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-36 w-full rounded-xl md:h-24" />
      ))}
    </div>
  );
}
