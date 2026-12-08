import { requireAdmin } from "@/lib/auth";

/**
 * Admin area (VND-4): signed-out visitors go to /login (middleware), and
 * signed-in non-admins get a 404. Each page checks again, because a layout
 * doesn't re-run on every navigation.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}
