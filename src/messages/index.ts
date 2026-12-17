import { en, type Messages } from "./en";

export type { Messages };
export const messages: Messages = en;

/** Only English remains; formatting uses British English conventions. */
export type Locale = "en";
export const locale: Locale = "en";

export { code, translateCode, type CodeKey } from "./codes";
