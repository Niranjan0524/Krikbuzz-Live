import express from "express";
import { fail, throttle } from "./auth.js";

const formats = {
  "audio/webm": { extension: "webm", header: "1a45dfa3" },
  "audio/ogg": { extension: "ogg", header: "4f676753" },
  "audio/mp4": { extension: "m4a", header: "66747970", offset: 4 },
};

export function voiceRoute(match, query, env, request, enabled) {
  let recent = [];
  match.post(
    "/voice",
    throttle(6, 60000),
    express.raw({ type: "audio/*", limit: "512kb" }),
    async (req, res) => {
      if (!enabled)
        fail(
          503,
          "Voice transcription is unavailable. Try keyboard dictation.",
        );
      const type = req.get("content-type")?.split(";")[0].trim().toLowerCase();
      const format = formats[type];
      const clip = req.body;
      if (!format || !Buffer.isBuffer(clip))
        fail(415, "Unsupported recording. Try keyboard dictation.");
      const start = format.offset || 0;
      if (
        clip.length < 512 ||
        clip.subarray(start, start + 4).toString("hex") !== format.header
      )
        fail(400, "Recording was empty or too short. Please try again.");
      const now = Date.now();
      recent = recent.filter((t) => now - t < 60000);
      if (recent.length >= 10)
        fail(
          429,
          "Voice is busy. Try again in a minute or type your question.",
        );
      recent.push(now);
      // Count voice requests against the same user-configured Groq daily budget.
      const limit = Math.min(100, Number(env.GROQ_DAILY_LIMIT || 100));
      const used = await query(
        `INSERT INTO usage_daily(day,calls,groq_calls) VALUES(current_date,0,1)
    ON CONFLICT(day) DO UPDATE SET groq_calls=usage_daily.groq_calls+1
    WHERE usage_daily.groq_calls<$1 RETURNING groq_calls`,
        [limit],
      );
      if (!used.rows.length)
        fail(
          429,
          "Voice quota reached. Use keyboard dictation or type your question.",
        );
      const form = new FormData();
      form.set(
        "file",
        new Blob([clip], { type }),
        "question." + format.extension,
      );
      form.set("model", "whisper-large-v3-turbo");
      form.set("language", "en");
      form.set("response_format", "verbose_json");
      let data;
      try {
        const result = await request(
          "https://api.groq.com/openai/v1/audio/transcriptions",
          {
            method: "POST",
            headers: { Authorization: "Bearer " + env.GROQ_API_KEY },
            body: form,
            signal: AbortSignal.timeout(9000),
          },
        );
        if (!result.ok) {
          console.warn("Groq transcription unavailable", result.status);
          throw Error();
        }
        data = await result.json();
      } catch {
        fail(
          503,
          "Transcription is unavailable. Try keyboard dictation or type your question.",
        );
      }
      const text = typeof data?.text === "string" ? data.text.trim() : "";
      if (!text || data.segments?.every((s) => s.no_speech_prob >= 0.8))
        fail(
          422,
          "No speech detected. Check that your mic is unmuted and try again.",
        );
      if (text.length > 300) fail(422, "Please ask a shorter question.");
      res.set("Cache-Control", "no-store").json({ text });
    },
  );
}
