// Rebuilds the public demo business with realistic data. Server-only (secret key).
// Run by the daily cron (/api/demo/reset) so visitors always find a tidy demo.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const DEMO = {
  slug: "sharp-cuts",
  name: "Sharp Cuts Barbershop",
  timezone: "America/New_York",
  currency: "USD",
  depositPercent: 20,
  password: "slotdesk-demo-2026",
  // example.com is reserved (RFC 2606): a "forgot password" on a demo account can
  // never mail a real third party.
  owner: { email: "demo-owner@example.com", name: "Maya Brooks" },
  staff: [
    { email: "demo-rafi@example.com", name: "Rafi Santoso" },
    { email: "demo-dewi@example.com", name: "Dewi Lestari" },
  ],
} as const;

/** True for the shared demo logins, whose password every visitor must keep using. */
export function isDemoAccount(email: string | null | undefined) {
  const e = (email ?? "").toLowerCase();
  return e === DEMO.owner.email || DEMO.staff.some((s) => s.email === e);
}

const SERVICES = [
  { name: "Haircut", duration_minutes: 30, price_cents: 3500 },
  { name: "Beard trim", duration_minutes: 20, price_cents: 2000 },
  { name: "Haircut & beard", duration_minutes: 50, price_cents: 5000 },
  { name: "Kids cut", duration_minutes: 30, price_cents: 2500 },
];

const CUSTOMERS = [
  "Alex Turner", "Jordan Lee", "Sam Rivera", "Chris Park", "Taylor Kim", "Morgan Diaz", "Jamie Cruz",
  "Riley Chen", "Casey Morgan", "Drew Patel", "Avery Brooks", "Quinn Foster", "Logan Wright", "Skyler Hayes",
];

/** Small deterministic PRNG, so every reset produces the same demo. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function tzOffsetMs(t: number, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
}

/** UTC instant for a local wall-clock time `minutes` after midnight, `dayOffset` days from today. */
function localInstant(dayOffset: number, minutes: number, timeZone: string, now: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(now));
  const [y, m, d] = today.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d + dayOffset, 0, minutes);
  return new Date(guess - tzOffsetMs(guess - tzOffsetMs(guess, timeZone), timeZone));
}

