// lib/auth/change-password.ts
// Batch 3 item 3 — change-own-password for the parent profile page.
//
// Parents sign in with Firebase email/password on the client
// (app/login/page.tsx via signInWithEmailAndPassword on the shared
// `auth` instance from lib/firebase.ts), so the clean, supported flow
// is: reauthenticate with the CURRENT password, then updatePassword.
// The passwords go only to Firebase Auth — never to our API, never
// logged, never stored. An account without the password provider
// (e.g. Google-only) cannot use this and is told so plainly instead
// of failing with a raw Firebase error.
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error("You are not signed in. Please sign in again and retry.");
  }
  const hasPasswordProvider = (user.providerData || []).some(
    (p) => p.providerId === "password"
  );
  if (!hasPasswordProvider) {
    throw new Error(
      "This account does not sign in with a password, so there is no password to change. Please contact school administration if you need help signing in."
    );
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error("New password must be at least 6 characters.");
  }

  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
  } catch (err: any) {
    throw new Error(mapReauthError(err));
  }

  try {
    await updatePassword(user, newPassword);
  } catch (err: any) {
    throw new Error(mapUpdateError(err));
  }
}

function mapReauthError(err: any): string {
  switch (err?.code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
      return "Current password is incorrect.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please try again later.";
    case "auth/network-request-failed":
      return "Network error. Please check your internet connection.";
    case "auth/user-disabled":
      return "This account has been disabled. Please contact school administration.";
    default:
      return "Could not verify your current password. Please try again.";
  }
}

function mapUpdateError(err: any): string {
  switch (err?.code) {
    case "auth/weak-password":
      return "New password is too weak. Please choose a stronger password (at least 6 characters).";
    case "auth/requires-recent-login":
      return "For security, please sign out, sign in again, and then change your password.";
    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";
    case "auth/network-request-failed":
      return "Network error. Please check your internet connection.";
    default:
      return "Could not change your password. Please try again.";
  }
}
