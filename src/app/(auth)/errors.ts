import type { Dictionary } from "@/i18n";

type Auth = Dictionary["auth"];

export type AuthErrorKey = Extract<keyof Auth, `err${string}`>;
export type AuthField = "yourName" | "email" | "password";

/**
 * A form error as a dictionary key, not as text: the form turns it into text when it
 * renders, so a message on screen follows a switch of language.
 */
export type AuthError = { key: AuthErrorKey; fields?: AuthField[] };

export function authErrorText(t: Auth, error: AuthError | null) {
  if (!error) return null;
  const text = t[error.key];
  return error.fields ? text.replace("{fields}", error.fields.map((f) => t[f]).join(", ")) : text;
}
