// Admin-only user management for the single Kairos household.
// POST {action:"list"} | {action:"create", email, password, name, role} | {action:"update", id, name?, role?}
//      | {action:"password", id, password} | {action:"remove", id}
import { admin, cors, json, member } from "../_shared/util.ts";

const ROLES = ["admin", "user"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await member(req);
    if (me.role !== "admin") return json({ error: "Only an admin can manage logins" }, 403);
    const db = admin();
    const b = await req.json().catch(() => ({}));

    if (b.action === "list") {
      const { data: list, error } = await db.auth.admin.listUsers({ perPage: 200 });
      if (error) throw error;
      const { data: profs } = await db.from("profiles").select("id,name,role");
      const pm = new Map((profs ?? []).map((p) => [p.id, p]));
      return json({
        users: list.users.map((u) => ({
          id: u.id, email: u.email, name: pm.get(u.id)?.name ?? null, role: pm.get(u.id)?.role ?? "pending",
          last_sign_in_at: u.last_sign_in_at ?? null, me: u.id === me.uid,
        })).sort((a, b) => (a.role === b.role ? String(a.email).localeCompare(String(b.email)) : a.role === "admin" ? -1 : b.role === "admin" ? 1 : 0)),
      });
    }

    if (b.action === "create") {
      // a plain username becomes username@kairos.app (Supabase Auth needs an email-shaped login; no mail is ever sent)
      const raw = String(b.email ?? "").trim().toLowerCase();
      if (!/^[a-z0-9._@+-]+$/.test(raw)) return json({ error: "Use letters, numbers, dots or dashes" }, 400);
      const email = raw.includes("@") ? raw : `${raw}@kairos.app`;
      const name = String(b.name ?? "").trim().slice(0, 40);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid login (it looks like an email, but it needn't be a real inbox)" }, 400);
      if (String(b.password ?? "").length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
      if (!ROLES.includes(b.role)) return json({ error: "Pick Admin or User" }, 400);
      const { data, error } = await db.auth.admin.createUser({ email, password: b.password, email_confirm: true, user_metadata: { name } });
      if (error) throw error;
      await db.from("profiles").update({ name: name || email.split("@")[0], role: b.role }).eq("id", data.user.id);
      return json({ ok: true, id: data.user.id });
    }

    const id = String(b.id ?? "");
    if (!id) return json({ error: "Missing user" }, 400);

    if (b.action === "update") {
      const patch: Record<string, string> = {};
      if (typeof b.name === "string") patch.name = b.name.trim().slice(0, 40);
      if (b.role !== undefined) {
        if (![...ROLES, "pending"].includes(b.role)) return json({ error: "Unknown role" }, 400);
        if (id === me.uid && b.role !== "admin") return json({ error: "You can't remove your own admin access" }, 400);
        patch.role = b.role;
      }
      const { error } = await db.from("profiles").update(patch).eq("id", id);
      if (error) throw error;
      return json({ ok: true });
    }
    if (b.action === "password") {
      if (String(b.password ?? "").length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
      const { error } = await db.auth.admin.updateUserById(id, { password: b.password });
      if (error) throw error;
      return json({ ok: true });
    }
    if (b.action === "remove") {
      if (id === me.uid) return json({ error: "You can't remove yourself" }, 400);
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) throw error;
      return json({ ok: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
