import type { ComponentProps } from "react";

/**
 * Every form of the app. The browser never refuses one: its bubble is in the browser's language,
 * so the app answers instead, in Swedish, whatever a field says it requires.
 */
export function Form(props: ComponentProps<"form">) {
  return <form {...props} noValidate />;
}
