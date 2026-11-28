import { expect, test } from "@playwright/test";
import { hasSupabase, signUpUser, uniqueSlug } from "./support/supabase";

// Row Level Security checks straight against the database API,
// the same way an attacker with the public key and their own login would.
test.describe("RLS: businesses are isolated", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("a user cannot read, change or join another business", async () => {
    const alice = await signUpUser("alice");
    const bob = await signUpUser("bob");

    const { data: aliceBiz, error: e1 } = await alice.client.rpc("create_business", {
      p_name: "Alice Salon",
      p_slug: uniqueSlug("alice"),
    });
    expect(e1).toBeNull();
    const { data: bobBiz, error: e2 } = await bob.client.rpc("create_business", {
      p_name: "Bob Barber",
      p_slug: uniqueSlug("bob"),
    });
    expect(e2).toBeNull();

    // Each owner sees exactly their own business.
    const { data: aliceSees } = await alice.client.from("businesses").select("id");
    expect(aliceSees?.map((b) => b.id)).toEqual([aliceBiz]);

    // Bob cannot read Alice's business, members or invitations.
    const { data: bizRows } = await bob.client.from("businesses").select("id").eq("id", aliceBiz);
    expect(bizRows).toEqual([]);
    const { data: memberRows } = await bob.client
      .from("memberships")
      .select("user_id")
      .eq("business_id", aliceBiz);
    expect(memberRows).toEqual([]);

    // Bob cannot rename Alice's business (RLS filters the row: 0 rows updated).
    const { data: updated } = await bob.client
      .from("businesses")
      .update({ name: "Hacked" })
      .eq("id", aliceBiz)
      .select();
    expect(updated ?? []).toEqual([]);

    // Bob cannot add himself to Alice's business.
    const { error: joinError } = await bob.client
      .from("memberships")
      .insert({ business_id: aliceBiz, user_id: bob.userId, role: "owner" });
    expect(joinError).not.toBeNull();

    // Bob cannot invite people to Alice's business.
    const { error: inviteError } = await bob.client.from("invitations").insert({
      business_id: aliceBiz,
      email: "someone@example.com",
      invited_by: bob.userId,
    });
    expect(inviteError).not.toBeNull();

    // Members cannot change roles directly (no UPDATE grant on memberships).
    const { error: roleError } = await bob.client
      .from("memberships")
      .update({ role: "staff" })
      .eq("business_id", bobBiz);
    expect(roleError).not.toBeNull();

    // Alice still sees her original name.
    const { data: still } = await alice.client.from("businesses").select("name").eq("id", aliceBiz).single();
    expect(still?.name).toBe("Alice Salon");
  });

  test("an invitation only works for the invited email", async () => {
    const owner = await signUpUser("owner");
    const staff = await signUpUser("staff");
    const stranger = await signUpUser("stranger");

    const { data: bizId } = await owner.client.rpc("create_business", {
      p_name: "Owner Studio",
      p_slug: uniqueSlug("studio"),
    });

    const { data: invite, error } = await owner.client
      .from("invitations")
      .insert({ business_id: bizId, email: staff.email, invited_by: owner.userId })
      .select("token")
      .single();
    expect(error).toBeNull();

    // Someone else holding the link is refused.
    const { error: strangerError } = await stranger.client.rpc("accept_invitation", {
      p_token: invite!.token,
    });
    expect(strangerError?.message).toMatch(/different email/);

    // The invited person joins as staff.
    const { data: joined, error: acceptError } = await staff.client.rpc("accept_invitation", {
      p_token: invite!.token,
    });
    expect(acceptError).toBeNull();
    expect(joined).toBe(bizId);

    const { data: role } = await staff.client
      .from("memberships")
      .select("role")
      .eq("business_id", bizId)
      .eq("user_id", staff.userId)
      .single();
    expect(role?.role).toBe("staff");

    // Staff can see the business but not its invitations, and cannot invite.
    const { data: invites } = await staff.client.from("invitations").select("id").eq("business_id", bizId);
    expect(invites).toEqual([]);
    const { error: staffInviteError } = await staff.client
      .from("invitations")
      .insert({ business_id: bizId, email: "x@example.com", invited_by: staff.userId });
    expect(staffInviteError).not.toBeNull();

    // A used invitation cannot be accepted again.
    const { error: reuseError } = await stranger.client.rpc("accept_invitation", {
      p_token: invite!.token,
    });
    expect(reuseError?.message).toMatch(/not found or expired/);
  });
});
