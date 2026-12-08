const path = require("path");
// Läser .env från samma mapp som server.js, oavsett varifrån servern startas.
require("dotenv").config({ path: path.join(__dirname, ".env") });

const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const OpenAI = require("openai");

const app = express();
const PORT = process.env.PORT || 3000;

// AI-leverantor: Groq, OpenAI eller OpenRouter.
const AI_PROVIDER = String(
  process.env.AI_PROVIDER ||
    (process.env.OPENROUTER_API_KEY ? "openrouter" :
    process.env.GROQ_API_KEY ? "groq" : "openai")
).trim().toLowerCase();

const providerIsGroq = AI_PROVIDER === "groq";
const providerIsOpenAI = AI_PROVIDER === "openai";
const providerIsOpenRouter = AI_PROVIDER === "openrouter";
const providerIsValid = providerIsGroq || providerIsOpenAI || providerIsOpenRouter;

const MODEL = providerIsGroq
  ? String(process.env.GROQ_MODEL || "openai/gpt-oss-20b").trim()
  : providerIsOpenRouter
    ? String(process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini").trim()
    : String(process.env.OPENAI_MODEL || "gpt-4.1-mini").trim();

const GROQ_API_KEY = String(process.env.GROQ_API_KEY || "").trim();
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || "").trim();
const OPENROUTER_API_KEY = String(process.env.OPENROUTER_API_KEY || "").trim();

const API_KEY = providerIsGroq
  ? GROQ_API_KEY
  : providerIsOpenRouter
    ? OPENROUTER_API_KEY
    : OPENAI_API_KEY;

const providerName = providerIsGroq ? "Groq" :
  providerIsOpenRouter ? "OpenRouter" : "OpenAI";

console.log("--- Meowis AI start ---");
console.log("AI-leverantor:", AI_PROVIDER);
console.log("Modell:", MODEL);
console.log("API-nyckel inlast fran .env:", API_KEY ? "ja" : "NEJ");

if (!providerIsValid) {
  console.error("FEL: AI_PROVIDER maste vara groq, openai eller openrouter.");
} else if (!API_KEY) {
  const keyName = providerIsGroq ? "GROQ_API_KEY" :
    providerIsOpenRouter ? "OPENROUTER_API_KEY" : "OPENAI_API_KEY";
  console.warn(`VARNING: ${keyName} saknas i .env.`);
}

const client =
  providerIsValid && API_KEY
    ? new OpenAI({
        apiKey: API_KEY,
        ...(providerIsGroq
          ? { baseURL: "https://api.groq.com/openai/v1" }
          : providerIsOpenRouter
            ? { baseURL: "https://openrouter.ai/api/v1" }
            : {})
      })
    : null;

// ----- Global AI-avstängning (ägaren) -----
// Läget sparas i data/settings.json så att det överlever omstart.
// Finns ingen sparad inställning används AI_ENABLED i .env (standard: på).
const OWNER_PIN = String(process.env.OWNER_PIN || "0000").trim();
const dataDir = path.join(__dirname, "data");
const settingsFile = path.join(dataDir, "settings.json");

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  } catch (e) {
    return {};
  }
}

const savedSettings = loadSettings();
let aiEnabled =
  typeof savedSettings.aiEnabled === "boolean"
    ? savedSettings.aiEnabled
    : String(process.env.AI_ENABLED || "true").trim().toLowerCase() !== "false";

function saveSettings() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = settingsFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ aiEnabled }, null, 2));
    fs.renameSync(tmp, settingsFile);
  } catch (e) {
    console.error("Kunde inte spara inställningar:", e.message);
  }
}

console.log("Meowis AI är just nu:", aiEnabled ? "PÅ" : "AVSTÄNGD av ägaren");

