import "server-only";
import { parseAllowedEmails } from "@/lib/allowlist";

/** Who may log in, read from the environment on every call. */
export const allowedEmails = () => parseAllowedEmails(process.env.ALLOWED_EMAILS);
