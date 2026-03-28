const fetch = require("node-fetch");
const express = require("express");
const cors = require("cors");
const { spawn } = require("child_process");
const path = require("path");

// =========================
// LOAD ENV VARIABLES
// Your .env file should have:
// HF_API_KEY=hf_your-key-here
// =========================
require("dotenv").config();

const HF_API_KEY = process.env.HF_API_KEY || "hf_YOUR-KEY-HERE";

const app = express();

// =========================
// MIDDLEWARE
// =========================
app.use(cors({
  origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type"]
}));
app.use(express.json());

// =========================
// TEST ROUTES
// =========================
app.get("/", (req, res) => {
  res.json({ status: "ok", message: "MediLink server is running" });
});

app.get("/health", (req, res) => {
  res.json({ status: "healthy", timestamp: new Date().toISOString() });
});

// =========================
// SYSTEM PROMPT
// =========================
const SYSTEM_PROMPT = `You are MediLink, a professional and friendly AI health assistant.
- Answer greetings warmly and naturally (Hi, Hello, How are you, etc.)
- Answer medical questions clearly and in simple language
- Explain symptoms, diseases, medications, treatments, and health tips
- Keep responses concise and easy to understand
- Never diagnose definitively — always recommend consulting a real doctor
- For non-medical topics, politely redirect to health topics`;

// =========================
// CALL HUGGING FACE API
// Uses mistral-7b — best free model for Q&A
// =========================
async function askHuggingFace(message, history) {

  // Build full conversation prompt
  let prompt = `<s>[INST] <<SYS>>\n${SYSTEM_PROMPT}\n<</SYS>>\n\n`;

  // Add last 4 messages of history for context
  if (history && Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-4);
    for (let i = 0; i < recent.length; i++) {
      const h = recent[i];
      if (h.role === "user") {
        if (i === 0) {
          prompt += `${h.content} [/INST]`;
        } else {
          prompt += ` [INST] ${h.content} [/INST]`;
        }
      } else if (h.role === "assistant") {
        prompt += ` ${h.content} </s>`;
      }
    }
    prompt += ` [INST] ${message} [/INST]`;
  } else {
    // No history — first message
    prompt += `${message} [/INST]`;
  }

  console.log(`[HF] Sending request...`);

  const response = await fetch(
    "https://router.huggingface.co/hf-inference/models/mistralai/Mistral-7B-Instruct-v0.2",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${HF_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        inputs: prompt,
        parameters: {
          max_new_tokens: 400,
          temperature: 0.7,
          top_p: 0.9,
          do_sample: true,
          return_full_text: false    // return only the answer, not the prompt
        },
        options: {
          wait_for_model: true,      // wait if model is cold — don't fail
          use_cache: false
        }
      })
    }
  );

  // Log status for debugging
  console.log(`[HF] Response status: ${response.status}`);

  if (response.status === 503) {
    // Model is loading — this is normal on first request
    throw new Error("MODEL_LOADING");
  }

  if (response.status === 401) {
    throw new Error("INVALID_KEY");
  }

  if (response.status === 429) {
    throw new Error("RATE_LIMIT");
  }

  if (!response.ok) {
    const errText = await response.text();
    console.error("[HF] Error body:", errText);
    throw new Error(`HF_ERROR_${response.status}`);
  }

  const data = await response.json();

  // Extract reply text
  let reply = "";
  if (Array.isArray(data) && data[0]?.generated_text) {
    reply = data[0].generated_text;
  } else if (data?.generated_text) {
    reply = data.generated_text;
  } else {
    console.error("[HF] Unexpected response format:", JSON.stringify(data));
    throw new Error("EMPTY_RESPONSE");
  }

  // Clean up any leftover instruction tokens
  reply = reply
    .replace(/\[INST\].*?\[\/INST\]/gs, "")
    .replace(/<<SYS>>.*?<\/SYS>>/gs, "")
    .replace(/<s>|<\/s>/g, "")
    .trim();

  return reply;
}

