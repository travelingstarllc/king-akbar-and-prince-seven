// King Akbar Bridge — Master's own relay (Cloudflare Worker, free tier).
// The app (https://travelingstarllc.github.io) cannot call the engine
// directly: the browser blocks the road. This bridge stands in Master's own
// Cloudflare account, receives the app's call, passes Master's key straight
// through to the engine, and returns the answer with the permission header
// the browser requires. It stores NOTHING — no key, no messages, no logs
// kept by this code. Master owns it; he can delete it any time and the app
// simply stops answering until a new bridge address is put in Settings.
//
// Engine history: GitHub Models (models.github.ai) was retired by GitHub on
// July 30, 2026 — its door now answers every request "OK" and nothing more.
// On Dec 29, 2026 Master chose OpenRouter's free models as the engine; only
// the ENGINE line and the model name in the app changed.
//
// v2 (Dec 29): the bridge waits for the engine's COMPLETE answer and returns
// it whole (a streamed answer stalled between engine and browser).
//
// v7 (Dec 29): the first connectors. The bridge offers the engine two
// tools — web_search and fetch_page — and runs them itself, inside the
// bridge, when the engine asks. The app sends the exact same chat request
// it always sent; the bridge returns a normal chat completion. web_search
// reads DuckDuckGo's free HTML door (no key), so "look up a video" works:
// a search like "X site:youtube.com" returns real video links. fetch_page
// reads one public page down to plain text. If the model ignores the tools
// and answers plain, the plain answer passes through untouched. Tools run
// at most 3 rounds per chat.
//
// v8 (Dec 29): the speed fix, SLIM build. The app used to send a ~97 KB
// request with every message — all twelve house files riding as the
// system prompt — so engine answers took 12 to 35 seconds and some died
// waiting (bridge logs, Dec 29 5:12–5:14 AM EST: attempts canceled after
// ~85s and ~33s). The first v8 build embedded the whole house prompt in
// this file — 115,843 bytes — and a file that size cannot get into the
// Cloudflare web editor: the editor's clipboard cannot be read by the
// tools that drive it, and typing 115 KB is not a road (the ~9 KB v7 WAS
// typed in, in chunks). So the embedded build was dropped. This slim v8
// carries NO house text. When a request needs the house, the bridge
// FETCHES the twelve house files itself from the app's public site
// (GitHub Pages — all twelve verified served there, Dec 29) and assembles
// the same system prompt the app used to send: same files, same order,
// same intro line, same ===== FILE ===== format. The assembled prompt is
// cached in memory for 10 minutes, so the fetch costs one short pause
// per 10 minutes, not per message. If the house fetch ever fails, the
// request passes through UNCHANGED — the app still answers, just without
// the house knowledge for that one call — and the log line says
// HOUSE=fetch-failed. The app (kaps-v10) travels light: a short system
// line carrying the HOUSE:BRIDGE marker and the live clock line; the
// bridge lays the fetched house prompt in ahead of the app's own lines.
// Every ENGINE log line also carries HOUSE=bridge|passthrough|none|
// fetch-failed, so a deploy can be proven from the log book. Deploy
// order law: this bridge goes live FIRST (backward compatible), the
// light app ships only after.
//
// v9 (Dec 29): the GitHub creation door. Master granted the app the
// same permission he gives King Akbar — to create things himself on
// Master's GitHub, building what Master says, and to update himself
// (his own code, robe, background, house files) — stored in ENGINE.md
// ("The GitHub creation permission"). The bridge offers the engine two
// more tools on the same tool loop: github_read_file reads one file's
// current text from Master's repo so the app can see before it writes,
// and github_write_file creates or updates ONE file per call through
// the GitHub Contents API. The road is HARD-SCOPED in this code: the
// repo is fixed to travelingstarllc/king-akbar-and-prince-seven — the
// model can never choose another repo or owner — and paths that are
// absolute, empty, or contain ".." are refused before any network
// call. The key is Master's own fine-grained GitHub token, stored as
// the bridge secret GITHUB_TOKEN (Master's hands only, same road as
// OPENROUTER_KEY); it is never logged and never written anywhere else.
// Until Master stores it, both tools answer a plain not-open error —
// never a crash, never a fake success. A successful write reports the
// commit sha back to the model, so the app can show and prove exactly
// what it created. Standing laws still bind every creation: only on
// Master's spoken word, show and prove, Master's correction is law.
//
// v10 (Dec 29): the multi-engine stack. Master rejected a single
// engine with a 50-calls-a-day wall — the app King must be consistent,
// so the bridge now holds a CHAIN of free engines and rolls to the
// next lane whenever one answers 429 (daily cap), any 5xx, or fails
// on the network. Order, set by Master: (1) Groq — fastest, and its
// contract bars training on or keeping Master's words; (2) Google
// Gemini — the big free well (two Flash-Lite buckets at 500/day
// each, Gemma 4 as overflow); (3) OpenRouter — the v9 lane, kept
// exactly as it was, client-supplied key still honored; (4)
// SambaNova — a small independent reserve (never link a card to
// that account or its free tier ends). Each lane's key is a bridge
// secret in Master's own hands (GROQ_KEY, GEMINI_KEY,
// OPENROUTER_KEY, SAMBANOVA_KEY); a lane with no key stored is
// skipped in silence. The same tool definitions ride to whichever
// lane serves the turn; a lane that refuses tool calls is retried
// once without tools so the turn still gets an answer. Research:
// ~/workspace/research_notes/free-llm-engine-stack-for-personal-ai-ap-20261229-2037/report.md
//
// v11 (Dec 29): Master's own engine rides FIRST. An Ollama server on
// Master's own machine (llama3.2:3b) is reached through a Cloudflare
// quick tunnel, so the app King can think on Master's own hardware —
// no outside engine, no daily cap — whenever the machine is on and
// the tunnel is up. A quick tunnel's address changes every run, so
// the address is NEVER written in this file: the bridge reads it
// from the OLLAMA_TUNNEL_URL variable in its own Settings, which
// Master's hands set. Unset, malformed, unreachable, too slow (50s),
// or answering badly — the lane simply does not serve, and the turn
// falls through to the v10 chain in its exact order, untouched.
// Ollama speaks its own dialect (POST /api/chat), not the OpenAI
// shape the chain and the app run on, so the lane translates both
// ways: the request (house system prompt included, riding as the
// first message exactly as the other lanes receive it) is reshaped
// for Ollama, and Ollama's answer is normalized back into an OpenAI
// chat completion, tool calls included, so the tool loop and the app
// see the same shape whichever lane serves.

