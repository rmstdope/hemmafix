import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { connection } from "next/server";
import { getAuth } from "@/server/auth";

export const GET = async (request: Request) => {
  // Answered per request: the build has no secrets, and the document is made from them.
  await connection();
  return oauthProviderAuthServerMetadata(getAuth(), { headers: { "Access-Control-Allow-Origin": "*" } })(request);
};
