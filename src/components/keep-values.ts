"use client";

import { startTransition, type FormEvent } from "react";

/**
 * React resets a form after its action finishes, putting every field back to the
 * value it was first rendered with: a saved select jumps back to the old choice and a
 * failed login clears the email. Submitting through this handler skips that reset, so
 * the fields keep what the user entered. The form's `action` prop stays as the
 * fallback before JavaScript loads.
 */
export function keepValuesOnSubmit(dispatch: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const formData = new FormData(event.currentTarget, submitter);
    startTransition(() => dispatch(formData));
  };
}
