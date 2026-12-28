import { z } from "zod";

/**
 * Match a signed-in ID (Supabase Auth UUID = users.authSubject) to a verified
 * email in our own directory. Never infer identity from timing, IP, email
 * similarity, or free-text metadata: an exact authSubject link is required.
 */

export const SIGNED_IN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailSchema = z.string().trim().email().max(320);

export interface VerifiedDirectoryUser {
  id: string;
  email: string;
}

export interface IdentityMatch {
  matched: true;
  userId: string;
  email: string;
}

export interface IdentityHold {
  matched: false;
  holdReason: "identity_unmatched";
}

export type IdentityResult = IdentityMatch | IdentityHold;

export function isSignedInId(value: string): boolean {
  return SIGNED_IN_ID_PATTERN.test(value.trim());
}

export async function resolveVerifiedIdentity(
  signedInId: string,
  directory: { findVerifiedUserBySignedInId(signedInId: string): Promise<VerifiedDirectoryUser | null> },
): Promise<IdentityResult> {
  const trimmed = signedInId.trim();
  if (!isSignedInId(trimmed)) {
    return { matched: false, holdReason: "identity_unmatched" };
  }
  const user = await directory.findVerifiedUserBySignedInId(trimmed);
  if (!user) {
    return { matched: false, holdReason: "identity_unmatched" };
  }
  const parsedEmail = emailSchema.safeParse(user.email);
  if (!parsedEmail.success) {
    return { matched: false, holdReason: "identity_unmatched" };
  }
  return { matched: true, userId: user.id, email: parsedEmail.data.toLowerCase() };
}
