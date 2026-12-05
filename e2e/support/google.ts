// The stand-in for Google (google-server.ts) as a test starts it: on the port after the worker's
// server, which is free while a test uses it.
import { E2E_PORT } from "./env";
import { startGoogleOn, type GoogleEvent } from "./google-server";

export * from "./google-server";

export const startGoogle = (events?: GoogleEvent[]) => startGoogleOn({ port: E2E_PORT + 1, events });