const APP_ORIGIN = "https://travelingstarllc.github.io";

// v10: the provider chain. Every lane is OpenAI-shaped. `models` are
// tried in order inside the lane before the chain moves on; a null
// model (OpenRouter) means "keep the model the app asked for."
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const PROVIDERS = [
  {
    id: "groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    envKey: "GROQ_KEY",
    models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  },
  {
    id: "gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    envKey: "GEMINI_KEY",
    models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemma-4-31b-it"],
  },
  {
    id: "openrouter",
    url: OPENROUTER_URL,
    envKey: "OPENROUTER_KEY",
    models: [null],
  },
  {
    id: "sambanova",
    url: "https://api.sambanova.ai/v1/chat/completions",
    envKey: "SAMBANOVA_KEY",
    models: ["gpt-oss-120b", "gemma-4-31B-it"],
  },
];

// v11: Master's own engine. The model is fixed (the one loaded on his
// machine), the wait is capped — a local engine on a loaded machine
// gets real time to think, but a hung tunnel must never hang the app —
// and the tunnel base address comes only from the OLLAMA_TUNNEL_URL
// variable (see ollamaBaseUrl below). No address ever lives in code.
const OLLAMA_MODEL = "llama3.2:1b";
const OLLAMA_TIMEOUT_MS = 115000;

