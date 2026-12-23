import { createClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase.js";

let verificationAttempt = 0;

export async function signInWithPassword(email, password) {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email,
    password
  });

  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await getSupabaseClient().auth.signOut();
  if (error) throw error;
}

export async function requestPasswordReset(email) {
  const redirectTo = new URL("/", window.location.origin).toString();
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function updatePassword(password) {
  const { data, error } = await getSupabaseClient().auth.updateUser({ password });
  if (error) throw error;
  return data.user;
}

export async function getCurrentSession() {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getCurrentUser() {
  const { data, error } = await getSupabaseClient().auth.getUser();
  if (error) throw error;
  return data.user;
}

export async function verifyCurrentUserPassword(password) {
  const user = await getCurrentUser();
  if (!user?.id || !user.email) throw new Error("Sign in with an email account before viewing income.");
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = import.meta.env;
  const verifier = createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
      storageKey: `finance-hub-income-verification-${++verificationAttempt}`
    }
  });
  const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password });
  if (error) throw error;
  if (!data.session || data.user?.id !== user.id) throw new Error("Could not verify the current user.");
  const currentUser = await getCurrentUser();
  if (currentUser?.id !== user.id) throw new Error("Your session changed. Sign in again.");
}

export function onAuthStateChange(callback) {
  const { data } = getSupabaseClient().auth.onAuthStateChange(callback);
  return data.subscription;
}
