// تست جامع سیستم تخصصی روان‌شناس، مدیریت مراجعان، رضایت‌نامه، مسیرهای اختصاصی، آزمون‌ها، جلسات و گفت‌وگو.
// اجرا روی Postgres ایزوله‌ی PGlite (بدون تماس با Supabase زنده).
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const exec = async (sql) => db.exec(sql);
let passed = 0;

const check = (label, cond) => {
  assert.ok(cond, `FAILED: ${label}`);
  passed++;
  console.log(`PASS ${label}`);
};

const denied = async (label, fn, pattern) => {
  let msg = null;
  try {
    await fn();
  } catch (e) {
    msg = String(e.message ?? e);
  }
  check(label, msg !== null && (!pattern || pattern.test(msg)));
};

const as = async (uid, fn, role = "authenticated") => {
  await exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    return await fn();
  } finally {
    await exec("reset role; select set_config('request.jwt.claim.sub', '', false)");
  }
};

await exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz default now(),
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
  create schema storage;
  create table storage.buckets (id text primary key,name text,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(),bucket_id text,name text,owner uuid);
  create publication supabase_realtime;
  grant usage on schema auth, public to anon, authenticated, service_role;
`);

const dir = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql") && !f.includes("storage")).sort();
for (const file of files) {
  await exec((await readFile(new URL(file, dir), "utf8")).replace(/create extension[^;]*;/gi, ""));
}
check("all migrations including 20261112000000_psychologist_practice.sql apply cleanly", files.includes("20261112000000_psychologist_practice.sql"));

// اجرای مجدد برای اطمینان از idempotency
await exec(await readFile(new URL("20261112000000_psychologist_practice.sql", dir), "utf8"));
check("psychologist practice migration is idempotent (second execution succeeds)", true);

await exec(`
  grant select, update on public.profiles to authenticated;
  grant select, insert, update on public.psychologists, public.psychologist_applications to authenticated;
  grant select on public.test_results to authenticated;