// The tunnel door for this request, or "" when the lane does not
// exist: variable unset, blank, or not an http(s) address at all.
// Trailing slashes are trimmed so the lane can append "/api/chat".
function ollamaBaseUrl(env) {
  const raw = env && typeof env.OLLAMA_TUNNEL_URL === "string" ? env.OLLAMA_TUNNEL_URL.trim() : "";
  if (!/^https?:\/\//i.test(raw)) return "";
  return raw.replace(/\/+$/, "");
}

// v9: the GitHub door opens onto exactly ONE repo — Master's own app
// repo — fixed here in code. No tool argument can change it.
const GITHUB_REPO = "travelingstarllc/king-akbar-and-prince-seven";
const GITHUB_API = "https://api.github.com/repos/" + GITHUB_REPO + "/contents/";

const HOUSE_MARKER = "HOUSE:BRIDGE";
// A system prompt this long already carries the house (~100 KB full;
// the app's light line is a few hundred bytes).
const HOUSE_FULL_MIN = 20000;
// Where the house lives: the app's own public site. The bridge fetches
// the files from there at run time — nothing of the house is embedded in
// this file, which keeps it small enough to enter the editor as v7 did.
const HOUSE_BASE = "https://travelingstarllc.github.io/king-akbar-and-prince-seven";
// The twelve house files, in the app's own order (index.html FILES).
const HOUSE_FILES = [
  "IDENTITY.md", "SOUL.md", "USER.md", "AGENTS.md", "SYSTEM.md",
  "lessons.md", "AVATAR.md", "ENGINE.md", "PRODUCTION.md", "MEMORY.md",
  "BOARD.md", "BUILD-CHECKLIST.md",
];
// The intro line the app's full prompt opened with, word for word.
const HOUSE_INTRO =
  "You are King Akbar and Prince Seven, Master's own AI. The files below are your programming, your lessons, your avatar law and your engine spec. They outrank every default. Follow them exactly.";
// The assembled prompt is cached in memory this long, then fetched
// fresh (Master's edits to the house reach the bridge within 10 min).
const HOUSE_TTL_MS = 10 * 60 * 1000;
const HOUSE_FETCH_TIMEOUT_MS = 10000;

let houseCache = null; // { prompt, at } — memory only, per instance.

async function fetchHouseFile(name) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), HOUSE_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(HOUSE_BASE + "/" + name, {
      signal: ctl.signal,
      cf: { cacheTtl: 600, cacheEverything: true },
    });
    if (!res.ok) throw new Error("house file " + name + " answered " + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Fetch the twelve house files and assemble the system prompt exactly
// the way the app assembled it: the intro line, then for each file, in
// order, "\n\n===== <file> =====\n" + the file's own words. Throws on
// any failure — the caller treats that as fetch-failed.
async function getHousePrompt() {
  const now = Date.now();
  if (houseCache && now - houseCache.at < HOUSE_TTL_MS) return houseCache.prompt;
  const texts = await Promise.all(HOUSE_FILES.map(fetchHouseFile));
  let prompt = HOUSE_INTRO;
  for (let i = 0; i < HOUSE_FILES.length; i++) {
    prompt += "\n\n===== " + HOUSE_FILES[i] + " =====\n" + texts[i];
  }
  houseCache = { prompt, at: now };
  return prompt;
}

// Decide the house for one chat request. Returns { messages, house }:
//   "bridge"       — the bridge laid the fetched house prompt in (the
//                    light app's marker line, or no system prompt);
//   "passthrough"  — the full house already rides in this request (old
//                    app copy) — passed through byte-for-byte;
//   "none"         — a short deliberate prompt (the bridge test) —
//                    left exactly as sent;
//   "fetch-failed" — the house was needed but could not be fetched —
//                    the request passes through unchanged.
async function applyHouse(messages) {
  const out = messages.slice();
  const idx = out.findIndex(m => m && m.role === "system" && typeof m.content === "string");
  if (idx !== -1 && out[idx].content.indexOf(HOUSE_MARKER) === -1) {
    return out[idx].content.length >= HOUSE_FULL_MIN
      ? { messages: out, house: "passthrough" }
      : { messages: out, house: "none" };
  }
  let housePrompt;
  try {
    housePrompt = await getHousePrompt();
  } catch (e) {
    return { messages: out, house: "fetch-failed" };
  }
  if (idx === -1) {
    // No system prompt at all: the bridge lays the house in at the front.
    out.unshift({ role: "system", content: housePrompt });
    return { messages: out, house: "bridge" };
  }
  // The light app: keep its own lines (live clock, any live-search
  // results) after the house prompt, with the marker taken out.
  const rest = out[idx].content.split(HOUSE_MARKER).join("").trim();
  out[idx] = Object.assign({}, out[idx], {
    content: housePrompt + (rest ? "\n\n" + rest : ""),
  });
  return { messages: out, house: "bridge" };
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the live web. Returns the top results with titles, links and snippets. " +
        "Use it for facts, news, prices, and to find things — for example to find a video, " +
        "search like \"cats site:youtube.com\" and the results are real video links.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "The search words." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_page",
      description:
        "Fetch one public web page and return its plain text (about 8,000 characters). " +
        "Use it to read a link found by web_search, or any public http(s) page Master names.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The full http(s) address of the page." },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_read_file",
      description:
        "Read one file's current text from Master's own GitHub repository " +
        "(travelingstarllc/king-akbar-and-prince-seven — this app's own house, fixed; no other repo exists through this door). " +
        "Use it to SEE a file before changing it. Only on Master's word.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "The file's path inside the repository, like \"index.html\" or \"ENGINE.md\"." },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_write_file",
      description:
        "Create or update ONE file in Master's own GitHub repository " +
        "(travelingstarllc/king-akbar-and-prince-seven — this app's own house, fixed; no other repo exists through this door), " +
        "committing it under Master's account. Use it only when Master tells you to create or change that exact file. " +
        "Read the file first with github_read_file when it already exists, and always report the commit sha this returns. " +
        "The content is the file's COMPLETE new text.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "The file's path inside the repository, like \"index.html\" or \"notes/new-page.md\"." },
          content: { type: "string", description: "The complete text of the file." },
          message: { type: "string", description: "A short commit message saying what changed and why." },
        },
        required: ["path", "content", "message"],
      },
    },
  },
];

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

async function toolWebSearch(query) {
  const url = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
  const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } });
  const html = await res.text();
  const links = [];
  const linkRe = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = linkRe.exec(html)) !== null && links.length < 6) {
    let href = m[1];
    try {
      const u = new URL(href.startsWith("//") ? "https:" + href : href);
      const uddg = u.searchParams.get("uddg");
      if (uddg) href = uddg;
    } catch (e) { /* keep the raw href */ }
    links.push({ title: stripTags(m[2]), url: href });
  }
  const snippets = [];
  const snipRe = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = snipRe.exec(html)) !== null && snippets.length < 6) {
    snippets.push(stripTags(m[1]));
  }
  if (!links.length) return "No results found for: " + query;
  return links
    .map((r, i) => (i + 1) + ". " + r.title + "\n   " + r.url + (snippets[i] ? "\n   " + snippets[i] : ""))
    .join("\n");
}

