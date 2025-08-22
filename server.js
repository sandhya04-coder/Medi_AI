import express from "express";
import bodyParser from "body-parser";
import dotenv from "dotenv";
// Node 22+ has global fetch; we keep node-fetch in package.json for portability.
// If you want, you can remove node-fetch import and rely on global fetch.
import fetch from "node-fetch";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Serve your flat files (index.html, script.js, style.css, henry image) from the project root.
app.use(express.static("."));

// Body parsers
app.use(bodyParser.json({ limit: "2mb" }));
app.use(bodyParser.urlencoded({ extended: true }));

// Simple health check
app.get("/health", (_req, res) => res.json({ ok: true }));

// AI explanation endpoint (keeps API key hidden)
app.post("/api/explain", async (req, res) => {
  try {
    const { reportText } = req.body;
    if (!reportText || !reportText.trim()) {
      return res.status(400).json({ error: "Missing reportText" });
    }

    const prompt = `
You are a helpful AI medical assistant. Each bullet point below shows a blood test result extracted from a scanned lab report.

Your task:
1. Understand the test name and value.
2. Compare it with typical healthy ranges.
3. Explain abnormal values in simple, non-technical language for the patient.
4. Present in a structured way with spacing for easy reading; use one compact box-style block per test (no long paragraphs).
5. Include friendly, practical suggestions (e.g., fruits to eat, hydration, light activity), not medical prescriptions.
6. Treat each test independently; if multiple tests present, produce multiple blocks.
7. If normal, give gentle positive reinforcement and simple lifestyle tips.
8. If abnormal, give clear, actionable next steps/lifestyle changes (avoid fear).
9. Always use empathetic language and avoid alarming wording.
10. If text is not medical, say so kindly and suggest uploading a lab report.
11. If the text mentions tables/charts/images, summarize the key takeaways plainly.
12. If medications/treatments are mentioned, add neutral context—not medical advice.
13. Keep it concise and readable; no asterisks (*). One line per point inside each block.
14. Avoid markdown lists; just clean line breaks.

Report:
${reportText}
`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;

    const body = {
      contents: [{ parts: [{ text: prompt }] }]
    };

    const aiRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const data = await aiRes.json();
    const explanation =
      data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
      "🤖 Didn't get a valid explanation.";

    res.json({ explanation });
  } catch (err) {
    console.error("AI error:", err);
    res.status(500).json({ error: "Failed to get AI explanation." });
  }
});

app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
});