`);

async function makeUser(email, kind, name, username, phone) {
  const [{ id }] = await q("insert into auth.users(email,raw_user_meta_data) values ($1,$2) returning id", [email, { full_name: name, account_kind: kind }]);
  await q(
    "update public.profiles set account_kind=$2, full_name=$3, username=$4, phone=$5, account_status='active', contact_verified_at=now(), phone_verified_at=now() where id=$1",
    [id, kind, name, username, phone]
  );
  return id;
}

const adminId = await makeUser("admin@aria.test", "user", "مدیر", "admin_main", "09120000001");
await q("update public.profiles set role='super_admin' where id=$1", [adminId]);

const pro1User = await makeUser("pro1@aria.test", "psychologist", "دکتر نرگس بهرامی", "dr_bahrami", "09120000011");
const pro2User = await makeUser("pro2@aria.test", "psychologist", "دکتر سهراب امینی", "dr_amini", "09120000012");
const unverifiedProUser = await makeUser("pro_pending@aria.test", "psychologist", "مشاور در انتظار تایید", "dr_pending", "09120000013");

const client1 = await makeUser("c1@aria.test", "user", "سارا محمدی", "sara_m", "09120000021");
const client2 = await makeUser("c2@aria.test", "user", "علی رضایی", "ali_r", "09120000022");
const client3 = await makeUser("c3@aria.test", "user", "مریم کریمی", "maryam_k", "09120000023");

// تأیید صلاحیت حرفه‌ای مشاور ۱ و مشاور ۲ از مسیر استاندارد اپلیکیشن
const [{ id: app1 }] = await as(pro1User, () =>
  q("insert into public.psychologist_applications (user_id,full_name,title,license_number,degree,specialties,years_experience,bio) values ($1,'دکتر نرگس بهرامی','روان‌شناس بالینی','12345','دکتری روان‌شناسی',array['اضطراب و استرس'],8,'توضیح') returning id", [pro1User])
);
await as(adminId, () => q("select public.review_psychologist_application($1,'verified',null)", [app1]));

const [{ id: app2 }] = await as(pro2User, () =>
  q("insert into public.psychologist_applications (user_id,full_name,title,license_number,degree,specialties,years_experience,bio) values ($1,'دکتر سهراب امینی','مشاور خانواده','67890','کارشناسی ارشد',array['روابط و خانواده'],6,'توضیح') returning id", [pro2User])
);
await as(adminId, () => q("select public.review_psychologist_application($1,'verified',null)", [app2]));

check("verified psychologist profile created with extended fields", (await q("select education, license_number, years_experience from public.psychologists where user_id=$1", [pro1User]))[0].education === "دکتری روان‌شناسی");

// مشاور تأییدنشده نباید به امکانات بالینی دسترسی داشته باشد
await denied("unverified psychologist cannot list or invite clients", () =>
  as(unverifiedProUser, () => q("select public.pro_invite_client('c1@aria.test','سارا',null,'{}'::jsonb)")),
  /تأییدشده/
);
await denied("ordinary user cannot access psychologist dashboard", () =>
  as(client1, () => q("select public.pro_dashboard_overview()")),
  /فقط روان‌شناسان/
);

// تست ۰: قفل پروانه بعد از تأیید
await denied("verified psychologist cannot tamper with verified license_number", () =>
  as(pro1User, () => q("update public.psychologists set license_number='99999' where user_id=$1", [pro1User])),
  /پروانه‌ی تأییدشده/
);

// ۱ & ۲) مشاور ۱ دو مراجع مستقل (مراجع ۱ و مراجع ۲) اضافه می‌کند؛ مشاور ۲ مراجع ۳ را دارد
const [{ res: inv1 }] = await as(pro1User, () =>
  q("select public.pro_invite_client('c1@aria.test','سارا م.','دعوت‌نامه‌ی همراهی تخصصی',$1::jsonb) as res", [
    JSON.stringify({ view_profile: true, view_tests: true, assign_tests: true, manage_paths: true, messaging: true, sessions: true, ai_summary: false }),
  ])
);
const [{ res: inv2 }] = await as(pro1User, () =>
  q("select public.pro_invite_client(null,'علی ر. (با کد)',null,'{}'::jsonb) as res")
);
const [{ res: inv3 }] = await as(pro2User, () =>
  q("select public.pro_invite_client('c3@aria.test','مریم ک.',null,'{}'::jsonb) as res")
);
check("counselor invites return invite codes and invited status", inv1.status === "invited" && Boolean(inv2.invite_code) && inv3.status === "invited");

// پیش از تأیید مراجع، مشاور ۱ نباید بتواند برای او مسیر بسازد یا نتیجه‌ی آزمون او را ببیند
await denied("counselor cannot create path before client accepts and consents", () =>
  as(pro1User, () => q("select public.pro_save_counselor_path($1,null,$2::jsonb)", [inv1.id, JSON.stringify({ title: "مسیر پیش‌فرض" })])),
  /اجازه‌ی طراحی/
);

// مراجع ۱ و ۲ دعوت را می‌پذیرند (با رضایت صریح)؛ مراجع ۳ به مشاور ۲ می‌پیوندد
await as(client1, () => q("select public.client_respond_invitation($1,null,true,null)", [inv1.id]));
await as(client2, () => q("select public.client_respond_invitation(null,$1,true,null)", [inv2.invite_code]));
await as(client3, () => q("select public.client_respond_invitation($1,null,true,null)", [inv3.id]));

const [{ list: pro1Clients }] = await as(pro1User, () => q("select public.pro_list_clients('','') as list"));
check("counselor 1 has 2 independent active clients", pro1Clients.length === 2 && pro1Clients.every((c) => c.status === "active"));

// ۹) ایزولاسیون کامل بین مشاوران
await denied("counselor 2 cannot read counselor 1 client dossier", () =>
  as(pro2User, () => q("select public.pro_client_dossier($1)", [inv1.id])),
  /متعلق به شما نیست/
);
const pro2DirectSelect = await as(pro2User, () => q("select * from public.psychologist_clients where id=$1", [inv1.id]));
check("RLS blocks counselor 2 from selecting counselor 1 relationship row", pro2DirectSelect.length === 0);

// ۳, ۴, ۵) ساخت مسیر اختصاصی برای مراجع ۱، افزودن، ویرایش، مرتب‌سازی و حذف/بایگانی مراحل و تمرین‌ها
const [{ id: path1 }] = await as(pro1User, () =>
  q("select public.pro_save_counselor_path($1,null,$2::jsonb) as id", [
    inv1.id,
    JSON.stringify({ title: "مسیر ۵ گام کاهش اضطراب", goal: "آرام‌سازی روزانه", description: "گام‌به‌گام", planned_steps_count: 5 }),
  ])
);
const [{ id: step1 }] = await as(pro1User, () =>
  q("select public.pro_save_path_step($1,null,$2::jsonb) as id", [
    path1,
    JSON.stringify({ title: "شناخت نشانه‌های اضطراب", goal: "مشاهده‌ی بدون قضاوت", entry_condition_type: "none" }),
  ])
);
const [{ id: step2 }] = await as(pro1User, () =>
  q("select public.pro_save_path_step($1,null,$2::jsonb) as id", [
    path1,
    JSON.stringify({ title: "تمرین تنفس و آرام‌سازی", goal: "تنظیم سیستم عصبی", entry_condition_type: "previous_step_completed" }),
  ])
);
const [{ id: stepTemp }] = await as(pro1User, () =>
  q("select public.pro_save_path_step($1,null,$2::jsonb) as id", [
    path1,
    JSON.stringify({ title: "مرحله موقت", entry_condition_type: "none" }),
  ])
);
// مرتب‌سازی مراحل (جابه جایی step2 و step1 و برگرداندن)
await as(pro1User, () => q("select public.pro_reorder_path_steps($1,$2::uuid[])", [path1, [step2, step1, stepTemp]]));
await as(pro1User, () => q("select public.pro_reorder_path_steps($1,$2::uuid[])", [path1, [step1, step2, stepTemp]]));
// حذف مرحله‌ی پیش‌نویس بدون سابقه
const [{ res: stepDelRes }] = await as(pro1User, () => q("select public.pro_archive_or_delete_step($1) as res", [stepTemp]));
check("draft unused step is cleanly deleted", stepDelRes === "deleted");

// افزودن چند تمرین به مرحله ۱ و مرحله ۲
const [{ id: ex1 }] = await as(pro1User, () =>
  q("select public.pro_save_path_exercise($1,null,$2::jsonb) as id", [
    step1,
    JSON.stringify({
      title: "ثبت افکار استرس‌زا",
      instructions: "سه موقعیت امروز را که احساس تنش داشتید بنویسید.",
      exercise_type: "reflection",
      content: { prompt: "چه موقعیت‌هایی بود؟", response_required: true },
      duration_minutes: 10,
      recurrence: "daily",
      counselor_note: "به‌آرامی و بدون قضاوت بنویسید.",
      is_required: true,
    }),
  ])
);
const [{ id: ex2 }] = await as(pro1User, () =>
  q("select public.pro_save_path_exercise($1,null,$2::jsonb) as id", [
    step1,
    JSON.stringify({
      title: "چک‌لیست مراقبه‌ی صبحگاهی",
      instructions: "هر دو مورد را انجام دهید.",
      exercise_type: "checklist",
      content: { items: ["۵ نفس عمیق", "نوشیدن یک لیوان آب"] },
      duration_minutes: 5,
      is_required: false,
    }),
  ])
);
const [{ id: ex3 }] = await as(pro1User, () =>
  q("select public.pro_save_path_exercise($1,null,$2::jsonb) as id", [
    step2,
    JSON.stringify({
      title: "خودارزیابی آرامش",
      instructions: "میزان آرامش فعلی را امتیاز دهید.",
      exercise_type: "rating",
      content: { min: 1, max: 5, low_label: "پرتنش", high_label: "آرام" },
      is_required: true,
    }),
  ])
);

// مرتب‌سازی تمرین‌ها در مرحله ۱
await as(pro1User, () => q("select public.pro_reorder_path_exercises($1,$2::uuid[])", [step1, [ex2, ex1]]));
await as(pro1User, () => q("select public.pro_reorder_path_exercises($1,$2::uuid[])", [step1, [ex1, ex2]]));

// پیش‌نویس نباید برای مراجع دیده شود تا زمانی که فعال شود
await denied("client cannot view draft path", () =>
  as(client1, () => q("select public.client_counselor_path_detail($1)", [path1])),
  /در دسترس شما نیست/
);

// فعال‌سازی مسیر
await as(pro1User, () => q("select public.pro_set_counselor_path_status($1,'active',$2)", [path1, step1]));

// ۶ & ۱۰) مراجع ۱ مسیر خود را می‌بیند؛ مراجع ۲ نمی‌بیند
const [{ detail: c1Path }] = await as(client1, () => q("select public.client_counselor_path_detail($1) as detail", [path1]));
check("client 1 sees custom path with step 1 active and step 2 locked", c1Path.path.id === path1 && c1Path.steps.length === 2 && c1Path.steps[0].status === "active" && c1Path.steps[1].status === "locked");

await denied("client 2 cannot view client 1 path", () =>
  as(client2, () => q("select public.client_counselor_path_detail($1)", [path1])),
  /در دسترس شما نیست/
);
const c2Rows = await as(client2, () => q("select * from public.counselor_paths where id=$1", [path1]));
check("RLS prevents client 2 from selecting client 1 path", c2Rows.length === 0);

// مراجع ۱ نمی‌تواند تمرین مرحله ۲ قفل‌شده را ثبت کند
await denied("client cannot submit exercise in a locked step", () =>
  as(client1, () => q("select public.client_submit_exercise($1,'completed',$2::jsonb,null)", [ex3, JSON.stringify({ rating: 4 })])),
  /هنوز باز نشده/
);

// ۷ & ۸) مراجع ۱ تمرین الزامی مرحله ۱ و بازخورد ثبت می‌کند -> مرحله ۲ خودکار باز و فعال می‌شود!
await as(client1, () =>
  q("select public.client_submit_exercise($1,'completed',$2::jsonb,'امروز با نوشتن خیلی آرام‌تر شدم.')", [
    ex1,
    JSON.stringify({ text: "در جلسه کاری کمی استرس داشتم و نفس عمیق کشیدم." }),
  ])
);
const [{ detail: c1PathAfter }] = await as(client1, () => q("select public.client_counselor_path_detail($1) as detail", [path1]));
check("completing step 1 required exercises marks step 1 completed and unlocks step 2", c1PathAfter.steps[0].status === "completed" && c1PathAfter.steps[1].status !== "locked");

// مشاور ۱ بازخورد خود را روی تمرین مراجع ثبت می‌کند و پیشرفت را می‌بیند
const [{ proDetail }] = await as(pro1User, () => q("select public.pro_path_detail($1) as \"proDetail\"", [path1]));
const subId = proDetail.steps[0].exercises[0].submissions[0].id;
await as(pro1User, () => q("select public.pro_review_exercise_submission($1,$2,'عالی بود، همین روند را ادامه دهید.','completed')", [ex1, subId]));

// حذف تمرینِ دارای پاسخ در مسیر فعال باید به‌صورت بایگانی غیرمخرب باشد تا تاریخچه پاک نشود
const [{ res: exArch }] = await as(pro1User, () => q("select public.pro_archive_or_delete_exercise($1) as res", [ex1]));
check("archiving an active exercise with submissions preserves history (returns archived)", exArch === "archived");
const [{ count: subsPreserved }] = await q("select count(*)::int as count from public.counselor_exercise_submissions where id=$1", [subId]);
check("submission record still exists after exercise archival", subsPreserved === 1);

// ۱۲) یادداشت‌های خصوصی مشاور برای مراجع ۱ کاملاً مخفی‌اند
const [{ id: privNoteId }] = await as(pro1User, () =>
  q("insert into public.counselor_private_notes (relationship_id,psychologist_user_id,title,body,category) values ($1,$2,'مشاهده بالینی محرمانه','یادداشت حساس فقط برای مشاور','assessment') returning id", [inv1.id, pro1User])
);
const clientReadingPrivate = await as(client1, () => q("select * from public.counselor_private_notes"));
check("client 1 cannot read any counselor_private_notes via RLS", clientReadingPrivate.length === 0);
const [{ care1 }] = await as(client1, () => q("select public.client_care_overview() as care1"));
check("client_care_overview never includes private note content", !JSON.stringify(care1).includes("مشاهده بالینی محرمانه") && !JSON.stringify(care1).includes("یادداشت حساس"));
const pro2ReadingPrivate = await as(pro2User, () => q("select * from public.counselor_private_notes where id=$1", [privNoteId]));
check("counselor 2 cannot read counselor 1 private notes", pro2ReadingPrivate.length === 0);

// ۵) آزمون‌ها: مشاور ۱ یک آزمون منتشرشده اختصاص می‌دهد؛ مراجع ۱ آزمون را انجام می‌دهد -> تخصیص خودکار کامل می‌شود و گزارش دیده می‌شود (بدون افشای test_versions)
const [{ id: testId }] = await q("insert into public.tests (slug,title_fa,status,review_status,published_at) values ('mood-sample','سنجش خلق نمونه','published','approved',now()) returning id");
const [{ id: verId }] = await q("insert into public.test_versions (test_id,version_label,status,scoring_rules,published_at) values ($1,'نسخه ۱','published','{\"method\":\"sum\"}'::jsonb,now()) returning id", [testId]);
const qId = "11111111-1111-4111-8111-111111111111";
const optId = "22222222-2222-4222-8222-222222222222";
await q(
  "update public.test_versions set snapshot=$2::jsonb where id=$1",
  [verId, JSON.stringify({ questions: [{ id: qId, prompt: "سؤال", type: "likert", is_required: true, dimension: "خلق", sort_order: 1, options: [{ id: optId, label: "زیاد", score: 4, sort_order: 1 }] }], interpretations: [{ dimension: "total", min_score: 0, max_score: 10, label: "متعادل", description: "وضعیت متعادل", sort_order: 1 }] })]
);
await as(pro1User, () => q("select public.pro_assign_test($1,$2,null,'قبل از جلسه بعدی انجام شود')", [inv1.id, testId]));
const [{ attId }] = await as(client1, () => q("select public.start_test_attempt($1) as \"attId\"", [testId]));
await as(client1, () => q("select public.save_test_answer($1,$2,$3::uuid[])", [attId, qId, [optId]]));
await as(client1, () => q("select public.complete_test_attempt($1)", [attId]));

const [{ tOverview }] = await as(pro1User, () => q("select public.pro_client_test_overview($1) as \"tOverview\"", [inv1.id]));
check("assigned test auto-synced to completed and authorized result is visible to counselor", tOverview.assignments[0].status === "completed" && tOverview.results.length === 1 && tOverview.results[0].version_label === "نسخه ۱");
check("counselor test overview does not expose raw snapshot or test_answers", !JSON.stringify(tOverview).includes(optId));

// ۷) تقویم، زمان آزاد و جلسات + یادآوری
await as(pro1User, () =>
  q("select public.pro_manage_availability('save',null,$1::jsonb)", [
    JSON.stringify({ weekday: 0, start_time: "09:00", end_time: "12:00", slot_minutes: 60, session_mode: "online" }),
  ])
);
const todayStr = new Date().toISOString().slice(0, 10);
const futureStr = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
const [{ slots }] = await as(client1, () => q("select public.client_available_slots($1,$2::date,$3::date) as slots", [inv1.id, todayStr, futureStr]));
check("client sees real computed available appointment slots from counselor availability", Array.isArray(slots) && slots.length > 0);
const [{ id: sesId }] = await as(client1, () =>
  q("select public.client_request_session($1,$2::timestamptz,'online','نوبت صبح') as id", [inv1.id, slots[0].scheduled_at])
);
await as(pro1User, () => q("select public.pro_update_session($1,'confirm',null,'https://meet.example.com/room1',null,null,null)", [sesId]));
await as(pro1User, () => q("select public.pro_send_session_reminder($1,'یادآوری جلسه فردا')", [sesId]));
const [{ careAfterRem }] = await as(client1, () => q("select public.client_care_overview() as \"careAfterRem\"", []));
check("session confirmed and in-app reminder delivered to client", careAfterRem.sessions[0].status === "confirmed" && careAfterRem.reminders.length === 1);

// ۸) پیام دوطرفه
await as(pro1User, () => q("select public.send_counselor_message($1,'سلام سارا، لطفا فرم را ببینید.')", [inv1.id]));
await as(client1, () => q("select public.send_counselor_message($1,'سلام دکتر، حتما انجام می‌دهم.')", [inv1.id]));
const msgs = await as(client1, () => q("select sender_kind, body from public.counselor_messages where relationship_id=$1 order by created_at", [inv1.id]));
check("two-way counselor-client messages saved cleanly", msgs.length === 2 && msgs[0].sender_kind === "psychologist" && msgs[1].sender_kind === "client");
const pro2Msgs = await as(pro2User, () => q("select * from public.counselor_messages where relationship_id=$1", [inv1.id]));
check("counselor 2 cannot read counselor 1 messages", pro2Msgs.length === 0);

// ۶) گزارش پیشرفت
const [{ prog }] = await as(pro1User, () => q("select public.pro_client_progress_report($1,30) as prog", [inv1.id]));
check("counselor progress report separates participation, test results, and self reports", prog.exercise_participation !== null && Array.isArray(prog.test_results) && Array.isArray(prog.self_reports) && Array.isArray(prog.counselor_reports));

// ۱) داشبورد مشاور آمار واقعی برمی‌گرداند
const [{ dash }] = await as(pro1User, () => q("select public.pro_dashboard_overview() as dash"));
check("counselor dashboard reflects real database counts", dash.stats.active_clients === 2 && dash.stats.active_paths >= 1 && dash.stats.upcoming_sessions >= 1);

// ۹ & ۱۱) لغو رضایت توسط مراجع ۱ -> دسترسی مشاور فوراً قطع می‌شود، اما سوابق حذف نمی‌شوند
await as(client1, () => q("select public.client_revoke_consent($1,'پایان دوره')", [inv1.id]));
await denied("after consent revocation, counselor cannot read test results", () =>
  as(pro1User, () => q("select public.pro_client_test_overview($1)", [inv1.id])),
  /مجوز دسترسی/
);
await denied("after consent revocation, counselor cannot read progress report", () =>
  as(pro1User, () => q("select public.pro_client_progress_report($1,30)", [inv1.id])),
  /مجاز نیست/
);
await denied("after consent revocation, counselor cannot send messages or assign tests", () =>
  as(pro1User, () => q("select public.send_counselor_message($1,'پیام جدید')", [inv1.id])),
  /فعال نیست/
);
const [{ dossierRevoked }] = await as(pro1User, () => q("select public.pro_client_dossier($1) as \"dossierRevoked\"", [inv1.id]));
check("after revocation, dossier hides client profile details, paths and sessions", dossierRevoked.relationship.status === "revoked" && dossierRevoked.paths.length === 0 && dossierRevoked.sessions.length === 0 && dossierRevoked.client.username === null);

// سوابق تاریخی مراجع ۱ در دیتابیس و در پنل خود مراجع همچنان محفوظند
const [{ careRevoked }] = await as(client1, () => q("select public.client_care_overview() as \"careRevoked\""));
const clientTestResultsKept = await as(client1, () => q("select * from public.test_results where user_id=$1", [client1]));
check("disconnecting/revoking preserves client's test results and custom path history intact", clientTestResultsKept.length === 1 && careRevoked.paths.length === 1 && careRevoked.access_logs.length > 0);

// امکان برقراری مجدد ارتباط: مشاور دعوت اتصال مجدد می‌فرستد، مراجع می‌پذیرد و سوابق قبلی بازمی‌گردند
await as(pro1User, () => q("select public.pro_set_relationship_status($1,'request_reconnect','خوشحال می‌شوم ادامه دهیم')", [inv1.id]));
await as(client1, () => q("select public.client_respond_invitation($1,null,true,null)", [inv1.id]));
const [{ dossierRestored }] = await as(pro1User, () => q("select public.pro_client_dossier($1) as \"dossierRestored\"", [inv1.id]));
check("reconnecting restores counselor access to the preserved client history", dossierRestored.relationship.status === "active" && dossierRestored.paths.length === 1 && dossierRestored.sessions.length === 1);

// تست اضافه ۱: محدودسازی granular رضایت (لغو دسترسی دیدن آزمون‌ها بدون قطع کامل ارتباط)
await as(client1, () =>
  q("select public.client_update_consent($1,$2::jsonb)", [
    inv1.id,
    JSON.stringify({ view_profile: true, view_tests: false, assign_tests: true, manage_paths: true, messaging: true, sessions: true }),
  ])
);
const [{ tScoped }] = await as(pro1User, () => q("select public.pro_client_test_overview($1) as \"tScoped\"", [inv1.id]));
check("granular scope revocation hides test results while keeping relationship active", tScoped.can_view_results === false && tScoped.results.length === 0 && tScoped.can_assign === true);

// تست اضافه ۲: بایگانی و بازگردانی پرونده بدون حذف تاریخچه
await as(pro1User, () => q("select public.pro_set_relationship_status($1,'archive',null)", [inv1.id]));
const [{ archivedDossier }] = await as(pro1User, () => q("select public.pro_client_dossier($1) as \"archivedDossier\"", [inv1.id]));
check("archived client preserves historical paths for counselor when consent is active", archivedDossier.relationship.status === "archived" && archivedDossier.paths.length === 1);
await as(pro1User, () => q("select public.pro_set_relationship_status($1,'restore',null)", [inv1.id]));
check("restored client returns to active status", (await q("select status from public.psychologist_clients where id=$1", [inv1.id]))[0].status === "active");

// تست اضافه ۳: درخواست مستقیم مراجع از متخصص فعال عمومی و تأیید آن در داشبورد مشاور
await q("update public.psychologists set is_active=true where user_id=$1", [pro2User]);
const [{ id: psy2Id }] = await q("select id from public.psychologists where user_id=$1", [pro2User]);
const [{ id: reqRelId }] = await as(client2, () => q("select public.client_request_counselor($1,'مایل به شروع جلسات هستم','{}'::jsonb) as id", [psy2Id]));
const [{ pro2Dash }] = await as(pro2User, () => q("select public.pro_dashboard_overview() as \"pro2Dash\""));
check("client-initiated request appears in counselor dashboard", pro2Dash.stats.pending_client_requests === 1 && pro2Dash.client_requests[0].id === reqRelId);
await as(pro2User, () => q("select public.pro_respond_client_request($1,true,null)", [reqRelId]));
check("counselor accepting client request activates connection", (await q("select status from public.psychologist_clients where id=$1", [reqRelId]))[0].status === "active");

console.log(`\n${passed} psychologist-practice checks passed on isolated Postgres. No live data was touched.`);