// Kontrollerar ägarens PIN på servern. Spärr i en minut efter 5 felförsök.
let ownerFails = 0;
let ownerLockedUntil = 0;
function checkOwnerPin(pin) {
  if (Date.now() < ownerLockedUntil) return "locked";
  const a = Buffer.from(String(pin ?? ""));
  const b = Buffer.from(OWNER_PIN);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) {
    ownerFails = 0;
    return "ok";
  }
  ownerFails += 1;
  if (ownerFails >= 5) {
    ownerFails = 0;
    ownerLockedUntil = Date.now() + 60 * 1000;
  }
  return "bad";
}

// Tar bort allt som liknar en nyckel ur text innan den loggas.
function redact(text) {
  let t = String(text ?? "");
  for (const key of [GROQ_API_KEY, OPENAI_API_KEY]) {
    if (key) t = t.split(key).join("***");
  }
  return t
    .replace(/gsk_[A-Za-z0-9_\-]{8,}/g, "gsk-***")
    .replace(/sk-[A-Za-z0-9_\-]{8,}/g, "sk-***");
}

// Översätter leverantörsfel till begripliga svar utan känslig information.
function friendlyError(error) {
  const status = error?.status;
  const code = error?.code;
  const providerName = providerIsGroq ? "Groq" : "OpenAI";

  if (status === 401) {
    return `${providerName} avvisade API-nyckeln. Kontrollera ${providerIsGroq ? "GROQ_API_KEY" : "OPENAI_API_KEY"} i .env.`;
  }
  if (status === 429 && (code === "insufficient_quota" || code === "credit_balance_exhausted")) {
    return `${providerName}-kontot har nått sin användnings- eller kreditgräns. Kontrollera kontots gränser.`;
  }
  if (status === 429) {
    return `${providerName} har nått en tillfällig hastighetsgräns. Vänta en stund och försök igen.`;
  }
  if (status === 404 || code === "model_not_found") {
    return `Modellen "${MODEL}" kunde inte hittas hos ${providerName}. Kontrollera ${providerIsGroq ? "GROQ_MODEL" : "OPENAI_MODEL"} i .env.`;
  }
  if (status === 400) {
    return `${providerName} avvisade förfrågan.`;
  }
  if (!status) {
    return `Kunde inte nå ${providerName}. Kontrollera internetanslutningen.`;
  }
  return "Meowis AI kunde inte svara just nu.";
}

app.use(express.json({ limit: "100kb" }));

const SERVER_VERSION = "2026-11-29-a";
const STARTED_AT = new Date().toISOString();

// Loggar varje anrop till /api (metod och väg, aldrig innehållet).
// Syns raden inte i PowerShell är det en annan server som svarar.
app.use("/api", (req, res, next) => {
  console.log(`[${new Date().toLocaleTimeString("sv-SE")}] ${req.method} ${req.originalUrl}`);
  next();
});

// Visar vilken serverversion och AI-leverantör som svarar. Inga hemligheter skickas.
app.get("/api/version", (req, res) => {
  res.json({
    version: SERVER_VERSION,
    startedAt: STARTED_AT,
    provider: AI_PROVIDER,
    model: MODEL,
    keyLoaded: Boolean(client),
    aiEnabled
  });
});

// Öppet: alla inloggade vyer frågar om AI:n är på eller av.
app.get("/api/ai-status", (req, res) => {
  res.json({ enabled: aiEnabled });
});

// Bara ägaren: slår på eller av Meowis AI för alla konton.
// Ägarens PIN kontrolleras här på servern, inte bara i webbläsaren.
app.post("/api/ai-status", (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "Ogiltig förfrågan." });
  }
  const result = checkOwnerPin(req.body?.pin);
  if (result === "locked") {
    return res.status(429).json({ error: "För många felförsök. Vänta en minut." });
  }
  if (result !== "ok") {
    return res.status(403).json({ error: "Fel ägar-PIN." });
  }
  aiEnabled = enabled;
  saveSettings();
  console.log("Ägaren satte Meowis AI till:", aiEnabled ? "PÅ" : "AVSTÄNGD");
  res.json({ enabled: aiEnabled });
});

