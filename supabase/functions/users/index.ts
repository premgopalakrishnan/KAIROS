// Login management for the single Kairos household. Logins live in Supabase Auth.
// Admin: list | check {username} | create {kind: "email"|"username", name, email?, username?, password?, role, redirect?}
//        | update {id, name?, role?, contact_email?} | password {id, password} (someone else's) | remove {id}
// Anyone signed in: me {name?, age_group?, avatar_url?, email?} (their own profile)
import { admin, cors, json, member } from "../_shared/util.ts";

const ROLES = ["admin", "user"];
const AGES = ["Under 25", "25-34", "35-44", "45-54", "55+"];
const USERNAME = /^[a-z0-9._-]{3,30}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await member(req);
    const db = admin();
    const b = await req.json().catch(() => ({}));

    if (b.action === "me") {
      // your own profile: name, age group, picture, and an email (which also becomes how you get sign-in links)
      const patch: Record<string, string | null> = {};
      if (typeof b.name === "string") patch.name = b.name.trim().slice(0, 40) || null;
      if (typeof b.age_group === "string") patch.age_group = AGES.includes(b.age_group) ? b.age_group : null;
      if (b.avatar_url === null || (typeof b.avatar_url === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.avatar_url) && b.avatar_url.length < 120000)) patch.avatar_url = b.avatar_url;
      // only a username login may add or change its email (email logins keep the address they were given access with)
      if (typeof b.email === "string" && b.email.trim()) {
        const { data: prof } = await db.from("profiles").select("username").eq("id", me.uid).single();
        if (!prof?.username) return json({ error: "Your sign-in email can't be changed" }, 403);
        const e = b.email.trim().toLowerCase();
        if (!EMAIL.test(e)) return json({ error: "Enter a valid email" }, 400);
        const { error } = await db.auth.admin.updateUserById(me.uid, { email: e, email_confirm: true });
        if (error) return json({ error: /already/i.test(error.message) ? "That email belongs to another login" : error.message }, 400);
        patch.contact_email = e;
      }
      if (Object.keys(patch).length) { const { error } = await db.from("profiles").update(patch).eq("id", me.uid); if (error) throw error; }
      return json({ ok: true });
    }

    if (me.role !== "admin") return json({ error: "Only an admin can manage logins" }, 403);

    if (b.action === "check") {
      const u = String(b.username ?? "").trim().toLowerCase();
      if (!USERNAME.test(u)) return json({ ok: false, why: "3 to 30 letters, numbers, dots or dashes" });
      const { data } = await db.from("profiles").select("id").eq("username", u).maybeSingle();
      return json({ ok: !data, why: data ? "Taken" : "Available" });
    }

    if (b.action === "list") {
      const { data: list, error } = await db.auth.admin.listUsers({ perPage: 200 });
      if (error) throw error;
      const { data: profs } = await db.from("profiles").select("id,name,role,contact_email,username,avatar_url");
      const pm = new Map((profs ?? []).map((p) => [p.id, p]));
      return json({
        users: list.users.map((u) => ({
          id: u.id, email: u.email, contact_email: pm.get(u.id)?.contact_email ?? null, name: pm.get(u.id)?.name ?? null, username: pm.get(u.id)?.username ?? null, avatar_url: pm.get(u.id)?.avatar_url ?? null,
          role: pm.get(u.id)?.role ?? "pending", last_sign_in_at: u.last_sign_in_at ?? null, me: u.id === me.uid,
        })).sort((a, b) => (a.role === b.role ? String(a.email).localeCompare(String(b.email)) : a.role === "admin" ? -1 : b.role === "admin" ? 1 : 0)),
      });
    }

    if (b.action === "create") {
      if (!ROLES.includes(b.role)) return json({ error: "Pick Admin or User" }, 400);
      const name = String(b.name ?? "").trim().slice(0, 40);
      if (b.kind === "email") {
        // an email login: Kairos sends them a link; on first sign-in they choose a password, then a passkey
        const e = String(b.email ?? "").trim().toLowerCase();
        if (!EMAIL.test(e)) return json({ error: "Enter their email address" }, 400);
        const redirectTo = typeof b.redirect === "string" && /^https:\/\//.test(b.redirect) ? b.redirect : undefined;
        let id: string; let sent = true;
        const inv = await db.auth.admin.inviteUserByEmail(e, { redirectTo, data: { name, must_set_password: true } });
        if (inv.error) {
          if (/already/i.test(inv.error.message)) return json({ error: "That email already has a login" }, 400);
          // the mail service said no (often a sending limit): create the login anyway; they ask for a link from the sign-in page
          const c2 = await db.auth.admin.createUser({ email: e, email_confirm: true, user_metadata: { name, must_set_password: true } });
          if (c2.error) throw new Error(c2.error.message);
          id = c2.data.user.id; sent = false;
        } else id = inv.data.user.id;
        await db.from("profiles").update({ name: name || e.split("@")[0], role: b.role, contact_email: e }).eq("id", id);
        return json({ ok: true, id, sent });
      }
      // a username login: kept in Supabase Auth as username@kairos.app until they add a real email in their profile
      const raw = String(b.username ?? "").trim().toLowerCase();
      if (!USERNAME.test(raw)) return json({ error: "Username: 3 to 30 letters, numbers, dots or dashes" }, 400);
      const { data: taken } = await db.from("profiles").select("id").eq("username", raw).maybeSingle();
      if (taken) return json({ error: "That username is taken" }, 400);
      if (String(b.password ?? "").length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
      const contact = String(b.email ?? "").trim().toLowerCase();
      if (contact && !EMAIL.test(contact)) return json({ error: "That email doesn't look right" }, 400);
      const { data, error } = await db.auth.admin.createUser({ email: contact || `${raw}@kairos.app`, password: b.password, email_confirm: true, user_metadata: { name, must_set_password: true, temp_password: true } });
      if (error) throw new Error(/already/i.test(error.message) ? "That username or email is taken" : error.message);
      await db.from("profiles").update({ name: name || raw, role: b.role, username: raw, contact_email: contact || null }).eq("id", data.user.id);
      return json({ ok: true, id: data.user.id });
    }

    const id = String(b.id ?? "");
    if (!id) return json({ error: "Missing user" }, 400);

    if (b.action === "update") {
      const patch: Record<string, string> = {};
      if (typeof b.name === "string") patch.name = b.name.trim().slice(0, 40);
      if (typeof b.contact_email === "string") {
        if (!EMAIL.test(b.contact_email.trim())) return json({ error: "Enter a valid email" }, 400);
        patch.contact_email = b.contact_email.trim().toLowerCase();
      }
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
      if (id === me.uid) return json({ error: "Change your own password from Settings" }, 400);
      if (String(b.password ?? "").length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
      // a reset password is temporary: they must choose their own at the next sign-in
      const { data: who } = await db.auth.admin.getUserById(id);
      const { error } = await db.auth.admin.updateUserById(id, { password: b.password, user_metadata: { ...(who?.user?.user_metadata ?? {}), must_set_password: true, temp_password: true } });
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
