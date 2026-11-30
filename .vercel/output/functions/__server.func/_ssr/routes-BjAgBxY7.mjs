import { i as __toESM } from "../_runtime.mjs";
import { K as require_react, b as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { a as Share2, c as Play, d as Mic, f as Image, i as Shield, l as PictureInPicture, m as EyeOff, o as Search, p as Eye, r as Star, s as Plus, t as X, u as Pause } from "../_libs/lucide-react.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-BjAgBxY7.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var DB_NAME = "sidecar";
var DB_VERSION = 1;
var SEEDED = "sidecar-seeded-v1";
var CLIP = "sidecar-clip-v1";
var urls = /* @__PURE__ */ new Map();
var dbPromise = null;
function uid() {
	return crypto.randomUUID();
}
function openDb() {
	if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
			if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => {
			dbPromise = null;
			reject(req.error ?? /* @__PURE__ */ new Error("shelf"));
		};
	});
	return dbPromise;
}
function txDone(tx) {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
	});
}
function reqResult(req) {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}
function peekUrl(id) {
	return urls.get(id) ?? null;
}
function dropUrl(id) {
	const url = urls.get(id);
	if (url) URL.revokeObjectURL(url);
	urls.delete(id);
}
async function listItems() {
	const tx = (await openDb()).transaction("items", "readonly");
	const rows = await reqResult(tx.objectStore("items").getAll());
	await txDone(tx);
	return rows.sort((a, b) => a.createdAt - b.createdAt);
}
async function getBlob(id) {
	const tx = (await openDb()).transaction("blobs", "readonly");
	const blob = await reqResult(tx.objectStore("blobs").get(id));
	await txDone(tx);
	return blob ?? null;
}
async function urlFor(id) {
	const cached = urls.get(id);
	if (cached) return cached;
	const blob = await getBlob(id);
	if (!blob) return null;
	const url = URL.createObjectURL(blob);
	urls.set(id, url);
	return url;
}
async function putItem(item, blob) {
	const tx = (await openDb()).transaction(["items", "blobs"], "readwrite");
	tx.objectStore("items").put(item);
	if (blob) tx.objectStore("blobs").put(blob, item.id);
	await txDone(tx);
	if (blob) {
		dropUrl(item.id);
		urls.set(item.id, URL.createObjectURL(blob));
	}
}
async function removeItem(id) {
	const tx = (await openDb()).transaction(["items", "blobs"], "readwrite");
	tx.objectStore("items").delete(id);
	tx.objectStore("blobs").delete(id);
	await txDone(tx);
	dropUrl(id);
}
function kindFromFile(file) {
	if (file.type.startsWith("video/")) return "video";
	if (file.type.startsWith("audio/")) return "audio";
	if (file.type.startsWith("image/")) return "image";
	return "file";
}
function prettyName(filename) {
	const base = filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
	if (!base) return "Untitled";
	return base.charAt(0).toUpperCase() + base.slice(1);
}
function tagsFrom(filename) {
	return filename.replace(/\.[a-z0-9]+$/i, "").split(/[^a-z0-9]+/i).map((part) => part.toLowerCase()).filter((part) => part.length > 2).slice(0, 6);
}
async function addFile(file, title) {
	const item = {
		id: uid(),
		title,
		kind: kindFromFile(file),
		mime: file.type || "application/octet-stream",
		filename: file.name || "file",
		bytes: file.size,
		createdAt: Date.now(),
		tags: tagsFrom(file.name || title),
		note: ""
	};
	await putItem(item, file);
	return item;
}
function formatBytes(n) {
	if (n < 1024) return `${n} B`;
	if (n < 1048576) return `${Math.round(n / 1024)} KB`;
	return `${(n / 1048576).toFixed(1)} MB`;
}
function kindLabel(kind) {
	if (kind === "video") return "Video";
	if (kind === "audio") return "Audio";
	if (kind === "image") return "Still";
	if (kind === "note") return "Note";
	if (kind === "request") return "Request";
	return "File";
}
function makeToneWav() {
	const sampleRate = 22050;
	const seconds = 2.4;
	const n = Math.floor(sampleRate * seconds);
	const pcm = new Int16Array(n);
	for (let i = 0; i < n; i += 1) {
		const t = i / sampleRate;
		const env = Math.min(1, t * 6) * Math.min(1, (seconds - t) * 3);
		const s = .34 * Math.sin(2 * Math.PI * 196 * t) + .22 * Math.sin(2 * Math.PI * 247 * t) + .14 * Math.sin(2 * Math.PI * 294 * t);
		const wobble = .08 * Math.sin(2 * Math.PI * 3 * t);
		const v = Math.max(-1, Math.min(1, (s + wobble) * env));
		pcm[i] = v * .7 * 32767 | 0;
	}
	const buffer = /* @__PURE__ */ new ArrayBuffer(44 + pcm.length * 2);
	const view = new DataView(buffer);
	const writeStr = (off, value) => {
		for (let i = 0; i < value.length; i += 1) view.setUint8(off + i, value.charCodeAt(i));
	};
	writeStr(0, "RIFF");
	view.setUint32(4, 36 + pcm.length * 2, true);
	writeStr(8, "WAVE");
	writeStr(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeStr(36, "data");
	view.setUint32(40, pcm.length * 2, true);
	let offset = 44;
	for (let i = 0; i < pcm.length; i += 1) {
		view.setInt16(offset, pcm[i] ?? 0, true);
		offset += 2;
	}
	return new Blob([buffer], { type: "audio/wav" });
}
async function makePoster() {
	const canvas = document.createElement("canvas");
	canvas.width = 900;
	canvas.height = 1200;
	const g = canvas.getContext("2d");
	if (!g) throw new Error("poster");
	g.fillStyle = "#141310";
	g.fillRect(0, 0, 900, 1200);
	g.fillStyle = "#e6a23c";
	g.fillRect(72, 96, 96, 14);
	g.fillStyle = "#f4efe6";
	g.font = "600 120px Georgia, serif";
	g.fillText("Lane", 72, 320);
	g.fillText("card", 72, 450);
	g.fillStyle = "#a39888";
	g.font = "400 36px sans-serif";
	g.fillText("Original still, kept on this device.", 72, 560);
	g.strokeStyle = "#3c362e";
	g.lineWidth = 2;
	g.strokeRect(72, 680, 756, 360);
	g.fillStyle = "#e6a23c";
	g.beginPath();
	g.arc(450, 860, 54, 0, Math.PI * 2);
	g.fill();
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("poster");
	return blob;
}
async function makeClip() {
	if (typeof MediaRecorder === "undefined") return null;
	const canvas = document.createElement("canvas");
	canvas.width = 640;
	canvas.height = 360;
	const g = canvas.getContext("2d");
	if (!g || typeof canvas.captureStream !== "function") return null;
	const stream = canvas.captureStream(30);
	const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8" : MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
	if (!mime) {
		stream.getTracks().forEach((track) => track.stop());
		return null;
	}
	const rec = new MediaRecorder(stream, { mimeType: mime });
	const chunks = [];
	rec.ondataavailable = (event) => {
		if (event.data.size) chunks.push(event.data);
	};
	const stopped = new Promise((resolve) => {
		rec.onstop = () => resolve(new Blob(chunks, { type: mime }));
	});
	rec.start();
	const start = performance.now();
	await new Promise((resolve) => {
		const frame = (now) => {
			const t = (now - start) / 1e3;
			g.fillStyle = "#141310";
			g.fillRect(0, 0, 640, 360);
			g.fillStyle = "#e6a23c";
			g.fillRect(48, 48, 72, 8);
			g.fillStyle = "#f4efe6";
			g.font = "600 48px Georgia, serif";
			g.fillText("Signal pass", 48, 120);
			g.beginPath();
			g.fillStyle = "#e6a23c";
			g.arc(48 + Math.min(t / 1.5, 1) * 480, 220, 26, 0, Math.PI * 2);
			g.fill();
			if (t < 1.5) requestAnimationFrame(frame);
			else resolve();
		};
		requestAnimationFrame(frame);
	});
	rec.stop();
	stream.getTracks().forEach((track) => track.stop());
	const blob = await stopped;
	return blob.size > 0 ? blob : null;
}
var VOICE_NOTE = "Say play and the name. Pause. Next. Back. Shelf. Float. Share. Louder. Quieter. Add note, then a name. Add request, then what you need. Or tap plus to upload the original file.";
async function seedClip() {
	if (localStorage.getItem(CLIP)) return false;
	try {
		const blob = await makeClip();
		if (!blob) return false;
		const file = new File([blob], "signal-pass.webm", { type: blob.type || "video/webm" });
		if ((await listItems()).some((item) => item.title === "Signal pass")) {
			localStorage.setItem(CLIP, "1");
			return false;
		}
		const item = await addFile(file, "Signal pass");
		item.tags = [
			"starter",
			"video",
			"signal"
		];
		item.note = "Short original video so Float has something to lift.";
		await putItem(item, blob);
		localStorage.setItem(CLIP, "1");
		return true;
	} catch {
		return false;
	}
}
async function loadLibrary() {
	if (!localStorage.getItem(SEEDED)) {
		const now = Date.now();
		const tone = makeToneWav();
		await putItem({
			id: uid(),
			title: "Cabin tone",
			kind: "audio",
			mime: "audio/wav",
			filename: "cabin-tone.wav",
			bytes: tone.size,
			createdAt: now,
			tags: [
				"starter",
				"audio",
				"tone"
			],
			note: ""
		}, tone);
		try {
			const poster = await makePoster();
			await putItem({
				id: uid(),
				title: "Lane card",
				kind: "image",
				mime: "image/png",
				filename: "lane-card.png",
				bytes: poster.size,
				createdAt: now + 1,
				tags: [
					"starter",
					"still",
					"card"
				],
				note: ""
			}, poster);
		} catch {}
		await putItem({
			id: uid(),
			title: "Voice card",
			kind: "note",
			mime: "text/plain",
			filename: "voice-card.txt",
			bytes: 176,
			createdAt: now + 2,
			tags: [
				"starter",
				"note",
				"voice"
			],
			note: VOICE_NOTE
		});
		localStorage.setItem(SEEDED, "1");
	}
	const items = await listItems();
	await Promise.all(items.filter((item) => item.kind !== "note" && item.kind !== "request").map((item) => urlFor(item.id)));
	seedClip();
	return items;
}
function watchClip(onReady) {
	if (typeof window === "undefined") return () => {};
	if (localStorage.getItem(CLIP)) return () => {};
	const timer = window.setInterval(() => {
		if (localStorage.getItem(CLIP)) {
			window.clearInterval(timer);
			onReady();
		}
	}, 500);
	const kill = window.setTimeout(() => window.clearInterval(timer), 8e3);
	return () => {
		window.clearInterval(timer);
		window.clearTimeout(kill);
	};
}
function blankUser() {
	return {
		stars: {},
		progress: {},
		notes: {},
		extraTags: {}
	};
}
function isPlain(value) {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
function keepKey(key) {
	return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}
/** Merge a backup into the user layer. Drops prototype keys. Never touches media. */
function mergeUser(base, incoming) {
	const next = blankUser();
	next.stars = { ...base.stars };
	next.progress = { ...base.progress };
	next.notes = { ...base.notes };
	next.extraTags = { ...base.extraTags };
	if (!isPlain(incoming)) return next;
	const stars = incoming.stars;
	if (isPlain(stars)) {
		for (const [key, value] of Object.entries(stars)) if (keepKey(key) && value === true) next.stars[key] = true;
	}
	const progress = incoming.progress;
	if (isPlain(progress)) {
		for (const [key, value] of Object.entries(progress)) if (keepKey(key) && typeof value === "number" && value >= 0 && value <= 1) next.progress[key] = value;
	}
	const notes = incoming.notes;
	if (isPlain(notes)) {
		for (const [key, value] of Object.entries(notes)) if (keepKey(key) && typeof value === "string") next.notes[key] = value.slice(0, 4e3);
	}
	const extraTags = incoming.extraTags;
	if (isPlain(extraTags)) for (const [key, value] of Object.entries(extraTags)) {
		if (!keepKey(key) || !Array.isArray(value)) continue;
		next.extraTags[key] = value.filter((tag) => typeof tag === "string").slice(0, 12);
	}
	return next;
}
var USER_STORAGE = "recall-user-v1";
function readUser(storage) {
	if (!storage) return blankUser();
	try {
		const raw = storage.getItem(USER_STORAGE);
		if (!raw) return blankUser();
		return mergeUser(blankUser(), JSON.parse(raw));
	} catch {
		return blankUser();
	}
}
function writeUser(storage, layer) {
	storage.setItem(USER_STORAGE, JSON.stringify(layer));
}
/** Parent of a child code: drop only the final hyphen segment. `AI-M2001-poster` → `AI-M2001`. */
function derivedParent(code) {
	const cut = code.lastIndexOf("-");
	if (cut <= 0) return null;
	return code.slice(0, cut);
}
var CHILD_ROLES = /* @__PURE__ */ new Set(["poster", "playable"]);
/**
* Shelf check. Reads rows only. A poster or playable must name exactly one non-child parent.
* A missing client link warns, unless strictLinks is set.
*/
function bench(items, opts) {
	const findings = [];
	const counts = /* @__PURE__ */ new Map();
	for (const item of items) {
		if (!item.code) {
			findings.push({
				code: "",
				level: "error",
				message: "A row has no code."
			});
			continue;
		}
		counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
	}
	for (const [code, count] of counts) if (count > 1) findings.push({
		code,
		level: "error",
		message: `Code ${code} appears ${count} times.`
	});
	for (const item of items) {
		if (!item.code) continue;
		if (CHILD_ROLES.has(item.role)) {
			if (item.code.slice(item.code.lastIndexOf("-") + 1) !== item.role) findings.push({
				code: item.code,
				level: "error",
				message: `${item.code} is a ${item.role}, so its code has to end in -${item.role}.`
			});
			const parent = derivedParent(item.code);
			const matches = parent ? items.filter((row) => row.code === parent) : [];
			if (!parent || matches.length !== 1) findings.push({
				code: item.code,
				level: "error",
				message: parent ? `${item.code} needs parent ${parent} exactly once. Found ${matches.length}.` : `${item.code} has no parent code to derive.`
			});
			else if (CHILD_ROLES.has(matches[0]?.role ?? "")) findings.push({
				code: item.code,
				level: "error",
				message: `${item.code} points at ${parent}, which is itself a ${matches[0]?.role}.`
			});
		}
		if (item.role === "client" && (item.link === null || item.link === void 0 || item.link === "")) findings.push({
			code: item.code,
			level: opts?.strictLinks ? "error" : "warn",
			message: `${item.code} has no link. Left for review. Nothing was guessed.`
		});
	}
	return findings;
}
/** Resume as a fraction of duration. Inside the last 5 seconds, start over. */
function resumeAt(duration, ratio) {
	if (!(duration > 0) || !(ratio > 0) || ratio >= 1) return 0;
	const at = ratio * duration;
	if (duration - at < 5) return 0;
	if (at < 1) return 0;
	return at;
}
var FIELD_KEYS = /* @__PURE__ */ new Set([
	"tag",
	"kind",
	"code",
	"role",
	"is"
]);
/** Words, "phrases", -exclude, a|b, and tag: kind: code: role: is: */
function parseQuery(input) {
	const tokens = [];
	const src = input.trim();
	let i = 0;
	while (i < src.length) {
		while (i < src.length && /\s/.test(src[i] ?? "")) i += 1;
		if (i >= src.length) break;
		if (src[i] === "\"") {
			const end = src.indexOf("\"", i + 1);
			const value = (end === -1 ? src.slice(i + 1) : src.slice(i + 1, end)).trim().toLowerCase();
			if (value) tokens.push({
				kind: "phrase",
				value
			});
			i = end === -1 ? src.length : end + 1;
			continue;
		}
		let j = i;
		while (j < src.length && !/\s/.test(src[j] ?? "")) j += 1;
		const raw = src.slice(i, j);
		i = j;
		if (raw.startsWith("-") && raw.length > 1) {
			tokens.push({
				kind: "not",
				value: raw.slice(1).toLowerCase()
			});
			continue;
		}
		const colon = raw.indexOf(":");
		if (colon > 0) {
			const key = raw.slice(0, colon).toLowerCase();
			const value = raw.slice(colon + 1).toLowerCase();
			if (FIELD_KEYS.has(key) && value) {
				tokens.push({
					kind: "field",
					key,
					value
				});
				continue;
			}
		}
		const alts = raw.toLowerCase().split("|").map((part) => part.trim()).filter(Boolean);
		if (alts.length) tokens.push({
			kind: "word",
			alts
		});
	}
	return tokens;
}
function haystack(item) {
	return [
		item.title,
		item.code,
		item.kind,
		item.role,
		item.note,
		item.filename,
		...item.tags
	].join(" ").toLowerCase();
}
function itemMatches(item, tokens) {
	if (!tokens.length) return true;
	const hay = haystack(item);
	for (const token of tokens) {
		if (token.kind === "phrase" && !hay.includes(token.value)) return false;
		if (token.kind === "not" && hay.includes(token.value)) return false;
		if (token.kind === "word" && !token.alts.some((alt) => hay.includes(alt))) return false;
		if (token.kind === "field") {
			if (token.key === "tag" && !item.tags.some((tag) => tag.toLowerCase() === token.value)) return false;
			if (token.key === "kind" && item.kind.toLowerCase() !== token.value) return false;
			if (token.key === "code" && !item.code.toLowerCase().includes(token.value)) return false;
			if (token.key === "role" && item.role.toLowerCase() !== token.value) return false;
			if (token.key === "is") {
				if (token.value === "star" || token.value === "starred") {
					if (!item.starred) return false;
				} else if (item.kind.toLowerCase() !== token.value && item.role.toLowerCase() !== token.value) return false;
			}
		}
	}
	return true;
}
function roleForKind(kind) {
	if (kind === "video" || kind === "audio") return "loop";
	if (kind === "image") return "plate";
	if (kind === "note" || kind === "request") return "note";
	return "original";
}
async function sha256Hex(data) {
	const digest = await crypto.subtle.digest("SHA-256", data);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function ascii(head, start, length) {
	let out = "";
	for (let i = 0; i < length; i += 1) out += String.fromCharCode(head[start + i] ?? 0);
	return out;
}
/** Real type from magic bytes. Null when the header is not a known media type. */
function sniff(head) {
	if (head.length >= 8 && ascii(head, 0, 8) === "PNG\r\n\n") return {
		kind: "image",
		magic: "png",
		mime: "image/png"
	};
	if (head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255) return {
		kind: "image",
		magic: "jpeg",
		mime: "image/jpeg"
	};
	const gif = ascii(head, 0, 6);
	if (gif === "GIF87a" || gif === "GIF89a") return {
		kind: "image",
		magic: "gif",
		mime: "image/gif"
	};
	if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP") return {
		kind: "image",
		magic: "webp",
		mime: "image/webp"
	};
	if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return {
		kind: "audio",
		magic: "wav",
		mime: "audio/wav"
	};
	if (ascii(head, 4, 4) === "ftyp") return {
		kind: "video",
		magic: "mp4",
		mime: "video/mp4"
	};
	if (head.length >= 4 && head[0] === 26 && head[1] === 69 && head[2] === 223 && head[3] === 163) return {
		kind: "video",
		magic: "webm",
		mime: "video/webm"
	};
	if (ascii(head, 0, 4) === "OggS") return {
		kind: "audio",
		magic: "ogg",
		mime: "audio/ogg"
	};
	if (ascii(head, 0, 3) === "ID3") return {
		kind: "audio",
		magic: "mp3",
		mime: "audio/mpeg"
	};
	if (head[0] === 255 && (head[1] === 251 || head[1] === 243 || head[1] === 242)) return {
		kind: "audio",
		magic: "mp3",
		mime: "audio/mpeg"
	};
	if (ascii(head, 0, 4) === "%PDF") return {
		kind: "file",
		magic: "pdf",
		mime: "application/pdf"
	};
	return null;
}
/** Decide before writing. Same hash already on the shelf means the bytes stay where they are. */
function planImport(size, sha, existingShas) {
	if (size > 419430400 || sha === null) return { state: "too-big" };
	if (existingShas.includes(sha)) return { state: "duplicate" };
	return {
		state: "add",
		code: `imp-${sha.slice(0, 16)}`
	};
}
var STARTERS = {
	"Cabin tone": {
		code: "SYN-TONE",
		role: "loop"
	},
	"Lane card": {
		code: "SYN-CARD",
		role: "plate"
	},
	"Voice card": {
		code: "SYN-NOTE",
		role: "note"
	},
	"Signal pass": {
		code: "SYN-PASS",
		role: "loop"
	}
};
function legacyCode(id) {
	return `legacy-${id.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "item"}`;
}
async function tonePoster() {
	const canvas = document.createElement("canvas");
	canvas.width = 960;
	canvas.height = 540;
	const pen = canvas.getContext("2d");
	if (!pen) throw new Error("poster");
	pen.fillStyle = "#141310";
	pen.fillRect(0, 0, 960, 540);
	pen.fillStyle = "#e6a23c";
	pen.fillRect(64, 64, 120, 12);
	pen.fillStyle = "#f4efe6";
	pen.font = "600 72px Georgia, serif";
	pen.fillText("Tone poster", 64, 200);
	pen.fillStyle = "#a39888";
	pen.font = "400 28px sans-serif";
	pen.fillText("Child of SYN-TONE. Not the original.", 64, 270);
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("poster");
	return blob;
}
/** Fill catalog codes and, if needed, add a poster as a new file. Never replaces a stored original. */
async function annotateLibrary(items) {
	const next = [];
	for (const item of items) {
		const copy = {
			...item,
			tags: [...item.tags]
		};
		let changed = false;
		const starter = STARTERS[item.title];
		if (!copy.code && starter) {
			copy.code = starter.code;
			copy.role = starter.role;
			changed = true;
		}
		if (!copy.code) {
			copy.code = legacyCode(item.id);
			changed = true;
		}
		if (!copy.role) {
			copy.role = roleForKind(item.kind);
			changed = true;
		}
		if (!copy.sha256 && item.kind !== "note" && item.kind !== "request" && item.bytes <= 419430400) {
			const blob = await getBlob(item.id);
			if (blob) {
				const bytes = new Uint8Array(await blob.arrayBuffer());
				copy.sha256 = await sha256Hex(bytes);
				copy.magic = sniff(bytes.slice(0, 32))?.magic ?? "unsniffed";
				changed = true;
			}
		}
		if (changed) await putItem(copy);
		next.push(copy);
	}
	const byCode = /* @__PURE__ */ new Map();
	for (const item of next) {
		const code = item.code ?? "";
		const group = byCode.get(code) ?? [];
		group.push(item);
		byCode.set(code, group);
	}
	for (const group of byCode.values()) {
		if (group.length < 2) continue;
		group.sort((a, b) => a.createdAt - b.createdAt);
		for (const extra of group.slice(1)) {
			extra.code = legacyCode(extra.id);
			extra.role = roleForKind(extra.kind);
			delete extra.parentCode;
			await putItem(extra);
		}
	}
	if (next.find((item) => item.code === "SYN-TONE") && !next.some((item) => item.code === "SYN-TONE-poster")) {
		const poster = await tonePoster();
		const bytes = new Uint8Array(await poster.arrayBuffer());
		const sha = await sha256Hex(bytes);
		const child = {
			id: "SYN-TONE-poster",
			title: "Tone poster",
			kind: "image",
			mime: "image/png",
			filename: "syn-tone-poster.png",
			bytes: poster.size,
			createdAt: Date.now(),
			tags: ["poster", "starter"],
			note: "Poster only. The cabin tone original is a different file and was not rewritten.",
			code: "SYN-TONE-poster",
			role: "poster",
			parentCode: "SYN-TONE",
			sha256: sha,
			magic: "png"
		};
		await putItem(child, new Blob([bytes], { type: "image/png" }));
		next.push(child);
	}
	return next.sort((a, b) => a.createdAt - b.createdAt);
}
function tidy(value) {
	const t = value.trim();
	if (!t) return "Untitled";
	return t.charAt(0).toUpperCase() + t.slice(1);
}
function splitTitleBody(rest) {
	const clean = rest.replace(/[.!?]+$/g, "").trim();
	const spoken = clean.match(/^(.{1,48}?)\s+(?:that says|saying)\s+(.+)$/i);
	if (spoken?.[1] && spoken[2]) return {
		title: tidy(spoken[1]),
		body: spoken[2].trim()
	};
	const colon = clean.match(/^(.{1,48}?):\s+(.+)$/);
	if (colon?.[1] && colon[2]) return {
		title: tidy(colon[1]),
		body: colon[2].trim()
	};
	return {
		title: tidy(clean.slice(0, 48)),
		body: clean
	};
}
function parseCommand(raw) {
	const text = raw.trim().replace(/\s+/g, " ");
	const lower = text.toLowerCase().replace(/[.!?]+$/g, "").trim();
	if (!lower) return { type: "help" };
	if (/^(help|what can i say|commands)$/.test(lower)) return { type: "help" };
	if (/^(pause|hold on|hold)$/.test(lower)) return { type: "pause" };
	if (/^(stop|silence)$/.test(lower)) return { type: "stop" };
	if (/^(next|skip)$/.test(lower)) return { type: "next" };
	if (/^(previous|prev|back)$/.test(lower)) return { type: "prev" };
	if (/^(shelf|library|my files|files)$/.test(lower)) return { type: "shelf" };
	if (/^(chat|back to chat)$/.test(lower)) return { type: "chat" };
	if (/^(float|pop out|picture in picture|pip)$/.test(lower)) return { type: "float" };
	if (/^(share|send it|hand it over|hand off)$/.test(lower)) return { type: "share" };
	if (/^(louder|volume up|turn it up)$/.test(lower)) return { type: "louder" };
	if (/^(quieter|softer|volume down|turn it down)$/.test(lower)) return { type: "quieter" };
	const autoplay = lower.match(/^autoplay (on|off)$/);
	if (autoplay) return {
		type: "autoplay",
		on: autoplay[1] === "on"
	};
	const speak = lower.match(/^(?:speak|voice) (on|off)$/);
	if (speak) return {
		type: "speak",
		on: speak[1] === "on"
	};
	const note = text.match(/^(?:add|file|save)\s+(?:a\s+)?(?:note|card)\s+(?:called\s+|named\s+)?(.+)$/i);
	if (note?.[1]) return {
		type: "add-note",
		...splitTitleBody(note[1])
	};
	const request = text.match(/^(?:add|file)\s+(?:a\s+)?request\s+(?:for\s+|called\s+|named\s+)?(.+)$/i);
	if (request?.[1]) return {
		type: "add-request",
		...splitTitleBody(request[1])
	};
	const play = text.match(/^(?:play|show|open|put on|cue|pull up)\s+(.+)$/i);
	if (play?.[1]) return {
		type: "play",
		query: play[1].replace(/[.!?]+$/g, "").trim()
	};
	return {
		type: "implicit",
		query: text.replace(/[.!?]+$/g, "").trim()
	};
}
function norm(value) {
	return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/^(the|a|an|my|our)\s+/, "");
}
function scoreItem(item, query) {
	const q = norm(query);
	if (!q) return 0;
	const title = norm(item.title);
	if (title === q) return 100;
	if (title.includes(q) || q.includes(title) && title.length > 3) return 86;
	if (item.tags.some((tag) => norm(tag) === q)) return 74;
	const words = q.split(" ").filter((word) => word.length > 2);
	if (!words.length) return 0;
	const hay = `${title} ${item.tags.map(norm).join(" ")} ${norm(item.note)} ${norm(item.filename)}`;
	return words.filter((word) => hay.includes(word)).length / words.length * 64;
}
function bestMatch(items, query, min = 45) {
	let best = null;
	let score = 0;
	for (const item of items) {
		const next = scoreItem(item, query);
		if (next > score) {
			score = next;
			best = item;
		}
	}
	return score >= min ? best : null;
}
function stepItem(items, nowId, dir) {
	const order = items.filter((item) => item.kind !== "request");
	if (!order.length) return null;
	const idx = order.findIndex((item) => item.id === nowId);
	return order[((idx < 0 ? dir === 1 ? -1 : 0 : idx) + dir + order.length) % order.length] ?? null;
}
var CHIPS = [
	{
		id: "all",
		label: "All"
	},
	{
		id: "star",
		label: "Starred"
	},
	{
		id: "video",
		label: "Video"
	},
	{
		id: "audio",
		label: "Audio"
	},
	{
		id: "image",
		label: "Stills"
	},
	{
		id: "note",
		label: "Notes"
	}
];
function keyOf(item) {
	return item.code || item.id;
}
function rowOf(item, user) {
	const code = keyOf(item);
	return {
		title: item.title,
		code,
		kind: item.kind,
		role: item.role ?? "original",
		tags: [...item.tags, ...user.extraTags[code] ?? []],
		note: user.notes[code] || item.note,
		filename: item.filename,
		starred: user.stars[code] === true
	};
}
function recognitionCtor() {
	if (typeof window === "undefined") return null;
	const host = window;
	return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}
async function filesFromDrop(transfer) {
	const out = [];
	const walk = async (entry) => {
		if (entry.isFile) {
			const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
			out.push(file);
			return;
		}
		if (!entry.isDirectory) return;
		const reader = entry.createReader();
		const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
		for (const child of batch) await walk(child);
	};
	const items = transfer.items;
	if (!items?.length) return [...transfer.files];
	for (const item of items) {
		const entry = item.webkitGetAsEntry?.();
		if (entry) await walk(entry);
		else if (item.kind === "file") {
			const file = item.getAsFile();
			if (file) out.push(file);
		}
	}
	return out;
}
function VaultApp() {
	const [items, setItems] = (0, import_react.useState)([]);
	const [ready, setReady] = (0, import_react.useState)(false);
	const [user, setUser] = (0, import_react.useState)(() => blankUser());
	const [query, setQuery] = (0, import_react.useState)("");
	const [chip, setChip] = (0, import_react.useState)("all");
	const [viewer, setViewer] = (0, import_react.useState)(null);
	const [benchOpen, setBenchOpen] = (0, import_react.useState)(false);
	const [soft, setSoft] = (0, import_react.useState)(false);
	const [covered, setCovered] = (0, import_react.useState)(false);
	const [banner, setBanner] = (0, import_react.useState)("");
	const [listening, setListening] = (0, import_react.useState)(false);
	const [dragging, setDragging] = (0, import_react.useState)(false);
	const [playing, setPlaying] = (0, import_react.useState)(false);
	const [speed, setSpeed] = (0, import_react.useState)(1);
	const [voiceNote, setVoiceNote] = (0, import_react.useState)("");
	const userRef = (0, import_react.useRef)(user);
	userRef.current = user;
	const itemsRef = (0, import_react.useRef)(items);
	itemsRef.current = items;
	const viewerRef = (0, import_react.useRef)(viewer);
	viewerRef.current = viewer;
	const fileRef = (0, import_react.useRef)(null);
	const folderRef = (0, import_react.useRef)(null);
	const dialogRef = (0, import_react.useRef)(null);
	const videoRef = (0, import_react.useRef)(null);
	const audioRef = (0, import_react.useRef)(null);
	const returnFocus = (0, import_react.useRef)(null);
	const chipRow = (0, import_react.useRef)(null);
	const recRef = (0, import_react.useRef)(null);
	const progressTick = (0, import_react.useRef)(0);
	const pendingProgress = (0, import_react.useRef)(null);
	const tokens = (0, import_react.useMemo)(() => parseQuery(query), [query]);
	const findings = (0, import_react.useMemo)(() => bench(items.map((item) => ({
		code: item.code || "",
		role: item.role || "original"
	}))), [items]);
	const errors = findings.filter((row) => row.level === "error");
	const shown = (0, import_react.useMemo)(() => {
		return items.filter((item) => {
			if (chip === "star" && user.stars[keyOf(item)] !== true) return false;
			if (chip === "video" && item.kind !== "video") return false;
			if (chip === "audio" && item.kind !== "audio") return false;
			if (chip === "image" && item.kind !== "image") return false;
			if (chip === "note" && item.kind !== "note" && item.kind !== "request") return false;
			return itemMatches(rowOf(item, user), tokens);
		});
	}, [
		items,
		chip,
		user,
		tokens
	]);
	function refresh() {
		return listItems().then((rows) => annotateLibrary(rows)).then((rows) => {
			setItems(rows);
			return rows;
		});
	}
	(0, import_react.useEffect)(() => {
		setUser(readUser(typeof localStorage === "undefined" ? null : localStorage));
		let live = true;
		loadLibrary().then((rows) => annotateLibrary(rows)).then((rows) => {
			if (!live) return;
			setItems(rows);
			setReady(true);
		}).catch(() => {
			if (!live) return;
			setBanner("The shelf could not open on this device.");
			setReady(true);
		});
		const stop = watchClip(() => {
			refresh();
		});
		return () => {
			live = false;
			stop();
		};
	}, []);
	(0, import_react.useEffect)(() => {
		const flush = () => {
			const pending = pendingProgress.current;
			const layer = pending ? {
				...userRef.current,
				progress: {
					...userRef.current.progress,
					[pending.code]: pending.ratio
				}
			} : userRef.current;
			userRef.current = layer;
			writeUser(localStorage, layer);
		};
		const onHide = () => {
			if (document.visibilityState === "hidden") flush();
		};
		window.addEventListener("pagehide", flush);
		document.addEventListener("visibilitychange", onHide);
		return () => {
			window.removeEventListener("pagehide", flush);
			document.removeEventListener("visibilitychange", onHide);
		};
	}, []);
	(0, import_react.useEffect)(() => {
		if (!ready) return;
		writeUser(localStorage, user);
	}, [user, ready]);
	(0, import_react.useEffect)(() => {
		const onPop = () => setViewer(null);
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);
	(0, import_react.useEffect)(() => {
		const main = document.getElementById("main");
		if (main) main.inert = Boolean(viewer || covered);
		if (viewer) dialogRef.current?.focus();
		return () => {
			if (main) main.inert = false;
		};
	}, [viewer, covered]);
	(0, import_react.useEffect)(() => {
		const video = videoRef.current;
		const audio = audioRef.current;
		const onPlay = () => setPlaying(true);
		const onPause = () => setPlaying(false);
		video?.addEventListener("play", onPlay);
		video?.addEventListener("pause", onPause);
		audio?.addEventListener("play", onPlay);
		audio?.addEventListener("pause", onPause);
		return () => {
			video?.removeEventListener("play", onPlay);
			video?.removeEventListener("pause", onPause);
			audio?.removeEventListener("play", onPlay);
			audio?.removeEventListener("pause", onPause);
		};
	}, [viewer]);
	function openItem(item) {
		const already = viewerRef.current;
		if (!already) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		setSpeed(1);
		setViewer(item);
		if (already) history.replaceState({ recall: item.id }, "");
		else history.pushState({ recall: item.id }, "");
	}
	function closeViewer() {
		if (history.state && typeof history.state === "object" && "recall" in history.state) history.back();
		else setViewer(null);
		returnFocus.current?.focus();
	}
	function toggleStar(item) {
		const code = keyOf(item);
		setUser((prev) => {
			const stars = { ...prev.stars };
			if (stars[code]) delete stars[code];
			else stars[code] = true;
			return {
				...prev,
				stars
			};
		});
	}
	function rememberProgress(item, ratio) {
		const code = keyOf(item);
		pendingProgress.current = {
			code,
			ratio
		};
		const now = Date.now();
		if (now - progressTick.current < 1500) return;
		progressTick.current = now;
		setUser((prev) => ({
			...prev,
			progress: {
				...prev.progress,
				[code]: ratio
			}
		}));
	}
	async function ingest(files) {
		const shas = itemsRef.current.map((item) => item.sha256).filter((sha) => Boolean(sha));
		const lines = [];
		const added = [];
		for (const file of files) {
			if (!file.size) continue;
			if (file.size > 419430400) {
				lines.push(`${file.name} is over 400 MB, so it was left untouched.`);
				continue;
			}
			const buf = await file.arrayBuffer();
			const sha = await sha256Hex(buf);
			const plan = planImport(file.size, sha, shas);
			if (plan.state !== "add" || !plan.code) {
				lines.push(`${file.name} is already on the shelf. The original was not copied again.`);
				continue;
			}
			const sniffed = sniff(new Uint8Array(buf.slice(0, 32)));
			const kind = sniffed?.kind ?? kindFromFile(file);
			const mime = sniffed?.mime || file.type || "application/octet-stream";
			const stored = file.type === mime ? file : new Blob([buf], { type: mime });
			if (stored.size !== buf.byteLength) {
				lines.push(`${file.name} changed size while copying, so nothing was kept.`);
				continue;
			}
			const item = {
				id: plan.code,
				title: prettyName(file.name),
				kind,
				mime,
				filename: file.name || "file",
				bytes: stored.size,
				createdAt: Date.now(),
				tags: [],
				note: "",
				code: plan.code,
				role: roleForKind(kind),
				sha256: sha,
				magic: sniffed?.magic ?? "unsniffed"
			};
			await putItem(item, stored);
			const back = await getBlob(item.id);
			if ((back ? await sha256Hex(await back.arrayBuffer()) : "") !== sha) {
				await removeItem(item.id);
				lines.push(`${file.name} failed the second hash, so the copy was removed.`);
				continue;
			}
			shas.push(sha);
			added.push(item);
			lines.push(`${item.title} added as ${item.code}. Hash matched before and after. Original file was not rewritten.`);
		}
		if (added.length) {
			const rows = await annotateLibrary(await listItems());
			setItems(rows);
		}
		setBanner(lines.join(" ") || "Nothing new to add.");
	}
	function activeMedia() {
		const item = viewerRef.current;
		if (!item) return null;
		if (item.kind === "video") return videoRef.current;
		if (item.kind === "audio") return audioRef.current;
		return null;
	}
	function togglePlay() {
		const media = activeMedia();
		if (!media) return;
		if (media.paused) media.play().catch(() => setBanner("Tap play. This browser held the sound."));
		else media.pause();
	}
	function step(dir) {
		const next = stepItem(itemsRef.current, viewerRef.current?.id ?? null, dir);
		if (next) openItem(next);
	}
	async function shareOriginal() {
		const item = viewerRef.current;
		if (!item) return;
		const blob = await getBlob(item.id);
		if (!blob) {
			setBanner("No file is stored for that card.");
			return;
		}
		const file = new File([blob], item.filename, { type: blob.type || item.mime });
		const nav = navigator;
		if (nav.share && nav.canShare?.({ files: [file] })) {
			await nav.share({
				files: [file],
				title: item.title
			});
			return;
		}
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = item.filename;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 1500);
		setBanner("Handed you the stored bytes, unchanged.");
	}
	async function saveFrame() {
		const item = viewerRef.current;
		const video = videoRef.current;
		if (!item || !video || !video.videoWidth) {
			setBanner("A frame can be saved only while the video itself is on screen.");
			return;
		}
		const canvas = document.createElement("canvas");
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		const pen = canvas.getContext("2d");
		if (!pen) return;
		pen.drawImage(video, 0, 0);
		const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
		if (!blob) return;
		const sha = await sha256Hex(await blob.arrayBuffer());
		const code = `imp-${sha.slice(0, 16)}`;
		if (itemsRef.current.some((row) => row.sha256 === sha || row.code === code)) {
			setBanner("That frame is already a separate still. The video was not changed.");
			return;
		}
		await putItem({
			id: code,
			title: `${item.title} frame`,
			kind: "image",
			mime: "image/png",
			filename: `${code}.png`,
			bytes: blob.size,
			createdAt: Date.now(),
			tags: ["frame"],
			note: `Still taken from ${item.code ?? item.title}. The video file was not rewritten.`,
			code,
			role: "plate",
			sha256: sha,
			magic: "png"
		}, blob);
		setItems(await annotateLibrary(await listItems()));
		setBanner("Saved a new still. The video original was not rewritten.");
	}
	function runCommand(raw) {
		const lower = raw.trim().toLowerCase().replace(/[.!?]+$/g, "");
		if (!lower) return;
		if (lower === "bench" || lower === "check") {
			setBenchOpen(true);
			setBanner(errors.length ? "Bench found something to review." : "Bench is clean.");
			return;
		}
		if (lower === "cover" || lower === "hide") {
			setCovered(true);
			return;
		}
		if (lower === "soften" || lower === "blur") {
			setSoft((value) => !value);
			return;
		}
		if ((lower === "star" || lower === "favourite" || lower === "favorite") && viewerRef.current) {
			toggleStar(viewerRef.current);
			return;
		}
		const command = parseCommand(raw);
		if (command.type === "pause" || command.type === "stop") activeMedia()?.pause();
		else if (command.type === "next") step(1);
		else if (command.type === "prev") step(-1);
		else if (command.type === "float") videoRef.current?.requestPictureInPicture?.().catch(() => setBanner("Picture in picture needs a video playing here."));
		else if (command.type === "share") shareOriginal();
		else if (command.type === "play" || command.type === "implicit") {
			const hit = bestMatch(itemsRef.current, command.query);
			if (hit) openItem(hit);
			else {
				setQuery(command.query);
				setBanner(`Nothing named that. Showing the search for “${command.query}”.`);
			}
		} else if (command.type === "shelf") {
			if (viewerRef.current) closeViewer();
		} else if (command.type === "help") setBanner("Try play and a name, pause, next, bench, cover, or star.");
	}
	function startVoice() {
		const Ctor = recognitionCtor();
		if (!Ctor) {
			setVoiceNote("This browser has no speech recognition.");
			return;
		}
		setVoiceNote("Listening. The browser speech service may go online. Nothing is sent by this shelf itself.");
		const rec = recRef.current ?? new Ctor();
		rec.lang = "en-AU";
		rec.interimResults = false;
		rec.continuous = false;
		rec.onresult = (event) => {
			const text = event.results[0]?.[0]?.transcript ?? "";
			if (text) runCommand(text);
		};
		rec.onerror = () => setListening(false);
		rec.onend = () => setListening(false);
		recRef.current = rec;
		try {
			rec.start();
			setListening(true);
		} catch {
			setListening(false);
		}
	}
	function onMediaMeta(item, media) {
		const at = resumeAt(media.duration, userRef.current.progress[keyOf(item)] ?? 0);
		if (at > 0) media.currentTime = at;
		media.playbackRate = speed;
	}
	function backup() {
		const payload = {
			version: 1,
			note: "Metadata only. No file bytes and no lock. A poster is not an original.",
			items: items.map((item) => ({
				code: item.code,
				role: item.role,
				parentCode: item.parentCode,
				title: item.title,
				kind: item.kind,
				bytes: item.bytes,
				sha256: item.sha256,
				magic: item.magic
			})),
			user: userRef.current
		};
		const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = "recall-metadata.json";
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 1500);
		setBanner("Metadata backup only. Media files stayed put.");
	}
	async function restore(file) {
		try {
			const parsed = JSON.parse(await file.text());
			if (!parsed || typeof parsed !== "object") throw new Error("shape");
			const layer = mergeUser(userRef.current, parsed.user);
			setUser(layer);
			writeUser(localStorage, layer);
			setBanner("Metadata merged. No media was moved or replaced.");
		} catch {
			setBanner("That file is not a metadata backup.");
		}
	}
	async function removeCopy(item) {
		const children = items.filter((row) => row.parentCode === item.code);
		const warning = children.length ? ` ${children.length} child card${children.length === 1 ? "" : "s"} will be left without a parent. The bench will say so.` : "";
		if (!window.confirm(`Remove the shelf copy of ${item.title}? Files outside this app are not touched.${warning}`)) return;
		await removeItem(item.id);
		setViewer(null);
		setItems(await listItems());
		setBanner("Shelf copy removed. Nothing outside this app was changed.");
	}
	const liveViewer = viewer ? items.find((item) => item.id === viewer.id) ?? viewer : null;
	(0, import_react.useEffect)(() => {
		folderRef.current?.setAttribute("webkitdirectory", "");
		folderRef.current?.setAttribute("directory", "");
	}, []);
	(0, import_react.useEffect)(() => {
		if (!liveViewer || peekUrl(liveViewer.id)) return;
		let live = true;
		urlFor(liveViewer.id).then(() => {
			if (live) setItems((rows) => [...rows]);
		});
		return () => {
			live = false;
		};
	}, [liveViewer]);
	const viewerUrl = liveViewer ? peekUrl(liveViewer.id) : null;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "min-h-dvh bg-ink text-paper",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				id: "main",
				className: "mx-auto flex min-h-dvh max-w-3xl flex-col",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
						className: "safe-top sticky top-0 z-20 border-b border-line bg-ink/95 px-4 pb-3 backdrop-blur",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-end justify-between gap-3",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
									className: "font-display text-3xl leading-none",
									children: "Recall"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "mt-1 text-sm text-mute",
									children: "On this device. A poster never replaces the original."
								})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "pb-1 text-sm text-mute",
									children: ready ? `${shown.length} shown` : "Opening"
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
								className: "mt-3 flex h-12 items-center gap-2 rounded-card border border-line bg-panel px-3",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Search, { className: "size-5 text-mute" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
									value: query,
									onChange: (event) => setQuery(event.target.value),
									placeholder: "Search, or tag: kind: \"phrase\" -skip",
									className: "h-full min-w-0 flex-1 bg-transparent outline-none",
									"aria-label": "Search the shelf",
									enterKeyHint: "search"
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
								ref: chipRow,
								className: "mt-3 flex gap-2 overflow-x-auto pb-1",
								children: CHIPS.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
									type: "button",
									"aria-pressed": chip === entry.id,
									className: chip === entry.id ? "h-11 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink" : "h-11 shrink-0 rounded-full border border-line bg-panel px-4 text-sm text-paper",
									onClick: (event) => {
										setChip(entry.id);
										const row = chipRow.current;
										const button = event.currentTarget;
										if (!row) return;
										row.scrollLeft = button.offsetLeft - row.clientWidth / 2 + button.clientWidth / 2;
									},
									children: entry.label
								}, entry.id))
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex gap-2 overflow-x-auto px-4 py-3",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink",
								onClick: () => fileRef.current?.click(),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Plus, { className: "size-4" }), "Add files"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm",
								onClick: () => folderRef.current?.click(),
								children: "Folder"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								"aria-pressed": listening,
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm",
								onClick: startVoice,
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mic, { className: "size-4" }), "Voice"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								"aria-pressed": benchOpen,
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm",
								onClick: () => setBenchOpen((value) => !value),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Shield, { className: "size-4" }), errors.length ? `Bench ${errors.length}` : "Bench"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								"aria-pressed": soft,
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm",
								onClick: () => setSoft((value) => !value),
								children: [soft ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Eye, { className: "size-4" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(EyeOff, { className: "size-4" }), soft ? "Sharp" : "Soften"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm",
								onClick: () => setCovered(true),
								children: "Cover"
							})
						]
					}),
					voiceNote && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "px-4 pb-2 text-sm text-mute",
						children: voiceNote
					}),
					banner && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "px-4 pb-2 text-sm text-paper",
						children: banner
					}),
					benchOpen && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
						className: "mx-4 mb-3 rounded-card border border-line bg-panel p-4",
						"aria-label": "Bench",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
								className: "font-display text-xl",
								children: "Bench"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "mt-1 text-sm text-mute",
								children: errors.length ? "A child card is missing its parent, or the parent code is duplicated. Nothing was repaired." : "Clean. Posters point at a real parent and do not stand in for it."
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", {
								className: "mt-3 space-y-2 text-sm",
								children: [findings.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
									className: "text-mute",
									children: "No findings."
								}), findings.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: row.message }, `${row.code}-${row.message}`))]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "mt-3 flex flex-wrap gap-2",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
									type: "button",
									className: "h-11 rounded-full border border-line px-4 text-sm",
									onClick: backup,
									children: "Save metadata"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
									className: "inline-flex h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm",
									children: ["Merge metadata", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
										type: "file",
										accept: "application/json,.json",
										className: "sr-only",
										onChange: (event) => {
											const file = event.target.files?.[0];
											if (file) restore(file);
											event.target.value = "";
										}
									})]
								})]
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: dragging ? "mx-4 mb-4 flex flex-1 rounded-card border border-amber bg-panel" : "flex flex-1 flex-col px-4 pb-16",
						onDragOver: (event) => {
							event.preventDefault();
							setDragging(true);
						},
						onDragLeave: () => setDragging(false),
						onDrop: (event) => {
							event.preventDefault();
							setDragging(false);
							filesFromDrop(event.dataTransfer).then((files) => ingest(files));
						},
						children: [
							dragging && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "m-auto text-center text-mute",
								children: "Drop files or a folder. Bytes are copied in, not rewritten."
							}),
							!dragging && ready && shown.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "rounded-card border border-dashed border-line px-4 py-10 text-center",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "font-display text-2xl",
									children: "Nothing in this view"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "mt-2 text-sm text-mute",
									children: "Add a file, or clear the search. Samples already on the shelf stay in All."
								})]
							}),
							!dragging && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
								className: "grid grid-cols-2 gap-3 sm:grid-cols-3",
								children: shown.map((item) => {
									const url = peekUrl(item.id);
									const starred = user.stars[keyOf(item)] === true;
									const ratio = user.progress[keyOf(item)] ?? 0;
									return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
										className: "overflow-hidden rounded-card bg-panel lift",
										children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
											type: "button",
											className: "relative block aspect-video w-full bg-ink text-left",
											onClick: () => openItem(item),
											children: [
												item.kind === "image" && url && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
													src: url,
													alt: "",
													className: soft ? "thumb-soft size-full object-cover" : "size-full object-cover"
												}),
												item.kind !== "image" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
													className: "flex size-full flex-col items-start justify-end p-3",
													children: [item.kind === "audio" || item.kind === "video" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, { className: "mb-auto size-6 text-amber" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Image, { className: "mb-auto size-6 text-amber" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
														className: "text-sm text-mute",
														children: kindLabel(item.kind)
													})]
												}),
												ratio > .02 && ratio < .98 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
													className: "absolute inset-x-0 bottom-0 h-1 bg-line",
													children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
														className: "block h-full bg-amber",
														style: { width: `${Math.round(ratio * 100)}%` }
													})
												})
											]
										}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
											className: "flex items-start gap-2 p-3",
											children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
												className: "min-w-0 flex-1",
												children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
													className: "truncate font-medium",
													children: item.title
												}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
													className: "truncate text-sm text-mute",
													children: [
														item.code,
														" · ",
														item.role,
														item.parentCode ? ` · of ${item.parentCode}` : ""
													]
												})]
											}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
												type: "button",
												"aria-pressed": starred,
												"aria-label": starred ? `Unstar ${item.title}` : `Star ${item.title}`,
												className: "grid size-11 place-items-center",
												onClick: () => toggleStar(item),
												children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Star, { className: starred ? "size-5 fill-amber text-amber" : "size-5 text-mute" })
											})]
										})]
									}, item.id);
								})
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("footer", {
						className: "px-4 pb-8 text-sm text-mute",
						children: "A cover only hides the shelf. It is not encryption. Voice is opt-in and uses the browser speech service."
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
				ref: fileRef,
				type: "file",
				multiple: true,
				className: "sr-only",
				onChange: (event) => {
					const list = event.target.files;
					if (list?.length) ingest([...list]);
					event.target.value = "";
				}
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
				ref: folderRef,
				type: "file",
				multiple: true,
				className: "sr-only",
				onChange: (event) => {
					const list = event.target.files;
					if (list?.length) ingest([...list]);
					event.target.value = "";
				}
			}),
			liveViewer && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				ref: dialogRef,
				role: "dialog",
				"aria-modal": "true",
				"aria-label": liveViewer.title,
				tabIndex: -1,
				className: "fixed inset-0 z-40 flex flex-col bg-ink outline-none",
				onKeyDown: (event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						closeViewer();
					} else if (event.key === " " && event.target === dialogRef.current) {
						event.preventDefault();
						togglePlay();
					} else if (event.key === "ArrowRight") step(1);
					else if (event.key === "ArrowLeft") step(-1);
				},
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-center gap-2 px-3 safe-top",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "grid size-11 place-items-center",
								onClick: closeViewer,
								"aria-label": "Close",
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(X, { className: "size-5" })
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "min-w-0 flex-1",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "truncate font-display text-xl",
									children: liveViewer.title
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
									className: "truncate text-sm text-mute",
									children: [
										liveViewer.code,
										" · ",
										formatBytes(liveViewer.bytes),
										liveViewer.sha256 ? ` · ${liveViewer.sha256.slice(0, 12)}` : ""
									]
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "grid size-11 place-items-center",
								"aria-label": "Star",
								onClick: () => toggleStar(liveViewer),
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Star, { className: user.stars[keyOf(liveViewer)] ? "size-5 fill-amber text-amber" : "size-5" })
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "relative flex min-h-0 flex-1 items-center justify-center bg-ink",
						children: [
							liveViewer.kind === "video" && viewerUrl && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("video", {
								ref: videoRef,
								src: viewerUrl,
								className: "max-h-full max-w-full",
								playsInline: true,
								controls: true,
								onLoadedMetadata: (event) => onMediaMeta(liveViewer, event.currentTarget),
								onTimeUpdate: (event) => {
									const media = event.currentTarget;
									if (media.duration > 0) rememberProgress(liveViewer, media.currentTime / media.duration);
								}
							}),
							liveViewer.kind === "audio" && viewerUrl && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "w-full max-w-md px-6",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "font-display text-3xl",
									children: liveViewer.title
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("audio", {
									ref: audioRef,
									src: viewerUrl,
									className: "mt-4 w-full",
									controls: true,
									onLoadedMetadata: (event) => onMediaMeta(liveViewer, event.currentTarget),
									onTimeUpdate: (event) => {
										const media = event.currentTarget;
										if (media.duration > 0) rememberProgress(liveViewer, media.currentTime / media.duration);
									}
								})]
							}),
							liveViewer.kind === "image" && viewerUrl && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
								src: viewerUrl,
								alt: liveViewer.title,
								className: "max-h-full max-w-full object-contain"
							}),
							(liveViewer.kind === "note" || liveViewer.kind === "request") && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "max-w-md px-6 text-lg leading-relaxed",
								children: user.notes[keyOf(liveViewer)] || liveViewer.note
							}),
							liveViewer.kind === "file" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
								className: "px-6 text-mute",
								children: [
									"Stored as ",
									liveViewer.filename,
									". Open the share button to take the original bytes."
								]
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "safe-bottom flex flex-wrap gap-2 px-3 pt-3",
						children: [
							(liveViewer.kind === "video" || liveViewer.kind === "audio") && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "inline-flex h-11 items-center gap-2 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink",
								onClick: togglePlay,
								children: [playing ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pause, { className: "size-4" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, { className: "size-4" }), playing ? "Pause" : "Play"]
							}),
							(liveViewer.kind === "video" || liveViewer.kind === "audio") && [
								1,
								1.5,
								2
							].map((rate) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								"aria-pressed": speed === rate,
								className: speed === rate ? "h-11 rounded-full bg-amber px-4 text-sm text-amber-ink" : "h-11 rounded-full border border-line px-4 text-sm",
								onClick: () => {
									setSpeed(rate);
									const media = activeMedia();
									if (media) media.playbackRate = rate;
								},
								children: rate === 1 ? "1×" : `${rate}×`
							}, rate)),
							liveViewer.kind === "video" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "inline-flex h-11 items-center gap-2 rounded-full border border-line px-4 text-sm",
								onClick: () => {
									const video = videoRef.current;
									if (!video?.requestPictureInPicture) {
										setBanner("Picture in picture is not available here.");
										return;
									}
									video.requestPictureInPicture().catch(() => setBanner("Picture in picture was refused."));
								},
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PictureInPicture, { className: "size-4" }), "Float"]
							}),
							liveViewer.kind === "video" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-full border border-line px-4 text-sm",
								onClick: () => void saveFrame(),
								children: "Save frame"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "inline-flex h-11 items-center gap-2 rounded-full border border-line px-4 text-sm",
								onClick: () => void shareOriginal(),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Share2, { className: "size-4" }), "Original"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-full border border-line px-4 text-sm text-mute",
								onClick: () => void removeCopy(liveViewer),
								children: "Remove copy"
							})
						]
					}),
					liveViewer.parentCode && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "px-4 pb-4 text-sm text-mute",
						children: [
							"This is a child of ",
							liveViewer.parentCode,
							". It does not count as that original."
						]
					})
				]
			}),
			covered && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-ink px-8 text-center",
				onClick: () => setCovered(false),
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(EyeOff, { className: "size-8 text-mute" }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "font-display text-3xl",
						children: "Covered"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "max-w-xs text-sm text-mute",
						children: "Tap to look again. This keeps casual eyes off the shelf. It is not a lock and not encryption."
					})
				]
			})
		]
	});
}
function Home() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(VaultApp, {});
}
//#endregion
export { Home as component };
