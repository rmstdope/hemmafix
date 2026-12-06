/**
 * Whether the server answers right now. A refresh or a navigation that cannot reach the server
 * makes Next's router fall back to a full navigation, which replaces the open page (and what is
 * being typed) with the browser's error page, as during a deploy.
 */
export async function serverAnswers() {
  try {
    return (await fetch("/healthz", { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}
