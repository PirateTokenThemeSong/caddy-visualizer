"use client";

import { locale, messages, type Locale, type Messages } from ".";

/** Texts for Client Components: English only. */
export function useMessages(): { locale: Locale; t: Messages } {
  return { locale, t: messages };
}
