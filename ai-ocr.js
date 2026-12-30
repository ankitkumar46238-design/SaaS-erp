/* =====================================================================
   GLASSERP SAAS — SECURE AI OCR SERVERLESS PROXY (NETLIFY FUNCTION)
   Environment Variables Required in Netlify Dashboard:
     - GEMINI_API_KEYS    (Comma-separated Gemini keys)
     - GROQ_API_KEY       (Optional: secondary quantity audit)
     - OPENROUTER_API_KEY (Optional: fallback quantity audit)
   ===================================================================== */

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json"
};

exports.handler = async function (event) {
    if (event.httpMethod === "OPTIONS") {
        return { statusCode: 204, headers: CORS_HEADERS, body: "" };
    }
    if (event.httpMethod !== "POST") {
        return { statusCode: 405, headers: CORS_HEADERS, body: JSON.stringify({ error: "Method Not Allowed" }) };
    }

    try {
        const body = JSON.parse(event.body || "{}");
        const mode = body.mode || "ocr";

        // Secondary Vision Quantity Audit (Groq -> OpenRouter fallback)
        if (mode === "audit") {
            const messages = body.messages || [];
            if (!messages.length) {
                return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: "Missing audit messages." }) };
            }

            const groqKey = (process.env.GROQ_API_KEY || "").trim();
            if (groqKey) {
                try {
                    const gRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
                        method: "POST",
                        headers: {
                            "Authorization": "Bearer " + groqKey,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            model: "meta-llama/llama-4-scout-17b-16e-instruct",
                            messages: messages,
                            temperature: 0.1,
                            response_format: { type: "json_object" }
                        })
                    });
                    const gData = await gRes.json();
                    if (!gData.error && gData.choices && gData.choices[0]) {
                        return {
                            statusCode: 200,
                            headers: CORS_HEADERS,
                            body: JSON.stringify({ auditor: "Groq Vision", content: gData.choices[0].message.content })
                        };
                    }
                } catch (e) {}
            }

            const orKey = (process.env.OPENROUTER_API_KEY || "").trim();
            if (orKey) {
                try {
                    const oRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                        method: "POST",
                        headers: {
                            "Authorization": "Bearer " + orKey,
                            "Content-Type": "application/json",
                            "X-Title": "Glass Nexus India"
                        },
                        body: JSON.stringify({
                            model: "meta-llama/llama-4-scout:free",
                            messages: messages
                        })
                    });
                    const oData = await oRes.json();
                    if (!oData.error && oData.choices && oData.choices[0]) {
                        return {
                            statusCode: 200,
                            headers: CORS_HEADERS,
                            body: JSON.stringify({ auditor: "OpenRouter Vision", content: oData.choices[0].message.content })
                        };
                    }
                } catch (e) {}
            }

            return { statusCode: 200, headers: CORS_HEADERS, body: JSON.stringify({ skipped: true }) };
        }

        // Primary Gemini 2.5 Flash OCR Request (with server-side key rotation)
        const keys = (process.env.GEMINI_API_KEYS || "").split(",").map(k => k.trim()).filter(Boolean);
        if (!keys.length) {
            return {
                statusCode: 500,
                headers: CORS_HEADERS,
                body: JSON.stringify({ error: "OCR service is not configured. Add GEMINI_API_KEYS in Netlify Environment Variables." })
            };
        }

        const payload = body.payload || body;
        const startIdx = Math.abs(parseInt(body.pageIndex, 10) || 0);
        let lastErr = "OCR request failed.";

        for (let attempt = 0; attempt < keys.length; attempt++) {
            const key = keys[(startIdx + attempt) % keys.length];
            const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(key);
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!data.error && data.candidates && data.candidates[0]) {
                return {
                    statusCode: 200,
                    headers: CORS_HEADERS,
                    body: JSON.stringify(data)
                };
            }
            lastErr = (data.error && data.error.message) || lastErr;
        }

        return { statusCode: 502, headers: CORS_HEADERS, body: JSON.stringify({ error: lastErr }) };
    } catch (err) {
        return { statusCode: 500, headers: CORS_HEADERS, body: JSON.stringify({ error: err.message || "Unexpected server error." }) };
    }
};
