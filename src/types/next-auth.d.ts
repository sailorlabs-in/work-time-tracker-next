import "next-auth";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      isAdmin?: boolean;
      notificationsEnabled?: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    isAdmin?: boolean;
    notificationsEnabled?: boolean;
    sessionVersion?: number;
  }
}

interface AppJWTClaims {
  id?: string;
  isAdmin?: boolean;
  notificationsEnabled?: boolean;
  sessionVersion?: number;
}

// "next-auth/jwt" only re-exports @auth/core/jwt, so the augmentation has to
// target the original module for the claims to be typed in callbacks.
declare module "@auth/core/jwt" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface JWT extends AppJWTClaims {}
}

declare module "next-auth/jwt" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface JWT extends AppJWTClaims {}
}