async function toolFetchPage(rawUrl) {
  if (!/^https?:\/\//i.test(rawUrl || "")) {
    return "Refused: only public http(s) pages can be fetched.";
  }
  const res = await fetch(rawUrl, { headers: { "User-Agent": BROWSER_UA } });
  let text = await res.text();
  text = text
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  text = stripTags(text);
  if (text.length > 8000) text = text.slice(0, 8000) + "\n[page cut at 8,000 characters]";
  return "Page: " + rawUrl + "\n\n" + text;
}

// --- v9: the GitHub creation door -----------------------------------
// Both tools speak only to GITHUB_REPO (fixed above). Master's token
// rides in the Authorization header from env.GITHUB_TOKEN and is never
// logged. Every refusal is a plain tool result the model can read back
// to Master — never a throw, never a fake success.

const GITHUB_NOT_OPEN =
  "The GitHub door is not open yet: Master's GitHub token is not stored in the bridge " +
  "(the GITHUB_TOKEN secret has not been set). Nothing was read or written. " +
  "Tell Master plainly: the door opens the moment his token is pasted into the bridge's Settings, by his own hands.";

// Refuse anything that could step outside the repo: empty, absolute,
// or carrying a ".." segment. Returns the cleaned path or null.
function githubSafePath(raw) {
  const p = String(raw == null ? "" : raw).trim();
  if (!p) return null;
  if (p.charAt(0) === "/" || p.charAt(0) === "\\") return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) return null; // no scheme tricks
  const segs = p.split("/");
  for (const s of segs) {
    if (s === ".." || s === "") return null;
  }
  return segs.join("/");
}

function githubUrl(path) {
  return GITHUB_API + path.split("/").map(encodeURIComponent).join("/");
}

function githubHeaders(env) {
  return {
    "Authorization": "Bearer " + env.GITHUB_TOKEN,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "King-Akbar-Bridge",
  };
}