// Serverar index.html. Hittas den bredvid server.js används den,
// annars används public/index.html. Därefter serveras övriga filer i public.
// Serverar medvetet INTE hela projektroten med express.static, annars kan
// server.js och .env laddas ner av vem som helst.
const rootIndex = path.join(__dirname, "index.html");
const publicDir = path.join(__dirname, "public");
const publicIndex = path.join(publicDir, "index.html");

function sendIndex(req, res) {
  const file = fs.existsSync(rootIndex)
    ? rootIndex
    : fs.existsSync(publicIndex)
    ? publicIndex
    : null;
  if (!file) {
    return res
      .status(404)
      .send("index.html hittades inte (varken bredvid server.js eller i mappen public).");
  }
  res.set("Cache-Control", "no-store");
  res.sendFile(file);
}

app.get("/", sendIndex);
app.get("/index.html", sendIndex);

if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, { index: false }));
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!aiEnabled) {
      // Medvetet status 200: det är ett förväntat läge, inte ett serverfel,
      // och då visas ingen röd felrad i webbläsarens Console.
      return res.json({ error: "Meowis AI är avstängd av ägaren.", disabled: true });
    }

    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";

    if (!question) {
      return res.status(400).json({ error: "Frågan saknas." });
    }
    if (question.length > 4000) {
      return res.status(400).json({ error: "Frågan är för lång." });
    }
    if (!client) {
      const requiredKey = providerIsGroq ? "GROQ_API_KEY" :
        providerIsOpenRouter ? "OPENROUTER_API_KEY" : "OPENAI_API_KEY";
      console.error(`/api/chat: anrop kom in men ${requiredKey} saknas eller AI_PROVIDER är ogiltig.`);
      return res.status(500).json({
        error: `Servern saknar en giltig leverantörsinställning eller ${requiredKey}. Kontrollera .env.`
      });
    }

    // Loggar bara leverantör, modell och längd – aldrig frågans innehåll.
    console.log(
      `/api/chat: anrop mottaget (${question.length} tecken), leverantör ${AI_PROVIDER}, modell ${MODEL}`
    );

    const response = await client.chat.completions.create({
      model: MODEL,
      messages: [
        {
          role: "system",
          content: "Du är Meowis AI. Svara på svenska och hjälp med schema, personal och allmänna frågor."
        },
        {
          role: "user",
          content: question
        }
      ]
    });

    res.json({
      answer: response.choices?.[0]?.message?.content || "Jag kunde inte skapa ett svar just nu."
    });
  } catch (error) {
    console.error(`${providerIsGroq ? "Groq" : "OpenAI"}-fel:`, {
      status: error?.status,
      code: error?.code,
      type: error?.type,
      name: error?.name,
      message: redact(error?.message)
    });
    res.status(500).json({ error: friendlyError(error) });
  }
});

// Okända /api-vägar ska alltid svara med JSON, aldrig HTML.
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API-vägen finns inte." });
});

// Hanterar t.ex. ogiltig JSON i request-body som JSON, inte HTML.
app.use((err, req, res, next) => {
  console.error("Serverfel:", redact(err?.message));
  res.status(err.status || 500).json({ error: "Ogiltig förfrågan." });
});

const server = app.listen(PORT, (err) => {
  // I Express 5 anropas callbacken även vid fel, då är err satt.
  if (err) return;
  console.log(`Meowis AI körs på http://localhost:${PORT}`);
  console.log("Serverversion:", SERVER_VERSION);
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`FEL: port ${PORT} används redan av ett annat program (troligen en äldre Meowis-server).`);
    console.error(`Hitta det med:  netstat -ano | findstr :${PORT}`);
  } else {
    console.error("Serverfel vid start:", redact(err.message));
  }
  process.exit(1);
});
