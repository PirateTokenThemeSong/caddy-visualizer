import "server-only";

import { locale, messages, type Locale, type Messages } from ".";

/** Texts for Server Components and Actions: English only. */
export async function getMessages(): Promise<{
  locale: Locale;
  t: Messages;
}> {
  return { locale, t: messages };
}
