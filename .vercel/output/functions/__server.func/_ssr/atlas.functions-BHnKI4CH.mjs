import { i as TSS_SERVER_FUNCTION, r as createServerFn } from "./ssr.mjs";
import { n as contests, o as getSql, t as authMiddleware } from "./middleware-Bo5QM-5l.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/atlas.functions-BHnKI4CH.js
var createServerRpc = (serverFnMeta, splitImportFn) => {
	const url = "/_serverFn/" + serverFnMeta.id;
	return Object.assign(splitImportFn, {
		url,
		serverFnMeta,
		[TSS_SERVER_FUNCTION]: true
	});
};
var slugs = new Set(contests.map((contest) => contest.slug));
function asSlug(value) {
	if (typeof value !== "string" || !slugs.has(value)) throw new Error("Unknown contest");
	return value;
}
function clip(value, max) {
	return typeof value === "string" ? value.trim().slice(0, max) : "";
}
async function roleOf(userId) {
	const sql = await getSql();
	const created = (await sql`
    insert into profiles (user_id, role)
    values (
      ${userId},
      case when exists (select 1 from profiles where role = 'admin') then 'user' else 'admin' end
    )
    on conflict (user_id) do nothing
    returning role
  `)[0]?.role;
	if (created === "admin" || created === "user") return created;
	return (await sql`select role from profiles where user_id = ${userId}`)[0]?.role === "admin" ? "admin" : "user";
}
async function assertAdmin(userId) {
	if (await roleOf(userId) !== "admin") throw new Error("Forbidden");
}
function mapNotice(row) {
	return {
		id: Number(row.id),
		titleZh: row.title_zh,
		titleEn: row.title_en,
		bodyZh: row.body_zh,
		bodyEn: row.body_en,
		createdAt: String(row.created_at)
	};
}
var listNotices_createServerFn_handler = createServerRpc({
	id: "cf093036e1809343a3f3f44d48670d93ee47c82e2b9b379dad55362193039c60",
	name: "listNotices",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => listNotices.__executeServer(opts));
var listNotices = createServerFn({ method: "GET" }).handler(listNotices_createServerFn_handler, async () => {
	return (await (await getSql())`
    select id, title_zh, title_en, body_zh, body_en, created_at::text as created_at
    from notices
    order by id desc
    limit 12
  `).map(mapNotice);
});
var getMyAtlas_createServerFn_handler = createServerRpc({
	id: "4dd0a0be41aa6f8d451d31f10b5fee78a700c46ea657cd049b7b6e30a304c226",
	name: "getMyAtlas",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => getMyAtlas.__executeServer(opts));
var getMyAtlas = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(getMyAtlas_createServerFn_handler, async ({ context }) => {
	return {
		role: await roleOf(context.userId),
		slugs: (await (await getSql())`
      select contest_slug from favorites where user_id = ${context.userId} order by created_at desc
    `).map((row) => row.contest_slug)
	};
});
var toggleFavorite_createServerFn_handler = createServerRpc({
	id: "355e40c1eef593924f6c5d830f4f9a075ce85709e3f63ddff4e87016b8b7346d",
	name: "toggleFavorite",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => toggleFavorite.__executeServer(opts));
var toggleFavorite = createServerFn({ method: "POST" }).validator(asSlug).middleware([authMiddleware]).handler(toggleFavorite_createServerFn_handler, async ({ context, data: slug }) => {
	await roleOf(context.userId);
	const sql = await getSql();
	if ((await sql`
      select contest_slug from favorites where user_id = ${context.userId} and contest_slug = ${slug}
    `).length > 0) {
		await sql`delete from favorites where user_id = ${context.userId} and contest_slug = ${slug}`;
		return { favorited: false };
	}
	await sql`insert into favorites (user_id, contest_slug) values (${context.userId}, ${slug})`;
	return { favorited: true };
});
var getMyNote_createServerFn_handler = createServerRpc({
	id: "604084ebada218bfa557eff7c094484f6a405977166b3794767ccc726d2e6367",
	name: "getMyNote",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => getMyNote.__executeServer(opts));
var getMyNote = createServerFn({ method: "GET" }).validator(asSlug).middleware([authMiddleware]).handler(getMyNote_createServerFn_handler, async ({ context, data: slug }) => {
	return { body: (await (await getSql())`
      select body from contest_notes where user_id = ${context.userId} and contest_slug = ${slug}
    `)[0]?.body ?? "" };
});
var saveMyNote_createServerFn_handler = createServerRpc({
	id: "9886b4f139829d9873e9c9e968308b746bce6dd6c8736ee1085c2d0674e36e53",
	name: "saveMyNote",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => saveMyNote.__executeServer(opts));
var saveMyNote = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	return {
		slug: asSlug(raw.slug),
		body: clip(raw.body, 500)
	};
}).middleware([authMiddleware]).handler(saveMyNote_createServerFn_handler, async ({ context, data }) => {
	const sql = await getSql();
	if (!data.body) {
		await sql`delete from contest_notes where user_id = ${context.userId} and contest_slug = ${data.slug}`;
		return { body: "" };
	}
	await sql`
      insert into contest_notes (user_id, contest_slug, body)
      values (${context.userId}, ${data.slug}, ${data.body})
      on conflict (user_id, contest_slug)
      do update set body = excluded.body, updated_at = now()
    `;
	return { body: data.body };
});
var adminOverview_createServerFn_handler = createServerRpc({
	id: "7bf3cd21da6a414e6005a1a843d9dd69da6fd834254e3f41592adde77b1bf658",
	name: "adminOverview",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => adminOverview.__executeServer(opts));
var adminOverview = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(adminOverview_createServerFn_handler, async ({ context }) => {
	await assertAdmin(context.userId);
	const sql = await getSql();
	const users = await sql`
      select u.id, u.name, u.email, p.role, u."createdAt"::text as created_at
      from "user" u
      left join profiles p on p.user_id = u.id
      order by u."createdAt" asc
    `;
	const notices = await sql`
      select id, title_zh, title_en, body_zh, body_en, created_at::text as created_at
      from notices
      order by id desc
      limit 20
    `;
	const ranks = await sql`
      select contest_slug as slug, count(*)::int as count
      from favorites
      group by contest_slug
      order by count desc, contest_slug
      limit 8
    `;
	return {
		users: users.map((user) => ({
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role === "admin" ? "admin" : "user",
			createdAt: String(user.created_at)
		})),
		notices: notices.map(mapNotice),
		ranks: ranks.map((row) => ({
			slug: row.slug,
			count: Number(row.count)
		}))
	};
});
var setUserRole_createServerFn_handler = createServerRpc({
	id: "44c3a7a0c20e047f807c6aeb67ec359673ed343bb637e60817e2a563b3c71387",
	name: "setUserRole",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => setUserRole.__executeServer(opts));
var setUserRole = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	if (typeof raw.userId !== "string" || raw.userId.length < 1 || raw.userId.length > 128) throw new Error("Bad input");
	if (raw.role !== "admin" && raw.role !== "user") throw new Error("Bad input");
	return {
		userId: raw.userId,
		role: raw.role
	};
}).middleware([authMiddleware]).handler(setUserRole_createServerFn_handler, async ({ context, data }) => {
	await assertAdmin(context.userId);
	const sql = await getSql();
	if (!(await sql`select id from "user" where id = ${data.userId}`)[0]) throw new Error("Unknown user");
	if (data.role === "user") {
		const admins = await sql`select user_id from profiles where role = 'admin'`;
		if (admins.length === 1 && admins[0]?.user_id === data.userId) throw new Error("Last admin");
	}
	await sql`
      insert into profiles (user_id, role)
      values (${data.userId}, ${data.role})
      on conflict (user_id) do update set role = excluded.role
    `;
	return { ok: true };
});
var createNotice_createServerFn_handler = createServerRpc({
	id: "58c21a384f097fabf2fdc336f10771a0fd48d4f17bde587eaaccc30c1bde3c42",
	name: "createNotice",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => createNotice.__executeServer(opts));
var createNotice = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	const notice = {
		titleZh: clip(raw.titleZh, 80),
		titleEn: clip(raw.titleEn, 80),
		bodyZh: clip(raw.bodyZh, 600),
		bodyEn: clip(raw.bodyEn, 600)
	};
	if (!notice.titleZh || !notice.titleEn || !notice.bodyZh || !notice.bodyEn) throw new Error("Missing fields");
	return notice;
}).middleware([authMiddleware]).handler(createNotice_createServerFn_handler, async ({ context, data }) => {
	await assertAdmin(context.userId);
	await (await getSql())`
      insert into notices (title_zh, title_en, body_zh, body_en, author_id)
      values (${data.titleZh}, ${data.titleEn}, ${data.bodyZh}, ${data.bodyEn}, ${context.userId})
    `;
	return { ok: true };
});
var deleteNotice_createServerFn_handler = createServerRpc({
	id: "9c86d5339edbbac45904510b4b6055c8d0d366d8acead7874ca0a29454436e2e",
	name: "deleteNotice",
	filename: "src/lib/atlas.functions.ts"
}, (opts) => deleteNotice.__executeServer(opts));
var deleteNotice = createServerFn({ method: "POST" }).validator((id) => {
	const value = typeof id === "number" ? id : Number(id);
	if (!Number.isInteger(value) || value < 1) throw new Error("Bad input");
	return value;
}).middleware([authMiddleware]).handler(deleteNotice_createServerFn_handler, async ({ context, data: id }) => {
	await assertAdmin(context.userId);
	await (await getSql())`delete from notices where id = ${id}`;
	return { ok: true };
});
//#endregion
export { adminOverview_createServerFn_handler, createNotice_createServerFn_handler, deleteNotice_createServerFn_handler, getMyAtlas_createServerFn_handler, getMyNote_createServerFn_handler, listNotices_createServerFn_handler, saveMyNote_createServerFn_handler, setUserRole_createServerFn_handler, toggleFavorite_createServerFn_handler };