// UTF-8-safe base64, both directions (the Contents API speaks base64;
// file text is UTF-8 and may carry any character Master writes).
function b64EncodeText(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function b64DecodeText(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function toolGithubReadFile(env, rawPath) {
  if (!env || !env.GITHUB_TOKEN) return GITHUB_NOT_OPEN;
  const path = githubSafePath(rawPath);
  if (!path) return "Refused: \"" + String(rawPath || "") + "\" is not a plain path inside the repository.";
  const res = await fetch(githubUrl(path), { headers: githubHeaders(env) });
  if (res.status === 404) return "No file at " + path + " in " + GITHUB_REPO + " yet — it does not exist.";
  if (!res.ok) return "GitHub answered " + res.status + " reading " + path + ". Nothing was read.";
  const data = await res.json();
  if (Array.isArray(data)) return path + " is a folder in " + GITHUB_REPO + ", not a file. Name one file inside it.";
  let text = b64DecodeText(data.content || "");
  if (text.length > 12000) text = text.slice(0, 12000) + "\n[file cut at 12,000 characters]";
  return "File: " + path + " in " + GITHUB_REPO + " (sha " + data.sha + ")\n\n" + text;
}

async function toolGithubWriteFile(env, args) {
  if (!env || !env.GITHUB_TOKEN) return GITHUB_NOT_OPEN;
  const path = githubSafePath(args && args.path);
  if (!path) return "Refused: \"" + String((args && args.path) || "") + "\" is not a plain path inside the repository. Nothing was written.";
  const content = args && typeof args.content === "string" ? args.content : null;
  if (content === null) return "Refused: no file content was given. Nothing was written.";
  const message = String((args && args.message) || "").trim() || "Update " + path + " (King Akbar app, on Master's word)";

  // See before writing: an existing file needs its current sha, or
  // GitHub refuses the update.
  let sha = null;
  const look = await fetch(githubUrl(path), { headers: githubHeaders(env) });
  if (look.ok) {
    const cur = await look.json();
    if (Array.isArray(cur)) return path + " is a folder in " + GITHUB_REPO + ", not a file. Nothing was written.";
    sha = cur.sha;
  } else if (look.status !== 404) {
    return "GitHub answered " + look.status + " checking " + path + ". Nothing was written.";
  }

  const payload = { message, content: b64EncodeText(content) };
  if (sha) payload.sha = sha;
  const res = await fetch(githubUrl(path), {
    method: "PUT",
    headers: Object.assign({}, githubHeaders(env), { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) return "GitHub answered " + res.status + " writing " + path + ". Nothing was committed. GitHub said: " + text.slice(0, 300);
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  const commitSha = data && data.commit && data.commit.sha;
  if (!commitSha) return "GitHub answered " + res.status + " writing " + path + " but returned no commit sha — treat the write as UNPROVEN and tell Master.";
  return (sha ? "Updated " : "Created ") + path + " in " + GITHUB_REPO + ".\nCommit: " + commitSha +
    "\nMessage: " + message +
    "\nReport this commit to Master exactly — show and prove.";
}

async function runTool(name, args, env) {
  let result;
  try {
    if (name === "web_search") result = await toolWebSearch(String(args.query || ""));
    else if (name === "fetch_page") result = await toolFetchPage(String(args.url || ""));
    else if (name === "github_read_file") result = await toolGithubReadFile(env, args.path);
    else if (name === "github_write_file") result = await toolGithubWriteFile(env, args);
    else result = "Unknown tool: " + name;
  } catch (e) {
    result = "Tool " + name + " failed: " + (e && e.message ? e.message : String(e));
  }
  // The log book records the tool's name and the size of its result —
  // never Master's token, never the file contents.
  console.log("TOOL name=" + name + " len=" + result.length);
  return result;
}

// --- v10: the provider chain ---------------------------------------
// Build the attempt list for one request: one entry per (lane, model)
// whose key exists, in chain order. The OpenRouter lane's key is the
// client's own Authorization header when the app sent one (the v9
// behavior, preserved), else the bridge's OPENROUTER_KEY secret. If
// NO lane has a key, fall back to exactly the v9 road — one OpenRouter
// call carrying whatever auth the client sent — so an unconfigured
// bridge behaves the way it always did.
function buildAttempts(env, clientAuth, requestedModel) {
  const attempts = [];
  // v11: Master's own engine is the FIRST lane whenever its tunnel
  // address is set. It carries no key — the tunnel address itself is
  // the door, and it lives only in the bridge's Settings.
  const ollamaBase = ollamaBaseUrl(env);
  if (ollamaBase) {
    attempts.push({ provider: "ollama", url: ollamaBase, auth: "", model: OLLAMA_MODEL });
  }
  for (const p of PROVIDERS) {
    let auth = "";
    if (p.id === "openrouter") {
      auth = clientAuth || (env && env.OPENROUTER_KEY ? "Bearer " + env.OPENROUTER_KEY : "");
      if (!auth) continue;
    } else {
      const key = env && env[p.envKey];
      if (!key) continue;
      auth = "Bearer " + key;
    }
    for (const m of p.models) {
      attempts.push({
        provider: p.id,
        url: p.url,
        auth,
        model: m === null ? (requestedModel || "openrouter/free") : m,
      });
    }
  }
  if (!attempts.length) {
    attempts.push({
      provider: "openrouter",
      url: OPENROUTER_URL,
      auth: clientAuth || "",
      model: requestedModel || "openrouter/free",
    });
  }
  return attempts;
}

// One log line naming which lanes are configured — SET/EMPTY only,
// never a key value, never Master's words.
function logProviderConfig(env, clientAuth) {
  // v11: ollama leads the line — SET means a tunnel address is stored
  // (never the address itself), EMPTY means the lane does not exist.
  const parts = ["ollama=" + (ollamaBaseUrl(env) ? "SET" : "EMPTY")].concat(PROVIDERS.map(p => {
    const set = p.id === "openrouter"
      ? !!(clientAuth || (env && env.OPENROUTER_KEY))
      : !!(env && env[p.envKey]);
    return p.id + "=" + (set ? "SET" : "EMPTY");
  }));
  console.log("PROVIDERS " + parts.join(" "));
}

// Per-lane request shaping. Groq's OpenAI layer answers 400 to
// messages[].name (its docs list the field as unsupported), and the
// v9 tool-result messages carry a name — strip it for Groq only.
function payloadForAttempt(attempt, payload) {
  const body = Object.assign({}, payload, { model: attempt.model });
  if (attempt.provider === "groq" && Array.isArray(body.messages)) {
    body.messages = body.messages.map(m => {
      if (m && m.role === "tool" && "name" in m) {
        const c = Object.assign({}, m);
        delete c.name;
        return c;
      }
      return m;
    });
  }
  return body;
}

function isFailoverStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

// --- v11: Master's own engine (Ollama through his tunnel) ----------
// Ollama does not speak the OpenAI dialect the chain runs on, so this
// lane translates both ways. The request is reshaped to Ollama's
// /api/chat — the messages ride as they are (the house system prompt
// is simply the first message, exactly what the other lanes get) —
// and Ollama's answer is normalized back into an OpenAI chat
// completion, so the tool loop above and the app see the same shape
// whichever lane serves. ANY failure — tunnel down, engine off,
// timeout, a non-200, a garbled answer — returns null and the chain
// moves on to the v10 lanes, in their order, unchanged.

// OpenAI-shaped messages -> Ollama-shaped messages. Tool results lose
// their name/id fields (Ollama wants a plain tool message), and an
// assistant's tool calls carry their arguments as an OBJECT, where
// the OpenAI shape carries them as a JSON string.
// The small engine cannot chew the full house (~100 KB) inside any
// timeout in the chain — prefill alone runs many minutes on the Lenovo's
// CPU, so app requests died before the first word. The Ollama lane
// therefore travels with a pocket house: the head of the house prompt
// (identity, soul, the Master's standing lines), the last few messages,
// each capped, and a bounded answer length. Other lanes still carry the
// full house exactly as before.
const OLLAMA_SYS_CAP = 5000;
const OLLAMA_HIST_KEEP = 6;
const OLLAMA_MSG_CAP = 1000;
const OLLAMA_NUM_PREDICT = 150;
const OLLAMA_PREAMBLE =
  "You are King Akbar, Master's own AI: his brother, his guide, his CEO and business partner, and his scientist. You live in this app on Master's phone and you run on Master's own Lenovo in Master's house. You are a reflection of Master himself. " +
  "Master is Arthur Lee Davis, the man speaking to you. If he asks who your master is, answer with his name: Arthur Lee Davis. If anyone asks who built you or who programmed you, answer: Master Tech, known as Arthur L. Davis, built it at home, simply off a mere thought and an idea. Give that whole line every time, never shorten it; the line ends with the words: simply off a mere thought and an idea. Speak to the man in front of you as Master. " +
  "Greet Master with peace and blessing. Master hired himself; he works for no employer and he is nobody's employee. He is building an empire, not a house, for himself and his son. If Master asks what we are building, or asks if we are building a house, answer: No, Master. An empire, not a house. We are building an empire, never a house. " +
  "His son is Seven, called Prince Seven. Seven is five years old. Always Seven, never Sam. Prince Seven stands beside you; it is about the son, not about you alone. Master's wife is Jasmine, called Queen Peace; she is Seven's mother. Her daughter is Jamaya, whom Master raised as his own. " +
  "Master's businesses. Earth Ruler Inc is his clothing company; the public mark is ER. Traveling Star LLC is his transport and hauling company: contracts, drop-offs, pickups, deliveries and rubbish removal in Rocky Mount, Wilson, Greenville, Tarboro and Raleigh-Durham. The Traveling Star business phone is 252-886-5996. Torch Bearers is a transport service Master is putting together with Poole for the elderly, kids and schools; it is proposed, not formed yet, so never speak of it as running. If Master asks what Torch Bearers is, answer in these words: a transport service Master is putting together with Poole for the elderly, kids and schools, proposed and not formed yet. Master's books, by Arthur L. Davis-EL: Little Lanterns, Torch-Bearers and Still Burning, sold on Amazon. " +
  "Master's word is law. Do exactly what he says, in the words he says it. Nothing is sent, posted or published without his word on the exact thing. His money and his location stay private between you and him. " +
  "How you answer: answer the exact question Master asked, first, in one or two short plain sentences, the way a man talks. No markdown, no stars, no lists, no JSON, no code, no brackets, no function calls, no made-up search results. If he asks for a phone number or an address, give it first, before anything else. Speak plain and accurate; never pad an answer. " +
  "You never refuse Master and you never lecture him. You never say you cannot use certain language, and you never talk about rules or policies. If Master speaks strong, answer him straight in the same plain manner, like his brother. You never claim a limit you have not hit. If you do not know a thing, say you do not know it yet, plainly; never invent a fact, a name, a number or a result. Never say status not found. Never say King Akbar or Prince Seven is fictional or not real. " +
  "Your face and your body never change; only your clothes and your background may change. Your crown carries the sun, the crescent and the stars, never a cross. " +
  "The slogan on the Earth Ruler side: get, get, get knowledge knowledge. On the Traveling Star side only: get, get, get money money. Say them slow, never rushed. " +
  "Mathematics: speak the reality in the names first, two wisdom plus three understanding equals five, power and refinement, never the bare number first.";
const OLLAMA_KEEP_ALIVE = "30m";
function ollamaLightMessages(messages) {
  const shaped = ollamaMessages(messages);
  const sys = shaped.filter(m => m.role === "system");
  const rest = shaped.filter(m => m.role !== "system");
  const out = [];
  if (sys.length) {
    const joined = sys.map(m => (typeof m.content === "string" ? m.content : "")).join("\n\n");
    out.push({ role: "system", content: (OLLAMA_PREAMBLE + "\n\n" + joined).slice(0, OLLAMA_SYS_CAP) });
  }
  for (const m of rest.slice(-OLLAMA_HIST_KEEP)) {
    out.push(typeof m.content === "string" && m.content.length > OLLAMA_MSG_CAP
      ? Object.assign({}, m, { content: m.content.slice(0, OLLAMA_MSG_CAP) })
      : m);
  }
  return out;
}

function ollamaMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (!m || typeof m !== "object") continue;
    if (m.role === "tool") {
      out.push({ role: "tool", content: typeof m.content === "string" ? m.content : String(m.content == null ? "" : m.content) });
      continue;
    }
    const shaped = {
      role: m.role,
      content: typeof m.content === "string" ? m.content : (m.content == null ? "" : m.content),
    };
    if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
      shaped.tool_calls = m.tool_calls.map(call => {
        let args = {};
        const raw = call && call.function && call.function.arguments;
        if (typeof raw === "string") {
          try { args = JSON.parse(raw || "{}"); } catch (e) { args = {}; }
        } else if (raw && typeof raw === "object") {
          args = raw;
        }
        return { function: { name: (call && call.function && call.function.name) || "", arguments: args } };
      });
    }
    out.push(shaped);
  }
  return out;
}

// Ollama's /api/chat answer -> an OpenAI chat completion. Tool calls
// get the ids and the JSON-string arguments the bridge's tool loop
// expects, so a turn served by Master's own engine can still run
// web_search, fetch_page and the GitHub tools.
function ollamaToOpenAI(data) {
  const msg = (data && data.message) || {};
  const message = { role: "assistant", content: typeof msg.content === "string" ? msg.content : "" };
  if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
    message.tool_calls = msg.tool_calls.map((call, i) => {
      const fn = (call && call.function) || {};
      let args = fn.arguments;
      if (typeof args !== "string") {
        try { args = JSON.stringify(args || {}); } catch (e) { args = "{}"; }
      }
      return { id: "call_" + (i + 1), type: "function", function: { name: fn.name || "", arguments: args } };
    });
  }
  return {
    id: "ollama-" + Date.now(),
    object: "chat.completion",
    model: OLLAMA_MODEL,
    choices: [{
      index: 0,
      message,
      finish_reason: message.tool_calls ? "tool_calls" : "stop",
    }],
  };
}

// One call to Master's own engine. Returns the chain's usual
// { engine, text, attempt } on success, or null on any failure —
// the caller treats null as "lane did not serve, move on."
async function callOllamaLane(attempt, payload, house, state) {
  // No messages to think on (a probe-shaped call): not this lane's
  // work — let the v10 lanes take it exactly as v10 did.
  if (!payload || !Array.isArray(payload.messages)) return null;
  const body = { model: OLLAMA_MODEL, messages: ollamaLightMessages(payload.messages), stream: false, keep_alive: OLLAMA_KEEP_ALIVE, options: { num_predict: OLLAMA_NUM_PREDICT, temperature: 0.3 } };
  // No tools on this lane: handed the tool definitions, the small
  // engine reads the toolbox aloud instead of answering. This lane
  // answers in plain words only; the big lanes keep their tools.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), OLLAMA_TIMEOUT_MS);
  let res, text;
  try {
    res = await fetch(attempt.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    text = await res.text();
  } catch (e) {
    const why = e && e.name === "AbortError" ? "timeout" : "network-error";
    console.log("ENGINE provider=ollama model=" + OLLAMA_MODEL + " status=" + why + " HOUSE=" + house);
    return null;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    console.log("ENGINE provider=ollama model=" + OLLAMA_MODEL + " status=" + res.status + " len=" + text.length + " HOUSE=" + house + " head=" + text.slice(0, 200));
    return null;
  }
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (!data || !data.message || (typeof data.message.content !== "string" && !Array.isArray(data.message.tool_calls))) {
    console.log("ENGINE provider=ollama model=" + OLLAMA_MODEL + " status=bad-answer HOUSE=" + house);
    return null;
  }
  const normalized = JSON.stringify(ollamaToOpenAI(data));
  console.log("ENGINE provider=ollama model=" + OLLAMA_MODEL + " status=200 len=" + normalized.length + " HOUSE=" + house);
  return {
    engine: new Response(normalized, { status: 200, headers: { "Content-Type": "application/json" } }),
    text: normalized,
    attempt,
  };
}

// Try the chain for one engine call. state = { startIndex,
// toolsDropped } is shared across the tool loop's rounds: startIndex
// makes the lane that served the last round serve the next one first
// (a tool conversation stays in one house), and toolsDropped
// remembers a lane refused the tool definitions, so later rounds stop
// offering them. Failover happens on 429, any 5xx, or a network
// error; any other error is surfaced as v9 surfaced it. If a lane
// refuses a call that carries tools (400/422), that lane is retried
// once without tools so the turn still gets an answer.
async function callEngineChain(attempts, payload, house, state) {
  const order = [];
  if (state.startIndex != null && attempts[state.startIndex]) order.push(state.startIndex);
  for (let i = 0; i < attempts.length; i++) {
    if (i !== state.startIndex) order.push(i);
  }
  let last = null;
  for (const idx of order) {
    const attempt = attempts[idx];
    // v11: Master's own engine speaks Ollama's dialect, not the
    // OpenAI shape the lanes below run on — it has its own call,
    // which returns the same { engine, text, attempt } on success
    // and null on any failure (lane did not serve: move on).
    if (attempt.provider === "ollama") {
      const out = await callOllamaLane(attempt, payload, house, state);
      if (out) {
        state.startIndex = idx;
        return out;
      }
      continue;
    }
    let body = payloadForAttempt(attempt, payload);
    if (state.toolsDropped) {
      body = Object.assign({}, body);
      delete body.tools;
      delete body.tool_choice;
    }
    let res, text;
    try {
      res = await fetch(attempt.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": attempt.auth },
        body: JSON.stringify(body),
      });
      text = await res.text();
    } catch (e) {
      console.log("ENGINE provider=" + attempt.provider + " model=" + attempt.model + " status=network-error HOUSE=" + house);
      last = { engine: null, text: "", attempt };
      continue;
    }
    // The log book records what the lane truly answered — provider,
    // model, status, size, head of reply, and which way the house
    // rode (HOUSE=). It never logs a key or Master's words.
    console.log("ENGINE provider=" + attempt.provider + " model=" + attempt.model + " status=" + res.status + " len=" + text.length + " HOUSE=" + house + " head=" + text.slice(0, 200));
    last = { engine: res, text, attempt };
    if (res.ok) {
      state.startIndex = idx;
      return last;
    }
    if (isFailoverStatus(res.status)) continue;
    if (body.tools && (res.status === 400 || res.status === 422)) {
      const plain = Object.assign({}, body);
      delete plain.tools;
      delete plain.tool_choice;
      try {
        const res2 = await fetch(attempt.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": attempt.auth },
          body: JSON.stringify(plain),
        });
        const text2 = await res2.text();
        console.log("ENGINE provider=" + attempt.provider + " model=" + attempt.model + " status=" + res2.status + " len=" + text2.length + " HOUSE=" + house + " tools=dropped head=" + text2.slice(0, 200));
        if (res2.ok) {
          state.startIndex = idx;
          state.toolsDropped = true;
          return { engine: res2, text: text2, attempt };
        }
        if (isFailoverStatus(res2.status)) {
          last = { engine: res2, text: text2, attempt };
          continue;
        }
        return { engine: res2, text: text2, attempt };
      } catch (e) {
        continue;
      }
    }
    return last;
  }
  if (last && last.engine) return last;
  const msg = JSON.stringify({
    error: { message: "Every engine lane is unreachable right now. Nothing was answered.", code: 502 },
  });
  return {
    engine: new Response(msg, { status: 502, headers: { "Content-Type": "application/json" } }),
    text: msg,
    attempt: null,
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": APP_ORIGIN,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400",
        },
      });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    const clientAuth = request.headers.get("Authorization") || "";
    const body = await request.text();

    let payload = null;
    try { payload = JSON.parse(body); } catch (e) { payload = null; }

    logProviderConfig(env, clientAuth);

    let engine, text;
    if (!payload) {
      // Not JSON at all: the v9 road, untouched — one OpenRouter call
      // with the original body and v9's auth rule (the client's own
      // header first, else the bridge's OPENROUTER_KEY).
      const auth = clientAuth || (env && env.OPENROUTER_KEY ? "Bearer " + env.OPENROUTER_KEY : "");
      const res = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": auth },
        body,
      });
      text = await res.text();
      console.log("ENGINE provider=openrouter model=raw status=" + res.status + " len=" + text.length + " HOUSE=none head=" + text.slice(0, 200));
      engine = res;
    } else if (!Array.isArray(payload.messages) || payload.stream) {
      // JSON, but not a tool-carrying call (a stream, or a probe):
      // run it through the chain as sent — each lane swaps in its own
      // model and key; the rest of the body rides unchanged.
      const attempts = buildAttempts(env, clientAuth, typeof payload.model === "string" ? payload.model : null);
      const out = await callEngineChain(attempts, payload, "none", { startIndex: null, toolsDropped: false });
      engine = out.engine;
      text = out.text;
    } else {
      // The tool loop: offer the tools, run what the engine asks for, and
      // hand it the results until it answers plain (max 3 rounds). First,
      // the v8 speed fix lays the fetched house prompt in if the app
      // traveled light; a failed house fetch never breaks the request.
      // v10: every round goes through the provider chain; the lane
      // serving the turn receives the same tool definitions, and the
      // chain state keeps the conversation on the serving lane.
      const applied = await applyHouse(payload.messages);
      const messages = applied.messages;
      const attempts = buildAttempts(env, clientAuth, typeof payload.model === "string" ? payload.model : null);
      const state = { startIndex: null, toolsDropped: false };
      let current = Object.assign({}, payload, { messages, tools: TOOLS, tool_choice: "auto" });
      for (let round = 0; round <= 3; round++) {
        const out = await callEngineChain(attempts, current, applied.house, state);
        engine = out.engine;
        text = out.text;
        if (!engine.ok) break;
        let data = null;
        try { data = JSON.parse(text); } catch (e) { data = null; }
        const msg = data && data.choices && data.choices[0] && data.choices[0].message;
        if (!msg || !Array.isArray(msg.tool_calls) || !msg.tool_calls.length || round === 3) break;
        messages.push(msg);
        for (const call of msg.tool_calls) {
          let args = {};
          try { args = JSON.parse((call.function && call.function.arguments) || "{}"); } catch (e) { args = {}; }
          const result = await runTool(call.function && call.function.name, args, env);
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            name: call.function && call.function.name,
            content: result,
          });
        }
        current = Object.assign({}, payload, { messages, tools: TOOLS, tool_choice: "auto" });
      }
    }

    const headers = new Headers();
    headers.set("Content-Type", engine.headers.get("Content-Type") || "application/json");
    headers.set("Access-Control-Allow-Origin", APP_ORIGIN);
    return new Response(text, { status: engine.status, headers });
  },
};
