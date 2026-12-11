/** Identity proven by the auth provider (Supabase Auth). */
export interface AuthIdentity {
  userId: string;
  email: string | null;
}

/** Resolves the caller's identity from a request; null when not signed in or the token is invalid. */
export type IdentityResolver = (req: Request) => Promise<AuthIdentity | null>;

export interface AppUser {
  id: string;
  email: string;
  role: "admin" | "staff";
  active: boolean;
}