// =========================
// CHAT ROUTE
// =========================
app.post("/chat", async (req, res) => {
  const { message, history } = req.body;

  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ success: false, error: "No message provided" });
  }

  console.log(`\n[CHAT] User: "${message.slice(0, 80)}"`);

  try {
    const reply = await askHuggingFace(message.trim(), history);

    if (!reply) {
      return res.status(500).json({
        success: false,
        error: "AI returned an empty response. Please try again."
      });
    }

    console.log(`[CHAT] Reply: "${reply.slice(0, 80)}..."`);
    res.json({ success: true, reply });

  } catch (err) {
    console.error("[CHAT] Error:", err.message);

    // Send user-friendly error messages based on error type
    if (err.message === "MODEL_LOADING") {
      return res.json({
        success: false,
        error: "⏳ AI model is warming up. Please wait 20 seconds and send your message again."
      });
    }

    if (err.message === "INVALID_KEY") {
      return res.json({
        success: false,
        error: "❌ Invalid API key. Please check your HF_API_KEY in the .env file."
      });
    }

    if (err.message === "RATE_LIMIT") {
      return res.json({
        success: false,
        error: "⏱️ Too many requests. Please wait a moment and try again."
      });
    }

    if (err.message === "EMPTY_RESPONSE") {
      return res.json({
        success: false,
        error: "AI returned no response. Please rephrase your question and try again."
      });
    }

    res.status(500).json({
      success: false,
      error: "Something went wrong. Please try again."
    });
  }
});

// =========================
// DIAGNOSE ROUTE — ML Model
// =========================
app.post("/diagnose", (req, res) => {
  const { symptoms } = req.body;

  if (!symptoms || !Array.isArray(symptoms) || symptoms.length === 0) {
    return res.status(400).json({ success: false, error: "No symptoms provided" });
  }

  const sanitized = symptoms.map(s => String(s).toLowerCase().trim()).filter(Boolean);

  if (sanitized.length === 0) {
    return res.status(400).json({ success: false, error: "Invalid symptom data" });
  }

  console.log(`[DIAGNOSE] Symptoms:`, sanitized);

  const py = spawn("python", [
    path.join(__dirname, "predict.py"),
    JSON.stringify(sanitized)
  ], { cwd: __dirname });

  let stdout = "";
  let stderr = "";

  py.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
  py.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

  py.on("error", (err) => {
    console.error("Python not found:", err.message);
    return res.status(500).json({
      success: false,
      error: "Python runtime not found. Ensure Python is installed and in PATH."
    });
  });

  py.on("close", (code) => {
    if (stderr) console.log("Python debug:", stderr);

    if (code !== 0) {
      return res.status(500).json({
        success: false,
        error: "Prediction script failed",
        details: stderr
      });
    }

    try {
      const lines = stdout.trim().split("\n");
      const jsonLine = lines.reverse().find(l =>
        l.trim().startsWith("[") || l.trim().startsWith("{")
      );

      if (!jsonLine) throw new Error("No JSON output from Python");

      const result = JSON.parse(jsonLine);

      if (result.error) return res.json({ success: false, error: result.error });
      if (!Array.isArray(result) || result.length === 0) {
        return res.json({ success: false, error: "No predictions returned" });
      }

      res.json({ success: true, predictions: result });

    } catch (e) {
      res.status(500).json({
        success: false,
        error: "Failed to parse model output",
        raw: stdout.slice(0, 200)
      });
    }
  });
});

// =========================
// 404 HANDLER
// =========================
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// =========================
// START SERVER
// =========================
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`\n🚀 MediLink server running on http://localhost:${PORT}`);
  console.log(`🤖 AI Chat:  POST /chat  (Mistral-7B via HuggingFace)`);
  console.log(`🩺 Diagnose: POST /diagnose  (ML Model)`);
  console.log(`📋 Health:   GET  /health`);
  console.log(`\n🔑 HF Key: ${HF_API_KEY !== "hf_YOUR-KEY-HERE" ? "✅ Found" : "❌ Not set — add to .env"}\n`);
});