async function ensureUser(admin: SupabaseClient, email: string, fullName: string, password: string) {
  const { data: list, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  const existing = list.users.find((u) => u.email === email);
  if (existing) {
    const { error: updateError } = await admin.auth.admin.updateUserById(existing.id, {
      password,
      user_metadata: { full_name: fullName },
    });
    if (updateError) throw updateError;
    const { error: profileError } = await admin.from("profiles").update({ full_name: fullName }).eq("id", existing.id);
    if (profileError) throw profileError;
    return existing.id;
  }
  const { data, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError) throw createError;
  return data.user.id;
}

export async function resetDemo(url: string, secretKey: string, now = Date.now()) {
  const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const tz = DEMO.timezone;

  // 1. People (kept between resets, passwords restored).
  const ownerId = await ensureUser(admin, DEMO.owner.email, DEMO.owner.name, DEMO.password);
  const staffIds = [];
  for (const s of DEMO.staff) staffIds.push(await ensureUser(admin, s.email, s.name, DEMO.password));

  // 2. Wipe the previous demo business. Bookings first (they reference services).
  const { data: old, error: oldError } = await admin.from("businesses").select("id").eq("slug", DEMO.slug).maybeSingle();
  if (oldError) throw oldError;
  if (old) {
    for (const table of ["bookings", "invitations", "working_hours", "staff_services", "services"]) {
      const { error } = await admin.from(table).delete().eq("business_id", old.id);
      if (error) throw error;
    }
    const { error: memberError } = await admin.from("memberships").delete().eq("business_id", old.id);
    if (memberError) throw memberError;
    const { error } = await admin.from("businesses").delete().eq("id", old.id);
    if (error) throw error;
  }

  // 3. Business, team, services, hours.
  const { data: biz, error: bizError } = await admin
    .from("businesses")
    .insert({
      name: DEMO.name,
      slug: DEMO.slug,
      timezone: tz,
      currency: DEMO.currency,
      deposit_percent: DEMO.depositPercent,
      created_by: ownerId,
    })
    .select("id")
    .single();
  if (bizError) throw bizError;
  const businessId = biz.id as string;

  const team = [ownerId, ...staffIds];
  const { error: memberError } = await admin.from("memberships").insert([
    { business_id: businessId, user_id: ownerId, role: "owner" },
    ...staffIds.map((id) => ({ business_id: businessId, user_id: id, role: "staff" })),
  ]);
  if (memberError) throw memberError;

  const { data: services, error: svcError } = await admin
    .from("services")
    .insert(SERVICES.map((s) => ({ ...s, business_id: businessId })))
    .select("id, duration_minutes, price_cents");
  if (svcError) throw svcError;

  const { error: assignError } = await admin.from("staff_services").insert(
    services.flatMap((s) => team.map((user_id) => ({ business_id: businessId, service_id: s.id, user_id }))),
  );
  if (assignError) throw assignError;

  // Staff: Tue-Sat 09:00-12:00 + 13:00-18:00. Owner: Thu-Sat 10:00-16:00.
  const hours = [
    ...staffIds.flatMap((user_id) =>
      [2, 3, 4, 5, 6].flatMap((weekday) => [
        { business_id: businessId, user_id, weekday, start_minute: 540, end_minute: 720 },
        { business_id: businessId, user_id, weekday, start_minute: 780, end_minute: 1080 },
      ]),
    ),
    ...[4, 5, 6].map((weekday) => ({ business_id: businessId, user_id: ownerId, weekday, start_minute: 600, end_minute: 960 })),
  ];
  const { error: hoursError } = await admin.from("working_hours").insert(hours);
  if (hoursError) throw hoursError;

  // 4. Bookings: 30 days of history plus the coming week, never overlapping per person.
  const random = rng(20261128);
  const rows = [];
  for (let day = -30; day <= 7; day++) {
    const weekday = new Date(localInstant(day, 720, tz, now)).getUTCDay();
    for (const person of team) {
      const works = person === ownerId ? [4, 5, 6].includes(weekday) : [2, 3, 4, 5, 6].includes(weekday);
      if (!works) continue;
      let minute = person === ownerId ? 600 : 540;
      const end = person === ownerId ? 960 : 1080;
      while (minute < end) {
        const service = services[Math.floor(random() * services.length)];
        const inBreak = person !== ownerId && minute < 780 && minute + service.duration_minutes > 720;
        if (inBreak) {
          minute = 780;
          continue;
        }
        if (minute + service.duration_minutes > end) break;
        if (random() < 0.55) {
          const startsAt = localInstant(day, minute, tz, now);
          const past = startsAt.getTime() < now;
          const roll = random();
          const status = past ? (roll < 0.85 ? "completed" : roll < 0.93 ? "no_show" : "cancelled") : roll < 0.95 ? "confirmed" : "cancelled";
          const name = CUSTOMERS[Math.floor(random() * CUSTOMERS.length)];
          rows.push({
            business_id: businessId,
            service_id: service.id,
            staff_id: person,
            starts_at: startsAt.toISOString(),
            ends_at: new Date(startsAt.getTime() + service.duration_minutes * 60_000).toISOString(),
            status,
            price_cents: service.price_cents,
            customer_name: name,
            customer_email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`,
          });
        }
        minute += service.duration_minutes + (random() < 0.5 ? 10 : 25);
        minute = Math.ceil(minute / 15) * 15;
      }
    }
  }
  const { error: bookingError } = await admin.from("bookings").insert(rows);
  if (bookingError) throw bookingError;

  return { businessId, bookings: rows.length };
}
